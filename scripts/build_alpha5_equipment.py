#!/usr/bin/env python3
"""Project exact-class 5.0 source values as a read-only appendix to the equipment codex."""
import argparse
import json
import math
from pathlib import Path
import urllib.request

from audit_alpha5_live import BASE, BUILD, COMMIT, DOMAINS, LIVE, SOURCE, index, load_domains

ROOT = Path(__file__).resolve().parents[1]
FIELDS = {
    'weapons': {'dps':('dps',), 'alpha':('alpha',), 'rpm':('fireRate',), 'speed':('speed',)},
    'shields': {'hp':('stats','MaxShieldHealth'), 'regen':('stats','MaxShieldRegen'),
                'downed':('stats','DownedRegenDelay'), 'damaged':('stats','DamagedRegenDelay')},
    'powerplants': {'generation':('stats','powerOutput')},
    'coolers': {'cooling':('stats','coolantOutput')},
    'qds': {'speed':('stats','driveSpeed'), 'cooldown':('stats','cooldownTime'), 'spool':('stats','spoolUpTime')},
    'radars': {'em':('em',),'ir':('ir',)},
    'missiles': {'speed':('linearSpeed',),'lock':('lockTime',),'arm':('armTime',),'life':('maxLifetime',)},
}


def lookup(row, path):
    for key in path:
        if not isinstance(row, dict):
            return None
        row = row.get(key)
    return row if type(row) in (int, float) and math.isfinite(row) and row >= 0 else None


def project(data, base):
    result = {}
    for key, fields in FIELDS.items():
        category, group = DOMAINS[key]
        live = index(data[category][group])
        exact = {}
        for old in base[key]:
            k = old['class'].casefold()
            row = live.get(k)
            if not row or row.get('size') != old.get('size'):
                continue
            if key == 'weapons' and row.get('type') != 'WeaponGun':
                continue  # utility/mining/tractor records do not prove weapons fit or damage
            vals = {name:v for name,field in fields.items() if (v := lookup(row,field)) is not None}
            if vals:
                exact[k] = vals
        if not exact:
            raise ValueError(f'No exact comparable equipment for {key}')
        result[key] = exact
    return {'meta':{'build':LIVE,'sourceBuild':BUILD,'commit':COMMIT,'url':SOURCE,
                    'counts':{k:len(v) for k,v in result.items()}},'groups':result}


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--source-dir',type=Path)
    a=p.parse_args()
    def read(name,limit):
        if a.source_dir:
            with (a.source_dir/name).open('rb') as f: return f.read(limit+1)
        with urllib.request.urlopen(BASE+name,timeout=30) as f: return f.read(limit+1)
    domains = load_domains(read, {DOMAINS[k][0] for k in FIELDS})
    base = json.loads((ROOT/'public/db.json').read_text())
    print(json.dumps(project(domains,base), ensure_ascii=False, separators=(',', ':')))


if __name__=='__main__':
    main()
