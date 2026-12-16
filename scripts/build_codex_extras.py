#!/usr/bin/env python3
"""Rebuild in-game missile details and personal-weapon crafting modifiers from pinned LIVE files."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / 'public'


def missile_stats(items):
    out = {}
    for item in items:
        m = (item.get('stdItem') or {}).get('Missile')
        if not m or item.get('type') != 'Missile':
            continue
        target = m.get('Targeting') or {}
        radius = m.get('ExplosionRadius') or {}
        stats = {
            'sub': item['subType'], 'track': target.get('TrackingSignalType'),
            'lockT': target.get('LockTime'), 'lockAng': target.get('LockingAngle'),
            'lockR': target.get('LockRangeMax'), 'dmg': {k: v for k, v in m['Damage'].items() if v},
            'cluster': m.get('IsCluster'), 'speed': (m.get('GCS') or {}).get('LinearSpeed'),
            'range': m.get('Distance'), 'prox': m.get('ProjectileProximity'),
            'arm': m.get('ArmTime'), 'safe': m.get('ExplosionSafetyDistance'),
            'life': m.get('MaxLifetime'),
        }
        if 'Minimum' in radius and 'Maximum' in radius:
            stats['blast'] = [radius['Minimum'], radius['Maximum']]
        out[item['className']] = {k: v for k, v in stats.items() if v is not None}
    if not out:
        raise ValueError('미사일 데이터가 비었습니다.')
    return dict(sorted(out.items()))


def crafting(blueprints, old):
    out = {}
    for bp in blueprints:
        item = bp.get('Output') or {}
        if item.get('Type') != 'WeaponPersonal':
            continue
        name = item['Class']
        tiers = bp['Tiers']
        if len(tiers) != 1 or name in out:
            raise ValueError(f'제작 청사진 수동 검토 필요: {name}')
        slots = []
        for slot in tiers[0]['Requirements'].get('Children') or []:
            if slot.get('Kind') != 'group':
                continue
            mods = []
            for m in slot.get('Modifiers') or []:
                bounds = m['ModifierRange']
                points = m.get('ValueSegments') or []
                segments = [[p[k] for k in ('QualityMin', 'QualityMax', 'ModifierAtStart', 'ModifierAtEnd')] for p in points]
                low = segments[0][2] if segments else bounds['AtMinQuality']
                high = segments[-1][3] if segments else bounds['AtMaxQuality']
                mods.append([m['Key'], low, high, segments or 0, m.get('Name') or m['Key']])
            materials = [[x['Name'], x.get('QuantityScu')] for x in slot.get('Children') or [] if x.get('Name')]
            if mods:
                slots.append({'n': slot['Key'].rstrip(':'), 'm': materials, 'x': mods})
        if slots:
            out[name] = {'u': old.get(name, {}).get('u') or
                         'https://raw.githubusercontent.com/StarCitizenWiki/scunpacked-data/master/blueprints.json',
                         's': slots}
    if not out:
        raise ValueError('제작 보정 데이터가 비었습니다.')
    return dict(sorted(out.items()))


def main():
    import sys
    raw = ROOT / 'data' / 'raw'
    pinned_checkout = Path(sys.argv[1])
    meta = json.loads((raw / '.sync_meta.json').read_text())
    if not meta.get('complete') or '-LIVE.' not in meta['version']:
        raise SystemExit('LIVE 스냅샷 검증 실패')
    import subprocess
    actual = subprocess.check_output(['git', '-C', str(pinned_checkout), 'rev-parse', 'HEAD'], text=True).strip()
    if actual != meta['commit']:
        raise SystemExit('제작 청사진 원본 커밋 불일치')
    with (raw / 'items.json').open(encoding='utf-8') as fp:
        missiles = missile_stats(json.load(fp))
    craft_path = PUBLIC / 'crafting.json'
    previous = json.loads(craft_path.read_text(encoding='utf-8'))
    with (pinned_checkout / 'blueprints.json').open(encoding='utf-8') as fp:
        craft = crafting(json.load(fp), previous['items'])
    craft_meta = dict(previous['meta'], source='https://github.com/StarCitizenWiki/scunpacked-data',
                      gameVersion=meta['version'], count=len(craft),
                      supported='Game source ModifierRange/ValueSegments, quality 0-1000')
    missile_meta = {'source': 'scunpacked-data items.json (StarCitizenWiki) stdItem.Missile',
                    'gameVersion': meta['version']}
    for path, data in ((craft_path, {'meta': craft_meta, 'items': craft}),
                       (PUBLIC / 'missile_meta.json', {'meta': missile_meta, 'missiles': missiles})):
        with path.open('w', encoding='utf-8') as fp:
            json.dump(data, fp, ensure_ascii=False, separators=(',', ':'))
    print(f'미사일 {len(missiles)}개, 개인 화기 제작 {len(craft)}개 ({meta["version"]})')


if __name__ == '__main__':
    main()
