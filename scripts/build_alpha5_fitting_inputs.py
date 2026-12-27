#!/usr/bin/env python3
"""Produce an isolated, fail-closed Alpha 5 fitting-input overlay from pinned public JSON."""
import argparse
from collections import Counter
import hashlib
import json
import math
from pathlib import Path
import re
import sys
import urllib.request
from uuid import UUID

from audit_alpha5_live import BASE, BUILD, COMMIT, LIVE, SOURCE, index, load_domains
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from build_db import DAMAGE_TYPES, by_type
OLD_BUILD = '4.10.3-LIVE.13165946'
OLD_COMMIT = '997c6a2e221c432ab8dfd43cbbca640b4e2e8494'
OLD_DB_SHA = '0003ad13b6910865631aa27e63ee3d08a7f90318ed202976340b0cc3e2abe4c2'
OLD_MS_SHA = 'e53d80360234b409e9d466ecbbf6088f4b0d73a5133a5e2cd702f9c6ca22aa5a'
DOMAINS = {'weapons', 'ship-components', 'ordnance', 'ships'}
OLD_SLOTS_SHA = 'e5ec0226bf03bf09dc6b0da00f00c6021d8c09a11886186edd2e1bb3ffbb27a1'
STOCK_CHECK = ROOT / 'tests/alpha5_razor_ex_crosscheck.json'
STOCK_KINDS = {'cooler':('coolers','coolers','Cooler'), 'shieldgenerator':('shields','shields','Shield'),
               'powerplant':('powerPlants','powerplants','PowerPlant'), 'radar':('radars','radars','Radar'),
               'quantumdrive':('quantumDrives','qds','QuantumDrive')}
CROSSCHECK = ROOT / 'tests/alpha5_weapon_crosscheck.json'
AETHER_WEAPONS = 'https://aether.mobiglass.me/weapons/'
EXTENDED = {'mode_identity', 'multi_projectile_or_special_mode', 'sustain_heat_or_reload_held'}
INTERNAL = re.compile(r'(?:^|_)(?:ai|npc|template|placeholder|test\d*|debug|dev|training)(?:_|$)', re.I)


# Normalize only the display timestamp in the reviewed flat meta object. The rest
# of the payload is still covered byte-for-byte by the original reviewed digest.
BASE_GENERATED = re.compile(rb'^(\{"meta": \{[^{}]*?"generated": ")[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z("\},)')

def verified_baseline(payload):
    reviewed = BASE_GENERATED.sub(lambda m: m[1] + b'2026-12-16T00:10:03Z' + m[2], payload, count=1)
    return hashlib.sha256(reviewed).hexdigest() == OLD_DB_SHA


def valid(v, lo=0):
    return type(v) in (int, float) and math.isfinite(v) and v >= lo


def near(a, b, tol=.051):
    return valid(a) and valid(b) and math.isclose(a, b, rel_tol=1e-7, abs_tol=tol)


def dmg_map(values):
    if not isinstance(values, dict) or set(values) - {k.lower() for k in DAMAGE_TYPES}:
        return None
    if not all(valid(v) for v in values.values()):
        return None
    return {k: values[k.lower()] for k in DAMAGE_TYPES if values.get(k.lower(), 0) > 0}


def default_cycle(shots, regen, cooldown, rpm, alpha):
    # Evidence rail only: check the existing unscaled full capacitor cycle.
    # Application calculation is unchanged and is never replaced by this code.
    return shots * alpha / (shots / (rpm / 60) + cooldown + shots / regen)


