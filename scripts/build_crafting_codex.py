"""Project the pinned LIVE blueprint recipes for 제작도감; no inferred recipe values."""

from scripts.crafting_equipment import equipment_basics


def requirement(node):
    """Preserve the recipe tree, including selection counts and distinct units."""
    kind = node.get('Kind')
    if kind in ('root', 'group'):
        out = {'c': [requirement(child) for child in node.get('Children') or []]}
        if kind == 'group':
            out['n'] = node.get('Name') or node.get('Key')
            if 'RequiredCount' in node:
                out['pick'] = node['RequiredCount']
        return out
    keys = {'Name': 'n', 'QuantityScu': 'scu', 'Quantity': 'qty', 'MinQuality': 'q'}
    if kind not in ('item', 'resource'):
        # Unknown nodes must not disappear or be presented as verified ingredients.
        return {'unknown': True}
    return {dst: node[src] for src, dst in keys.items() if src in node}


def crafting_codex(blueprints, rewards, version, sha, equipment=None):
    equipment = equipment or {}
    items = []
    all_ids = set()
    for blueprint in blueprints:
        if blueprint.get('Kind') != 'creation':
            continue
        bid = blueprint['UUID']
        if bid in all_ids:
            raise ValueError(f'중복 청사진 UUID: {bid}')
        all_ids.add(bid)
        output = blueprint.get('Output')
        # Some source records have no resolved output. Keep linked mission rewards even
        # if their output cannot be resolved; omit unlinked, unidentified records.
        output = output if isinstance(output, dict) else {}
        if not output and bid not in rewards:
            continue
        item = {'id': bid, 'n': output.get('Name'), 'k': output.get('Class') or blueprint.get('Key'),
                't': output.get('Type')}
        if output.get('Subtype') not in (None, '', 'UNDEFINED'):
            item['s'] = output['Subtype']
        source_item = equipment.get(output.get('UUID'))
        if source_item and source_item.get('type') != output.get('Type'):
            raise ValueError(f'청사진 장비 유형 불일치: {bid}')
        info = equipment_basics(output, (source_item or {}).get('stdItem'))
        if info:
            item['eq'] = info
        if (blueprint.get('Availability') or {}).get('Default') is True:
            item['d'] = True
        tiers = []
        for tier in blueprint.get('Tiers') or []:
            node = tier.get('Requirements')
            if node:
                tiers.append({'i': tier.get('TierIndex'), 'r': requirement(node)})
        if tiers:
            item['r'] = tiers
        if bid in rewards:
            item['m'] = rewards[bid]
        items.append(item)
    missing_ids = rewards.keys() - all_ids
    if not items or missing_ids:
        raise ValueError(f'청사진 원본/미션 보상 UUID 불일치 ({len(missing_ids)}개)')
    return {'meta': {'sourceUrl': 'https://github.com/StarCitizenWiki/scunpacked-data',
                     'gameVersion': version, 'sourceCommit': sha},
            'items': sorted(items, key=lambda b: ((b['n'] or b['k'] or '').casefold(), b['id']))}
