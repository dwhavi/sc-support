#!/usr/bin/env python3
"""Project contract evidence onto stable legacy mission groups, using exact UUIDs."""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
import math
from pathlib import Path
import subprocess
import sys
import urllib.request

from audit_alpha5_live import BASE, BUILD, COMMIT, LIVE, SOURCE, load_domains

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from build_missions import is_placeholder, variant_key


def legacy_groups(contracts):
    gtok = defaultdict(Counter)
    for d in contracts:
        for k, vals in (d.get('MissionTokens') or {}).items():
            if isinstance(vals, list):
                for v in vals:
                    if isinstance(v, str) and v.strip() and not is_placeholder(v):
                        gtok[k][v.strip()] += 1
    gtok = {k: [v for v, _ in c.most_common()] for k,c in gtok.items()}
    groups = defaultdict(list)
    for d in contracts:
        if not d.get('NotForRelease'):
            mid = hashlib.sha256(json.dumps(variant_key(d, gtok), ensure_ascii=False).encode()).hexdigest()[:20]
            groups[mid].append(d)
    return groups


def finite(x):
    return type(x) in (int, float) and math.isfinite(x)


def contract_overlay(legacy, mission_items, current, blueprints):
    old = legacy_groups(legacy)
    if {m['id'] for m in mission_items} != old.keys() or any(len(old[m['id']]) != m['n'] for m in mission_items):
        raise ValueError('Legacy contract source does not recreate existing mission groups')
    src = {r['id']:r for r in current}
    if len(src) != len(current):
        raise ValueError('Duplicate contract UUID in LIVE export')
    pool_names = {}
    for bp in blueprints['blueprints']:
        code = bp['recordName'].partition('.')[2].casefold()
        if code and bp.get('name') and code not in pool_names:
            pool_names[code] = bp['name']
    pools = {r['name']:r['blueprints'] for r in blueprints['rewardPools']}
    result = {}
    for mid, group in old.items():
        aligned = []
        for prev in group:
            row = src.get(prev['UUID'])
            if row and not row.get('notForRelease') and row.get('generator') == prev.get('GeneratorClass'):
                aligned.append(row)
        if not aligned:
            continue
        pay = defaultdict(set)
        pkeys = set()
        dynamic = fixed = 0
        for contract in aligned:
            r = contract.get('results') or {}
            if r.get('calculatedReward') is True:
                dynamic += 1
            f = r.get('fixedReward') or {}
            if 'outcomes' not in f and finite(f.get('reward')) and f.get('currencyType') in {'UEC', 'MER', 'REC'}:
                fixed += 1
                pay[f['currencyType']].add(f['reward'])
            # Non-default outcome indices are unverified; don't infer success or availability.
            for bp in r.get('blueprintPools') or []:
                if 'outcomes' not in bp and bp.get('pool') in pools:
                    pkeys.add(bp['pool'])
        named = {pool_names[key] for code in pkeys for bp in pools[code]
                 if (key := bp['blueprint'].casefold()) in pool_names}
        result[mid] = {'matched':len(aligned), 'baselineVariants':len(group),
                       'handlers': sorted({r['handlerType'] for r in aligned if r.get('handlerType')}),
                       'fixed':fixed, 'dynamic':dynamic,
                       'amounts':{k:sorted(vals) for k,vals in sorted(pay.items())},
                       'poolCount':len(pkeys), 'blueprintExamples':sorted(named, key=str.casefold)[:8]}
    if not result:
        raise ValueError('Could not reconcile any LIVE contract UUID')
    return {'meta': {'build':LIVE, 'sourceBuild':BUILD, 'commit':COMMIT, 'url':SOURCE,
                     'groups':len(result), 'fullGroups':sum(r['matched']==r['baselineVariants'] for r in result.values()),
                     'matchedVariants':sum(r['matched'] for r in result.values())},
            'groups':dict(sorted(result.items()))}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--legacy-dir', type=Path, required=True, help='Checkout of the commit listed in public/missions.json')
    p.add_argument('--source-dir', type=Path, help='Pinned 5.0 export checkout')
    a = p.parse_args()
    missions = json.loads((ROOT/'public/missions.json').read_text())
    sha = subprocess.check_output(['git','-C',str(a.legacy_dir),'rev-parse','HEAD'], text=True).strip()
    if sha != missions['meta']['sourceCommit']:
        raise ValueError('Legacy checkout does not match the baseline mission DB')
    if subprocess.check_output(['git','-C',str(a.legacy_dir),'status','--porcelain','--','contracts'], text=True).strip():
        raise ValueError('Legacy contract checkout contains uncommitted changes')
    legacy_paths = sorted((a.legacy_dir/'contracts').glob('*.json'))
    legacy = [json.loads(f.read_text(encoding='utf-8')) for f in legacy_paths]
    if len(legacy) != missions['meta']['contractsTotal']:
        raise ValueError('Legacy contracts are missing')
    def read(name, limit):
        if a.source_dir:
            with (a.source_dir / name).open('rb') as f:
                return f.read(limit + 1)
        with urllib.request.urlopen(BASE + name, timeout=30) as f:
            return f.read(limit + 1)
    live = load_domains(read, {'contracts','blueprints'})
    out = contract_overlay(legacy,missions['items'],live['contracts']['contracts'],live['blueprints'])
    out['meta']['legacyCommit'] = sha
    print(json.dumps(out, ensure_ascii=False, separators=(',',':')))


if __name__ == '__main__':
    main()
