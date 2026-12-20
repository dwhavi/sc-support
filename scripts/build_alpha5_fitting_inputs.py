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
DOMAINS = {'weapons', 'ship-components', 'ordnance'}
INTERNAL = re.compile(r'(?:^|_)(?:ai|npc|template|placeholder|test\d*|debug|dev|training)(?:_|$)', re.I)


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


def weapon(o, n, aux):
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


def projection(db, mm, data):
    if (db['meta']['gameVersion'], db['meta']['sourceCommit'], mm['meta']['gameVersion']) != (OLD_BUILD, OLD_COMMIT, OLD_BUILD):
        raise ValueError('Wrong fitting baseline')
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
            if fields and k == 'weapons':
                for alias in o.get('ac', []):
                    variant = source.get(alias.casefold())
                    if not variant or variant.get('size') != o['size'] or variant.get('isTemplate'):
                        fields, reason = None, 'variant_missing_or_mismatched'
                        break
                    alias_fields, _ = weapon(o, variant, None)
                    if alias_fields != fields:
                        fields, reason = None, 'variant_missing_or_mismatched'
                        break
            reasons[k][reason] += 1
            if not fields:
                if reason != 'unchanged':
                    held[k][o['class']] = reason
                continue
            item = {'id':str(UUID(n['id'])), 'size':o['size'], 'fields':fields}
            if k == 'missiles':
                item['damageByType'] = dmg_map(n['explosion']['damage'])
            groups[k][o['class']] = item
    if any(not v for v in groups.values()):
        raise ValueError('Empty scope from pinned sources')
    return {'meta': {'schema':1, 'build':LIVE, 'sourceBuild':BUILD, 'commit':COMMIT, 'url':SOURCE,
                     'baseBuild':OLD_BUILD, 'baseCommit':OLD_COMMIT, 'baseDbSha256':OLD_DB_SHA,
                     'counts':{k:len(v) for k,v in groups.items()}}, 'groups':groups}, {'held':held, 'reasons':reasons}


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
    if hashlib.sha256(db).hexdigest()!=OLD_DB_SHA or hashlib.sha256(mm).hexdigest()!=OLD_MS_SHA:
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
    print('}}')


if __name__=='__main__':
    main()
