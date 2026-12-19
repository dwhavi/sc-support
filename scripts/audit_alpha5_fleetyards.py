#!/usr/bin/env python3
"""Read-only reconciliation for FleetYards 5.0 LIVE slot and component evidence."""
from collections import Counter, defaultdict
from hashlib import sha256
from pathlib import Path
import argparse
import json
import math
from urllib.parse import urlsplit

from audit_alpha5_live import DOMAINS, LIVE, SOURCE, index, load_domains

ROOT = Path(__file__).resolve().parents[1]
FY_BUILD = '5.0.0-live.13468618'
KINDS = {'WeaponGun':'weapons','Shield':'shields','PowerPlant':'powerPlants','Cooler':'coolers',
         'QuantumDrive':'quantumDrives','Radar':'radars','Missile':'missiles','LifeSupportGenerator':'lifeSupport'}
RELEVANT = {'weapon_mounts','weapons','turret','missile_racks','shieldgenerator','powerplant','cooler',
            'quantumdrive','radar','lifesupport','missiles','special_weapon'}


def load(path):
    return json.loads(path.read_bytes())


def verified(path, digest):
    raw = path.read_bytes()
    if sha256(raw).hexdigest() != digest:
        raise ValueError(f'Snapshot has changed: {path.name}')
    return json.loads(raw)


def check_registry(c):
    live = [r for r in c['items'] if r.get('environment') == 'live' and r.get('default')]
    if len(live) != 1 or live[0].get('version') != FY_BUILD:
        raise ValueError('FleetYards exact LIVE source missing')


def port_rows(roots, parents=()):
    for p in roots or []:
        # Never let a ship matrix row provide fit data or inherit a game-files child.
        if p.get('source') != 'game_files' or not p.get('name'):
            continue
        path = parents + (p['name'].casefold(),)
        yield path,p
        yield from port_rows(p.get('hardpoints'),path)


def stock_counts(source):
    counts = {}
    for kind in KINDS.values():
        items = source.get(kind) or []
        if not isinstance(items,list):
            continue
        v = Counter()
        for t in items:
            if t.get('item'):
                v[t['item'].casefold()] += t.get('count',1)
        counts[kind] = v
    return counts


def inspect(rows, source, seen, legacy):
    classes, ids, paths = defaultdict(Counter), defaultdict(list), defaultdict(list)
    stat = Counter()
    for path,p in rows:
        stat['gamePorts'] += 1
        stat['nestedPorts'] += len(path)>1
        ids[p.get('id')].append((path,p)); paths[path].append(p)
        c = p.get('component') or {}; k = KINDS.get(c.get('type'))
        if k and c.get('scKey'):
            classes[k][c['scKey'].casefold()] += 1
        if p.get('category') in RELEVANT or k:
            stat['fitRelevant'] += 1
            stat['sizedRelevant'] += type(p.get('minSize')) is int and type(p.get('maxSize')) is int and 0 <= p['minSize'] <= p['maxSize']
            stat['typedRelevant'] += bool(p.get('types'))
            stat['editableUntyped'] += p.get('editable') is True and not p.get('types')
            stat['emptyRelevant'] += not bool(c.get('scKey'))
        if c.get('scKey') and c.get('typeData'):
            seen[c['scKey'].casefold()].append(c)
    stat['duplicatePaths'] = sum(len(v)>1 for v in paths.values())
    stat['duplicateIds'] = sum(k is None or len(v)>1 for k,v in ids.items())
    # Exact ID plus matching full local path is preservation, not remapping.
    for r in legacy:
        p = r['port']
        if p.get('category') not in RELEVANT:
            continue
        stat['priorFitSlots'] += 1
        names = ids.get(p.get('id'), [])
        if len(names) != 1:
            continue
        path, n = names[0]
        if p.get('name','').casefold() not in (path[-1],''.join(path)):
            stat['priorIdsChangedPath'] += 1
            continue
        stat['priorExactSameId'] += 1
    expected = stock_counts(source)
    kinds = sorted(k for k in classes.keys() | expected.keys() if classes[k] or expected.get(k))
    delta = {k:{'fleetyards':dict(classes[k]),'pin':dict(expected.get(k,{}))} for k in kinds if classes[k] != expected.get(k,Counter())}
    stat['stockChecks'] = len(kinds)
    stat['stockAgrees'] = len(kinds)-len(delta)
    return dict(stat), delta


