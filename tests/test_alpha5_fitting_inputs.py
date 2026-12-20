import json
import os
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from audit_alpha5_live import load_domains
from build_alpha5_fitting_inputs import DOMAINS, projection, dmg_map


class Alpha5FittingInputs(unittest.TestCase):
    def test_damage_type_validation(self):
        self.assertEqual(dmg_map({'physical':23,'energy':1.5}), {'Physical':23,'Energy':1.5})
        self.assertIsNone(dmg_map({'novel':819}))
        self.assertIsNone(dmg_map({'physical':False}))
        self.assertIsNone(dmg_map({'physical':-1}))

    @unittest.skipUnless(os.environ.get('ALPHA5_PUBLIC_JSON'), 'Optional local pinned public dataset')
    def test_rebuild_and_held_inputs(self):
        root = Path(os.environ['ALPHA5_PUBLIC_JSON'])
        def read(name, limit):
            with (root / name).open('rb') as f:
                return f.read(limit+1)
        get = lambda name: json.loads((ROOT/'public'/name).read_text())
        output, audit = projection(get('db.json'),get('missile_meta.json'),load_domains(read,DOMAINS))
        self.assertEqual(output,get('fitting_inputs_alpha5.json'))
        self.assertEqual(audit['held']['weapons']['GATS_BallisticCannon_S3'],'sustain_heat_or_reload_held')
        self.assertNotIn('racks',output['groups'])
        self.assertNotIn('SHLD_BANU_S02_Placeholder_SCItem',output['groups']['shields'])
