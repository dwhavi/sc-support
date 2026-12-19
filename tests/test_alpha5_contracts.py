import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from build_alpha5_contracts import contract_overlay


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
        self.assertEqual(a['meta']['legacyCommit'], b['meta']['sourceCommit'])
        self.assertLess(len(a['groups']),len(b['items']))
        self.assertEqual(a['meta']['matchedVariants'],sum(x['matched'] for x in a['groups'].values()))
        self.assertTrue(all('probability' not in x and x['matched']<=x['baselineVariants'] for x in a['groups'].values()))
