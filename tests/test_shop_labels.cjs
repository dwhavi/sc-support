// 구매처 없음 사유 문구 — shops.json 의 acq(획득 경로)를 실제로 읽는지 확인한다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '..', 'public', name), 'utf8');
const db = JSON.parse(read('db.json'));
const ports = JSON.parse(read('ship_slots.json')).slots;

const shops = {
  meta: {newestReport: '2027-01-01', reportVersions: {'5.0.0': 1}},
  terms: [{n: 'Omega Pro', sys: 'Stanton', loc: 'microTech / New Babbage', src: 'C'}],
  items: {HAS_OTHER_REGION: [[0, 44000, 'C']]},
  notSold: ['NO_ROUTE', 'HAS_OTHER_REGION'],
  acq: {
    CRAFT_ONLY: {craft: true, loot: false, bp: 'SnowBlind'},
    CRAFT_LOOT: {craft: true, loot: true, bp: 'NDB-30 Repeater'},
    LOOT_ONLY: {craft: false, loot: true, bp: null},
    NO_ROUTE: {craft: false, loot: false, bp: null},
  },
};

const ctx = vm.createContext({console, window: {}, performance, setTimeout,
  localStorage: {getItem: () => null}, fetch: async () => ({json: async () => shops}),
  document: {readyState: 'loading', getElementById: () => null, addEventListener() {}}, __db: db});
vm.runInContext(read('app.js').replace(/\binit\(\);\s*$/, ''), ctx);
vm.runInContext('DB=__db', ctx);
vm.runInContext(read('fit.js').replace('window.SCFIT = {', 'window.SCFIT = {'), ctx);

(async () => {
  const fit = ctx.window.SCFIT;
  await fit.loadShops();
  assert.equal(fit.missWhy('CRAFT_ONLY'), '상점 판매 기록 없음 · 제작 청사진으로 제작 (SnowBlind)');
  assert.equal(fit.missWhy('CRAFT_LOOT'), '상점 판매 기록 없음 · 제작 청사진 또는 전리품으로 획득');
  assert.equal(fit.missWhy('LOOT_ONLY'), '상점 판매 기록 없음 · 전리품으로 획득');
  assert.equal(fit.missWhy('NO_ROUTE'), 'UEX·UIF 모두 판매처 제보 없음 · 제작/전리품 경로도 확인되지 않음');
  assert.equal(fit.missWhy('HAS_OTHER_REGION'), '다른 지역에는 있음 (지역 칩 확인)');
  assert.equal(fit.missWhy('UNKNOWN_CLASS'), '데이터 없음 · 인게임 확인 필요');
  console.log('구매처 없음 사유 문구 6종 통과');
})();
