"""Project equipment basics from stdItem in the same snapshot as the blueprint."""
import math
import re

from build_db import cooler_rate, first_nonnull, rn_power

SHIP_TYPES = {
    'WeaponGun', 'PowerPlant', 'Cooler', 'Shield', 'Radar', 'QuantumDrive',
    'WeaponMining', 'MiningModifier', 'SalvageModifier', 'SalvageHead', 'TractorBeam', 'DockingCollar',
}
EQUIPMENT_TYPES = SHIP_TYPES | {'WeaponPersonal'}


def equipment_index(items):
    index = {}
    for row in items:
        item = row.get('stdItem') or {}
        if row.get('type') in EQUIPMENT_TYPES and (uid := item.get('UUID')):
            if uid in index:
                raise ValueError(f'장비 원본 UUID 중복: {uid}')
            index[uid] = row
    if not index:
        raise ValueError('제작 장비 원본이 비었습니다.')
    return index


def personal_ammo(output, item):
    # DescriptionData.Class describes the weapon, not the damage it inflicts.
    # E.g. a ballistic crossbow can apply energy/stun damage. Use the exact
    # class-name token if the description does not specify a weapon class.
    token = re.match(r'^[^_]+_[^_]+_(ballistic|energy|multi)_', output.get('Class') or '', re.I)
    token = token[1].lower() if token else ''
    if token == 'multi':
        primary = (item.get('Ammunition') or {}).get('ImpactDamage') or {}
        secondary = (item.get('SecondaryAmmunition') or {}).get('ImpactDamage') or {}
        if ((primary.get('Physical', 0) > 0 and secondary.get('Energy', 0) > 0)
                or (primary.get('Energy', 0) > 0 and secondary.get('Physical', 0) > 0)):
            return 'both'
        return None  # Don't collapse an unresolved multi-ammo weapon into one type.
    desc_class = ((item.get('DescriptionData') or {}).get('Class') or '').casefold()
    if desc_class == 'ballistic' or (not desc_class and token == 'ballistic'):
        return 'ballistic'
    if desc_class.startswith('energy') or desc_class in {'electron', 'laser'}:
        return 'energy'
    return token if token in {'ballistic', 'energy'} else None


def equipment_basics(output, item):
    kind = output.get('Type')
    if kind not in EQUIPMENT_TYPES:
        return {}
    item = item or {}
    desc = item.get('DescriptionData') or {}
    weapon = item.get('Weapon') or {}
    out = {}

    def text(key, value):
        if isinstance(value, str) and value.strip() and value.strip().casefold() not in {
                'unknown', 'undefined', 'n/a', '-'} and not value.startswith('@'):
            out[key] = value.strip()

    def stat(key, value, minimum=0):
        if type(value) in (int, float) and math.isfinite(value) and value >= minimum:
            out[key] = value

    text('maker', (item.get('Manufacturer') or {}).get('Name') or desc.get('Manufacturer'))
    if kind == 'WeaponPersonal':
        text('ammo', personal_ammo(output, item))
        stat('rpm', weapon.get('RateOfFire'), 1)
        stat('capacity', weapon.get('Capacity'), 1)
        if weapon.get('PelletsPerShot') == 1:
            stat('damage', (weapon.get('Damage') or {}).get('AlphaTotal'), 0.01)
        return out

    stat('size', item.get('Size'))
    # ResourceNetwork Power Rate is the component's pip draw in the pinned
    # game snapshot. Generation (e.g. Power Plants) is deliberately separate.
    stat('powerPips', rn_power(item).get('pw'))
    text('grade', desc.get('Grade'))
    text('role', desc.get('Class'))
    text('type', desc.get('Item Type'))
    if kind == 'WeaponGun':
        # Use aggregate source values as labeled, not sustained DPS estimates.
        stat('rpm', weapon.get('RateOfFire'), 1)
        stat('burst', (weapon.get('Damage') or {}).get('Burst'), 0.01)
    elif kind == 'PowerPlant':
        stat('power', first_nonnull(rn_power(item).get('pwGen'), (item.get('PowerPlant') or {}).get('Output'),
                                    ((item.get('ResourceNetwork') or {}).get('Generation') or {}).get('Power')))
    elif kind == 'Cooler':
        stat('cooling', first_nonnull((item.get('Cooler') or {}).get('Rate'), cooler_rate(item)))
    elif kind == 'Shield':
        shield = item.get('Shield') or {}
        stat('shield', first_nonnull(shield.get('MaxShieldHealth'), shield.get('Health')))
        stat('regen', first_nonnull(shield.get('MaxShieldRegen'), shield.get('Regeneration')))
    elif kind == 'Radar':
        stat('cooldown', (item.get('Radar') or {}).get('Cooldown'))
    elif kind == 'QuantumDrive':
        stat('time10gm', (item.get('QuantumDrive') or {}).get('TravelTime10GMSeconds'), 1)
    elif kind == 'WeaponMining':
        laser = item.get('MiningLaser') or {}
        stat('optimal', laser.get('OptimalRange'), 1)
        stat('slots', laser.get('ModuleSlots'))
    elif kind == 'MiningModifier':
        module = item.get('MiningModule') or {}
        text('mode', module.get('Type'))
        stat('charges', module.get('Charges'), 1)
        stat('duration', module.get('Lifetime'), 1)
    elif kind == 'SalvageModifier':
        modifier = item.get('SalvageModifier') or {}
        stat('salvage', modifier.get('SalvageSpeedMultiplier'))
        stat('efficiency', modifier.get('ExtractionEfficiency'))
    elif kind in {'TractorBeam', 'SalvageHead'}:
        stat('range', (item.get('TractorBeam') or {}).get('MaxDistance'), 1)
    return out
