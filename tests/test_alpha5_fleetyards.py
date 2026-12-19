from collections import defaultdict
from pathlib import Path
import sys, unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from audit_alpha5_fleetyards import FY_BUILD, check_registry, inspect, port_rows, parity, DOMAINS


def port(label, ident, children=(), **attrs):
    return {'name':label,'id':ident,'source':'game_files','minSize':2,'maxSize':3,'editable':True,
            'category':'weapons','hardpoints':list(children),**attrs}


class TestFittingEvidence(unittest.TestCase):
    def test_registry_is_live_exact_and_unambiguous(self):
        check_registry({'items':[{'environment':'live','default':True,'version':FY_BUILD}]})
        with self.assertRaises(ValueError):
            check_registry({'items':[{'environment':'ptu','default':True,'version':FY_BUILD}]})
        with self.assertRaises(ValueError):
            check_registry({'items':[{'environment':'live','default':True,'version':'4.10.3-live.13165946'}]})

    def test_nested_paths_stock_and_saved_ids_no_matrix(self):
        gun = port('gun_right','z',component={'scKey':'stock','type':'WeaponGun'})
        yf = port('turret','y',children=[gun],types=['Turret'])
        matrix = {**port('wrong','w',children=[gun]),'source':'ship_matrix'}
        rows = list(port_rows([yf,matrix]))
        self.assertEqual([k for k,_ in rows],[('turret',),('turret','gun_right')])
        stats,diff = inspect(rows,{'weapons':[{'item':'STOCK','count':1}]},defaultdict(list),
            [{'port':{'id':'z','category':'weapons','name':'turretGun_Right'}},
             {'port':{'id':'y','category':'turret','name':'turret'}},
             {'port':{'id':'z','category':'weapons','name':'wrongName'}},
             {'port':{'id':'other-id','category':'weapons','name':'gun_right'}}])
        self.assertFalse(diff)
        self.assertEqual(stats['priorExactSameId'],2)
        self.assertEqual(stats['priorIdsChangedPath'],1)
        self.assertEqual(stats['editableUntyped'],1)

    def test_mixed_provider_values_not_resolved_silently(self):
        src = defaultdict(dict)
        for d,g in DOMAINS.values():
            src[d][g]=[]
        src['ship-components']['shields']=[{'recordName':'EntityClassDefinition.Bulwark','stats':{'MaxShieldHealth':2527}}]
        vals={'bulwark':[{'typeData':{'maxHealth':2160}},{'typeData':{'maxHealth':2527}}]}
        out=parity(vals,src)['shields']; self.assertEqual(out['counts']['maxHealthCompared'],1)
        self.assertNotIn('maxHealthAgree',out['counts'])
        self.assertEqual(out['differenceSamples'][0]['fleetyards'],[2160,2527])
