import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
ROOT = Path(__file__).resolve().parents[1]
def load(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / (name + '.py'))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m
class SlotTests(unittest.TestCase):
    def test_real_stock_placeholder_is_not_dropped(self):
        m=load('build_db')
        cls='SHLD_BANU_S02_Placeholder_SCItem'
        self.assertTrue(m.is_test(cls))
        m.STOCK_CLASSES.add(cls.lower())
        self.assertFalse(m.is_test(cls))
        self.assertTrue(m.is_test('test_placeholder_dummy'))
    def test_mixed_direct_and_nested_guns_are_both_preserved(self):
        m=load('enrich_turret_slots')
        gun=lambda name: {'HardpointName':name,'ClassName':name,'Type':'WeaponGun.Gun','MaxSize':3,'MinSize':3}
        data={'Loadout':[{'HardpointName':'turret','ClassName':'test_turret','Type':'TurretBase.MannedTurret','Loadout':[
            gun('direct'),{'HardpointName':'gimbal','Type':'Turret.GunTurret','Loadout':[gun('nested')]}]}]}
        with tempfile.TemporaryDirectory() as td, patch.object(m,'RAW_SHIPS',td):
            Path(td,'test.json').write_text(json.dumps(data))
            out=m.extract('test.json')['turret']['childGuns']
        self.assertEqual([x['stock'] for x in out],['direct','nested'])
    def test_suffix_match_is_unique_and_excludes_seats(self):
        m=load('enrich_turret_slots')
        info={'turret_rear': {'gun':'one'}}
        self.assertEqual(m.match_info({'name':'wing-turret_rear','category':'weapon_mounts'},info), {'gun':'one'})
        self.assertIsNone(m.match_info({'name':'hardpoint_seat_access_turret_rear','category':'unknown'},info))
        self.assertIsNone(m.match_info({'name':'wing_turret_rear','category':'weapon_mounts'},
                                      {'turret_rear':1,'rear':2}))
    def test_weapon_control_is_a_weapon_mount(self):
        m=load('slots_from_game_files')
        entry={'Type':'WeaponMount.WeaponControl','ClassName':'WeaponMount_Gun_S1_Test',
               'Loadout':[{'Type':'WeaponGun.Gun'}]}
        self.assertEqual(m.classify(entry),('weapon_mounts','weapon'))
    def test_empty_weapon_port_uses_wiki_compatible_types(self):
        # An empty item port has no Type in the game files, so only the Wiki
        # compatible types say whether the slot takes a mount or a fixed gun.
        m=load('fix_empty_weapon_slots')
        # Gimbal (GunTurret) + gun: the mount card would only add a click, so the
        # slot opens the gun list directly (Mustang Alpha/Beta wing S1 ports).
        self.assertEqual(m.classify({'editable':True,'size':1,'compatible':['Turret','WeaponGun'],
                                     'turret_subtypes':['GunTurret']}),('weapons','weapon',1))
        # A real turret brings its own gun layout: keep the mount card.
        self.assertEqual(m.classify({'editable':True,'size':2,'compatible':['Turret','WeaponGun'],
                                     'turret_subtypes':['BallTurret']}),('weapon_mounts','weapon',2))
        # Caches written before the subtype was recorded keep the old behaviour.
        self.assertEqual(m.classify({'editable':True,'size':1,'compatible':['Turret','WeaponGun']}),
                         ('weapon_mounts','weapon',1))
        self.assertEqual(m.classify({'editable':True,'size':3,'compatible':['Turret'],
                                     'turret_subtypes':['BallTurret']}),('weapon_mounts','weapon',3))
        self.assertEqual(m.classify({'editable':True,'size':2,'compatible':['WeaponGun']}),('weapons','weapon',2))
        self.assertEqual(m.classify({'editable':True,'size':3,'compatible':['MissileLauncher']}),
                         ('missile_racks','weapon',3))
        # Fixed ports offer nothing to choose; EMP and empty compatibility are not guns.
        self.assertIsNone(m.classify({'editable':False,'size':3,'compatible':['WeaponGun']}))
        self.assertIsNone(m.classify({'editable':True,'size':4,'compatible':['EMP']}))
        self.assertIsNone(m.classify({'editable':True,'size':5,'compatible':[]}))

    def test_mustang_wing_hardpoints_stay_visible(self):
        # The snapshot carried the empty S1 wing ports as 'unknown' and app.js
        # slotKind() hides those, so the fitting screen showed only the nose turret.
        # They take a gimbal or a gun, so the slot opens the S1 gun list directly.
        slots=json.loads((ROOT/'public/ship_slots.json').read_text())
        for cls in ('CNOU_Mustang_Alpha','CNOU_Mustang_Beta'):
            got={s['port']['name']:s['port'] for s in slots['slots'] if s['class']==cls}
            for name in ('hardpoint_weapon_wing_left','hardpoint_weapon_wing_right'):
                p=got[name]
                self.assertEqual((p['category'],p['group'],p['maxSize'],p['source']),
                                 ('weapons','weapon',1,'game_files'),cls+' '+name)
            # Fixed rocket pods must stay out of the fitting list.
            for name,p in got.items():
                if name.startswith('hardpoint_rocket'):
                    self.assertNotIn(p['category'],('weapons','weapon_mounts'),cls+' '+name)
            # The S3 nose turret that holds the two S2 guns is untouched.
            self.assertEqual(got['hardpoint_weapon_nose']['category'],'weapon_mounts')

    def test_verified_empty_weapon_ports_are_recorded(self):
        cache=json.loads((ROOT/'data/empty_weapon_ports.json').read_text())
        self.assertTrue(cache)
        for slug,entry in cache.items():
            self.assertIn('-LIVE.',entry['version'],slug)
            self.assertTrue(entry['class'],slug)
            self.assertTrue(any('compatible' in p for p in entry['ports']),slug)
            # turret_subtypes decides gun-first vs mount card; the Mustang wing
            # ports are the case that needs it, so the cache must record it.
            self.assertTrue(all('turret_subtypes' in p for p in entry['ports']),slug)

    def test_pipeline_is_idempotent_on_committed_snapshot(self):
        import subprocess
        raw=ROOT/'data/raw/.sync_meta.json'
        if not raw.exists():self.skipTest('Run sync_data.py for source-dependent idempotence check')
        target=ROOT/'public/ship_slots.json'
        before=json.loads(target.read_text())
        for script in ['reconcile_slots.py','enrich_turret_slots.py','apply_verified_stock.py']:
            subprocess.run(['python3',str(ROOT/script)],check=True,capture_output=True)
        self.assertEqual(before,json.loads(target.read_text()))
if __name__=='__main__':unittest.main()
