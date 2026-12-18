const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const app = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8').replace(/\binit\(\);\s*$/, '');
const target = { removeAttribute(name) { assert.equal(name, 'datetime'); delete this.dateTime; } };
const document = {
  getElementById: id => id === 'fittingDataTimestamp' ? target : null,
  addEventListener() {},
};
const ctx = vm.createContext({ console, window: {}, document });
vm.runInContext(app, ctx);
const render = instant => { ctx.instant = instant; vm.runInContext('renderFittingDataTimestamp(instant)', ctx); };

render('2026-12-16T00:10:03Z');
assert.equal(target.textContent, '2026-12-16 09:10 KST');
assert.equal(target.dateTime, '2026-12-16T00:10:03Z');
render('2026-12-31T15:00:00Z');
assert.equal(target.textContent, '2027-01-01 00:00 KST');
for (const bad of [undefined, null, '2026-12-16T00:10:03', '2026-02-30T00:00:00Z', 'not a date']) {
  render(bad);
  assert.equal(target.textContent, '확인 불가');
  assert.equal(target.dateTime, undefined);
}
console.log('Fitting DB timestamp tests passed');
