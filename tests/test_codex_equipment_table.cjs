const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const document = { getElementById: () => null, addEventListener() {} };
const context = vm.createContext({ console, window: {}, document });
const publicFile = file => fs.readFileSync(path.join(__dirname, '../public', file), 'utf8');
context.fixture = JSON.parse(publicFile('db.json'));
context.missiles = JSON.parse(publicFile('missile_meta.json'));
vm.runInContext(publicFile('app.js').replace(/\binit\(\);\s*$/, ''), context);
vm.runInContext(publicFile('codex.js').replace(/\}\)\(\);\s*$/, `
  DB = fixture; MMETA = missiles;
  window.codexFixture = { itemsOf, equipmentColumns, equipmentCell, filtered, groupedRows,
    setup: (category, grouping, name = '') => { cat = category; group = grouping; q = name; } };
})();`), context);
const run = code => JSON.parse(vm.runInContext(`JSON.stringify((() => {
  const { itemsOf, equipmentColumns, equipmentCell, filtered, groupedRows, setup } = window.codexFixture;
  ${code}
})())`, context));

test('eight equipment categories expose source-backed stats', () => {
  const expected = {
    weapons:['dps','range','speed','pw'], shields:['hp','regen','pw'], powerplants:['pwGen'], coolers:['rate','pw'],
    qds:['speed','t10gm','fuelReq','pw'], missiles:['damage','speed','range','lockT'], racks:['capacity','msize'],
    radars:['senseEM','senseIR','senseRS'],
  };
  const actual = run(`return Object.fromEntries(${JSON.stringify(Object.keys(expected))}.map(cat => {
    setup(cat, 'none'); return [cat, equipmentColumns(itemsOf(cat)).map(c => c.key)];
  }));`);
  for (const [cat, keys] of Object.entries(expected)) for (const key of keys) assert.ok(actual[cat].includes(key), `${cat}: ${key}`);
  assert.ok(!actual.powerplants.includes('pw'));
  assert.ok(!actual.qds.includes('hp'));
});

test('table cells preserve source zero, show dashes and use numeric sizes', () => {
  assert.deepEqual(run(`const a = { name: 'A', kind: 'shield', size: 10, raw: { hp: 0, pw: 1.2 } };
    const b = { name: 'B', kind: 'shield', size: 2, raw: { hp: null, power: 15 } };
    const cols = equipmentColumns([a, b]), col = key => cols.find(x => x.key === key);
    return [equipmentCell(col('hp'), a), equipmentCell(col('hp'), b), equipmentCell(col('pw'), a),
      equipmentCell(col('pw'), b), ...compTableSort([a,b], cols, [{key:'size',dir:1}]).map(it => equipmentCell(col('size'), it))];`),
  ['0', '—', '2', '—', 'S2', 'S10']);
});

test('filters and optional groupings do not drop matches or change the available columns', () => {
  assert.deepEqual(run(`setup('qds','cls','foxfire'); const list = itemsOf('qds'), rows = filtered(list), cols = equipmentColumns(list);
    return [rows.map(it => it.name), groupedRows(rows).map(([key, items]) => [key, items.length]), cols.some(c => c.key === 'pw')];`),
  [['FoxFire'], [['경쟁(레이싱)', 1]], true]);
});
