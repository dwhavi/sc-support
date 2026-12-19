import json
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts import audit_alpha5_live as a


class Alpha5LiveAuditTests(unittest.TestCase):
    def manifest(self):
        files = [dict(name=f'data/game-{n}.json', schema=f'game-{n}@1', bytes=10)
                 for n in sorted(a.EXTRA)]
        return dict(build=a.BUILD, channel='LIVE', branch='sc-alpha-5.0.0', files=files)

    def check_manifest(self, x):
        body = json.dumps(x).encode()
        with patch.object(a, 'MANIFEST_SHA', a.digest(body)):
            return a.check_manifest(body)

    def test_wrong_manifest_hash_channel_paths_and_duplicates_fail(self):
        with self.assertRaisesRegex(ValueError, 'hash'):
            a.check_manifest(b'{}')
        m = self.manifest()
        self.assertEqual(a.EXTRA, self.check_manifest(m).keys())
        with self.assertRaisesRegex(ValueError, 'channel'):
            self.check_manifest(dict(m, channel='PTU'))
        with self.assertRaisesRegex(ValueError, 'duplicate'):
            self.check_manifest(dict(m, files=m['files'] + m['files'][:1]))
        with self.assertRaisesRegex(ValueError, 'path'):
            self.check_manifest(dict(m, files=[dict(name='../notes.json')]))
        with self.assertRaisesRegex(ValueError, 'Missing'):
            self.check_manifest(dict(m, files=m['files'][1:]))

    def test_wrong_hash_size_schema_and_build_fail(self):
        body = json.dumps(dict(_build=a.BUILD, _schema='game-ammo@1', ammo=[])).encode()
        entry = dict(name='data/game-ammo.json', schema='game-ammo@1', bytes=len(body), sha256=a.digest(body))
        self.assertEqual(a.check_domain(body, entry)['ammo'], [])
        with self.assertRaisesRegex(ValueError, 'hash'):
            a.check_domain(body + b' ', entry)
        with self.assertRaisesRegex(ValueError, 'schema'):
            a.check_domain(body, dict(entry, schema='game-ammo@2'))
        bad = body.replace(a.BUILD.encode(), b'5.0.205.00000')
        with self.assertRaisesRegex(ValueError, 'schema'):
            a.check_domain(bad, dict(entry, sha256=a.digest(bad)))

    def test_alias_requires_same_normalized_display_and_locked_fixture_path(self):
        baseline = [dict(name='A B', **{'class': 'Alias'}), dict(name='Known', **{'class': 'known'}),
                    dict(name='Missing', **{'class': 'T'})]
        new = [dict(recordName='EntityClassDefinition.actual', name='A  B'),
               dict(recordName='EntityClassDefinition.Known', name='Known'),
               dict(recordName='EntityClassDefinition.ai_npc', name='Other')]
        exact, aliases, missing = a.overlap(baseline, new, {'Alias':{'file':'actual.json'},'T':{'file':'ai_npc.json'}})
        self.assertEqual([row[0]['class'] for row in exact], ['known'])
        self.assertEqual([row[1]['recordName'] for row in aliases], ['EntityClassDefinition.actual'])
        self.assertEqual(missing, ['T'])
        with self.assertRaisesRegex(ValueError, 'Ambiguous'):
            a.index(new + new[:1])

    def test_stock_ports_comparison_does_not_claim_compatibility(self):
        def slot(kind, name, item=None):
            return {'port': {'category':kind, 'name':name, 'component': {'scKey':item}}}
        before = [slot('cooler','left','OLD'),slot('cooler','right','SAME'),slot('radar','r'),
                  slot('missile_racks','rack','MRCK')]
        after = {'coolers':[{'item':'new','ports':[{'name':'left'}]},
                             {'item':'same','ports':[{'name':'right'}]}],
                 'radars':[{'item':'new_radar','ports':[{'name':'r'}]}], 'missileRacks':1}
        got = a.install_signature(before, after)
        self.assertEqual(got['baselineSlots'], 4)
        self.assertEqual(got['matched'], 2)
        self.assertEqual(got['baselineUnmatched'], 2)
        self.assertEqual(got['liveUnmatched'], 1)
        self.assertEqual(got['changed'], [{'kind':'coolers','port':'left','old':'old','live':'new'}])

    def test_nyx_projection_separate_from_probability(self):
        good = dict(kind='ship', ground='granite', deposit='Gold', density=0.0351, ores=[{}], probability=0.9)
        data = {'locations':[dict(starmapRecord='StarMapObject.Nyx1', source='planetFile',
                                  system='Nyx', body='Nyx I', entries=[good, {'ores':[]}])]}
        rows = a.nyx_terrain(data)['entries']
        self.assertEqual(rows, [dict(kind='ship', ground='granite', deposit='Gold', density=0.0351)])
        with self.assertRaisesRegex(ValueError, 'duplicate'):
            a.nyx_terrain({'locations':[dict(data['locations'][0], entries=[good,good])]})
        with self.assertRaisesRegex(ValueError, 'invalid'):
            a.nyx_terrain({'locations':[dict(data['locations'][0], entries=[dict(good, density=float('nan'))])]})
        public = json.loads((Path(__file__).resolve().parents[1] / 'public' / 'mining_nyx5.json').read_text())
        self.assertEqual(public['sourceCommit'], a.COMMIT)
        self.assertEqual(public['build'], a.LIVE)
        self.assertEqual({r['kind'] for r in public['entries']}, {'hand','ship','vehicle'})
        self.assertTrue(all(set(r)=={'kind','ground','deposit','density'} for r in public['entries']))