def parity(components, source):
    # Deliberately only compare physically identical fields from the two sources.
    # Don't treat estimates, version-independent component timestamps or adjacent fields as identical.
    pairs = {'shields':[(('maxHealth',),('stats','MaxShieldHealth')),(('maxRegen',),('stats','MaxShieldRegen'))],
             'coolers':[(('coolingRate',),('stats','coolantOutput'))],
             'qds':[(('driveSpeed',),('stats','driveSpeed'))],
             'weapons':[(('fireRate',),('fireRate',))],
             'missiles':[(('speed',),('linearSpeed',)),(('lockTime',),('lockTime',))]}
    def val(obj,path):
        for key in path:
            if not isinstance(obj,dict): return None
            obj=obj.get(key)
        return obj
    out={}
    for cat,compare in pairs.items():
        domain, group = DOMAINS[cat]; items = index(source[domain][group]); count=Counter(); diffs=[]
        for k, r in sorted(items.items()):
            if k not in components:
                continue
            fy = components[k]
            for left,right in compare:
                values={x for c in fy if type(x := val(c.get('typeData'),left)) in (int,float)}
                w=val(r,right)
                if type(w) not in (int,float) or not values:
                    continue
                fname=left[-1]
                count[fname+'Compared']+=1
                if len(values)==1 and math.isclose(next(iter(values)),w,rel_tol=2e-5,abs_tol=.04):
                    count[fname+'Agree']+=1
                else:
                    diffs.append({'class':k,'field':fname,'fleetyards':sorted(values),'pin':w})
        out[cat]={'counts':dict(count),'differenceSamples':diffs[:6]}
    return out


def run(fixture, model_catalog, components, source):
    meta = load(fixture/'manifest.json'); check_registry(meta['provider']); assert meta['build']==FY_BUILD
    cat = {r['slug']:r for r in load(model_catalog)}
    old = defaultdict(list)
    for slot in load(ROOT/'public/ship_slots.json')['slots']:
        old[slot['slug']].append(slot)
    records = index(source['ships']['vehicles']); scored={}; held=[]; total=Counter(); seen=defaultdict(list)
    for s in meta['records']:
        slug=s['slug']; fs=s.get('url'); key=s.get('snapshotClass')
        if not s.get('gameRoots'):
            held.append({'slug':slug,'reason':'no game-file payload'});continue
        yy=urlsplit(fs).path.strip('/').split('/')[-2]; owner=cat.get(yy)
        if not owner or not key or owner.get('scIdentifier','').casefold()!=key or key not in records:
            held.append({'slug':slug,'reason':'exact class not confirmed'});continue
        ports=verified(fixture/(slug+'.json'),s['sha256']); assert isinstance(ports,list)
        stats, diff = inspect(list(port_rows(ports)),records[key].get('loadout') or {},seen,old.get(slug,[]))
        total.update(stats); scored[slug]={'counts':stats,'stockDifferences':diff,'source':fs,'record':records[key]['recordName']}
    checked_cmp = load(components/'manifest.json'); check_registry(checked_cmp['provider'])
    items = [r for s in checked_cmp['pages'] for r in verified(components/(str(s['page'])+'.json'),s['sha256'])['items']]
    catalog_stat=Counter()
    for r in items:
        catalog_stat['records']+=1
        if r.get('scKey'):
            catalog_stat['withClass']+=1
            catalog_stat['withRequiredTags']+=bool(r.get('requiredTags'))
            catalog_stat['withChildPorts']+=bool(r.get('hardpoints'))
            if r.get('typeData'):
                seen[r['scKey'].casefold()].append(r)
    return {'build':LIVE,'providerRegistry':meta['provider'],'reference':SOURCE,'scoredShips':len(scored),
            'held':held,'counts':dict(total),'ships':scored,'componentCatalog':dict(catalog_stat),'statParity':parity(seen,source),
            'limitations':['Version is registry-level and selected LIVE endpoint, not a field in each hardpoint.',
             'Unknown/empty nested type lists and tags are not compatibility rules.',
             'Exact ID preservation only; no ambiguous remapping or new fitting math.']}


def main():
    a=argparse.ArgumentParser(description=__doc__)
    for k in ('source-dir','fixture-dir','model-catalog','component-dir'):
        a.add_argument('--'+k,type=Path,required=True)
    b=a.parse_args()
    def read(name,limit):
        with (b.source_dir/name).open('rb') as f: return f.read(limit+1)
    result=run(b.fixture_dir,b.model_catalog,b.component_dir,load_domains(read,{'ships','ship-components','ordnance','weapons'}))
    print(json.dumps(result,ensure_ascii=False,indent=2))


if __name__=='__main__':
    main()
