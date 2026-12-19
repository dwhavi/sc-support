import json
from pathlib import Path
import sys
import unittest

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
from build_alpha5_personal import evidence
from build_alpha5_equipment import lookup


class Alpha5SourceCards(unittest.TestCase):
    def test_uses_projectile_reference_not_inferred_mode(self):
        row={'fireRate':560,'ammoCapacity':55,'modes':[{'alpha':999}],
             'ammo':{'recordName':'AmmoParams.base','damage':{'energy':0.0001,'unknown':55,'physical':16.5}}}
        self.assertEqual(evidence(row), {'rpm':560,'mag':55,'ammo':'base','damage':{'energy':0.0001,'physical':16.5}})
        self.assertEqual(evidence(dict(ammo={'recordName':'unresolved','damage':{'energy':80}})),{})

    def test_read_numeric_source_including_zeros_not_placeholders(self):
        self.assertEqual(lookup({'stats':{'value':0}},('stats','value')),0)
        for bad in [-1,True,float('inf'),'25',None]:
            self.assertIsNone(lookup({'stats':{'value':bad}},('stats','value')))
        self.assertIsNone(lookup({'stats':[]},('stats','value')))

    def test_staged_equipment_contains_no_legacy_dps_ranking_mutations(self):
        with (ROOT/'public'/'equipment_alpha5.json').open() as f: data=json.load(f)
        self.assertEqual(data['meta']['counts'],{k:len(v) for k,v in data['groups'].items()})
        self.assertTrue(all('class' not in x and 'modes' not in x for v in data['groups'].values() for x in v.values()))
