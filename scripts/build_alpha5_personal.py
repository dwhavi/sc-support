#!/usr/bin/env python3
"""Expose versioned base-projectile data without changing DPS or mode ranking."""
import argparse
import json
import math
from pathlib import Path
import urllib.request

from audit_alpha5_live import BASE, BUILD, COMMIT, LIVE, SOURCE, index, load_domains

ROOT = Path(__file__).resolve().parents[1]
RELEASED = {
    'asad_rifle_energy_01': {
        'k':'rifle', 'a':'e', 'm':'Associated Science and Development', 'sub':'Assault Rifle',
        'url':'https://robertsspaceindustries.com/spectrum/community/SC/forum/4/thread/5-0-live-feedback-asd-model-k2-rifle/9310517',
        'note':'CIG 발표: 자동 560 RPM, 55발. 장거리 단발은 열과 일반 탄약 5발을 소모합니다. 40 m 초과부터 피해가 감소하며 과열 시 냉각 전까지 발사가 막힙니다.',
    },
    'ksar_pistol_energy_01': {
        'k':'pistol', 'a':'e', 'm':'Kastak Arms', 'sub':'Pistol',
        'url':'https://robertsspaceindustries.com/spectrum/community/SC/forum/4/thread/5-0-live-feedback-kastak-arms-hellion-pistol/9310542',
        'note':'CIG 발표: 플라스마가 남는 구역의 효과는 기본 발사체 수치에 포함되지 않습니다.',
    },
}


VERDICT = 'ksar_lmg_energy_01_store01'
VERDICT_OFFICIAL = 'https://robertsspaceindustries.com/spectrum/community/SC/forum/4/thread/5-0-live-feedback-kastak-arms-verdict-lmg/9310535'


def number(v):
    return type(v) in (int, float) and math.isfinite(v) and v >= 0


def evidence(row):
    result = {}
    for key, name in [('rpm','fireRate'),('mag','ammoCapacity')]:
        if number(row.get(name)):
            result[key] = row[name]
    ammo = row.get('ammo') or {}
    damage = ammo.get('damage') or {}
    if ammo.get('recordName', '').startswith('AmmoParams.'):
        result['ammo'] = ammo['recordName'].split('.',1)[1]
        if number(ammo.get('speed')):
            result['speed'] = ammo['speed']
        out = {k:v for k,v in damage.items() if k in {'physical','energy','distortion','thermal','biochemical','stun'} and number(v) and v>0}
        if out:
            result['damage'] = out
    return result


def project(base, weapon_rows, registry_rows):
    weapons, registry = index(weapon_rows), index(registry_rows)
    matched, added = {}, []
    for old in base:
        key = old['cn'].casefold()
        if key in weapons and key in registry and weapons[key].get('id') == registry[key].get('id'):
            if ev := evidence(weapons[key]):
                matched[key] = ev
    for key, details in RELEASED.items():
        w = weapons.get(key)
        if key in matched:
            continue
        if not w or not registry.get(key) or w['id'] != registry[key]['id'] or not w.get('name'):
            raise ValueError('Known 5.0 release does not resolve by exact class and UUID')
        added.append({'n':w['name'],'cn':key, **details, 'live':evidence(w)})
    if not matched:
        raise ValueError('No baseline personal weapons matched')
    return {'meta': {'build':LIVE, 'sourceBuild':BUILD, 'commit':COMMIT, 'url':SOURCE,
                     'matched':len(matched), 'added':len(added)}, 'matched':matched, 'added':added,
            'notes': {VERDICT: {'url':VERDICT_OFFICIAL,
                                'note':'CIG 발표: 75발 경기관총으로 발사 전 예열이 필요합니다. 기존 모드 조합은 5.0에서 확인되지 않아 숨겼습니다.'}}
            if VERDICT in matched else {}}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--source-dir', type=Path)
    a = p.parse_args()
    def read(name, limit):
        if a.source_dir:
            with (a.source_dir / name).open('rb') as f:
                return f.read(limit + 1)
        with urllib.request.urlopen(BASE + name, timeout=30) as f:
            return f.read(limit + 1)
    live = load_domains(read, {'weapons','fps-weapons'})
    base = json.loads((ROOT/'public/personal.json').read_text())['items']
    out = project(base,live['weapons']['fpsWeapons'],live['fps-weapons']['weapons'])
    print(json.dumps(out, ensure_ascii=False, separators=(',', ':')))


if __name__ == '__main__':
    main()
