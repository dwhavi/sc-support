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
const gun = name => `db.weapons.find(w => w.name === ${JSON.stringify(name)})`;

test('S3 repeaters pass up to medium ships, deflected by large and above', () => {
  // Panther alpha 117.64 < S4 energy threshold 189
  assert.deepEqual(run(`return flagshipStates([${gun('CF-337 Panther Repeater')}]);`),
    ['ok', 'ok', 'ok', 'no', 'no', 'no']);
});

test('S3 cannons pass every tier including capital', () => {
  assert.deepEqual(run(`return flagshipStates([${gun('M5A Cannon')}]);`),
    ['ok', 'ok', 'ok', 'ok', 'ok', 'ok']);
});

test('mixed loadout shows partial pass where only some guns pierce', () => {
  assert.deepEqual(run(`return flagshipStates([
    ${gun('CF-337 Panther Repeater')}, ${gun('M5A Cannon')}, ${gun('Deadbolt III Cannon')}]);`),
    ['ok', 'ok', 'ok', 'part', 'part', 'part']);
});

test('ballistic gatling uses the physical threshold', () => {
  // Mantis GT-220: physical alpha 41.04 -> passes S2 Avenger Titan (18), deflected at S3 (67)
  assert.deepEqual(run(`return flagshipStates([${gun('Mantis GT-220 Gatling')}]);`),
    ['ok', 'ok', 'no', 'no', 'no', 'no']);
});

test('distortion guns have no deflection threshold and minor raw entries are ignored', () => {
  assert.deepEqual(run(`return flagshipStates([${gun('Salvation Distortion Scattergun')}]);`),
    ['ok', 'ok', 'ok', 'ok', 'ok', 'ok']);
});

test('no guns or zero-alpha guns yield no bar', () => {
  assert.equal(run(`return flagshipStates([]);`), null);
  assert.equal(run(`return flagshipStates([${gun('SureGrip TH2 Tractor Beam')}]);`), null);
});

test('tier thresholds and images match the approved sample', () => {
  assert.deepEqual(run(`return FLAGSHIP_TIERS.map(t => [t.ship, t.bal, t.en]);`), [
    ['P-52 멀린', 8, 9], ['어벤저 타이탄', 18, 16], ['프리랜서', 67, 65],
    ['컨스텔레이션', 190, 189], ['헐 C', 517, 540], ['폴라리스', 864, 830],
  ]);
  for (const img of run(`return FLAGSHIP_TIERS.map(t => t.img);`)) {
    assert.ok(fs.existsSync(path.join(__dirname, '../public', img)), img);
  }
});
