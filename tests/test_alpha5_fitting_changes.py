import json
import os
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
from audit_alpha5_live import load_domains
from build_alpha5_fitting_inputs import DOMAINS
from build_alpha5_fitting_changes import change_log, rack_ports


class Alpha5FittingChanges(unittest.TestCase):
    def test_rack_ports_are_not_zero_when_missing(self):
        port = {'name':'launcher', 'minSize':10,'maxSize':10,'types':[{'type':'Missile','subTypes':['Torpedo']}]}
        self.assertEqual(rack_ports({}),{})
        self.assertEqual(rack_ports({'ports':[port,port]}),{})
        self.assertEqual(rack_ports({'ports':[dict(port,types=[])]}),{})
        self.assertEqual(rack_ports({'ports':[port]}),{'capacity':1,'missileSize':10})

    @unittest.skipUnless(os.environ.get('ALPHA5_PUBLIC_JSON'),'Optional pinned public snapshot')
    def test_rendered_comparison_regenerates_without_altering_live_overlay(self):
        root=Path(os.environ['ALPHA5_PUBLIC_JSON'])
        def read(name,limit):
            with (root/name).open('rb') as f:return f.read(limit+1)
        def public(name):return json.loads((ROOT/'public'/name).read_text())
        comparison=change_log(public('db.json'),public('missile_meta.json'),load_domains(read,DOMAINS),public('fitting_inputs_alpha5.json'))
        self.assertEqual(comparison,public('fitting_changes_alpha5.json'))
        self.assertEqual(comparison['meta']['counts'], {'weapon':154,'shield':66,'missile':65,'rack':9})
        self.assertEqual(sum(len(x['changes']) for x in comparison['items']),896)