def weapon(o, n, aux=None):
    if o.get('specialWeapon') or n.get('type') != 'WeaponGun' or n.get('subType') != 'Gun':
        return None, 'special_or_utility'
    old_modes, modes = o.get('modes'), n.get('modes')
    if not isinstance(modes, list) or not isinstance(old_modes, list) or len(modes) != 1 or len(old_modes) != 1:
        return None, 'mode_count'
    mode = modes[0]
    name = str(old_modes[0].get('name', ''))
    if not name or name.casefold() != str(mode.get('name', '')).casefold():
        return None, 'mode_identity'
    if mode.get('kind') != 'sequence' or mode.get('pellets') != 1 or mode.get('damageMultiplier') != 1:
        return None, 'multi_projectile_or_special_mode'
    source_ammo = n.get('ammo') or {}
    alpha_by = dmg_map(source_ammo.get('damage'))
    if not alpha_by or set(alpha_by) != set(o.get('alphaRaw') or {}) or set(alpha_by) != set(o.get('dpsRaw') or {}):
        return None, 'damage_type_or_ammo'
    dps, alpha, rpm = (n.get(k) for k in ('dps', 'alpha', 'fireRate'))
    if not (valid(dps, .001) and valid(alpha, .001) and valid(rpm, .001)):
        return None, 'missing_primary_stats'
    if not (near(sum(alpha_by.values()), alpha) and near(source_ammo.get('damagePerShot'), alpha)
            and near(alpha * rpm / 60, dps) and near(mode.get('alpha'), alpha)
            and near(mode.get('dps'), dps) and near(mode.get('fireRate'), rpm)):
        return None, 'mode_projectile_mismatch'
    if not valid(o.get('rpm'), .001) or not near(sum(o['alphaRaw'].values()), o.get('cycleAlpha')):
        return None, 'baseline_weapon_cycle'

    old_cap = tuple(o.get(k) for k in ('capAmmo', 'capRegen', 'capCooldown'))
    source_cap = n.get('capacitor') or {}
    energy = valid(old_cap[0], 1) and valid(old_cap[1], .001) and valid(old_cap[2])
    old_sus, new_sus = o.get('sustain'), n.get('sustainedDps')
    if not valid(new_sus, .001):
        return None, 'sustain_unverified'
    if energy:
        cap = tuple(source_cap.get(k) for k in ('shots', 'regenPerSecond', 'regenCooldown'))
        if not (near(old_cap[0], cap[0], 0) and near(old_cap[1], cap[1], .001) and near(old_cap[2], cap[2], .001)):
            return None, 'capacitor_units_or_change_held'
        before = default_cycle(*old_cap, o['rpm'], o['cycleAlpha'])
        after = default_cycle(*cap, rpm, alpha)
        if not (near(before, old_sus, .15) and near(after, new_sus, .15)):
            return None, 'sustain_cycle_mismatch'
    elif any(v not in (0, None) for v in old_cap) or source_cap or not (near(old_sus, o.get('dps'), .15) and near(new_sus, dps, .15)):
        # Do not combine new burst damage with a stale heat- or reload-limited sustain number.
        return None, 'sustain_heat_or_reload_held'

    stats = {'dps': dps, 'alpha': alpha, 'rpm': rpm, 'sustain': new_sus, 'cycleAlpha': alpha,
             'dpsRaw': {k:round(v*rpm/60, 6) for k,v in alpha_by.items()}, 'alphaRaw': alpha_by}
    # Same named ammo fields agree in the primary and independent-in-record projectile section.
    for old_key, tol in [('range', 1.01), ('speed', .51)]:
        a, b = n.get(old_key), source_ammo.get(old_key)
        if near(a, b) and valid(o.get(old_key)) and not near(o[old_key], a, tol):
            stats[old_key] = a
    stats.update(dpsBy=by_type(stats['dpsRaw']), alphaBy=by_type(alpha_by))
    stats['modes'] = [{**old_modes[0], **{k:stats[k] for k in ('dps','alpha','rpm','dpsBy','alphaBy')}}]
    if all(near(o.get(k), stats[k], .051) for k in ('dps','alpha','rpm','sustain','cycleAlpha')) and not ({'range','speed'} & stats.keys()):
        return None, 'unchanged'
    return stats, 'verified_capacitor' if energy else 'verified_non_limited_sustain'


