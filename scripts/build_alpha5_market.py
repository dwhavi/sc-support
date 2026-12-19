#!/usr/bin/env python3
"""Project patch-versioned UEX snapshot evidence, never fit/recommendation prices."""
import argparse
from collections import Counter
from datetime import datetime, timezone
import json
import math
from pathlib import Path

from audit_alpha5_live import COMMIT, DOMAINS, index, load_domains

ROOT = Path(__file__).resolve().parents[1]
UEX = 'https://api.uexcorp.uk/2.0'
VERSION = '5.0.0'
CATS = {'coolers':19, 'powerplants':21, 'qds':22, 'shields':23,
        'weapons':32, 'racks':33, 'missiles':34, 'turrets':35, 'radars':83}


def positive(v):
    return type(v) in (int, float) and math.isfinite(v) and v > 0


def collect_shops(source, db, feed, terminal):
    out, skip = {}, Counter()
    for kind, cid in CATS.items():
        entity, group = DOMAINS[kind]
        classes = index(source[entity][group])
        by_id = {r['id'].casefold(): (k,r) for k,r in classes.items()}
        old = {r['class'].casefold(): r for r in db[kind]}
        catalog = {r['id']: r for r in feed(f'items_id_category={cid}.json')}
        for r in feed(f'items_prices_id_category={cid}.json'):
            if r.get('game_version') != VERSION or not positive(r.get('price_buy')) or r.get('terminal_is_player_owned') != 0:
                continue
            entry = catalog.get(r['id_item'])
            if not entry or entry['id_category'] != cid or entry['name'] != r['item_name']:
                skip['missing_or_conflicting_catalog_entry'] += 1
                continue
            pair = by_id.get((entry.get('uuid') or '').casefold())
            if not pair or pair[0] not in old:
                skip['no_exact_baseline_class_pinned_uuid'] += 1
                continue
            key, pinned = pair
            if pinned.get('size') != old[key].get('size') or (entry.get('size') not in (None, '') and str(entry['size']) != str(pinned['size'])):
                skip['size_disagreement'] += 1
                continue
            t = terminal.get(r['id_terminal'])
            ts = r.get('date_modified') or 0
            if not t or not t.get('is_available_live') or t.get('is_player_owned') or not r.get('terminal_name') or not ts:
                skip['terminal_or_timestamp_missing'] += 1
                continue
            out.setdefault(key, {})[r['id_terminal']] = {'terminal':r['terminal_name'], 'system':r.get('star_system_name'),
                'price':r['price_buy'], 'at':ts, 'itemId':r['id_item'], 'terminalId':r['id_terminal'], 'category':cid, 'rowId':r['id']}
    return {k:sorted(v.values(), key=lambda r:(-r['at'],r['price'],r['terminal'])) for k,v in sorted(out.items())}, dict(skip)


def collect_sales(minerals, feed, terminal, not_before):
    exact = {r['name'] for r in minerals}
    catalog = {r['id']: r['name'] for r in feed('commodities.json') if r['name'] in exact}
    found, tried = {}, Counter()
    allrows = feed('commodities_prices_all.json')
    for row in sorted(allrows,key=lambda r:(-(r.get('date_modified') or 0),r['id_terminal'],r['id_commodity'])):
        ci,ti = row['id_commodity'],row['id_terminal']
        name = catalog.get(ci)
        if name is None or name != row['commodity_name'] or not positive(row.get('price_sell')) or (row.get('date_modified') or 0) < not_before or tried[name]>=2:
            continue
        tried[name] += 1  # only up to two recently updated candidates; never a market-wide lowest/highest claim
        t = terminal.get(ti)
        if not t or not t.get('is_available_live') or t.get('is_player_owned'):
            continue
        rows = feed(f'history-{ci}-{ti}.json')
        if rows is None:
            raise ValueError(f'Missing required versioned price history {ci}/{ti}')
        eligible = [r for r in rows if r.get('game_version') == VERSION and r.get('id_terminal') == ti and r.get('id_commodity') == ci and r.get('commodity_name') == name and positive(r.get('price_sell')) and (r.get('date_added') or 0) >= not_before]
        if not eligible:
            continue
        r = max(eligible, key=lambda h:h['date_added'])
        # The most recent verified report and the aggregate must agree on price to avoid advertising an old reversion.
        if r['price_sell'] != row['price_sell']:
            continue
        found.setdefault(name, []).append({'terminal':row['terminal_name'], 'system':r.get('star_system_name'), 'price':r['price_sell'],
            'at':r['date_added'], 'commodityId':ci, 'terminalId':ti, 'rowId':r['id']})
    return {k:sorted(v, key=lambda r:(-r['at'],r['terminal'])) for k,v in sorted(found.items())}, sum(tried.values())


def build(snapshot, feeds, taken_at, not_before):
    db = json.loads((ROOT/'public/db.json').read_text())
    minerals = json.loads((ROOT/'public/mining.json').read_text())['minerals']
    def read(name, limit):
        with (snapshot/name).open('rb') as f:
            return f.read(limit+1)
    def feed(name):
        p = feeds/name
        if not p.exists():
            return None
        body = json.loads(p.read_text())
        if body.get('status') != 'ok':
            raise ValueError(f'Invalid UEX result in {name}')
        return body['data']
    versions = feed('game_versions.json')
    if versions.get('live') != VERSION or versions.get('ptu') == VERSION:
        raise ValueError('Ambiguous or wrong UEX channel')
    terminal = {r['id']:r for r in feed('terminals.json')}
    source = load_domains(read,{DOMAINS[k][0] for k in CATS})
    shops, skip = collect_shops(source,db,feed,terminal)
    sales, attempts = collect_sales(minerals,feed,terminal,not_before)
    if not shops or not sales:
        raise ValueError('No verified market evidence')
    return {'meta': {'version':VERSION,'provider':'UEX','url':UEX,'takenAt':taken_at,'itemSourceCommit':COMMIT,
        'shopRows':sum(map(len,shops.values())),'shopItems':len(shops),'shopTerminals':len({r['terminalId'] for rows in shops.values() for r in rows}),
        'skippedShopRows':skip, 'saleRows':sum(map(len,sales.values())),'saleMaterials':len(sales),
        'saleTerminals':len({r['terminalId'] for rows in sales.values() for r in rows}),'saleCandidates':attempts}, 'shops':shops, 'sales':sales}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--source-dir',type=Path,required=True)
    p.add_argument('--feeds-dir',type=Path,required=True,help='Saved UEX endpoint.json files: items[_prices]_id_category=NN.json, history-COMMODITYID-TERMINALID.json, and other endpoint names as-is')
    p.add_argument('--taken-at',required=True,help='ISO-8601 timestamp with timezone')
    p.add_argument('--after',required=True,help='Earliest qualifying post-release history, ISO-8601 with timezone')
    a=p.parse_args()
    taken_at=datetime.fromisoformat(a.taken_at.replace('Z','+00:00'))
    after=datetime.fromisoformat(a.after.replace('Z','+00:00'))
    if taken_at.tzinfo is None or after.tzinfo is None:
        raise ValueError('Timezone required')
    r=build(a.source_dir,a.feeds_dir,taken_at.astimezone(timezone.utc).isoformat(),after.timestamp())
    print(json.dumps(r,ensure_ascii=False,separators=(',',':')))


if __name__ == '__main__':
    main()
