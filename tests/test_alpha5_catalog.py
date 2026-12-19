import json
import os
from collections import Counter
from pathlib import Path
import sys
from uuid import UUID
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from audit_alpha5_live import COMMIT, LIVE, load_domains
from build_alpha5_catalog import DOMAINS, armor_stats, exact, excluded, identity, lookup, project, readable


class Alpha5Catalog(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.catalog = json.loads((ROOT / 'public/catalog_alpha5.json').read_text())
        cls.items = {r['class'].casefold(): r for r in cls.catalog['items']}

    def test_identity_join_requires_class_and_id(self):
        a = {'name': 'Test Item Label', 'className': 'valid_01', 'id': str(UUID(int=1))}
        index = lookup([a])
        self.assertIs(exact(index, {'recordName': 'EntityClassDefinition.Valid_01', 'id': a['id']}), a)
        self.assertIsNone(exact(index, dict(a, id=str(UUID(int=2)))))
        self.assertIsNone(exact(index, dict(a, className='not_valid_01')))
        with self.assertRaisesRegex(ValueError, 'Duplicate source identity'):
            lookup([a, dict(a)])
        with self.assertRaisesRegex(ValueError, 'Missing UUID'):
            identity(dict(a, id=str(UUID(int=0))))

    def test_filter_excludes_variants_but_keeps_non_exclusive_object_tags(self):
        row = {'className': 'base_01', 'id': str(UUID(int=1)), 'name': 'Base Object'}
        for variant in ['base_01_ai', 'base_01_npc', 'base_template_01', 'base_01_tint03', 'base_01_collector01', 'base_02_test']:
            self.assertTrue(excluded(dict(row, className=variant)), variant)
        self.assertTrue(excluded(row, {'isTemplate': True}))
        self.assertTrue(excluded(row, {'tags': ['AI/Faction/XenoThreat']}))
        self.assertFalse(excluded(row, {'tags': ['AI/SmartObject/Usables/Bottle', 'Item/Sustenance/Drink']}))
        self.assertFalse(readable('[PH] Noodles', 'food_02'))
        self.assertTrue(readable('Hadanite', 'Hadanite', resource=True))

    def test_number_projection_fails_closed(self):
        row = {'storageMicroScu': 0, 'temperatureMin': -20, 'temperatureMax': 60,
               'resistances': {'physical': {'multiplier': 0.6}, 'stun': {'multiplier': None}}}
        self.assertEqual(armor_stats(row, True), {'storage': 0, 'temperature': [-20, 60], 'damageMultiplier': {'physical': .6}})
        self.assertEqual(armor_stats({'storageMicroScu': True, 'temperatureMin': 60, 'temperatureMax': -20}, True), {})

    def test_shipped_catalog_has_expected_examples_and_no_live_claim_fields(self):
        rows = self.catalog['items']
        meta = self.catalog['meta']
        self.assertEqual(meta['build'], LIVE)
        self.assertEqual(meta['commit'], COMMIT)
        self.assertEqual(meta['counts'], Counter(x['section'] for x in rows))
        self.assertEqual(len({(r['class'].casefold(), r['id']) for r in rows}), len(rows))
        self.assertEqual(self.items['clda_env_armor_heavy_helmet_01_01_01']['name'], 'Novikov Helmet')
        self.assertEqual(self.items['grin_multitool_01']['name'], 'Pyro RYT Multi-Tool')
        self.assertEqual(self.items['grin_multitool_01_mining']['section'], 'mining')
        self.assertEqual(self.items['crlf_consumable_healing_01']['kind'], 'medical')
        self.assertEqual(self.items['hadanite']['stats']['methods'], ['hand'])
        self.assertEqual(self.items['ore_iron']['stats']['methods'], ['ship'])
        for k in ['grin_multitool_01_ai', 'grin_multitool_01_black01', 'vpw_bouncer_gloves_01_02_01',
                  'qrt_specialist_medium_helmet_02_01_01', 'mining_laser_s1_template',
                  'food_tin_noodle_2_a', 'copper']:
            self.assertNotIn(k, self.items)
        for row in rows:
            self.assertTrue(set(row['sources']) <= meta['files'].keys())
            self.assertTrue(set(row) <= {'id', 'class', 'name', 'section', 'kind', 'slot', 'sources', 'stats', 'manufacturer'})
            self.assertTrue(set(row.get('stats', {})) <= {'temperature', 'storage', 'damageMultiplier', 'volume', 'size', 'methods', 'modifiers'})

    @unittest.skipUnless(os.environ.get('ALPHA5_PUBLIC_JSON'), 'Optional local pinned public dataset')
    def test_rebuild_pinned_artifact(self):
        source = Path(os.environ['ALPHA5_PUBLIC_JSON'])
        def load(name, limit):
            with (source / name).open('rb') as f:
                return f.read(limit + 1)
        self.assertEqual(project(load_domains(load, DOMAINS)), self.catalog)