def crosschecked_weapon(o, n, ref):
    """Use only statistics the two 5.0 exports independently report in the same units."""
    if not ref or ref['size'] != n.get('size') or ref['name'] != n.get('name'):
        return None, 'crosscheck_unavailable'
    old_modes, modes = o.get('modes') or [], n.get('modes') or []
    if len(old_modes) != 1 or len(modes) != 1 or n.get('type') != 'WeaponGun' or n.get('subType') != 'Gun' or o.get('specialWeapon'):
        return None, 'crosscheck_identity'
    old, mode = old_modes[0], modes[0]
    name, kind = (mode.get(k) for k in ('name', 'kind'))
    pellets = mode.get('pellets')
    if type(pellets) is not int or not 1 <= pellets <= 32 or mode.get('damageMultiplier') != 1:
        return None, 'crosscheck_projectile'
    # These are single selectable modes in both datasets. Scattergun ammo damage is per pellet.
    if (old.get('name'), name, kind) not in {('Single','Single','sequence'), ('Single','Sequence','sequence'),
                                              ('Single','Single','single'), ('Rapid','Rapid','rapid'),
                                              ('Charge','Charge','charged')} or (pellets > 1) != (kind == 'single'):
        return None, 'crosscheck_mode'
    ammo = n.get('ammo') or {}
    hits = dmg_map(ammo.get('damage'))
    old_hits = o.get('alphaRaw') or {}
    old_cap = tuple(o.get(k) for k in ('capAmmo','capRegen','capCooldown'))
    cap_src = n.get('capacitor') or {}
    energy = valid(old_cap[0],1) and valid(old_cap[1],.001) and valid(old_cap[2])
    if not hits or set(hits) != set(old_hits) or set(hits) != set(o.get('dpsRaw') or {}):
        return None, 'damage_type_or_ammo'
    if not near(sum(hits.values()), ammo.get('damagePerShot')):
        return None, 'crosscheck_projectile'
    dps, alpha, rpm, speed, rng = (n.get(k) for k in ('dps','alpha','fireRate','speed','range'))
    a = ref['stats']
    if not all(valid(x,.001) for x in (alpha,dps,rpm,speed,rng)) or not all(near(x,a.get(k),tol) for k,x,tol in
        [('dps',dps,.55),('alpha',alpha,.051),('rpm',rpm,.51),('speed',speed,.51),('range',rng,.51)]):
        return None, 'primary_source_conflict'
    hits = {k:round(v*pellets,8) for k,v in hits.items()}
    if not (near(sum(hits.values()),alpha) and near(alpha*rpm/60,dps)
            and all(near(x,mode.get(k)) for k,x in [('dps',dps),('alpha',alpha),('fireRate',rpm)])):
        return None, 'crosscheck_projectile'
    if not (near(sum(old_hits.values()),o.get('cycleAlpha')) and valid(o.get('rpm'),.001)):
        return None, 'baseline_weapon_cycle'
    stats = {'dps':dps,'alpha':alpha,'rpm':rpm,'cycleAlpha':alpha,'alphaRaw':hits,
             'dpsRaw':{k:round(v*rpm/60,6) for k,v in hits.items()}}
    sustain = n.get('sustainedDps')
    if energy:
        cap = tuple(cap_src.get(k) for k in ('shots','regenPerSecond','regenCooldown'))
        if not all(near(x,y,.001) for x,y in zip(cap,old_cap)) or not (
            near(default_cycle(*old_cap,o['rpm'],o['cycleAlpha']),o.get('sustain'),.15)
            and near(default_cycle(*cap,rpm,alpha),sustain,.15) and near(sustain,a.get('sustain'),.55)):
            return None, 'sustain_cycle_mismatch'
        stats['sustain'] = sustain
        reason = 'crosschecked_cycle'
    else:
        # The live burst is independently corroborated; keep the existing non-capacitor
        # sustain input. A single damage type keeps the old sustained damage mix intact.
        if cap_src or any(x not in (0,None) for x in old_cap) or set(hits) != {'Physical'} or kind == 'charged' or not valid(o.get('sustain'),.001):
            return None, 'sustain_heat_or_reload_held'
        reason = 'crosschecked_burst_only'
    for k, val in [('speed',speed),('range',rng)]:
        if near(val,ammo.get(k)) and valid(o.get(k)) and not near(val,o[k],.001):
            stats[k] = val
    stats.update(dpsBy=by_type(stats['dpsRaw']), alphaBy=by_type(hits))
    stats['modes'] = [{**old, 'name':name, **{k:stats[k] for k in ('dps','alpha','rpm','dpsBy','alphaBy')}}]
    return stats, reason


def load_crosscheck():
    evidence = json.loads(CROSSCHECK.read_text())
    if (evidence['source'],evidence['build']) != (AETHER_WEAPONS,LIVE):
        raise ValueError('Wrong corroborating weapon source or build')
    return evidence['data']


