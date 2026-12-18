import json
import unittest
from pathlib import Path

from scripts.build_crafting_codex import crafting_codex, requirement
from scripts.crafting_equipment import equipment_basics, equipment_index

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

    def test_equipment_links_exact_output_uuid_and_preserves_size_zero(self):
        items = equipment_index([
            {'type': 'PowerPlant', 'stdItem': {'UUID': 'first', 'Size': 0,
                'Manufacturer': {'Name': 'Test Maker'},
                'ResourceNetwork': {'Generation': {'Power': 11}}}},
            {'type': 'PowerPlant', 'stdItem': {'UUID': 'second', 'Size': 2}},
        ])
        bps = [{'Kind': 'creation', 'UUID': 'recipe1', 'Output': {'UUID': 'first', 'Type': 'PowerPlant', 'Name': 'Same'}},
               {'Kind': 'creation', 'UUID': 'recipe2', 'Output': {'UUID': 'missing', 'Type': 'PowerPlant', 'Name': 'Same'}}]
        a, b = crafting_codex(bps, {}, 'LIVE', 'snapshot', items)['items']
        self.assertEqual(a['eq'], {'size': 0, 'maker': 'Test Maker', 'power': 11})
        self.assertNotIn('eq', b)
        self.assertEqual(a['id'], 'recipe1')

    def test_ammo_follows_weapon_class_and_confirms_multi_in_ammo_data(self):
        items = equipment_index([
            {'type': 'WeaponPersonal', 'stdItem': {'UUID': 'crossbow', 'Weapon': {'Capacity': 5, 'PelletsPerShot': 1,
                'Damage': {'AlphaTotal': 30, 'Alpha': {'Energy': 30}}}}},
            {'type': 'WeaponPersonal', 'stdItem': {'UUID': 'multi', 'DescriptionData': {'Class': 'Ballistic'},
                'Ammunition': {'ImpactDamage': {'Physical': 22}}, 'SecondaryAmmunition': {'ImpactDamage': {'Energy': 19}}}},
        ])
        bps = [{'Kind': 'creation', 'UUID': uid, 'Output': {'UUID': uid, 'Type': 'WeaponPersonal', 'Class': key}}
               for uid, key in [('crossbow', 'utfl_crossbow_ballistic_01'), ('multi', 'none_rifle_multi_01'),
                                ('unknown', 'none_rifle_multi_02')]]
        out = {b['id']: b.get('eq') for b in crafting_codex(bps, {}, 'LIVE', 'snapshot', items)['items']}
        self.assertEqual(out, {'crossbow': {'ammo': 'ballistic', 'capacity': 5, 'damage': 30},
                               'multi': {'ammo': 'both'}, 'unknown': None})

    def test_power_consumption_is_projected_as_pips_but_generation_is_not(self):
        draw = {'Type': 'Cooler', 'UUID': 'draw', 'Size': 2, 'ResourceNetwork': {
            'States': [{'Deltas': [{'Resource': 'Power', 'Type': 'Consumption', 'Rate': 1.2}]}]}}
        generator = {'Type': 'PowerPlant', 'UUID': 'generator', 'Size': 2, 'ResourceNetwork': {
            'States': [{'Deltas': [{'Resource': 'Power', 'Type': 'Generation', 'Rate': 20}]}]}}
        items = equipment_index([
            {'type': 'Cooler', 'stdItem': draw},
            {'type': 'PowerPlant', 'stdItem': generator},
        ])
        blueprints = [
            {'Kind': 'creation', 'UUID': uid, 'Output': {'UUID': uid, 'Type': typ, 'Name': uid}}
            for uid, typ in [('draw', 'Cooler'), ('generator', 'PowerPlant')]
        ]
        out = {b['id']: b.get('eq') for b in
               crafting_codex(blueprints, {}, 'LIVE', 'snapshot', items)['items']}
        self.assertEqual(out['draw']['powerPips'], 1.2)
        self.assertNotIn('powerPips', out['generator'])

    def test_power_consumption_missing_from_snapshot_stays_unreported(self):
        output = {'Type': 'Shield'}
        self.assertNotIn('powerPips', equipment_basics(output, {'Size': 1}))

    def test_mining_mode_comes_from_the_same_item_not_its_name_or_description(self):
        output = {'Type': 'MiningModifier', 'Class': 'mining_modules_passive_foo'}
        item = {'DescriptionData': {'Item Type': 'Mining Module (Passive)'},
                'MiningModule': {'Type': 'Active', 'Charges': 3}}
        self.assertEqual(equipment_basics(output, item)['mode'], 'Active')
        self.assertNotIn('mode', equipment_basics(output, {}))

    def test_published_ship_equipment_has_power_pip_metadata(self):
        data = json.loads((ROOT / 'crafting_blueprints.json').read_text())
        powered = [b for b in data['items'] if b.get('eq', {}).get('powerPips') is not None]
        self.assertTrue(powered)
        self.assertTrue(any(b.get('t') == 'Cooler' for b in powered))
        self.assertTrue(all(isinstance(b['eq']['powerPips'], (int, float)) for b in powered))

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
