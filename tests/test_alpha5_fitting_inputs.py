import json
import os
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from audit_alpha5_live import load_domains
from build_alpha5_fitting_inputs import DOMAINS, projection, dmg_map, verified_baseline
from verify_alpha5_hotfix_fitting import compare as compare_hotfix


class Alpha5FittingInputs(unittest.TestCase):
    def test_damage_type_validation(self):
        self.assertEqual(dmg_map({'physical':23,'energy':1.5}), {'Physical':23,'Energy':1.5})
        self.assertIsNone(dmg_map({'novel':819}))
        self.assertIsNone(dmg_map({'physical':False}))
        self.assertIsNone(dmg_map({'physical':-1}))

    def test_baseline_allows_display_timestamp_only(self):
        raw = (ROOT / 'public/db.json').read_bytes()
        current = json.loads(raw)['meta']['generated'].encode()
        updated = raw.replace(b'"generated": "' + current + b'"', b'"generated": "2027-01-01T01:02:03Z"', 1)
        self.assertNotEqual(raw, updated)
        self.assertTrue(verified_baseline(raw))
        self.assertTrue(verified_baseline(updated))
        self.assertFalse(verified_baseline(updated.replace(b'Aegis Avenger Stalker', b'Changed fit data', 1)))
        self.assertFalse(verified_baseline(updated.replace(b'2027-01-01T01:02:03Z', b'not-a-timestamp', 1)))

    @unittest.skipUnless(all(os.environ.get(k) for k in ('ALPHA5_PUBLIC_JSON','ALPHA5_HOTFIX_JSON')), 'Optional pinned hotfix datasets')
    def test_hotfix_fitting_scope_is_unchanged(self):
        self.assertEqual(compare_hotfix(Path(os.environ['ALPHA5_PUBLIC_JSON']),Path(os.environ['ALPHA5_HOTFIX_JSON'])), sorted(DOMAINS))

    @unittest.skipUnless(os.environ.get('ALPHA5_PUBLIC_JSON'), 'Optional local pinned public dataset')
    def test_rebuild_and_held_inputs(self):
        root = Path(os.environ['ALPHA5_PUBLIC_JSON'])
        def read(name, limit):
            with (root / name).open('rb') as f:
                return f.read(limit+1)
        get = lambda name: json.loads((ROOT/'public'/name).read_text())
        output, audit = projection(get('db.json'),get('missile_meta.json'),load_domains(read,DOMAINS))
        self.assertEqual(output,get('fitting_inputs_alpha5.json'))
        self.assertEqual(audit['held']['weapons']['GATS_BallisticCannon_S3'],'sustain_source_conflict')
        self.assertNotIn('sustain',output['groups']['weapons']['GATS_BallisticCannon_S3']['fields'])
        self.assertEqual(output['groups']['weapons']['HRST_LaserScatterGun_S3']['fields']['alpha'],2734.24)
        self.assertEqual(output['groups']['weapons']['GLSN_LaserRepeater_S3']['fields']['modes'][0]['name'],'Sequence')
        self.assertEqual(audit['held']['weapons']['RSI_Meteor_LaserRepeater_S5'],'primary_source_conflict')
        self.assertEqual(len(output['stockSlots']['ports']),6)
        self.assertEqual(set(output['groups']['racks']), {f'MRCK_S10_RSI_Polaris_Torpedo_{k}' for k in ('lb','lt','rb','rt')})
        for row in output['groups']['racks'].values():
            self.assertEqual(row['fields'], {'missiles':7})
        self.assertNotIn('SHLD_BANU_S02_Placeholder_SCItem',output['groups']['shields'])