def shield(o, n, aux):
    if n.get('type') != 'Shield':
        return None, 'type_mismatch'
    keys = {'hp':'MaxShieldHealth','regen':'MaxShieldRegen','downedDelay':'DownedRegenDelay','damagedDelay':'DamagedRegenDelay'}
    stats = {k: n.get('stats', {}).get(v) for k,v in keys.items()}
    if not all(valid(v) and valid(o.get(k)) for k,v in stats.items()):
        return None, 'incomplete_shield_numbers'
    a = n.get('detail', {}).get('absorption')
    b = o.get('absorption')
    if not isinstance(a, dict) or not isinstance(b, dict) or set(a) != {x.lower() for x in DAMAGE_TYPES} or set(b) != set(DAMAGE_TYPES):
        return None, 'incomplete_absorption'
    absorption = {}
    for t in DAMAGE_TYPES:
        low, high = a[t.lower()].get('min'), a[t.lower()].get('max')
        if not (valid(low) and valid(high) and 0 <= low <= high <= 1):
            return None, 'absorption_bounds'
        absorption[t] = {'Minimum': low, 'Maximum': high}
    stats['absorption'] = absorption
    return (stats, 'verified_shield') if any(stats[k] != o.get(k) for k in stats) else (None, 'unchanged')


def missile(o, n, ammo):
    if n.get('type') != 'Missile' or n.get('subType') not in {'Missile', 'GroundVehicleMissile', 'Torpedo', 'Rocket'} or not ammo:
        return None, 'missile_type_or_old_metadata'
    damage = dmg_map(n.get('explosion', {}).get('damage'))
    if not damage or not near(sum(ammo.get('dmg', {}).values()), o.get('damage')):
        return None, 'noncomparable_missile_damage'
    # Require independent fields within the row to identify the same projectile, not a similarly named torpedo.
    if not all(near(a,b) for a,b in ((ammo.get('speed'), n.get('linearSpeed')),
                                      (ammo.get('lockT'), n.get('lockTime')),
                                      (ammo.get('arm'), n.get('armTime')))):
        return None, 'missile_projectile_identity'
    value = round(sum(damage.values()), 8)
    return ({'damage': value}, 'verified_explosion') if not near(o.get('damage'), value) else (None, 'unchanged')


def stock_slots(db, ships):
    # Only change stock assignment. Preserve all slot IDs, sizes, compatibility rules and saved overrides.
    evidence = json.loads(STOCK_CHECK.read_text()); meta = evidence['meta']
    if (meta['fleetVersion'],meta['sourceBuild']) != (LIVE.lower(),BUILD):
        raise ValueError('Wrong stock-slot reference version')
    payload = (ROOT/'public/ship_slots.json').read_bytes()
    if hashlib.sha256(payload).hexdigest() != OLD_SLOTS_SHA:
        raise ValueError('Stock slot base has changed; reconcile again before overlay')
    slug = 'misc-razor-ex'
    hull = next(s for s in db['ships'] if s['slug'] == slug)
    if hull['class'].casefold() != meta['shipClass']:
        raise ValueError('Unexpected stock-slot hull identity')
    live = index(ships['vehicles'])[meta['shipClass']]
    ports = [r['port'] for r in json.loads(payload)['slots'] if r['slug'] == slug and r['class'] == hull['class']]
    patched = []
    for p in evidence['ports']:
        slot = [b for b in ports if b['id'] == p['id']]
        group, family, typ = STOCK_KINDS[p['category']]
        to = p['component']
        db_rows = [c for c in db[family] if c['class'].casefold() == to['scKey']]
        matches = [c for c in live['loadout'][group] for at in c['ports'] if at['name'] == p['name'] and '$editable' in at['flags']]
        if len(slot)!=1 or len(db_rows)!=1 or len(matches)!=1 or p['editable'] is not True:
            raise ValueError('Ambiguous stock slot corroboration')
        old, item = slot[0], matches[0]
        if (old['name'],old['source'],old['category'],old['maxSize']) != (p['name'],p['source'],p['category'],p['maxSize']) or not (
            p['source']=='game_files' and p['minSize']==p['maxSize']==item['size']==db_rows[0]['size']
            and typ==to['type'] and typ in p['types'] and item['item'].casefold()==to['scKey'] and item['name']==to['name']):
            raise ValueError('Stock slot geometry or assignment conflicts')
        patched.append({'id':p['id'],'port':p['name'],'category':p['category'],'size':p['maxSize'],
                        'from':old['component']['scKey'],'to':to['scKey'],'name':to['name']})
    if len(patched)!=6 or len({p['id'] for p in patched})!=6:
        raise ValueError('Unexpected stock slot scope')
    return {'baseSha256':OLD_SLOTS_SHA,'ship':slug,'source':meta['fleetShip'],'ports':patched}


