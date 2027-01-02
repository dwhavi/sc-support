#!/usr/bin/env python3
"""Fill weapon slots that the FleetYards snapshot lost because nothing was fitted.

An empty item port has no `Type` in the scunpacked dump, so FleetYards marks the
hardpoint `unknown` and app.js `slotKind()` returns null — the slot disappears
from the fitting screen even though the ship can mount a weapon there. The Star
Citizen Wiki API still knows what each port accepts (`compatible_types`), so this
step re-reads those ports and gives them the category the app uses.

Example (2027-01-02): CNOU_Mustang_Alpha has empty S1 wing ports
`hardpoint_weapon_wing_left/right` (compatible Turret/GunTurret + WeaponGun/Gun).
The snapshot carried them as `unknown`, so the fitting screen showed only the S3
nose turret. Restored as a gun port (`weapons`), the wing slot opens the S1 gun
list in one step; a port that also takes a real turret (BallTurret 등) keeps the
mount card, because that card brings its own gun layout.

Sources — both must agree on the pinned LIVE build:
  data/raw/                           scunpacked ship files (sync_data.py): port name, MaxSize
  api.star-citizen.wiki vehicles API  compatible types, port size, installed item

Usage:
  python3 fix_empty_weapon_slots.py                 # every ship already verified in the cache
  python3 fix_empty_weapon_slots.py --all           # scan all ships, verify new ones with the API
  python3 fix_empty_weapon_slots.py CNOU_Mustang_Alpha CNOU_Mustang_Beta
  python3 fix_empty_weapon_slots.py --all --dry-run # show verdicts, change nothing
  python3 fix_empty_weapon_slots.py --refresh ...   # re-query the API instead of the cache

Verdicts are cached in data/empty_weapon_ports.json (committed), so the patch
step in the data-update workflow runs offline and is idempotent. A ship whose
cached answer is for another LIVE build is re-verified; if the API cannot be
reached the ship is reported as unverified and left untouched.
"""
import json, re, sys, time, urllib.request, uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RAW = ROOT / 'data' / 'raw'
CACHE = ROOT / 'data' / 'empty_weapon_ports.json'
SLOTS = ROOT / 'public' / 'ship_slots.json'
API = 'https://api.star-citizen.wiki/api/v2/vehicles/{}'
UA = {'User-Agent': 'sc-support-empty-weapon-slots'}

# Cheap prefilter only — the Wiki API makes the actual call. Storage, furniture
# and ship-system ports never hold a weapon.
NOT_A_WEAPON_PORT = re.compile(
    r'regen_pool|rack|locker|cabinet|storage|seat|controller|pool|_emp|console|access|cap$|shroud|holder|paint|flair',
    re.I)
CANDIDATE = re.compile(r'^hardpoint_(weapon|gun|turret|missile|rocket)', re.I)

# Missile racks carry their own capacity semantics, so this step fills gun
# hardpoints only; missile ports are reported, not written.
GUN_CATEGORIES = ('weapon_mounts', 'weapons')
# A gimbal mount carries one same-size gun: app.js draws its mount card with a
# sub-weapon list that is the same gun list one click deeper, so a port whose
# only turret option is a gimbal is better served by the gun list itself.
GIMBAL_TURRETS = {'GunTurret'}
NOT_A_WEAPON_TYPES = {'EMP', 'Module', 'QuantumInterdictionGenerator', 'SeatAccess',
                      'WeaponRegenPool', 'WeaponController', 'MissileController'}


def fetch_json(url, timeout=60):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read())


def pinned_meta():
    meta = json.loads((RAW / '.sync_meta.json').read_text())
    if not meta.get('complete') or '-LIVE.' not in meta.get('version', ''):
        raise SystemExit('Requires a verified LIVE snapshot (sync_data.py)')
    return meta


def empty_candidates(loadout, parents=()):
    """Ports with no item and no type — the ones FleetYards cannot classify."""
    out = []
    for e in loadout or []:
        name = e.get('HardpointName') or ''
        kind = e.get('Type') or ''
        if not kind and CANDIDATE.match(name) and not NOT_A_WEAPON_PORT.search(name) \
                and (e.get('MaxSize') or 0) >= 1:
            out.append({'name': name, 'maxSize': e.get('MaxSize')})
        out.extend(empty_candidates(e.get('Loadout'), parents + (name,)))
    return out


def gun_first(port):
    """True when the port's weapon choice should open the gun list in one step.

    A port that only takes guns always does. A port that also takes a turret does
    too when the only turret it takes is a gimbal (Turret/GunTurret): the app's
    mount card for it holds one same-size gun, so the card adds a click and, on
    ports with no compat data, every unrelated S1 mount in the list. A real
    turret (BallTurret, MannedTurret 등) carries its own gun layout, so those
    ports keep the mount card. Caches written before the turret subtype was
    recorded cannot tell the two apart and keep the old mount-first behaviour.
    """
    types = set(port.get('compatible') or [])
    if 'Turret' not in types:
        return True                                    # WeaponGun only
    subs = port.get('turret_subtypes')
    return bool(subs) and set(subs) <= GIMBAL_TURRETS


def classify(port):
    """Wiki port -> (category, group, size) or None when it is not a weapon port."""
    if port.get('editable') is False:
        return None                                    # fixed port: nothing for the player to choose
    types = set(port.get('compatible') or [])
    if not types or types & NOT_A_WEAPON_TYPES:
        return None
    size = port.get('size') or 0
    if size < 1:
        return None
    if types <= {'MissileLauncher', 'BombLauncher'}:
        return ('missile_racks', 'weapon', size)       # filtered out by GUN_CATEGORIES
    if 'WeaponGun' in types and gun_first(port):
        return ('weapons', 'weapon', size)             # 주포 직결: 무기 목록 바로
    if 'Turret' in types:                              # Turret, or Turret + WeaponGun
        return ('weapon_mounts', 'weapon', size)
    return None


