const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '../public');
const data = JSON.parse(fs.readFileSync(path.join(root, 'mining_nyx5.json')));
const ctx = vm.createContext({window: {}, data});
vm.runInContext(fs.readFileSync(path.join(root, 'mining.js'), 'utf8').replace(/\}\)\(\);\s*$/, 'window.nyxGroups = nyxGroups;})();'), ctx);
const groups = ctx.window.nyxGroups;
assert.equal(groups(data.entries, 'all').reduce((n, g) => n + g.rows.length, 0), data.entries.length);
for (const kind of ['ship','vehicle','hand']) {
  const g = groups(data.entries, kind);
  assert.ok(g.length && g.every(r => r.kind === kind && r.rows.every(p => p.kind === kind)));
}
assert.equal(data.entries.some(r => 'chance' in r), false);
assert.equal(data.entries.filter(r => r.kind === 'ship' && r.ground === 'granite_01').some(r => r.deposit === 'Gold (Ore)'), true);
console.log('Nyx terrain categories remain independent of spawn probability comparisons');