POLARIS_RACKS = {f'mrck_s10_rsi_polaris_torpedo_{side}' for side in ('lb', 'lt', 'rb', 'rt')}


def polaris_racks(db, ordnance):
    evidence = json.loads((ROOT / 'tests/alpha5_polaris_rack_crosscheck.json').read_text())
    if evidence['meta']['verseVersion'] != LIVE.lower() or set(evidence['racks']) != POLARIS_RACKS:
        raise ValueError('Wrong Polaris rack reference build or scope')
    live = index(ordnance['racks'])
    stock = {r['item'].casefold(): r['count'] for r in index(ordnance['ships'])['rsi_polaris']['racks']}
    slot_bytes = (ROOT / 'public/ship_slots.json').read_bytes()
    if hashlib.sha256(slot_bytes).hexdigest() != OLD_SLOTS_SHA:
        raise ValueError('Stock slot base has changed; reconcile Polaris again before overlay')
    slots = [row['port'] for row in json.loads(slot_bytes)['slots'] if row['class']=='RSI_Polaris']
    out = {}
    for old in db['racks']:
        k = old['class'].casefold()
        if k not in POLARIS_RACKS:
            continue
        row, ref = live[k], evidence['racks'][k]
        matched = [p for p in slots if p['id']==ref['slotId'] and p['name']==ref['slot'] and p['source']=='game_files'
                   and p.get('component', {}).get('scKey')==k and p['maxSize']==10]
        ports = row['ports']
        missile_ports = {p['name'] for p in ports if p['minSize']==p['maxSize']==10
                         and p['types']==[{'type':'Missile','subTypes':['Torpedo']}]}
        fleet_missiles = {p['name'] for p in ref['fleetPorts'] if p['minSize']==p['maxSize']==10 and p['types']==['Missile']}
        fleet_other = [p for p in ref['fleetPorts'] if p['name'] not in fleet_missiles]
        if not (len(matched)==stock.get(k)==1 and (row['type'],row['subType'])==('MissileLauncher','MissileRack')
                and old['size']==row['size']==ref['size']==old['msize']==ref['missileSize']==10 and 'capacity' not in old
                and old['missiles']==8 and len(ports)==len(missile_ports)==ref['capacity']==7
                and len(ref['fleetPorts'])==8 and missile_ports==fleet_missiles==set(ref['ammo']) and set(ref['ammo'].values())=={'misl_s10_ir_behr_torpedo'}
                and fleet_other==[{'name':'hardpoint_inner_tube','types':['AttachedPart'],'minSize':1,'maxSize':1}]):
            raise ValueError(f'Polaris rack ports, capacity or fitting identity differ: {k}')
        out[old['class']] = {'id': str(UUID(row['id'])), 'size':10, 'fields':{'missiles':7}}
    if {k.casefold() for k in out} != POLARIS_RACKS:
        raise ValueError('Polaris patch must include four exact rack classes')
    return out


