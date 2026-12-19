import sys
from pathlib import Path
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from build_alpha5_market import collect_sales, collect_shops, CATS, DOMAINS


class MarketTests(unittest.TestCase):
    def test_sales_need_exact_version_and_aggregate_parity(self):
        f={'commodities.json':[{'id':7,'name':'Sadaryx'}], 'commodities_prices_all.json':[
            {'id_commodity':7,'id_terminal':i,'commodity_name':'Sadaryx','terminal_name':str(i),'price_sell':500,'date_modified':35-i} for i in [1,2,3]]}
        terminal={i:{'is_available_live':1} for i in [1,2,3]}
        for i in [1,2,3]:
            f[f'history-7-{i}.json']=[{'id':999,'game_version':'4.10.3','id_commodity':7,'id_terminal':i,'commodity_name':'Sadaryx','price_sell':500,'date_added':35-i}]
        out,count=collect_sales([{'name':'Sadaryx'}],f.get,terminal,21)
        self.assertEqual((out,count),({},2))
        f['history-7-1.json'][0]['game_version']='5.0.0'
        f['history-7-2.json'][0].update(game_version='5.0.0',price_sell=400)
        out,count=collect_sales([{'name':'Sadaryx'}],f.get,terminal,21)
        self.assertEqual([(x['terminalId'],x['price']) for x in out['Sadaryx']],[(1,500)])

    def test_shops_require_uuid_class_size_and_version(self):
        dom={d:{} for d,g in DOMAINS.values()}
        for key in CATS:
            d,g=DOMAINS[key]; dom[d][g]=[]
        dom['ordnance']['missiles']=[{'recordName':'EntityClassDefinition.missile','id':'game-id','size':2}]
        db={k:[] for k in CATS}; db['missiles']=[{'class':'missile','size':2}]
        f={}
        for cid in CATS.values():
            for label in ('items','items_prices'):
                f[f'{label}_id_category={cid}.json']=[]
        f['items_id_category=34.json']=[{'id':2,'id_category':34,'name':'Sample','uuid':'game-id','size':'2'}]
        a={'id':29,'id_item':2,'item_name':'Sample','terminal_is_player_owned':0,'id_terminal':3,'terminal_name':'Test','game_version':'5.0.0','date_modified':200,'price_buy':30}
        f['items_prices_id_category=34.json']=[a,dict(a,id=22,game_version='4.10.3',price_buy=42)]
        t={3:{'is_available_live':1}}
        self.assertEqual(collect_shops(dom,db,f.get,t)[0]['missile'][0]['price'],30)
        f['items_id_category=34.json'][0]['size']='3'
        self.assertEqual(collect_shops(dom,db,f.get,t),({}, {'size_disagreement':1}))
        f['items_id_category=34.json'][0].update(size='2',uuid='not-the-same')
        self.assertEqual(collect_shops(dom,db,f.get,t),({}, {'no_exact_baseline_class_pinned_uuid':1}))
