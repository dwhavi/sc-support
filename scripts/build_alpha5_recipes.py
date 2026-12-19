#!/usr/bin/env python3
"""Project verified 5.0 recipe materials separately from old rewards/equipment."""
import argparse
import json
import math
from pathlib import Path
import urllib.request

from audit_alpha5_live import BASE, BUILD, LIVE, SOURCE, COMMIT, load_domains

ROOT = Path(__file__).resolve().parents[1]


def number(v, field):
    if type(v) not in (int, float) or not math.isfinite(v) or v < 0:
        raise ValueError(f'Invalid recipe field {field}')
    return v


def requirement(x, labels):
    kind = x['kind']
    if kind == 'choice':
        children = [requirement(v, labels) for v in x['options']]
        pick = number(x['count'], 'count')
        if pick > len(children) or int(pick) != pick:
            raise ValueError('Impossible recipe choice count')
        return {'n': x['label'], 'c': children, 'pick': pick}
    if kind == 'resource':
        row = {'n': x['resource'].replace('_', ' '), 'scu': number(x['scu'], 'scu')}
        if 'quantityMultiplier' in x:
            row['mul'] = number(x['quantityMultiplier'], 'quantityMultiplier')
    elif kind == 'item':
        row = {'n': labels.get(x['item'].casefold(), x['item']), 'qty': number(x['quantity'], 'quantity')}
    else:
        raise ValueError(f'Unsupported blueprint requirement type: {kind}')
    if 'minQuality' in x:
        row['q'] = number(x['minQuality'], 'minQuality')
    return row


def recipes(blueprints, current, items):
    by_id = {}
    for r in blueprints:
        if r['id'] in by_id:
            raise ValueError('Duplicate blueprint ID')
        by_id[r['id']] = r
    labels = {r['className'].casefold(): r['name'] for r in items if r.get('name') and r.get('className')}
    out = {}
    held = []
    for old in current:
        bp = by_id.get(old['id'])
        # Match stable blueprint and output class. Do not publish new unreviewed IDs.
        if not bp or not bp.get('produces') or bp['produces'].casefold() != (old.get('k') or '').casefold():
            held.append(old['id'])
            continue
        try:
            tiers = [dict(i=i, r={'c':[requirement(x, labels) for x in t['costs']]},
                          seconds=number(t['craftTimeSeconds'],'craftTimeSeconds'))
                     for i,t in enumerate(bp['tiers']) if t['costs']]
        except (KeyError, TypeError, ValueError):
            held.append(old['id'])
            continue
        if not tiers:
            held.append(old['id'])
            continue
        out[old['id']] = tiers
    if not out or len(out) + len(held) != len(current):
        raise ValueError('Recipe projection lost rows or private IDs were duplicated')
    return {'meta': {'gameVersion': LIVE, 'sourceBuild': BUILD, 'sourceCommit': COMMIT,
                     'sourceUrl': SOURCE, 'count': len(out)}, 'recipes': out, 'held': held}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--source-dir', type=Path)
    a = p.parse_args()
    def read(name, limit):
        if a.source_dir:
            with (a.source_dir / name).open('rb') as f:
                return f.read(limit + 1)
        with urllib.request.urlopen(BASE + name, timeout=30) as f:
            return f.read(limit + 1)
    domains = load_domains(read, {'blueprints', 'item-tags'})
    current = json.loads((ROOT/'public/crafting_blueprints.json').read_text())['items']
    print(json.dumps(recipes(domains['blueprints']['blueprints'], current, domains['item-tags']['items']),
                     ensure_ascii=False, separators=(',', ':')))


if __name__ == '__main__':
    main()
