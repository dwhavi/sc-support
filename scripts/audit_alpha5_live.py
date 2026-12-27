#!/usr/bin/env python3
"""Audit the pinned Alpha 5 LIVE snapshot without changing public data."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import re
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
COMMIT = '05acfaa2defcbd29b984939bed91d561bf0e68f5'
BASE = f'https://raw.githubusercontent.com/voidput/sc-gamedata-dumps/{COMMIT}/'
MANIFEST_SHA = '236eb76e66a1a217cc140babcd59aa1fc84405f4d90b7b0083d93d10ff3a9d4e'
BUILD = '5.0.205.33738'
LIVE = '5.0.0-LIVE.13468618'
SOURCE = 'https://github.com/voidput/sc-gamedata-dumps/releases/tag/5.0.205.33738'

DOMAINS = {
    'ships': ('ships', 'vehicles'), 'weapons': ('weapons', 'shipWeapons'),
    'shields': ('ship-components', 'shields'), 'powerplants': ('ship-components', 'powerPlants'),
    'coolers': ('ship-components', 'coolers'), 'qds': ('ship-components', 'quantumDrives'),
    'radars': ('ship-components', 'radars'), 'turrets': ('ship-components', 'mounts'),
    'missiles': ('ordnance', 'missiles'), 'racks': ('ordnance', 'racks'),
}
EXTRA = {'ships', 'ship-components', 'ordnance', 'weapons', 'ammo', 'fps-weapons', 'contracts',
         'missions', 'blueprints', 'reputation', 'starmap', 'mining', 'mining-spawns', 'refining', 'shops'}


def digest(body):
    return hashlib.sha256(body).hexdigest()


def check_manifest(body):
    if digest(body) != MANIFEST_SHA:
        raise ValueError('Pinned 5.0 manifest hash mismatch')
    m = json.loads(body)
    if (m['build'], m['channel'], m['branch']) != (BUILD, 'LIVE', 'sc-alpha-5.0.0'):
        raise ValueError('Wrong build or channel')
    out = {}
    for x in m['files']:
        match = re.fullmatch(r'data/game-([a-z0-9-]+)\.json', x['name'])
        if not match or match[1] in out:
            raise ValueError('Invalid or duplicate manifest path')
        out[match[1]] = x
    if not EXTRA <= out.keys():
        raise ValueError('Missing required domains')
    return out


def check_domain(body, entry, build=BUILD):
    if len(body) != entry['bytes'] or digest(body) != entry['sha256']:
        raise ValueError(f'Pinned domain hash/size mismatch: {entry["name"]}')
    data = json.loads(body)
    if data.get('_build') != build or data.get('_schema') != entry['schema']:
        raise ValueError(f'Domain version/schema mismatch: {entry["name"]}')
    return data


def load_domains(read, names=EXTRA):
    files = check_manifest(read('build.json', 16384))
    return {n: check_domain(read(files[n]['name'], files[n]['bytes']), files[n]) for n in sorted(names)}


def class_key(row):
    k = row['recordName'].partition('.')[2].casefold()
    if not k:
        raise ValueError('No fully qualified record name')
    return k


def index(rows):
    result = {}
    for row in rows:
        key = class_key(row)
        if key in result:
            raise ValueError(f'Ambiguous source class: {key}')
        result[key] = row
    return result


def overlap(legacy, records, stock=None):
    found = index(records)
    rows, alt, missing = [], [], []
    for old in legacy:
        key = old['class'].casefold()
        if key in found:
            rows.append((old, found[key]))
            continue
        filename = (stock or {}).get(old['class'], {}).get('file')
        if filename:
            candidate = found.get(Path(filename).stem.casefold())
            if candidate and ' '.join(candidate['name'].casefold().split()) == ' '.join(old['name'].casefold().split()):
                alt.append((old, candidate))
                continue
        missing.append(old['class'])
    return rows, alt, missing


def compare_number(rows, before, after):
    changes, unavailable = [], []
    for old, candidate in rows:
        a, b = before(old), after(candidate)
        if (type(a) not in (int, float) or type(b) not in (int, float)
                or not math.isfinite(a) or not math.isfinite(b)):
            unavailable.append(old['class'])
        elif not math.isclose(a, b, rel_tol=1e-6, abs_tol=0.051):
            changes.append({'class': old['class'], 'name': old['name'], 'old': a, 'live': b})
    return {'compared': len(rows) - len(unavailable), 'changed': len(changes),
            'unavailable': unavailable, 'differences': changes}


def audit(db, stock, data):
    counts, matches = {}, {}
    for key, (domain, rows) in DOMAINS.items():
        source = data[domain][rows]
        exact, aliases, missing = overlap(db[key], source, stock if key == 'ships' else None)
        matches[key] = exact
        counts[key] = {'baseline': len(db[key]), 'source': len(source), 'exact': len(exact),
                       'alias_candidates': {o['class']: n['recordName'] for o, n in aliases},
                       'unmatched': missing}
    def stat(kind, old, new):
        return compare_number(matches[kind], lambda x: x.get(old), lambda x: x.get('stats', {}).get(new))
    compare = {
        'weaponBurstDps': compare_number(matches['weapons'], lambda x: x.get('dps'), lambda x: x.get('dps')),
        'weaponRpm': compare_number(matches['weapons'], lambda x: x.get('rpm'), lambda x: x.get('fireRate')),
        'shieldHp': stat('shields', 'hp', 'MaxShieldHealth'),
        'shieldRegen': stat('shields', 'regen', 'MaxShieldRegen'),
        'coolerOutput': stat('coolers', 'rate', 'coolantOutput'),
        'quantumTravelSpeed': stat('qds', 'driveSpeed', 'driveSpeed'),
    }
    return {'source': SOURCE, 'sourceCommit': COMMIT, 'baseline': db['meta']['gameVersion'],
            'build': BUILD, 'liveBuild': LIVE, 'coverage': counts, 'numeric': compare,
            'warning': 'Direct source comparison only, not app parity or in-game measurement. No data replaced.'}




PORT_KIND = {
    'powerplant': 'powerPlants', 'cooler': 'coolers', 'shieldgenerator': 'shields',
    'radar': 'radars', 'quantumdrive': 'quantumDrives', 'missile_racks': 'missileRacks',
    'lifesupport': 'lifeSupport',
}


def install_signature(ports, loadout):
    """Comparable stock slot names only. No implication of swap compatibility."""
    old = {}
    for r in ports:
        port = r['port']
        kind = PORT_KIND.get(port.get('category'))
        if kind and port.get('name'):
            key = (kind, port['name'].casefold())
            cls = (port.get('component') or {}).get('scKey')
            if key in old:
                old[key] = None  # ambiguous repeated stock mount name
            else:
                old[key] = cls.casefold() if cls else None
    new = {}
    for kind in PORT_KIND.values():
        entries = loadout.get(kind, [])
        if not isinstance(entries, list):
            continue  # e.g. missileRacks is a count, not a mount map
        for item in entries:
            for port in item.get('ports') or []:
                if not port.get('name') or not item.get('item'):
                    continue
                key = (kind, port['name'].casefold())
                new[key] = None if key in new else item['item'].casefold()
    shared = sorted(k for k in old.keys() & new.keys() if old[k] and new[k])
    changed = [{'kind': k[0], 'port': k[1], 'old': old[k], 'live': new[k]}
               for k in shared if old[k] != new[k]]
    return {'baselineSlots': len(old), 'livePopulatedSlots': len(new), 'matched': len(shared),
            'changed': changed, 'baselineUnmatched': len(old) - len(shared),
            'liveUnmatched': len(new) - len(shared)}


def fitting_readiness(db, stock, slots, source):
    exact, aliases, missing = overlap(db['ships'], source['vehicles'], stock)
    slots_by_ship = {}
    for entry in slots['slots']:
        slots_by_ship.setdefault(entry['slug'], []).append(entry)
    rows = []
    for old, live in sorted(exact + aliases, key=lambda p:p[0]['slug']):
        loadout = live.get('loadout') or {}
        x = install_signature(slots_by_ship.get(old['slug'], []), loadout)
        x.update({'slug': old['slug'], 'name': old['name'], 'record': live['recordName'],
                  'weaponStations': sum(len(w.get('stations') or []) for w in loadout.get('weapons', []))})
        rows.append(x)
    return {'source': SOURCE, 'build': LIVE, 'baseline': db['meta']['gameVersion'],
            'ships': len(rows), 'missing': missing, 'rows': rows,
            'warning': 'Stock assignments only. Does not validate empty/hierarchical slots, port size/type or swaps.'}


def nyx_terrain(source):
    matches = [r for r in source['locations'] if r.get('starmapRecord') == 'StarMapObject.Nyx1']
    if len(matches) != 1 or matches[0].get('source') != 'planetFile':
        raise ValueError('Nyx I planet-file source is missing or ambiguous')
    loc = matches[0]
    rows = []
    for entry in loc['entries']:
        if not entry.get('ores'):
            continue  # vegetation and water rows without a mineable deposit
        kind, ground, deposit = (entry[k] for k in ('kind', 'ground', 'deposit'))
        density = entry['density']
        if (kind not in {'ship', 'vehicle', 'hand'} or not all(isinstance(v, str) and v for v in (ground, deposit))
                or type(density) not in (int, float) or not math.isfinite(density) or density < 0):
            raise ValueError('Unknown or invalid Nyx terrain record')
        rows.append({'kind': kind, 'ground': ground, 'deposit': deposit, 'density': density})
    if not rows or len({(r['kind'], r['ground'], r['deposit']) for r in rows}) != len(rows):
        raise ValueError('Empty or duplicate Nyx terrain rows')
    return {'build': LIVE, 'sourceBuild': BUILD, 'sourceCommit': COMMIT, 'source': SOURCE,
            'system': loc['system'], 'body': loc['body'],
            'entries': sorted(rows, key=lambda r: (r['kind'], r['ground'], r['deposit']))}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source-dir', type=Path, help='Pinned export checkout with build.json and data/')
    parser.add_argument('--format', choices=('audit', 'nyx-terrain', 'fitting-readiness'), default='audit')
    args = parser.parse_args()
    def read(name, limit):
        if args.source_dir:
            with (args.source_dir / name).open('rb') as f:
                return f.read(limit + 1)
        with urllib.request.urlopen(BASE + name, timeout=30) as f:
            return f.read(limit + 1)
    if args.format == 'nyx-terrain':
        print(json.dumps(nyx_terrain(load_domains(read, {'mining-spawns'})['mining-spawns']), ensure_ascii=False, indent=2))
        return
    db = json.loads((ROOT / 'public/db.json').read_text())
    stock = json.loads((ROOT / 'tests/source_stock.json').read_text())['ships']
    if args.format == 'fitting-readiness':
        slots = json.loads((ROOT / 'public/ship_slots.json').read_text())
        result = fitting_readiness(db, stock, slots, load_domains(read, {'ships'})['ships'])
    else:
        result = audit(db, stock, load_domains(read))
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
