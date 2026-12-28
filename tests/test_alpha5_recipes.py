import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from build_alpha5_recipes import recipes, requirement


class Alpha5RecipeTests(unittest.TestCase):
    def test_projection_requires_same_uuid_and_output_class(self):
        old = [{'id':'a', 'k':'gun'}, {'id':'b', 'k':'armor'}, {'id':'c', 'k':'cooler'}]
        costs = [{'kind':'choice','count':1,'label':'Shell','options':[
            {'kind':'resource','resource':'Iron','scu':0.15,'minQuality':200},
            {'kind':'item','item':'TUBE','quantity':3}]}]
        tiers = [{'craftTimeSeconds':17, 'costs':costs}]
        src = [{'id':'a','produces':'GUN','tiers':tiers}, {'id':'b','produces':'different','tiers':tiers},
               {'id':'not-yet-reviewed','produces':'gun','tiers':tiers}]
        out = recipes(src,old,[{'className':'tube','name':'Tube'}])
        self.assertEqual(out['held'], ['b','c'])
        self.assertEqual(set(out['recipes']), {'a'})
        r = out['recipes']['a'][0]
        self.assertEqual(r['seconds'], 17)
        self.assertEqual(r['r']['c'][0], {'n':'Shell', 'pick':1, 'c':[
            {'n':'Iron','scu':0.15,'q':200},{'n':'Tube','qty':3}]})
        self.assertNotIn('m', r)

    def test_unknown_and_invalid_requirements_do_not_publish(self):
        for node in [{'kind':'invented'}, {'kind':'item','item':'foo','quantity':-1},
                     {'kind':'choice','label':'x','count':5,'options':[]}]:
            with self.assertRaises(ValueError):
                requirement(node, {})
        self.assertEqual(requirement({'kind':'resource','resource':'pressurized_ice','scu':0.2,'quantityMultiplier':2}, {}),
                         {'n':'pressurized ice','scu':0.2,'mul':2})

    def test_checked_in_snapshot_has_no_bonus_or_rewards(self):
        p = Path(__file__).resolve().parents[1] / 'public'
        live = json.loads((p/'crafting_recipes_alpha5.json').read_text())
        base = json.loads((p/'crafting_blueprints.json').read_text())
        self.assertEqual(live['meta']['count'], len(live['recipes']))
        self.assertFalse(set(live['held'])&set(live['recipes']))
        self.assertTrue(all(set(t)=={'i','r','seconds'} for ts in live['recipes'].values() for t in ts))
        # 자료는 5.0 원본으로 만든 고정본이다. 기본 청사진 DB 가 그 빌드와 같거나
        # 더 새 LIVE 이면 이 자료는 쓰지 않고 기본 DB 만 보여준다 (crafting_codex.js).
        # 그때는 새 청사진이 기본 DB 에만 있을 수 있으므로 부분집합만 확인한다.
        base_ids = {r['id'] for r in base['items']}
        self.assertTrue(set(live['held'])|set(live['recipes']) <= base_ids,
                        sorted((set(live['held'])|set(live['recipes'])) - base_ids)[:5])
        import re
        def build(text):
            m = re.match(r'^(\d+)\.(\d+)\.(\d+)-LIVE\.(\d+)$', str(text or ''))
            return tuple(int(x) for x in m.groups()) if m else None
        superseded = build(base['meta']['gameVersion']) >= build(live['meta']['gameVersion'])
        self.assertTrue(superseded or set(live['held'])|set(live['recipes']) == base_ids)
