// Offline, using the same recommendation and power functions as the browser.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');
const read = name => fs.readFileSync(path.join(__dirname, '..', 'public', name), 'utf8');
const db = JSON.parse(read('db.json'));
const ports = JSON.parse(read('ship_slots.json')).slots;
const realShops = JSON.parse(read('shops.json'));
function boot(shops = realShops) {
  const go = {};
  const ctx = vm.createContext({console, window: {}, performance, setTimeout,
    localStorage: {getItem: () => null}, fetch: async () => ({json: async () => shops}),
    document: {readyState: 'loading', getElementById: id => id === 'fitGo' ? go : null, addEventListener() {}}, __db: db});
  vm.runInContext(read('app.js').replace(/\binit\(\);\s*$/, ''), ctx);
  vm.runInContext('DB=__db', ctx);
  vm.runInContext(read('fit.js').replace('window.SCFIT = {', 'window.SCFIT = { runFit,'), ctx);
  const fit = ctx.window.SCFIT;
  return {ctx, fit, ship(slug, equip = {}) {
    ctx.__slug = slug; ctx.__ports = ports.filter(s => s.slug === slug).map(s => s.port); ctx.__equip = equip;
    vm.runInContext('curShip=__slug; FY=__ports; build=__equip; pwr=defaultPwr();', ctx);
  }};
}
(async () => {
  const {fit,ctx,ship} = boot();
  await fit.loadShops();
  ship('aegs-avenger-titan');
  fit.opt.budget = 50000;
  await fit.runFit();
  for (const [preset, r] of Object.entries(fit.RES.results)) {
    assert.ok(r.issues.some(x => x.includes('필수 계통 전력 부족')), preset);
    assert.ok(r.plan.total <= 50000, preset);
  }
  fit.opt.budget = 0;
  const slots = fit.RES.slots;
  const w = slots.find(s => s.kind === 'weapon' && s.size === 3);
  const bespoke = db.weapons.find(c => c.class === 'ANVL_BallisticGatling_Bespoke');
  assert.ok(!fit.eligibleComponent(w, bespoke));
  assert.ok(fit.eligibleComponent({...w,stock:bespoke.class}, bespoke));
  const nv57 = db.weapons.find(c => c.class === 'BEHR_Nova_BallisticGatling_S5');
  assert.ok(!fit.eligibleComponent({...w,size:5}, nv57));
  assert.ok(fit.eligibleComponent({...w,size:5,stock:nv57.class}, nv57));
  assert.ok(fit.auditFit(slots, {...fit.RES.baseAsg,[w.id]:bespoke.class}, fit.RES.baseAsg, {essential:[]}, {missing:[],total:0}, 'balanced').some(x => x.includes('전용 부품')));
  await fit.runFit();
  let rec = fit.RES.results.combat;
  assert.equal(rec.issues.length, 0);
  ctx.__actual = {...fit.RES.baseBuild, ...rec.asg};
  const actual = vm.runInContext('build=__actual; pwr=defaultPwr(); fitStats()', ctx);
  assert.equal(rec.m.dps, actual.dps);
  assert.equal(rec.m.regen, actual.regen);
  assert.equal(rec.m.power, actual.power);
  assert.equal(actual.pwrMissing, false);
  for (const s of slots.filter(s => s.kind === 'weapon')) assert.equal(fit.RES.results.travel.asg[s.id], fit.RES.baseAsg[s.id]);
  const key = fit.fitContextKey(); fit.opt.profiles = {combat:'endurance'};
  assert.notEqual(key, fit.fitContextKey());
  await fit.runFit();
  const longRun = fit.RES.results.combat;
  assert.notEqual(rec.m.combat.finite, longRun.m.combat.finite);
  assert.equal(longRun.issues.length, 0);
  ship('drak-cutter'); fit.opt.profiles = {};
  await fit.runFit();
  const single = fit.RES.results.travel;
  assert.equal(single.changes.length, 0, 'FoxFire is already best for one 10 Gm hop');
  fit.opt.profiles = {travel:'hops'};
  await fit.runFit();
  rec = fit.RES.results.travel;
  assert.equal(rec.issues.length, 0);
  assert.equal(rec.changes.find(c => c.s.kind === 'qd').to, 'QDRV_RSI_S01_Atlas_SCItem');
  assert.ok(rec.m.twoHops < single.m.twoHops && rec.m.hop > single.m.hop);
  assert.ok(!rec.changes.some(c => c.s.kind === 'weapon'));
  const s = fit.RES.slots.find(s => s.kind === 'qd');
  const owned = {...fit.RES.baseAsg,[s.id]:rec.asg[s.id]};
  assert.equal(fit.itemsFromAsg([s], owned, owned).length, 0);
  assert.ok(fit.auditFit([], {}, {}, {essential:[]}, {missing:[{cls:'unknown'}],total:0}, 'balanced').length);
  const mock = boot({items:{a:[[1,20],[0,65]], b:[[0,30]], c:[[0,30]]}, terms:[{sys:'Stanton'},{sys:'Stanton'}]});
  await mock.fit.loadShops();
  const basket = ['a','b','c'].map(cls => ({cls, name:cls, qty:1}));
  assert.equal(mock.fit.buildPlan(basket).total, 125);
  const route = mock.fit.buildPlan(basket, 100);
  assert.equal(route.total, 80); assert.equal(route.stops.length, 2); assert.ok(route.budgetRoute);
  assert.equal(mock.fit.buildPlan(basket, 79).total, 125);
  console.log('Eligibility, essential-power gate, apply-value parity, ammo profiles, scenario invalidation, fixed travel weapons, per-hop timing, owned items and budget routing passed.');
})().catch(e => { console.error(e); process.exitCode = 1; });
