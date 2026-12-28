import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from build_alpha5_contracts import contract_overlay


def live_build(text):
    """'5.0.0-LIVE.13486822' -> (5, 0, 0, 13486822) for ordering, or None."""
    import re
    m = re.match(r'^(\d+)\.(\d+)\.(\d+)-LIVE\.(\d+)$', str(text or ''))
    return tuple(int(x) for x in m.groups()) if m else None


class Alpha5ContractTests(unittest.TestCase):
    def test_exact_uuid_generator_and_release_gate(self):
        with patch('build_alpha5_contracts.legacy_groups', return_value={'g':[
                {'UUID':'a','GeneratorClass':'g'}, {'UUID':'b','GeneratorClass':'g'},
                {'UUID':'c','GeneratorClass':'g'}]}):
            src = [{'id':'a','generator':'g','handlerType':'Career','results':{'calculatedReward':True,
                     'blueprintPools':[{'pool':'A'},{'pool':'B','outcomes':[1]}]}},
                   {'id':'b','generator':'wrong','handlerType':'b'},
                   {'id':'c','generator':'g','notForRelease':True,'handlerType':'c'}]
            bp = {'blueprints':[{'recordName':'Blueprint.k1','name':'Item1'},
                                {'recordName':'Blueprint.k2','name':'Item2'}],
                  'rewardPools':[{'name':'A','blueprints':[{'blueprint':'K1'}]},
                                 {'name':'B','blueprints':[{'blueprint':'K2'}]}]}
            result = contract_overlay([], [{'id':'g','n':3}], src, bp)
            self.assertEqual(result['meta']['fullGroups'],0)
            self.assertEqual(result['groups']['g'], dict(matched=1, baselineVariants=3, handlers=['Career'],
                             fixed=0, dynamic=1, amounts={},poolCount=1,blueprintExamples=['Item1']))
            with self.assertRaisesRegex(ValueError, 'do not recreate|does not recreate'):
                contract_overlay([], [{'id':'g','n':2}], src, bp)

    def test_snapshot_remains_a_subset_with_no_probability(self):
        a=json.loads((ROOT/'public/mission_contracts_alpha5.json').read_text())
        b=json.loads((ROOT/'public/missions.json').read_text())
        # 대조 패널은 고정 4.10.3 미션 DB(legacyCommit)에 붙은 자료다.
        # 기본 DB 가 그 커밋과 같을 때만 표시되고, 더 새 LIVE 빌드로 재생성되면 숨는다.
        active = a['meta']['legacyCommit'] == b['meta']['sourceCommit']
        superseded = live_build(b['meta']['gameVersion']) > live_build(a['meta']['build'])
        self.assertTrue(active or superseded, (a['meta']['legacyCommit'], b['meta']['sourceCommit']))
        self.assertLess(len(a['groups']),len(b['items']))
        self.assertEqual(a['meta']['matchedVariants'],sum(x['matched'] for x in a['groups'].values()))
        self.assertTrue(all('probability' not in x and x['matched']<=x['baselineVariants'] for x in a['groups'].values()))
