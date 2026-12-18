import json
import unittest
from pathlib import Path

from scripts.build_crafting_codex import crafting_codex, requirement

ROOT = Path(__file__).resolve().parents[1] / 'public'


class CraftingCodexTests(unittest.TestCase):
    def test_recipe_keeps_required_selection_quantity_units_and_quality(self):
        root = {'Kind': 'root', 'Children': [{
            'Kind': 'group', 'Name': 'Mix', 'RequiredCount': 2, 'Children': [
                {'Kind': 'resource', 'Name': 'Copper', 'QuantityScu': .36, 'MinQuality': 400},
                {'Kind': 'item', 'Name': 'Hadanite', 'Quantity': 7, 'MinQuality': 1},
                {'Kind': 'new_requirement_type'},
            ]
        }]}
        self.assertEqual(requirement(root), {'c': [{'n': 'Mix', 'pick': 2, 'c': [
            {'n': 'Copper', 'scu': .36, 'q': 400}, {'n': 'Hadanite', 'qty': 7, 'q': 1}, {'unknown': True}
        ]}]})
        self.assertEqual(requirement({'Kind': 'item', 'Name': 'Unspecified'}), {'n': 'Unspecified'})

    def test_same_name_recipes_are_not_joined_by_name(self):
        base = {'Kind': 'creation', 'Output': {'Name': 'Same', 'Class': 'one'}}
        source = [dict(base, UUID='a'), dict(base, UUID='b')]
        codex = crafting_codex(source, {'a': [{'id': 'mission', 'ch': [.25]}]}, 'LIVE', 'snapshot')
        self.assertEqual(codex['items'][0]['m'], [{'id': 'mission', 'ch': [.25]}])
        self.assertNotIn('m', codex['items'][1])
        with self.assertRaises(ValueError):
            crafting_codex(source, {'invalid': []}, 'LIVE', 'snapshot')

    def test_type_and_subtype_are_kept_without_inventing_missing_values(self):
        source = [
            {'Kind': 'creation', 'UUID': 'heavy', 'Output': {'Type': 'Char_Armor_Helmet', 'Subtype': 'Heavy'}},
            {'Kind': 'creation', 'UUID': 'undefined', 'Output': {'Type': 'Shield', 'Subtype': 'UNDEFINED'}},
            {'Kind': 'creation', 'UUID': 'missing'},
        ]
        items = {b['id']: b for b in crafting_codex(source, {'missing': []}, 'LIVE', 'snapshot')['items']}
        self.assertEqual(items['heavy']['s'], 'Heavy')
        self.assertEqual(items['heavy']['t'], 'Char_Armor_Helmet')
        self.assertEqual(items['undefined']['t'], 'Shield')
        self.assertNotIn('s', items['undefined'])
        self.assertIsNone(items['missing']['t'])
        self.assertNotIn('s', items['missing'])

    def test_published_links_resolve_to_single_missions_in_same_snapshot(self):
        codex = json.loads((ROOT / 'crafting_blueprints.json').read_text())
        missions = json.loads((ROOT / 'missions.json').read_text())
        self.assertEqual(codex['meta']['sourceCommit'], missions['meta']['sourceCommit'])
        self.assertEqual(codex['meta']['gameVersion'], missions['meta']['gameVersion'])
        ids = {m['id'] for m in missions['items']}
        self.assertEqual(len(ids), len(missions['items']))
        self.assertTrue(all(len(mi) == 20 for mi in ids))
        blueprints = {b['id']: b for b in codex['items']}
        self.assertEqual(len(blueprints), len(codex['items']))
        self.assertTrue(set(link['id'] for b in blueprints.values() for link in b.get('m', [])) <= ids)
        self.assertTrue(any(b.get('m') and b.get('r') for b in blueprints.values()))
