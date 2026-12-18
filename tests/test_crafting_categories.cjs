const { test } = require('node:test');
const assert = require('node:assert/strict');
const { groups, classify, labelFor } = require('../public/crafting_categories.js');
const { items } = require('../public/crafting_blueprints.json');

test('every blueprint contributes to exactly one visible group and chip', () => {
  const allChips = groups.flatMap(g => g.chips.map(([chip]) => chip));
  assert.equal(new Set(allChips).size, allChips.length);
  const lookup = new Map(groups.map(g => [g.id, new Set(g.chips.map(([chip]) => chip))]));
  const totals = new Map(groups.map(g => [g.id, 0]));
  for (const item of items) {
    const [group, chip] = classify(item);
    assert.ok(lookup.get(group)?.has(chip), `${item.id} has no visible category: ${group}/${chip}`);
    assert.ok(labelFor(chip));
    totals.set(group, totals.get(group) + 1);
  }
  assert.equal(totals.get('armor'), items.filter(b => b.t?.startsWith('Char_Armor_')).length);
  assert.equal(totals.get('personal'), items.filter(b => b.t === 'WeaponPersonal' || b.t === 'WeaponAttachment').length);
  assert.equal([...totals.values()].reduce((a, b) => a + b, 0), items.length);
});

test('uses actual armor subtype, recognizes source firearm class, and keeps unknowns visible', () => {
  assert.deepEqual(classify({t: 'Char_Armor_Torso', s: 'Heavy'}), ['armor', 'torso-heavy']);
  assert.deepEqual(classify({t: 'Char_Armor_Helmet', s: 'Helmet'}), ['armor', 'helmet']);
  assert.deepEqual(classify({t: 'Char_Armor_Backpack', s: 'Medium'}), ['armor', 'backpack']);
  assert.deepEqual(classify({t: 'WeaponPersonal', s: 'Medium', k: 'gmni_sniper_ballistic_01_arctic01'}), ['personal', 'sniper']);
  assert.deepEqual(classify({t: 'WeaponPersonal', s: 'Medium', k: 'NewWeap'}), ['personal', 'weapon']);
  assert.deepEqual(classify({t: 'Char_Clothing_Torso_1'}), ['other', 'clothing']);
  assert.deepEqual(classify({t: null, k: 'BP_CRAFT_COOL_S04_CNOU_Pioneer'}), ['other', 'unknown']);
  assert.deepEqual(classify({t: 'SomeNewType'}), ['other', 'unknown']);
});

test('personal ammo filters keep dual-mode and attachments distinct', () => {
  const { ammoOf, ammoLabel } = require('../public/crafting_categories.js');
  assert.equal(ammoOf({t: 'WeaponAttachment', eq: {ammo: 'energy'}}), null);
  assert.equal(ammoOf({t: 'WeaponPersonal'}), 'unknown-ammo');
  const weapons = items.filter(b => b.t === 'WeaponPersonal');
  for (const b of weapons) assert.ok(ammoLabel.has(ammoOf(b)), b.id);
  for (const b of weapons.filter(b => b.k.startsWith('none_rifle_multi_01'))) assert.equal(ammoOf(b), 'both');
  for (const b of weapons.filter(b => b.k.startsWith('utfl_crossbow_ballistic_01'))) assert.equal(ammoOf(b), 'ballistic');
});
