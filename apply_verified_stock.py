#!/usr/bin/env python3
"""public/ship_slots.json 의 순정 장착품 정정 (검증 완료분만).

ship_slots.json 은 2026-11-20 FleetYards hardpoint 스냅샷(game_files only)이다.
그 뒤 FleetYards 를 다시 받지 않으므로, 5.0 에서 순정 구성이 바뀐 함선은
4.10.3 순정 부품이 그대로 남는다. 아래 정정은 5.0 게임 파일(scunpacked-data)과
고정 FleetYards LIVE hardpoints 를 대조해 확인한 값만 담는다.

  misc-razor-ex  냉각기 2, 파워플랜트, QD, 레이더, 실드
                 근거: tests/alpha5_razor_ex_crosscheck.json,
                       https://api.fleetyards.net/v1/models/mrai-razor-ex/hardpoints/?scDataSource=live

멱등: 다시 실행해도 같은 값을 쓴다. 현재 값이 기대값과 다르면(스냅샷이 새로
받아졌거나 다른 정정이 먼저 적용됨) 조용히 넘어가지 않고 실패한다.
"""
import io
import json
import os
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
SLOTS = os.path.join(ROOT, 'public', 'ship_slots.json')

# slug -> port name -> (기대 scKey, 새 scKey, 표시명)
CORRECTIONS = {
    'misc-razor-ex': {
        'hardpoint_cooler_left': ('cool_acom_s01_iceplunge_scitem', 'cool_tydt_s01_heatsafe_scitem', 'HeatSafe'),
        'hardpoint_cooler_right': ('cool_acom_s01_iceplunge_scitem', 'cool_tydt_s01_heatsafe_scitem', 'HeatSafe'),
        'hardpoint_powerplant': ('powr_acom_s01_starheart_scitem', 'powr_tydt_s01_soniclite_scitem', 'SonicLite'),
        'hardpoint_quantum_drive': ('qdrv_acas_s01_lightfire_scitem', 'qdrv_raco_s01_drift_scitem', 'Drift'),
        'hardpoint_radar': ('radr_nave_s01_snsr6', 'radr_bltr_s01_pelerous', 'Pelerous'),
        'hardpoint_shield_generator_left': ('shld_yorm_s01_targa_scitem', 'shld_asas_s01_shimmer_scitem', 'Shimmer'),
    },
}


def apply(slots, log=print):
    """정정 적용. (changed, applied) 반환."""
    applied, changed = 0, 0
    for row in slots.get('slots') or []:
        per_ship = CORRECTIONS.get(row.get('slug'))
        port = row.get('port') or {}
        if not per_ship or port.get('name') not in per_ship:
            continue
        before, after, name = per_ship[port['name']]
        comp = port.get('component') or {}
        current = comp.get('scKey')
        applied += 1
        if current == after:
            continue
        if current != before:
            raise SystemExit('순정 정정 기준 불일치: %s %s 는 %r 인데 기대값은 %r'
                             % (row.get('slug'), port['name'], current, before))
        port['component'] = {**comp, 'scKey': after, 'name': name}
        changed += 1
    missing = applied != sum(len(v) for v in CORRECTIONS.values())
    if missing:
        raise SystemExit('순정 정정 포트를 찾지 못했습니다 (%d/%d)'
                         % (applied, sum(len(v) for v in CORRECTIONS.values())))
    if changed:
        log('순정 장착품 정정 %d곳 적용' % changed)
    else:
        log('순정 장착품 정정: 이미 적용됨 (%d곳)' % applied)
    return changed, applied


def main():
    slots = json.load(io.open(SLOTS, encoding='utf-8'))
    changed, _ = apply(slots)
    if changed:
        with io.open(SLOTS, 'w', encoding='utf-8') as f:
            json.dump(slots, f, ensure_ascii=False)
    return 0


if __name__ == '__main__':
    sys.exit(main())
