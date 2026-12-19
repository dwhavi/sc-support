#!/usr/bin/env python3
"""Build the Alpha 5 static codex search index from pinned, publicly readable JSON only."""
import argparse
from collections import Counter, defaultdict
import json
import math
from pathlib import Path
import re
import urllib.request
from uuid import UUID

from audit_alpha5_live import BASE, BUILD, COMMIT, LIVE, SOURCE, load_domains

DOMAINS = {'armor', 'item-tags', 'consumables', 'mining', 'mining-spawns', 'commodities', 'weapons'}
INTERNAL = re.compile(r'(?:^|_)(?:ai|npc|test\d*|debug|template|temp|dev|sandbox|variant|'
                      r'placeholder|mannequin|displayonly|dummy|prop|xenothreat|9tails\d*|'
                      r'copy\d*|legacytest|prototype)(?:_|$)', re.I)
COSMETIC = re.compile(r'(?:^|_)(?:tint\d*|skin\d*|paint\d*|reskin\d*|collector\d*|'
                      r'concierge\d*|iae\d*|store\d*|reward\d*|concept\d*|firerats\d*|'
                      r'promotional\d*|redeemercontest\d*)(?:_|$)', re.I)
# The base look is the first color of a model, not a claim that it is obtainable.
# Armor class: set/style numbers, then a final look index. Clothing also has simple model-only IDs.
ARMOR_BASE = re.compile(r'_(?:\d{2}_){2}01$')
CLOTHING_BASE = re.compile(r'_(?:\d{2}_){1,2}01$|^[^_]+_[^_]+_\d{2}$')
ATTACH_TYPE = {'Magazine': 'magazine', 'IronSight': 'optic', 'Barrel': 'barrel',
               'BottomAttachment': 'underbarrel', 'Utility': 'attachment'}
MODIFIER_FIELDS = ('resistanceModifier', 'shatterDamageModifier', 'optimalChargeWindowSizeModifier',
                   'optimalChargeWindowRateModifier', 'catastrophicChargeWindowRateModifier')
DAMAGE_TYPES = ('physical', 'energy', 'distortion', 'thermal', 'biochemical', 'stun')
MINING_TOOL = 'Weapon/FPS/Attachment/Multitool/Mining'


def identity(row):
    name = row.get('recordName', row.get('className', ''))
    if '.' not in name and 'recordName' in row:
        raise ValueError('Malformed record name')
    cls = name.split('.', 1)[-1]
    if not re.fullmatch(r'[-A-Za-z0-9_ ]+', cls):
        raise ValueError(f'Malformed class: {cls}')
    uid = str(UUID(row['id']))
    if UUID(uid).int == 0:
        raise ValueError(f'Missing UUID: {cls}')
    return cls, uid


def lookup(rows):
    out = {}
    for row in rows:
        cls, uid = identity(row)
        key = cls.casefold(), uid
        if key in out:
            raise ValueError(f'Duplicate source identity: {cls} {uid}')
        out[key] = row
    return out


def exact(index, row):
    cls, uid = identity(row)
    return index.get((cls.casefold(), uid))


def number(v):
    return v if type(v) in (int, float) and math.isfinite(v) else None


def readable(name, cls, resource=False):
    if not isinstance(name, str):
        return False
    name = name.strip()
    return (bool(name) and not name.startswith('@') and (resource or name.casefold() != cls.casefold())
            and not re.search(r'\[ph\]|\b(?:placeholder|test string name|unnamed|best in show)\b', name, re.I))


def excluded(row, tag=None):
    cls, _ = identity(row)
    tag = tag or {}
    tags = tag.get('tags', row.get('tags', []))
    return (row.get('isTemplate') or tag.get('isTemplate') or row.get('nameStatus') in {'empty', 'placeholder'}
            or INTERNAL.search(cls) or COSMETIC.search(cls)
            or any(t.casefold().startswith(('ai/faction/', 'ai/patrol/', 'ai/spawning/', 'ai/location/', 'char/npc/')) for t in tags)
            or 'Item/Inventory/Unlootable' in tags)


def stats(**kwargs):
    return {k: n for k, v in kwargs.items() if (n := number(v)) is not None}


def armor_stats(row, armor):
    temp_min, temp_max = map(number, (row.get('temperatureMin'), row.get('temperatureMax')))
    vals = stats(storage=row.get('storageMicroScu'))
    if vals.get('storage', 0) < 0:
        del vals['storage']
    if temp_min is not None and temp_max is not None and temp_min <= temp_max:
        vals['temperature'] = [temp_min, temp_max]
    if armor:
        raw = row.get('resistances', {})
        damage = {k: n for k in DAMAGE_TYPES if (n := number(raw.get(k, {}).get('multiplier'))) is not None and n >= 0}
        if damage:
            vals['damageMultiplier'] = damage
    return vals


