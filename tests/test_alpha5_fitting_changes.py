import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from build_alpha5_fitting_changes import rack_ports


class Alpha5FittingChanges(unittest.TestCase):
    def test_rack_ports_are_not_zero_when_missing(self):
        port = {'name': 'launcher', 'minSize': 10, 'maxSize': 10, 'types': [{'type': 'Missile', 'subTypes': ['Torpedo']}]}
        self.assertEqual(rack_ports({}), {})
        self.assertEqual(rack_ports({'ports': [port, port]}), {})
        self.assertEqual(rack_ports({'ports': [dict(port, types=[])]}), {})
        self.assertEqual(rack_ports({'ports': [port]}), {'capacity': 1, 'missileSize': 10})

    def test_archived_comparison_stays_valid(self):
        """4.10.3 -> 5.0 비교 자료는 고정 기록이다.

        생성기(build_alpha5_fitting_changes.py)는 4.10.3 기본 DB 바이트를 요구하므로
        기본 DB 가 5.0 으로 재생성된 뒤에는 다시 만들 수 없다. 지금 화면에 쓰는
        자료가 그대로 유효한지(스키마·빌드·항목 수)만 확인한다.
        """
        data = json.loads((ROOT / 'public/fitting_changes_alpha5.json').read_text())
        meta = data['meta']
        self.assertEqual(meta['schema'], 1)
        self.assertEqual(meta['baseBuild'], '4.10.3-LIVE.13165946')
        self.assertEqual(meta['counts'], {'weapon': 154, 'shield': 66, 'missile': 65, 'rack': 9})
        self.assertEqual(len(data['items']), sum(meta['counts'].values()))
        self.assertEqual(sum(len(x['changes']) for x in data['items']), 896)
        ids = {(x['category'], x['class'].lower()) for x in data['items']}
        self.assertEqual(len(ids), len(data['items']))
