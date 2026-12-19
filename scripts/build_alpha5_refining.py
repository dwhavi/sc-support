#!/usr/bin/env python3
"""Project ordinal refining evidence without deriving current fees, time or yield."""
import argparse
import json
from pathlib import Path
import urllib.request

from audit_alpha5_live import BASE, BUILD, COMMIT, LIVE, SOURCE, load_domains

ROOT = Path(__file__).resolve().parents[1]


def project(domain, legacy):
    korean = {r['name']: r['name_ko'] for r in legacy}
    levels = {'Low', 'Moderate', 'High'}
    processes = []
    for r in domain['processes']:
        t = r['ratings']
        if (t['yield'] not in levels or t['cost'] not in levels or
                type(t['speedRank']) is not int or not 1 <= t['speedRank'] <= 9):
            raise ValueError('Unknown ordinal refining classes')
        name = r['displayName']
        processes.append({'name': name, 'ko': korean.get(name) or name, 'id': r['id'],
                          'yield': t['yield'], 'cost': t['cost'], 'speedRank': t['speedRank']})
    if (len(processes) != 9 or len({p['id'] for p in processes}) != 9 or
            {p['name'] for p in processes} != set(korean) or len({p['speedRank'] for p in processes}) != 9):
        raise ValueError('Refining methods do not reconcile with site names and ordinals')
    pairs = []
    for r in domain['refinables']:
        raw, refined = r['rawDisplayName'], r['refinedDisplayName']
        if not raw or not refined:
            raise ValueError('Refinable names missing')
        pairs.append({'id': r['raw'], 'raw': raw, 'refined': refined})
    if len({p['id'] for p in pairs}) != len(pairs) or len(pairs) != 30:
        raise ValueError('Refinable mapping incomplete')
    return {'meta': {'build': LIVE, 'sourceBuild': BUILD, 'commit': COMMIT, 'url': SOURCE},
            'processes': sorted(processes, key=lambda p: -p['speedRank']),
            'pairs': sorted(pairs, key=lambda p: p['raw'].casefold())}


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
    data = load_domains(read, {'refining'})
    old = json.loads((ROOT / 'public/mining.json').read_text())['refining_methods']
    print(json.dumps(project(data['refining'], old), ensure_ascii=False, separators=(',', ':')))


if __name__ == '__main__':
    main()
