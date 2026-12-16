import contextlib
import io
import json
import os
import unittest
import urllib.error
from unittest.mock import patch

import sync_data
from scripts.build_codex_extras import crafting, missile_stats
from scripts.build_mining import rebuild
from scripts.mission_translation_status import missing


class UpdateExtensionTests(unittest.TestCase):
    def test_authentication_and_fail_closed_diagnostics(self):
        stderr = io.StringIO()
        endpoint = f'https://api.github.com/repos/{sync_data.REPO}/commits?sha=master&per_page=1'
        error = urllib.error.HTTPError(endpoint, 403, 'forbidden', {'X-RateLimit-Remaining': '0'}, None)
        with (patch.dict(os.environ, {'GITHUB_TOKEN': 'dummy-secret'}),
              patch.object(sync_data, 'fetch', side_effect=error) as fetch,
              contextlib.redirect_stderr(stderr)):
            self.assertEqual(sync_data.remote_sha(), (None, None, None))
        self.assertEqual(fetch.call_args.args[1]['Authorization'], 'Bearer dummy-secret')
        self.assertIn('HTTP 403', stderr.getvalue())
        self.assertNotIn('dummy-secret', stderr.getvalue())

    def test_non_live_subject_is_logged_but_never_treated_as_live(self):
        payload = [{'sha': 'a' * 40, 'commit': {'message': '5.0.0-PTU.12\nextra', 'committer': {'date': '2026-11-20'}}}]
        stderr = io.StringIO()
        with (patch.object(sync_data, 'fetch', return_value=json.dumps(payload).encode()),
              contextlib.redirect_stderr(stderr)):
            self.assertEqual(sync_data.remote_sha()[2], '5.0.0-PTU.12')
        self.assertIn('no LIVE build tag', stderr.getvalue())
        self.assertNotIn('extra', stderr.getvalue())

    def test_missile_stats_ignore_fps_attachment(self):
        missile = {'stdItem': {'Missile': {'Damage': {'Physical': 3, 'Energy': 0}}},
                   'subType': 'Missile', 'type': 'Missile', 'className': 'ship'}
        attachment = dict(missile, type='WeaponAttachment', className='personal')
        self.assertEqual(missile_stats([missile, attachment]), {'ship': {'sub': 'Missile', 'dmg': {'Physical': 3}}})

    def test_crafting_segments_preserve_true_endpoint_and_slot_label(self):
        mod = {'Key': 'damage', 'ModifierRange': {'AtMinQuality': .9, 'AtMaxQuality': 1},
               'ValueSegments': [{'QualityMin': 0, 'QualityMax': 499, 'ModifierAtStart': .9, 'ModifierAtEnd': 1},
                                 {'QualityMin': 500, 'QualityMax': 1000, 'ModifierAtStart': 1, 'ModifierAtEnd': 1.1}]}
        slot = {'Kind': 'group', 'Key': 'STOCK:', 'Modifiers': [mod], 'Children': [{'Name': 'Material', 'QuantityScu': .01}]}
        bp = {'Output': {'Type': 'WeaponPersonal', 'Class': 'one'}, 'Tiers': [{'Requirements': {'Children': [slot]}}]}
        row = crafting([bp], {})['one']['s'][0]
        self.assertEqual(row['n'], 'STOCK')
        self.assertEqual(row['x'][0][2], 1.1)

    def test_pending_translation_counts_distinct_current_keys(self):
        items = [{'t': 'One', 'tv': ['Two', 'One'], 'desc': 'Body', 'desch': 'hash'}, {'t': 'One'}]
        self.assertEqual(missing(items, {'One': 'ko', 'Old': 'unused'}, {}), (1, 1))

    def test_mining_keeps_source_version_and_sale_timestamp(self):
        locations = {'version': 'older', 'materials': ['One'], 'locations': [
            {'name': 'Station', 'system': 'System', 'methods': {'Ship': [{'name': 'One', 'chance': 1}]}}]}
        minerals = {'minerals': {'One': {'value_auec_scu': 3}}}
        signatures = {'ship_ores': {'One': 1200}, 'roc_gems': {}, 'hand_gems': {}}
        sales = {'collected_at': '2026-12-12', 'source': 'source', 'sell': {'One': [{'price': 2}]}}
        output = rebuild(locations, minerals, signatures, sales, {'minerals': [], 'refining_methods': ['curated']})
        self.assertEqual(output['version'], 'older')
        self.assertEqual(output['sell_collected_at'], '2026-12-12')
        self.assertEqual(output['minerals'][0]['best_planet'], '')
        self.assertEqual(output['minerals'][0]['rs'], 1200)
        self.assertEqual(output['refining_methods'], ['curated'])
