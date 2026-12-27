#!/usr/bin/env python3
"""Prepare a read-only Alpha 5 patch comparison from the pinned public JSON and fitting baseline."""
import argparse
from collections import Counter
import hashlib
import json
import math
from pathlib import Path
import urllib.request

from audit_alpha5_live import BASE, BUILD, COMMIT, LIVE, SOURCE, index, load_domains
from build_alpha5_fitting_inputs import DOMAINS, OLD_BUILD, OLD_COMMIT, OLD_MS_SHA, projection, verified_baseline

ROOT = Path(__file__).resolve().parents[1]
FIELDS = {
    'weapon': {'dps':('dps','dps',.051), 'alpha':('alpha','alpha',.051), 'rpm':('rpm','fireRate',.051),
               'speed':('speed','speed',.51), 'range':('range','range',1.01), 'sustain':('sustain','sustainedDps',.051)},
    'shield': {'hp':('hp','stats.MaxShieldHealth',.051), 'regen':('regen','stats.MaxShieldRegen',.051),
               'damagedDelay':('damagedDelay','stats.DamagedRegenDelay',.0051),
               'downedDelay':('downedDelay','stats.DownedRegenDelay',.0051),
               'absorption':('absorption.Physical.Maximum','detail.absorption.physical.max',.000051)},
    'missile': {'damage':('damage','explodeTotal',.051)},
    'rack': {'capacity':('missiles','capacity',0), 'missileSize':('msize','missileSize',0)},
}
GROUPS = {'weapon':'weapons','shield':'shields','missile':'missiles','rack':'racks'}
AUDIT_MODE_KEYS = {'dps','alpha','rpm','sustain'}


def lookup(row, path):
    for part in path.split('.'):
        if not isinstance(row, dict):
            return None
        row = row.get(part)
    return row


def num(x):
    return type(x) in (int,float) and math.isfinite(x) and x >= 0


def rack_ports(row):
    ports = row.get('ports')
    if not isinstance(ports,list) or not ports:
        return {}
    sizes = set()
    names = set()
    for port in ports:
        name, low, high = (port.get(k) for k in ('name','minSize','maxSize'))
        if (not name or name in names or type(low) is not int or low!=high or not 0 <= low <= 12
            or not any(t.get('type')=='Missile' and t.get('subTypes') for t in port.get('types',[]))):
            return {}
        names.add(name)
        sizes.add(low)
    if len(sizes) != 1:
        return {}
    return {'capacity':len(ports),'missileSize':next(iter(sizes))}


def source_template(row):
    return row.get('isTemplate') or row.get('nameStatus') in ('placeholder','empty')


def change_log(db, missile_meta, domains, applied):
    candidate, audit = projection(db, missile_meta, domains)
    if candidate != applied:
        raise ValueError('Verified fitting overlay no longer matches the currently published pinned artifact')
    sources = {'weapon':index(domains['weapons']['shipWeapons']), 'shield':index(domains['ship-components']['shields']),
               'missile':index(domains['ordnance']['missiles']), 'rack':index(domains['ordnance']['racks'])}
    rows = []
    for category, group in GROUPS.items():
        by_class = sources[category]
        for old in db[group]:
            cls = old['class']
            new = by_class.get(cls.casefold())
            if new and source_template(new):
                continue
            item = {'category':category,'class':cls,'name':old['name'],'size':old['size'],'changes':[]}
            held_reason = audit['held'].get(group,{}).get(cls)
            if not new or old['size']!=new.get('size') or (category=='weapon' and new.get('type')!='WeaponGun'):
                # Legacy placeholders/caps do not belong on the visible change list.
                if 'template' in cls.casefold() or 'placeholder' in old['name'].casefold() or cls.casefold().endswith(('_cap','_cap_l','_cap_r','_cap_left','_cap_right')):
                    continue
                item['reason'] = 'identity_or_size'
                rows.append(item)
                continue
            new = dict(new)
            if category=='missile':
                damage=lookup(new,'explosion.damage')
                if isinstance(damage,dict) and damage and all(num(v) for v in damage.values()):
                    new['explodeTotal']=round(sum(damage.values()),9)
            if category=='rack':
                new.update(rack_ports(new))
                if 'capacity' not in new:
                    # Some matched records have no comparable typed ports. A missing array is not zero.
                    item['reason'] = 'rack_ports_unknown'
                    rows.append(item)
                    continue
            matching_mode = True
            if category=='weapon':
                a,b=(v.get('modes',[]) for v in (old,new))
                matching_mode = len(a)==len(b)==1 and a[0].get('name', '').casefold()==b[0].get('name', '').casefold()
                if not matching_mode:
                    item['mode'] = [[x.get('name','') for x in q if x.get('name')][:4] for q in (a,b)]
            if held_reason:
                item['reason'] = held_reason
            entry = applied['groups'].get(group,{}).get(cls,{})
            known = entry.get('fields',{})
            for key,(old_key,new_key,tolerance) in FIELDS[category].items():
                a,b=lookup(old,old_key),lookup(new,new_key)
                if not (num(a) and num(b)) or math.isclose(a,b,rel_tol=1e-7,abs_tol=tolerance):
                    continue
                gate = 'difference'
                if category=='weapon' and not matching_mode and key in AUDIT_MODE_KEYS and key not in known:
                    gate = 'mode'
                elif key=='sustain' and 'sustain' not in known:
                    gate = 'reference'
                elif (key=='capacity' or key=='missileSize') and old_key not in known:
                    gate = 'ports'
                item['changes'].append([key,a,b,gate])
            if item['changes']:
                rows.append(item)
    rows.sort(key=lambda x:(list(GROUPS).index(x['category']),str(x['name']).casefold(),x['class']))
    counts = Counter(x['category'] for x in rows)
    if set(counts)!=set(GROUPS):
        raise ValueError('Empty patch comparison category')
    return {'meta':{'schema':1,'build':LIVE,'sourceBuild':BUILD,'commit':COMMIT,'url':SOURCE,
                    'baseBuild':OLD_BUILD,'baseCommit':OLD_COMMIT,'counts':dict(counts)},'items':rows}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--source-dir',type=Path)
    a = p.parse_args()
    def read(name, limit):
        if a.source_dir:
            with (a.source_dir/name).open('rb') as f:return f.read(limit+1)
        with urllib.request.urlopen(BASE+name,timeout=30) as f: return f.read(limit+1)
    db=(ROOT/'public/db.json').read_bytes()
    mm=(ROOT/'public/missile_meta.json').read_bytes()
    if not verified_baseline(db) or hashlib.sha256(mm).hexdigest()!=OLD_MS_SHA:
        raise ValueError('The archived comparison requires the reviewed base files')
    out=change_log(json.loads(db),json.loads(mm),load_domains(read,DOMAINS),json.loads((ROOT/'public/fitting_inputs_alpha5.json').read_text()))
    packed=lambda x:json.dumps(x,ensure_ascii=False,separators=(',',':'),allow_nan=False)
    print('{"meta":'+packed(out['meta'])+',"items":[')
    print(',\n'.join(packed(i) for i in out['items']))
    print(']}')


if __name__=='__main__':
    main()