def project(data):
    tag_rows = data['item-tags']['items']
    tags = lookup(tag_rows)
    # Base classes used only to suppress alternate-looking attachments/tools. Never join by this map.
    gear_class_names = {cls for (cls, _), r in tags.items() if r.get('type') in {'WeaponAttachment', 'WeaponPersonal'}}
    records = {}
    file_names = {'armor': 'game-armor.json', 'tags': 'game-item-tags.json',
                  'consumables': 'game-consumables.json', 'mining': 'game-mining.json',
                  'weapons': 'game-weapons.json', 'commodities': 'game-commodities.json',
                  'spawns': 'game-mining-spawns.json'}

    def add(row, section, kind, sources, *, name=None, tag=None, fields=None, slot=None):
        cls, uid = identity(row)
        label = row.get('name') if name is None else name
        if excluded(row, tag) or not readable(label, cls, resource='commodities' in sources):
            return
        key = cls.casefold(), uid
        if key in records:
            raise ValueError(f'Duplicate catalog identity: {cls} {uid}')
        entry = {'class': cls, 'id': uid, 'name': label.strip(), 'section': section,
                 'kind': kind, 'sources': sources}
        manufacturer = (tag or row).get('manufacturerName') or row.get('manufacturer')
        if isinstance(manufacturer, str) and manufacturer.strip():
            entry['manufacturer'] = manufacturer.strip()
        if slot:
            entry['slot'] = slot
        if fields:
            entry['stats'] = fields
        records[key] = entry

    for group, kind, cls_rule in (('armor', 'armor', ARMOR_BASE), ('clothing', 'clothing', CLOTHING_BASE)):
        wearable = data['armor'][group]
        canonical = {identity(r)[0].casefold(): r for r in wearable if not excluded(r, exact(tags, r))}

        def signature(r):
            return {k: r.get(k) for k in ('slot', 'weight', 'grade', 'mass', 'temperatureMin', 'temperatureMax',
                                         'radiationCapacity', 'radiationDissipationRate', 'gForceResistance',
                                         'storageMicroScu', 'resistances', 'impactForceResistance')}

        for row in wearable:
            cls, _ = identity(row)
            tag = exact(tags, row)
            if not tag or not cls_rule.search(cls.casefold()):
                continue
            cls = cls.casefold()
            family = re.fullmatch(r'(.+?)_([0-9]{2})_([0-9]{2})_01', cls)
            if family:
                stem, model, variant = family.groups()
                base_names = (f'{stem}_{model}_01_01', f'{stem}_01_01_01')
                alternate = False
                for base_name in set(base_names) - {cls}:
                    base = canonical.get(base_name)
                    if not base or base_name >= cls or not readable(base.get('name'), base_name):
                        continue
                    # A shared class stem and real base item are required; a shared name alone is not enough.
                    # Preserve the alternate if any tracked mechanical field differs.
                    if row['name'].casefold().startswith(base['name'].casefold() + ' ') and signature(row) == signature(base):
                        alternate = True
                        break
                if alternate:
                    continue
            add(row, 'armor', kind, ['armor', 'tags'], tag=tag,
                fields=armor_stats(row, group == 'armor'), slot=row.get('slot'))

    for row in data['consumables']['consumables']:
        tag = exact(tags, row)
        kind = {'FPS_Consumable': 'medical', 'Food': 'food', 'Drink': 'drink'}.get(row.get('itemType'))
        if kind and tag and tag.get('type') == row.get('itemType'):
            add(row, 'fps', kind, ['consumables', 'tags'], tag=tag,
                fields=stats(volume=row.get('volumeMicroScu')))

    for row in tag_rows:
        cls, _ = identity(row)
        cls = cls.casefold()
        typ = row.get('type')
        t = set(row.get('tags', []))
        if typ == 'Gadget' and cls.startswith('mining_gadget_') and any(x.startswith('Item/Small/Gadget/Deployable/2Handed/Mining/') for x in t):
            add(row, 'mining', 'gadget', ['tags'])
        elif typ == 'WeaponAttachment':
            if MINING_TOOL in t:
                add(row, 'mining', 'attachment', ['tags'])
                continue
            kind = ATTACH_TYPE.get(row.get('subType'))
            if not kind:
                continue
            # For visual attachments, keep original classes and omit suffix variations of an
            # existing base. Magazines/utility attachments can have distinct functional variants.
            words = cls.split('_')
            if kind in {'optic', 'barrel', 'underbarrel'} and any('_'.join(words[:n]) in gear_class_names for n in range(4, len(words))):
                continue
            add(row, 'fps', kind, ['tags'])
        elif typ == 'WeaponPersonal' and any(x.startswith(('Item/Small/Gadget/Tools', 'Item/Small/Weapon/Pistol/Gadget/',
                                                           'Item/Small/Weapon/Stocked/Gadget')) for x in t):
            # Source convention for handheld tools. No named editions or preconfigured copies.
            if re.search(r'_01$', cls) and not re.search(r'_(?:default|energy|filled)_', cls):
                add(row, 'fps', 'tool', ['tags'])
        elif typ == 'FPS_Deployable':
            add(row, 'fps', 'deployable', ['tags'])

    for row in data['mining']['miningModules']:
        cls, _ = identity(row)
        tag = exact(tags, row)
        if not tag or tag.get('type') != 'MiningModifier':
            continue
        kind = ('active' if cls.startswith('Mining_Modules_Active_') else
                'passive' if cls.startswith('Mining_Modules_Passive_') else 'vehicleModule')
        mods = {}
        for field in MODIFIER_FIELDS + ('laserInstability',):
            raw = row['modifiers'].get(field)
            if (isinstance(raw, dict) and raw.get('showInUI') is True
                    and raw.get('kind') in {'additive', 'multiplicative'} and (value := number(raw.get('value'))) is not None):
                mods[field] = [value, raw['kind']]
        add(row, 'mining', kind, ['mining', 'tags'], name=tag['name'], tag=tag,
            fields={'modifiers': mods} if mods else None)

    for row in data['weapons']['shipWeapons']:
        cls, _ = identity(row)
        if row.get('type') == 'WeaponMining' and re.fullmatch(r'Mining_Laser_[A-Za-z]+_[A-Za-z0-9]+_S[0-2]', cls):
            tag = exact(tags, row)
            fields = stats(size=row.get('size'))  # No weapon DPS as a proxy for mining power.
            add(row, 'mining', 'laser', ['weapons'] + (['tags'] if tag else []), tag=tag, fields=fields)

    refs = defaultdict(set)
    for ore, source in data['mining-spawns']['ores'].items():
        if ore == 'testelementbalance' or not source.get('elements'):
            continue
        for name in source['resources']:
            # These are source resource references, not fuzzy name matches. Use no weights/coordinates.
            refs[name.casefold()].update(b.get('kind') for b in source['belts'] if b.get('kind') in {'hand', 'vehicle', 'ship'})
    for row in data['commodities']['resources']:
        cls, _ = identity(row)
        if cls.casefold() not in refs:
            continue
        name = row.get('displayName')
        methods = sorted(refs[cls.casefold()])
        kind = ('gem' if methods and 'ship' not in methods and row.get('group') == 'Mineral' else
                'material' if not methods and not row.get('raw') else 'ore')
        add(row, 'mining', kind, ['commodities', 'spawns'], name=name,
            fields={'methods': methods} if methods else None)

    items = sorted(records.values(), key=lambda r: (r['name'].casefold(), r['class'].casefold(), r['id']))
    counts = Counter(r['section'] for r in items)
    if set(counts) != {'armor', 'fps', 'mining'}:
        raise ValueError('Empty catalog section')
    return {'meta': {'schema': 1, 'build': LIVE, 'sourceBuild': BUILD, 'commit': COMMIT, 'url': SOURCE,
                     'files': file_names, 'counts': dict(counts)}, 'items': items}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--source-dir', type=Path, help='Optional directory of already-readable pinned JSON files')
    args = p.parse_args()

    def read(name, limit):
        if args.source_dir:
            with (args.source_dir / name).open('rb') as f:
                return f.read(limit + 1)
        with urllib.request.urlopen(BASE + name, timeout=30) as f:
            return f.read(limit + 1)

    result = project(load_domains(read, DOMAINS))
    # One item per line keeps source changes reviewable without making a large indented file.
    dump = lambda value: json.dumps(value, ensure_ascii=False, separators=(',', ':'), allow_nan=False)
    print('{"meta":' + dump(result['meta']) + ',"items":[')
    print(',\n'.join(map(dump, result['items'])))
    print(']}')


if __name__ == '__main__':
    main()
