const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const document = { getElementById: () => null, addEventListener() {} };
const context = vm.createContext({ console, window: {}, document });
const app = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8').replace(/\binit\(\);\s*$/, '');
vm.runInContext(app, context);
const run = code => JSON.parse(vm.runInContext(`JSON.stringify((() => { ${code} })())`, context));

const db = JSON.parse(fs.readFileSync(path.join(__dirname, '../public/db.json'), 'utf8'));
context.db = db;
test('each fitting component type uses relevant columns, hiding stats with no source values', () => {
  const columns = run(`return Object.fromEntries(Object.entries({
    weapon:'weapons', shield:'shields', power:'powerplants', cooler:'coolers', qd:'qds', radar:'radars',
    missile:'racks', mount:'turrets', turret:'turrets', turretbase:'turrets',
  }).map(([kind, pool]) => [kind, compTableColumns(kind, db[pool]).map(c => c.key)]));`);
  for (const key of ['name', 'speed', 't10gm', 'fuelReq', 'spool', 'cooldown', 'pw', 'em']) assert.ok(columns.qd.includes(key), key);
  assert.deepEqual(run(`return compTableColumns('qd', [{name:'No telemetry', speed:1e8}]).map(c => c.key);`), ['name', 'speed']);
  for (const [kind, key] of Object.entries({ weapon:'sustain', shield:'regen', power:'pwGen', cooler:'rate',
    radar:'senseEM', missile:'msize', mount:'slots', turret:'layout', turretbase:'slots' })) assert.ok(columns[kind].includes(key), kind);
  assert.ok(!columns.power.includes('pw'));
  assert.ok(!columns.missile.includes('pw'));
});

test('sort uses numbers, toggles directions and keeps missing values last even when reversed', () => {
  const result = run(`const items = [
    {name:'Unknown', hp:null, regen:1}, {name:'Zero', hp:0}, {name:'Two', hp:2}, {name:'Ten', hp:10},
  ]; const cols = compTableColumns('shield',items); const hp = cols.find(c => c.key === 'hp');
  const desc = compTableNextSort(COMP_NAME_SORT, hp, false);
  const asc = compTableNextSort(desc, hp, false);
  return [desc, asc].map(s => compTableSort(items, cols, s).map(c => c.name));`);
  assert.deepEqual(result, [['Ten', 'Two', 'Zero', 'Unknown'], ['Zero', 'Two', 'Ten', 'Unknown']]);
});

test('secondary sorting breaks ties without overriding the primary column', () => {
  const result = run(`const items = [{name:'A',hp:15,regen:0}, {name:'B2',hp:10,regen:1}, {name:'B10',hp:10,regen:2}, {name:'C',hp:0,regen:20}];
    const cols = compTableColumns('shield',items); const hp = cols.find(c => c.key === 'hp'); const regen = cols.find(c => c.key === 'regen');
    const primary = compTableNextSort(COMP_NAME_SORT,hp,false); const secondary = compTableNextSort(primary,regen,true);
    return [primary, secondary, compTableNextSort(secondary,regen,true)].map(s => compTableSort(items,cols,s).map(c => c.name));`);
  assert.deepEqual(result, [['A','B2','B10','C'], ['A','B10','B2','C'], ['A','B2','B10','C']]);
});

test('formats real zeros, data gaps, fractional source pips, tiny fuel use and game names safely', () => {
  assert.deepEqual(run(`return [compTableCell(COMP_PIPS, {pw:0}), compTableCell(COMP_PIPS, {power:60}),
    compTableCell(COMP_PIPS, {pw:1.2}), compTableCell(COMP_STATS.qd.find(c => c.key === 'fuelReq'), {fuelReq:0.000025091}),
    compTableCell(COMP_NAME, {name:'<PLACEHOLDER>'})];`), ['0', '—', '2', '0.00002509', '&lt;PLACEHOLDER&gt;']);
});
