const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const a = require('../public/alpha5_fitting_changes');
const db = require('../public/db.json');
const dataset = require('../public/fitting_changes_alpha5.json');
const rows = a.currentRows(dataset, db);
const all = { group: 'all', status: 'all', size: '', query: '' };
const by = cls => rows.find(r => r.class === cls);

// 자료 검증은 그대로다 (고정된 4.10.3 -> 5.0 비교 기록).
assert.ok(a.valid(dataset));
assert.ok(!a.valid({ ...dataset, meta: { ...dataset.meta, build: '5.0.0-PTU.13468618' } }));
assert.ok(!a.valid({ ...dataset, items: [...dataset.items, dataset.items[0]] }));
assert.ok(!a.valid({ ...dataset, meta: { ...dataset.meta, url: 'javascript:alert(1)' } }));
assert.equal(rows.length, 294);

// 기본 DB 가 5.0 이면 각 항목의 지금 값과 5.0 원본값을 직접 비교한다.
const applied = a.hits(rows, { ...all, status: 'applied' }).length;
const held = a.hits(rows, { ...all, status: 'held' }).length;
const partial = a.hits(rows, { ...all, status: 'partial' }).length;
const unknown = a.hits(rows, { ...all, status: 'unknown' }).length;
console.log(JSON.stringify({ applied, held, partial, unknown, total: rows.length }));
assert.equal(applied + held + partial + unknown, rows.length);

const p = by('KLWE_LaserRepeater_S3');
assert.equal(p.status, 'applied');
assert.match(a.card(p), /545\.6.*1,470\.5.*\+924\.9/);
assert.equal(by('SHLD_BASL_S01_Bulwark_SCItem').status, 'applied');
assert.equal(by('MRCK_S10_RSI_Polaris_Torpedo_lt').status, 'applied');
assert.match(a.card(by('MISL_S01_IR_BEHR_Marksman')), /650.*1,592\.5/);

// 값을 되돌리면 그 항목만 '미반영·보류'가 된다.
const reverted = { ...db, weapons: db.weapons.map(w => w.class === p.class ? { ...w, dps: 545.6 } : w) };
assert.equal(a.currentRows(dataset, reverted).find(r => r.class === p.class).status, 'partial');
// 비교할 수 없는 빌드에서는 숫자를 단정하지 않는다.
const future = { ...db, meta: { ...db.meta, gameVersion: '5.0.1-LIVE.99999999' } };
assert.equal(a.currentRows(dataset, future).find(r => r.class === p.class).status, 'unknown');

assert.equal(a.hits(rows, { ...all, group: 'weapon', size: '3', query: 'Tarantula' }).length, 1);
assert.equal(a.hits(rows, { ...all, group: 'weapon', query: 'ＰＡＮＴＨＥＲ' }).length, 1);
assert.equal(a.hits(rows, { ...all, group: 'shield', query: '물리 흡수 Bulwark' }).length, 1);
assert.equal(by('SW16BR1 “Buzzsaw” Repeater'), undefined, 'identity is class, not display name');
assert.doesNotMatch(a.card({ ...p, name: '<img src=x onerror=alert(1)>' }), /<img/);
assert.match(a.card({ ...p, name: '<img src=x onerror=alert(1)>' }), /&lt;img/);
assert.match(fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8'), /id="alpha5FittingChanges"/);
console.log('Fitting patch log compares 294 records against the 5.0 base and labels applied, held and unverifiable states');
