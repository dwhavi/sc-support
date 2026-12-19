#!/usr/bin/env python3
"""Export five individually evidenced 5.0 vehicles for the codex, never the fitter."""
import argparse
import json
from pathlib import Path
import urllib.request

from audit_alpha5_live import BASE, BUILD, COMMIT, LIVE, SOURCE, index, load_domains

RSI = 'https://robertsspaceindustries.com/spectrum/community/SC/forum/4/thread/'
VEHICLES = {
    'orig_m60': ('Origin M60', 'https://robertsspaceindustries.com/en/comm-link/engineering/21484-Q-A-Origin-M60', 'CIG: M50과 비슷한 기체에 속도와 화력을 높인 인터셉터입니다.'),
    'anvl_auxilia': ('Anvil HM6 Auxilia', RSI + '5-0-live-feedback-anvil-auxilia/9310410', 'CIG: 2인승 지원 차량으로 원격 터렛, 2등급 의료 침대, 제작 장비를 갖췄습니다.'),
    'grin_mfc': ('Greycat MFC', RSI + '5-0-live-feedback-greycat-mfc/9310416', 'CIG: 2인승 이동식 제작 차량으로 원격 터렛과 제작 장비를 갖췄습니다.'),
    'misc_raptor': ('MISC Raptor', RSI + '5-0-live-feedback-misc-raptor/9310685', 'CIG: 쓰레기 수거용 지상 차량입니다.'),
    'misc_raptor_cargo': ('MISC Pelican', RSI + '5-0-live-feedback-misc-pelican/9310679', 'CIG: 평판을 쌓고 Levski에 도구 세트를 배송하는 신규 임무를 완료해 획득할 수 있는 1인승 차량입니다.'),
}


def project(domain):
    live = index(domain['vehicles'])
    records = []
    for key, (name, official, note) in VEHICLES.items():
        src = live[key]
        if src['name'].casefold() != name.casefold():
            raise ValueError(f'Name mismatch for {key}')
        movement = src['movementClass']
        if movement not in {'ArcadeWheeled', 'Spaceship'}:
            raise ValueError(f'Unclassified movement for {key}')
        cargo = src.get('capabilities', {}).get('cargo_scu')
        records.append({'class': key, 'name': name, 'sourceId': src['id'],
                        'career': src['career'], 'role': src['role'], 'size': src['size'],
                        'mfr': src['manufacturerName'], 'ground': movement == 'ArcadeWheeled',
                        'cargo': cargo if type(cargo) is int and cargo >= 0 else None,
                        'official': official, 'note': note})
    return {'meta': {'build': LIVE, 'sourceBuild': BUILD, 'commit': COMMIT, 'url': SOURCE},
            'added': records}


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
    data = load_domains(read, {'ships'})
    print(json.dumps(project(data['ships']), ensure_ascii=False, separators=(',', ':')))


if __name__ == '__main__':
    main()
