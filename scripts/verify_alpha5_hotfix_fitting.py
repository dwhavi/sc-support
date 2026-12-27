#!/usr/bin/env python3
"""Compare patched fitting inputs against the official LIVE hotfix client export."""
import argparse
import hashlib
import json
from pathlib import Path

from audit_alpha5_live import check_domain, load_domains
from build_alpha5_fitting_inputs import DOMAINS

HOTFIX_BUILD = '5.0.205.51942'
MANIFEST_SHA = 'acef0fdc05a56ea8759b4d922cc4ecc459e4b2e20a085b6b602056daf92a6339'


def compare(base_root, hot_root):
    original = load_domains(lambda name, lim: (base_root/name).read_bytes(), DOMAINS)
    raw = (hot_root/'build.json').read_bytes()
    if hashlib.sha256(raw).hexdigest() != MANIFEST_SHA:
        raise ValueError('Wrong hotfix manifest hash')
    manifest = json.loads(raw)
    if (manifest['build'], manifest['channel'], manifest['branch']) != (HOTFIX_BUILD,'LIVE','sc-alpha-5.0.0'):
        raise ValueError('Wrong hotfix build or channel')
    name_map = {entry['name']:entry for entry in manifest['files']}
    def strip(d):
        return {k:v for k,v in d.items() if not k.startswith('_')}
    for family in sorted(DOMAINS):
        name = f'data/game-{family}.json'
        data = check_domain((hot_root/name).read_bytes(),name_map[name], HOTFIX_BUILD)
        a,b = strip(original[family]),strip(data)
        # Export-only additions, not fields read by the fitting calculator.
        if family=='ships':
            for ship in b['vehicles']:
                for k in ('insurance','repair','services'):
                    ship.pop(k, None)
        elif family=='ordnance':
            for kind in ('missiles','bombs','mines'):
                for obj in b[kind]:
                    obj.pop('volumeMicroScu', None)
        if a != b:
            raise ValueError(f'{family}: fitting-source data differ')
    return sorted(DOMAINS)


if __name__=='__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('original', type=Path)
    p.add_argument('hotfix', type=Path)
    args = p.parse_args()
    print('Fitting-source inputs unchanged:', ', '.join(compare(args.original,args.hotfix)))