def read_cache():
    return json.loads(CACHE.read_text()) if CACHE.exists() else {}


def write_cache(cache):
    CACHE.parent.mkdir(parents=True, exist_ok=True)
    CACHE.write_text(json.dumps(cache, ensure_ascii=False, indent=1, sort_keys=True))


def wiki_ports(cls, slug, version, cache, refresh=False):
    """Wiki port list for one ship, cached per LIVE build."""
    hit = cache.get(slug)
    if hit and not refresh and hit.get('version') == version:
        return hit['ports']
    data = fetch_json(API.format(slug)).get('data') or {}
    if data.get('version') != version:
        raise SystemExit(f'{cls}: Wiki API reports {data.get("version")!r}, snapshot is {version!r}')
    # Only ports with nothing installed can need a category; installed ports keep
    # the category the snapshot already has.
    ports = [{'name': p.get('name'), 'editable': p.get('editable'), 'size': (p.get('sizes') or {}).get('max'),
              'compatible': [t.get('type') for t in p.get('compatible_types') or [] if t.get('type')],
              # Turret sub_types tell a gimbal (GunTurret) from a real turret.
              'turret_subtypes': sorted({st for t in p.get('compatible_types') or []
                                         if t.get('type') == 'Turret' for st in t.get('sub_types') or []})}
             for p in data.get('ports') or [] if not p.get('class_name')]
    cache[slug] = {'class': cls, 'version': version, 'ports': ports,
                   'fetched': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())}
    write_cache(cache)
    return ports


def main():
    args = sys.argv[1:]
    dry = '--dry-run' in args
    refresh = '--refresh' in args
    every = '--all' in args
    classes = [a for a in args if not a.startswith('--')]

    meta = pinned_meta()
    db = {s['class']: s for s in json.loads((ROOT / 'public' / 'db.json').read_text())['ships']}
    slots = json.loads(SLOTS.read_text())
    index = {(s['class'], s['port']['name']): s for s in slots['slots']}
    cache = read_cache()

    if every:
        targets = sorted(db)
    elif classes:
        targets = classes
    else:                                   # the ships this step already verified
        targets = sorted({v['class'] for v in cache.values() if v.get('class')})
    if not targets:
        raise SystemExit(__doc__)

    added, fixed, skipped, unverified = [], [], [], []
    for cls in targets:
        if cls not in db:
            skipped.append((cls, 'not in db.json'))
            continue
        f = meta['class_to_file'].get(cls)
        if not f:
            skipped.append((cls, 'no game file'))
            continue
        loadout = json.loads((RAW / 'ships' / f).read_text()).get('Loadout')
        cands = empty_candidates(loadout)
        if not cands:
            continue
        try:
            wiki = {p['name']: p for p in wiki_ports(cls, db[cls]['slug'], meta['version'], cache, refresh)}
        except (OSError, ValueError, SystemExit) as exc:
            unverified.append((cls, str(exc)))
            continue
        for cand in cands:
            port = wiki.get(cand['name'])
            verdict = classify(port) if port else None
            if not verdict:
                skipped.append((cls, cand['name'], 'not a weapon port'))
                continue
            category, group, size = verdict
            if category not in GUN_CATEGORIES:
                skipped.append((cls, cand['name'], 'missile port (separate step)'))
                continue
            row = index.get((cls, cand['name']))
            if row:
                if row['port'].get('category') not in (None, 'unknown'):
                    skipped.append((cls, cand['name'], 'already ' + row['port']['category']))
                    continue
                row['port'].update({'category': category, 'group': group, 'maxSize': size})
                fixed.append((cls, cand['name'], category, size))
            else:
                new = {'slug': db[cls]['slug'], 'class': cls, 'name': db[cls]['name'], 'port': {
                    'id': str(uuid.uuid5(uuid.NAMESPACE_URL,
                                         'sc-fitting-sim/%s/%s' % (db[cls]['slug'], cand['name']))),
                    'name': cand['name'], 'category': category, 'group': group,
                    'source': 'game_files', 'maxSize': size}}
                slots['slots'].append(new)
                index[(cls, cand['name'])] = new
                added.append((cls, cand['name'], category, size))

    report = {'added': added, 'fixed': fixed, 'skipped': skipped, 'unverified': unverified}
    if dry:
        print(json.dumps(report, ensure_ascii=False, indent=1))
        return
    if added or fixed:
        slots['slots'].sort(key=lambda s: (s['name'] or '', s['port'].get('name') or ''))
        slots['ships'] = len({s['slug'] for s in slots['slots']})
        note = 'Empty weapon hardpoints restored from game files + Wiki compatible types: ' + \
               ', '.join(sorted({a[0] for a in added + fixed}))
        if note not in slots.get('note', ''):
            slots['note'] = (slots.get('note') or '') + ' | ' + note
        slots['generated'] = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
        # Single line, like fetch_all_ship_slots.py — keeps the committed diff to the changed ports.
        SLOTS.write_text(json.dumps(slots, ensure_ascii=False))
    if unverified:
        print('WARNING: could not verify ' + ', '.join(f'{c} ({e})' for c, e in unverified), file=sys.stderr)
    print(json.dumps(report, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main()
