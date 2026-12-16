#!/usr/bin/env python3
"""Import the structured mining snapshots from Sc_PadSupport without running the desktop app."""
import argparse
import json
from pathlib import Path

PUBLIC = Path(__file__).resolve().parents[1] / 'public'
METHODS = ['Ship', 'ROC', 'Hand']


def rebuild(locations, mineral_data, signatures, sales, old):
    if not locations['version'] or not locations['locations'] or not mineral_data['minerals']:
        raise ValueError('채광 원본이 비었습니다.')
    if not sales.get('source') or not sales.get('collected_at') or not sales.get('sell'):
        raise ValueError('판매 스냅샷 출처, 수집일 또는 가격이 비었습니다.')
    minerals = mineral_data['minerals']
    # Preserve the site’s curated parent-planet labels, and don't guess new ones.
    parents = {(row['system'], row['location']): row['planet']
               for item in old['minerals'] for row in item['locations'] if row.get('planet')}
    signature_by_name = {}
    for kind in ('ship_ores', 'roc_gems', 'hand_gems'):
        for name, value in signatures[kind].items():
            if type(value) is int:
                signature_by_name.setdefault(name, value)
    by_name = {}
    for location in locations['locations']:
        name, system = location['name'], location['system']
        for method, items in location['methods'].items():
            if method not in METHODS:
                raise ValueError(f'새 채광 방법은 검토가 필요합니다: {method}')
            for item in items:
                by_name.setdefault(item['name'], []).append({'location': name, 'system': system,
                    'planet': parents.get((system, name), ''), 'method': method, 'chance': float(item['chance'])})
    if not by_name:
        raise ValueError('채광 위치별 분포가 비었습니다.')
    rows = []
    for name in set(minerals) | set(by_name) | set(locations['materials']):
        item = minerals.get(name, {})
        spots = sorted(by_name.get(name, []), key=lambda spot: -spot['chance'])
        best = spots[0] if spots else {}
        rows.append({'name': name, 'rarity': item.get('rarity', ''), 'rs': signature_by_name.get(name),
                     'resistance': item.get('resistance'), 'instability': item.get('instability'),
                     'price': item.get('value_auec_scu'), 'price_source': item.get('value_source', ''),
                     'sell_spots': sales['sell'].get(name) or [], 'best_location': best.get('location', ''),
                     'best_system': best.get('system', ''), 'best_planet': best.get('planet', ''),
                     'best_method': best.get('method', ''), 'best_chance': best.get('chance', 0), 'locations': spots})
    return {'version': locations['version'], 'minerals': sorted(rows, key=lambda row: (-(row['price'] or 0), row['name'])),
            'systems': sorted({r['system'] for r in locations['locations'] if r['system']}), 'methods': METHODS,
            'sell_collected_at': sales['collected_at'], 'sell_source': sales['source'],
            'refining_methods': old['refining_methods']}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    args = parser.parse_args()
    def read(path):
        return json.loads(path.read_text(encoding='utf-8'))
    target = PUBLIC / 'mining.json'
    old = read(target)
    data = rebuild(*(read(args.source / name) for name in ('mining_locations.json', 'minerals.json', 'signatures.json', 'sell_prices.json')), old)
    if data != old:
        temporary = target.with_suffix('.tmp')
        temporary.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
        temporary.replace(target)
    print(f'채광: 광물 {len(data["minerals"])}종, 위치 원본 {data["version"]}, 판매처 스냅샷 {data["sell_collected_at"]}')


if __name__ == '__main__':
    main()
