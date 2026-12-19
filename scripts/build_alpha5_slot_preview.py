#!/usr/bin/env python3
"""Publish a small, stock-only slot evidence slice. Never writes fitting data."""
from pathlib import Path
import argparse
import json
from urllib.parse import urlsplit
from audit_alpha5_fleetyards import FY_BUILD, KINDS, RELEVANT, check_registry, load, port_rows, verified
from audit_alpha5_live import LIVE

# Explicit pilot cohort: three existing hulls with fit IDs/stock confirmed, plus five 5.0 Codex entries.
COHORT = ('aegs-avenger-titan','anvl-hornet-f7a-mk2','misc-razor-ex','orig-m60','anvl-hm6-auxilia',
          'grin-mfc','misc-raptor','misc-pelican')
SOURCE = 'https://api.fleetyards.net/v1/sc-data/sources'


def eligible(a):
    c = a['counts']
    return (c['stockChecks'] > 0 and c['stockChecks'] == c['stockAgrees'] and not a['stockDifferences']
            and c['sizedRelevant'] == c['fitRelevant'] and c['duplicatePaths'] == c['duplicateIds'] == 0
            and c.get('priorFitSlots',0) == c.get('priorExactSameId',0))


def project(roots):
    out = []
    for path,r in port_rows(roots):
        c = r.get('component') or {}
        if r.get('category') not in RELEVANT and c.get('type') not in KINDS:
            continue
        if type(r.get('minSize')) is not int or type(r.get('maxSize')) is not int:
            raise ValueError('Expected audited slot sizes')
        out.append({'path':list(path),'category':r['category'],'min':r['minSize'],'max':r['maxSize'],
                    'stock':c.get('name') if c.get('scKey') else None,
                    'types':[t for t in r.get('types',[]) if isinstance(t,str) and t]})
    return sorted(out,key=lambda r:r['path'])


def build(report, fixture):
    m = load(fixture/'manifest.json'); check_registry(m['provider']); check_registry(report['providerRegistry'])
    if report.get('build') != LIVE or m.get('build') != FY_BUILD:
        raise ValueError('Wrong report or source build')
    all_rows = {r['slug']:r for r in m['records']}
    out = {}
    for slug in COHORT:
        audited = report['ships'][slug]; manifest = all_rows[slug]
        src = urlsplit(audited['source'])
        if not eligible(audited) or audited['source'] != manifest['url'] or src.scheme!='https' or src.netloc!='api.fleetyards.net':
            raise ValueError(f'Pilot gate failed for {slug}')
        ports = project(verified(fixture/(slug+'.json'),manifest['sha256']))
        if not ports or len(ports) != audited['counts']['fitRelevant']:
            raise ValueError(f'Projection differed from audited slot count for {slug}')
        raw = audited['record'].partition('.')[2].casefold()
        aliases = {raw, manifest['class'].casefold()}
        entry = {'source':audited['source'],'ports':ports,'typed':sum(bool(r['types']) for r in ports)}
        for key in aliases:
            if key in out:
                raise ValueError(f'Ambiguous pilot class alias {key}')
            out[key] = entry
    return {'meta':{'build':LIVE,'registry':SOURCE,'shipCount':len(COHORT)},'ships':out}


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--report',type=Path,required=True)
    p.add_argument('--fixture-dir',type=Path,required=True)
    a=p.parse_args()
    print(json.dumps(build(load(a.report),a.fixture_dir),ensure_ascii=False,separators=(',',':')))


if __name__=='__main__':
    main()