def projection(db, mm, data):
    if (db['meta']['gameVersion'], db['meta']['sourceCommit'], mm['meta']['gameVersion']) != (OLD_BUILD, OLD_COMMIT, OLD_BUILD):
        raise ValueError('Wrong fitting baseline')
    evidence = load_crosscheck()
    missile_meta = {k.casefold(): v for k,v in mm['missiles'].items()}
    groups = {}; held = {}; reasons = {}
    for k, rows, check in [('weapons', data['weapons']['shipWeapons'], weapon),
                            ('shields', data['ship-components']['shields'], shield),
                            ('missiles', data['ordnance']['missiles'], missile)]:
        source = index(rows); groups[k] = {}; held[k] = {}; reasons[k] = Counter()
        seen = set()
        for o in db[k]:
            cls = o['class'].casefold(); n = source.get(cls)
            if cls in seen:
                raise ValueError(f'Duplicate old fitting class: {cls}')
            seen.add(cls)
            if not n or o['size'] != n.get('size'):
                fields, reason = None, 'identity_or_size'
            elif n.get('isTemplate') or n.get('nameStatus') in ('empty','placeholder') or INTERNAL.search(cls):
                fields, reason = None, 'template_or_internal'
            else:
                fields, reason = check(o, n, missile_meta.get(cls))
            extended = False
            if not fields and k == 'weapons' and reason in EXTENDED:
                fields, extra = crosschecked_weapon(o, n, evidence.get(cls))
                if fields:
                    reason, extended = extra, True
                elif extra == 'primary_source_conflict':
                    reason = extra
            if fields and k == 'weapons':
                for alias in o.get('ac', []):
                    variant = source.get(alias.casefold())
                    if not variant or variant.get('size') != o['size'] or variant.get('isTemplate'):
                        fields, reason = None, 'variant_missing_or_mismatched'
                        break
                    if extended:
                        comparator = evidence.get(alias.casefold()) or {**evidence[cls], 'name':variant['name']}
                        alias_fields, alias_reason = crosschecked_weapon(o, variant, comparator)
                        if alias_reason != reason:
                            alias_fields = None
                    else:
                        alias_fields, _ = weapon(o, variant)
                    if alias_fields != fields:
                        fields, reason = None, 'variant_missing_or_mismatched'
                        break
            reasons[k][reason] += 1
            if not fields:
                if reason != 'unchanged':
                    held[k][o['class']] = reason
                continue
            item = {'id':str(UUID(n['id'])), 'size':o['size'], 'fields':fields}
            if extended:
                item['crosscheck'] = reason
                if reason == 'crosschecked_burst_only':
                    held[k][o['class']] = 'sustain_source_conflict'
            if k == 'missiles':
                item['damageByType'] = dmg_map(n['explosion']['damage'])
            groups[k][o['class']] = item
    groups['racks'] = polaris_racks(db,data['ordnance'])
    if any(not v for v in groups.values()):
        raise ValueError('Empty scope from pinned sources')
    return {'meta': {'schema':3, 'build':LIVE, 'sourceBuild':BUILD, 'commit':COMMIT, 'url':SOURCE,
                     'baseBuild':OLD_BUILD, 'baseCommit':OLD_COMMIT, 'baseDbSha256':OLD_DB_SHA,
                     'counts':{k:len(v) for k,v in groups.items()}}, 'groups':groups,
            'stockSlots':stock_slots(db,data['ships'])}, {'held':held, 'reasons':reasons}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source-dir', type=Path)
    parser.add_argument('--audit-file', type=Path)
    a = parser.parse_args()
    def read(name, limit):
        if a.source_dir:
            with (a.source_dir / name).open('rb') as f:
                return f.read(limit+1)
        with urllib.request.urlopen(BASE+name,timeout=30) as f:
            return f.read(limit+1)
    db = (ROOT/'public/db.json').read_bytes()
    mm = (ROOT/'public/missile_meta.json').read_bytes()
    if not verified_baseline(db) or hashlib.sha256(mm).hexdigest()!=OLD_MS_SHA:
        raise ValueError('Fitting baseline file differs from review pin')
    out, audit = projection(json.loads(db),json.loads(mm),load_domains(read,DOMAINS))
    if a.audit_file:
        a.audit_file.write_text(json.dumps(audit,ensure_ascii=False,indent=2)+'\n')
    packed = lambda x: json.dumps(x,ensure_ascii=False,separators=(',',':'),allow_nan=False)
    print('{"meta":'+packed(out['meta'])+',"groups":{')
    chunks = []
    for group,items in out['groups'].items():
        chunks.append(packed(group)+':{\n'+',\n'.join(packed(k)+':'+packed(v) for k,v in items.items())+'\n}')
    print(',\n'.join(chunks))
    print('},"stockSlots":'+packed(out['stockSlots'])+'}')


if __name__=='__main__':
    main()
