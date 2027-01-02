// node tests/test_erkul_auto.cjs — Erkul식 Auto(관찰 기반 가설) 배분 검증, 네트워크 없음.
// 대조 기준은 docs/ERKUL_AUTO.md 의 Erkul 5.0.0-LIVE.13486822 실측표.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.join(__dirname, '..');
const db = JSON.parse(fs.readFileSync(path.join(root, 'public/db.json')));
const slots = JSON.parse(fs.readFileSync(path.join(root, 'public/ship_slots.json'))).slots;
const ctx = vm.createContext({console, window:{}, document:{getElementById:()=>null, addEventListener(){}, querySelector:()=>null, querySelectorAll:()=>[]}, __db:db});
vm.runInContext(fs.readFileSync(path.join(root, 'public/app.js'), 'utf8').replace(/\binit\(\);\s*$/, ''), ctx);
vm.runInContext('DB = __db', ctx);

function stats(slug, build = {}, erkul = false, state = {}) {
  ctx.__ship = slug;
  ctx.__slots = slots.filter(s => s.slug === slug).map(s => s.port);
  ctx.__build = build;
  ctx.__erkul = !!erkul;
  ctx.__state = state;
  return vm.runInContext(`curShip=__ship; FY=__slots; build=__build;
    pwr=Object.assign(defaultPwr(), __state); pwr.erkul=__erkul; fitStats()`, ctx);
}
const portId = (slug, name) => slots.find(s => s.slug === slug && s.port.name === name).port.id;

// 기준 테스트: Avenger Titan + Endurance S1(15핍) + M6A×1 / M5A×2 (제보 문서 9장과 같은 장비)
const TITAN = 'aegs-avenger-titan';
const titanBuild = powerplant => {
  const build = {
    [portId(TITAN, 'hardpoint_weapon_class2_nose') + ':w0']: 'BEHR_LaserCannon_S4',
    [portId(TITAN, 'hardpoint_weapon_gun_class1_left_wing') + ':w0']: 'BEHR_LaserCannon_S3',
    [portId(TITAN, 'hardpoint_weapon_gun_class1_right_wing') + ':w0']: 'BEHR_LaserCannon_S3',
  };
  if (powerplant) build[portId(TITAN, 'hardpoint_power_plant')] = powerplant;
  return build;
};
const PPS = {
  13: 'POWR_TYDT_S01_DeltaMax_SCItem',
  14: 'POWR_LPLT_S01_IonBurst_SCItem',
  15: 'POWR_JUST_S01_Endurance_SCItem',
  16: 'POWR_JUST_S01_Breton_SCItem',
  17: 'POWR_S01_IASI_NameA_SCItem',
};
const units = s => Object.fromEntries(['weapon', 'engine', 'shield', 'radar', 'lifeSupport']
  .map(k => [k, s.perGroup[k].units]));

// 1) 15핍 기준 장비: 쿨러 최소 → 엔진 1 → 무기 풀(4) → 레이더 최소(2) → 생명유지 1 이 모두 확보된다.
const ref = stats(TITAN, titanBuild(PPS[15]), true);
assert.equal(ref.output, 15);
assert.deepEqual(units(ref), {weapon: 4, engine: 1, shield: 5, radar: 2, lifeSupport: 1});
assert.equal(ref.perCooler.map(c => c.units).join(','), '1,1');
assert.ok(ref.power <= ref.output + 1e-6, '배분이 발전량을 넘지 않는다');
// 같은 조건의 기존 우선순위 자동 배분은 쿨러·생명유지·엔진을 0핍으로 남긴다(비교 대상).
const prio = stats(TITAN, titanBuild(PPS[15]), false);
assert.deepEqual(units(prio), {weapon: 4, engine: 0, shield: 6, radar: 5, lifeSupport: 0});
assert.equal(prio.perCooler.map(c => c.units).join(','), '0,0');

// 2) 발전량이 줄어도 필수 계통(쿨러 최소·생명유지·엔진 1)은 먼저 확보된다.
for (const [budget, cls] of Object.entries(PPS)) {
  const s = stats(TITAN, titanBuild(cls), true);
  assert.equal(s.output, Number(budget));
  assert.ok(s.power <= s.output + 1e-6, `${budget}핍 배분 초과`);
  assert.equal(s.perGroup.lifeSupport.units, 1, `${budget}핍 생명유지`);
  assert.equal(s.perGroup.engine.units, 1, `${budget}핍 엔진`);
  assert.equal(s.perCooler.map(c => c.units).join(','), '1,1', `${budget}핍 쿨러 최소`);
  assert.ok(s.perGroup.radar.units >= 2, `${budget}핍 레이더 초기 요구량`);
  // ⑧ 은 레이더를 2핍까지만 올린다. 무기·실드가 최대인 17핍에서만 후속 순서로 3핍이 된다.
  assert.equal(s.perGroup.radar.units, budget === '17' ? 3 : 2, `${budget}핍 레이더`);
}
// 실드 최소는 '실드마다' 붙는다 — 13핍에서도 실드 4핍(2+2)을 지키고 무기를 줄인다(Erkul 실측).
const tight = stats(TITAN, titanBuild(PPS[13]), true);
assert.equal(tight.perGroup.shield.units, 4);
assert.equal(tight.perGroup.shield.maxUnits, 6);
assert.ok(tight.perGroup.weapon.units < tight.perGroup.weapon.maxUnits);

// 남는 전력은 실드로 간다(Erkul 실측 16·17핍과 같은 방향).
assert.equal(stats(TITAN, titanBuild(PPS[17]), true).perGroup.shield.units, 6);
assert.equal(stats(TITAN, titanBuild(PPS[16]), true).perGroup.shield.units, 6);
assert.equal(stats(TITAN, titanBuild(PPS[14]), true).perGroup.shield.units, 4);

// 3) F8C 순정: 레이더는 최소(=최대 5핍)까지, 무기는 풀 상한까지, 실드는 최대까지 채운다.
const f8c = stats('anvl-lightning-f8c', {}, true);
assert.equal(f8c.output, 20);
assert.deepEqual(units(f8c), {weapon: 4, engine: 4, shield: 4, radar: 5, lifeSupport: 1});
assert.ok(f8c.power <= f8c.output + 1e-6);

// 4) 어떤 함선에서도 발전량을 넘기지 않고 NaN 이 없다.
for (const hull of db.ships) {
  const s = stats(hull.slug, {}, true);
  assert.ok(Number.isFinite(s.power), hull.name + ' power');
  assert.ok(s.power <= s.output + 1e-6, `${hull.name} 초과 배분 ${s.power}/${s.output}`);
  for (const k of ['weapon', 'engine', 'shield', 'radar', 'lifeSupport']) {
    assert.ok(Number.isFinite(s.perGroup[k].units), hull.name + ' ' + k);
  }
}

// 5) 핍을 직접 만지면 Erkul식 Auto 에서 빠지고 수동 배분이 된다.
const manual = stats(TITAN, titanBuild(PPS[15]), true, {groupUnits: {weapon: 2, engine: 1, shield: 2, radar: 2, lifeSupport: 1}});
assert.equal(manual.pwrErkul, false);
assert.equal(manual.pwrManual, true);
assert.equal(manual.perGroup.weapon.units, 2);

// 6) 모드 플래그는 저장/복원된다.
const restored = vm.runInContext('restorePwr({erkul:true})', ctx);
assert.equal(restored.erkul, true);
assert.equal(vm.runInContext('restorePwr({}).erkul', ctx), false);

console.log('erkul auto: ok');
