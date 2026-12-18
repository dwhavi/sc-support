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

test('ship categories distinguish by source type and refueling subtype', () => {
  for (const [type, subtype, chip] of [
    ['WeaponMining', 'Gun', 'mining-laser'], ['MiningModifier', 'Gun', 'mining-module'],
    ['SalvageModifier', null, 'salvage-module'], ['SalvageHead', null, 'salvage-head'],
    ['TractorBeam', null, 'tractor'], ['DockingCollar', 'Fuel', 'refueling'],
    ['DockingCollar', null, 'docking'],
  ]) {
    assert.deepEqual(classify({ t: type, s: subtype }), ['ship', chip]);
  }
});

test('ship weapon form and ammo come from distinct known Item Type tokens', () => {
  const { shipFields } = require('../public/crafting_categories.js');
  const select = type => shipFields({ t: 'WeaponGun', k: 'do_not_guess_Gatling', eq: { type } });
  assert.equal(select('Laser Repeater').form, 'Repeater');
  assert.equal(select('Laser Repeater').shot, 'energy');
  assert.equal(select('Mass Driver Cannon').form, 'Cannon');
  assert.equal(select('Mass Driver Cannon').shot, 'ballistic');
  assert.equal(select('Plasma Scattergun').form, 'Scattergun');
  assert.equal(select('Distortion Cannon').shot, 'distortion');
  assert.equal(select('Mystery Cannon').shot, null);
  assert.equal(select('Mystery').form, null);
  assert.equal(select(null).form, null);
  const guns = items.filter(item => classify(item)[1] === 'gun').map(shipFields);
  for (const form of ['Cannon', 'Repeater', 'Scattergun', 'Gatling']) assert.ok(guns.some(g => g.form === form));
});

test('ship sizes sort numerically, keep S0, and combine with other facets exactly', () => {
  const { shipFields, shipFacets, shipFacetOptions, shipMatches } = require('../public/crafting_categories.js');
  const pp = [0, 1, 10, 2, null, -1, 1.5].map(size => shipFields({t: 'PowerPlant', eq: { size, role: 'Military', grade: 'A' }}));
  const size = shipFacets.find(facet => facet.key === 'size');
  assert.deepEqual(shipFacetOptions(size, pp), [['0', 'S0', 1], ['1', 'S1', 1], ['2', 'S2', 1], ['10', 'S10', 1], ['null', '미확인', 3]]);
  assert.ok(shipMatches(pp[0], { size: '0', role: 'Military', grade: 'A' }));
  assert.ok(!shipMatches(pp[0], { size: '0', role: 'Industrial' }));
  assert.ok(!shipMatches(pp[2], { size: '1' }));
  assert.ok(shipMatches(pp[4], { size: 'null', role: 'all' }));
  const fieldsFor = chip => shipFacets.filter(f => f.forChip(chip)).map(f => f.key);
  assert.deepEqual(fieldsFor('gun'), ['size', 'form', 'shot']);
  for (const chip of ['shield', 'power', 'cooler', 'radar', 'quantum']) assert.deepEqual(fieldsFor(chip), ['size', 'role', 'grade']);
  assert.deepEqual(fieldsFor('mining-module'), ['size', 'mode']);
  assert.deepEqual(fieldsFor('all'), ['size']);
  assert.deepEqual(fieldsFor('tractor'), ['size']);
  const mode = shipFacets.find(facet => facet.key === 'mode');
  const mining = ['Active', 'Passive', 'Passive'].map(mode => shipFields({t: 'MiningModifier', eq: {mode}}));
  assert.deepEqual(shipFacetOptions(mode, mining), [['Active', '액티브', 1], ['Passive', '패시브', 2]]);
});
