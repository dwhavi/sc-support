// node tests/test_power.cjs, no dependencies or network.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.join(__dirname, '..');
const db = JSON.parse(fs.readFileSync(path.join(root, 'public/db.json')));
const slots = JSON.parse(fs.readFileSync(path.join(root, 'public/ship_slots.json'))).slots;
const ctx = vm.createContext({console, window:{}, document:{getElementById:()=>null,addEventListener(){},querySelector:()=>null,querySelectorAll:()=>[]}, __db:db});
const app = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8').replace(/\binit\(\);\s*$/, '');
vm.runInContext(app, ctx);
vm.runInContext('DB = __db', ctx);
function stats(ship, state = {}, build = {}) {
  ctx.__ship = ship.slug;
  ctx.__slots = slots.filter(s=>s.slug===ship.slug).map(s=>s.port);
  ctx.__state = state; ctx.__build = build;
  return vm.runInContext(`curShip=__ship; FY=__slots; build=__build;
    pwr=Object.assign({segOff:{},grpOff:{},coolerSegs:{},coolerOff:{},poolSel:null},__state);
    fitStats({ uncapped: true })`,ctx);
}
const ship = klass => db.ships.find(s=>s.class===klass);
const near = (a,b,t=1e-6) => assert.ok(Math.abs(a-b)<t,`${a} != ${b}`);
let matched=0, gen=0, burst=0;
const residual=[];
for (const hull of db.ships) {
  const s=stats(hull);
  for(const field of ['dps','power','output','regen','cooling']) assert.ok(Number.isFinite(s[field]),hull.name+field);
  if (hull.pwShields!=null&&Math.abs(hull.pwShields-s.power)<0.01) matched++;
  else {
    residual.push(hull.class);
    // The extractor's vehicle aggregate omits its installed shield draw.
    near(s.power-hull.pwShields,s.perGroup.shield.power);
    assert.equal(hull.spool,-1);
  }
  if(s.output===hull.stockGen)gen++;
  near(s.dpsBurst||0,(hull.stockDps||0)+(hull.turretDps||0),1e-3);burst++;
}
const N=db.ships.length;assert.equal(burst,N);assert.equal(matched,N-11); assert.equal(residual.length,11);
// 스톡 발전량은 게임 파일의 순정 장착 집계(stockGen)와 같아야 한다.
// 예외: Razor EX 는 순정 시스템 6곳을 FleetYards LIVE 값으로 정정했고(apply_verified_stock.py),
// 게임 파일 덤프는 아직 4.10.3 순정 부품을 담고 있어 집계값이 3핍 높다.
// 두 원본이 갈리는 지점이라 별도 확인 전에는 정정값을 유지한다 (docs/PATCH_5.0_BASE.md).
const GEN_EXCEPTIONS=new Set(['MISC_Razor_EX']);
assert.equal(gen+GEN_EXCEPTIONS.size,N);
for (const hull of db.ships) if (GEN_EXCEPTIONS.has(hull.class)) assert.notEqual(stats(hull).output,hull.stockGen,hull.class);
const marauder=ship('DRAK_Marauder');
let s=stats(marauder);
assert.equal(s.power,21); assert.equal(s.output,16); assert.equal(s.guns.length,7);
assert.equal(s.perGroup.weapon.units,4);assert.equal(s.perGroup.weapon.maxUnits,4);
// 5.0 기본 DB 수치 (2026-12-29). 4.10.3 기준값은 3,819.2 / 1,428.63 이었다.
near(s.pilotBurst,10293.5,.1);near(s.dps,3850.268938021022);
assert.equal(s.weaponCycles[0].ammo,43);
near(s.weaponCycles[0].fire,3.44);
near(s.weaponCycles[0].refill,5.756666666666667);
const full=s;
s=stats(marauder,{segOff:{weapon:2}});
assert.equal(s.perGroup.weapon.units,2);near(s.pilotBurst,full.pilotBurst);
assert.ok(s.dps<full.dps&&s.dps>0); assert.equal(s.power,19);
const partial=s;
s=stats(marauder,{poolSel:2});near(s.dps,partial.dps);near(s.power,partial.power);
s=stats(marauder,{poolSel:0});assert.equal(s.dps,0);assert.equal(s.dpsBurst,0);assert.equal(s.power,17);
s=stats(marauder,{grpOff:{weapon:true}});assert.equal(s.dps,0);
assert.equal(s.perGroup.weapon.units,0);assert.equal(s.perGroup.weapon.maxUnits,4);
// No stale pool slider may stop a later pip click increasing allocation.
stats(marauder,{poolSel:1,segOff:{engine:3,radar:2},grpOff:{shield:true}});
assert.equal(vm.runInContext('editPwrColumn("weapon",false,{k:4})',ctx),true);
near(vm.runInContext('fitStats().pool.selected',ctx),4);
// Missing stock equipment and nested wing chains.
s=stats(ship('AEGS_Javelin'));assert.equal(s.guns.length,22);
s=stats(ship('AEGS_Vanguard_Harbinger'));assert.equal(s.guns.length,7);
s=stats(ship('AEGS_Hammerhead'));assert.equal(s.guns.length,24);
s=stats(ship('AEGS_Retaliator'));assert.equal(s.guns.length,10);
s=stats(ship('BANU_Defender'));near(s.power,26);near(s.hp,7373);near(s.regen,1896.7);
s=stats(ship('KRIG_P52_Merlin'));assert.equal(s.guns.length,3);near(s.power,15);
s=stats(ship('KRIG_P72_Archimedes'));assert.equal(s.guns.length,4);near(s.power,16.8);
s=stats(ship('ANVL_Valkyrie'));assert.equal(s.guns.length,10);near(s.power,36);near(s.pilotBurst,7349.2,.2);
s=stats(ship('DRAK_Cutlass_Steel'));assert.equal(s.guns.length,13);near(s.power,32.9);near(s.pilotBurst,6898,.2);
const card=slots.find(s=>s.class==='DRAK_Marauder'&&s.port.childGuns?.length).port;
s=stats(marauder,{}, {[card.id]:''});assert.equal(s.guns.length,6);
// Partial shield power affects regeneration, not the installed HP pool.
const defender=ship('BANU_Defender');const shieldFull=stats(defender);
s=stats(defender,{segOff:{shield:3}});near(s.hp,shieldFull.hp);near(s.regen,1896.7*.25*.7);
s=stats(defender,{segOff:{shield:4}});assert.equal(s.regen,0);
s=stats(defender,{grpOff:{shield:true}});assert.equal(s.hp,0);assert.equal(s.regen,0);
// Extra installed shields contribute reserve HP but not extra active regen.
const valk=stats(ship('ANVL_Valkyrie'));const valkShields=slots.filter(s=>s.class==='ANVL_Valkyrie'&&s.port.category==='shieldgenerator');
assert.equal(valkShields.length,4);
const shield=db.shields.find(s=>s.class.toLowerCase()===valkShields[0].port.component.scKey);
near(valk.regen,2*shield.regen);
// Verify every capacitor-bearing weapon over a power-ratio grid.
let cycles=0;
for(const c of db.weapons.filter(c=>c.capAmmo>0&&c.capRegen>0&&c.rpm>0)){
  let previous=0;ctx.__weapon=c;
  for(const ratio of [0,.1,.25,.5,.75,1]){
    ctx.__ratio=ratio;const out=vm.runInContext('capacitorCycle(__weapon,__ratio)',ctx);
    assert.ok(Number.isFinite(out.dps)&&out.dps>=previous-1e-8,c.class);
    assert.ok(out.dps<=c.dps+1,c.class);previous=out.dps;cycles++;
  }
}
console.log(`${db.ships.length} finite fits, ${matched} source power matches, ${gen} generation matches, ${cycles} capacitor cases; partial/OFF, shield regen, slot repairs passed.`);

// Independent pinned extractor aggregates, not copies of db.json fields.
const sourceStock=JSON.parse(fs.readFileSync(path.join(root,'tests/source_stock.json')));
assert.equal(db.meta.sourceCommit,sourceStock.sourceCommit);
const sourceDiff=[];
for(const hull of db.ships){
 const expected=sourceStock.ships[hull.class];assert.ok(expected,hull.class);
 const actual=stats(hull);
 for(const key of ['pilotBurst','turretBurst','hp','regen','cooling']){
  if(Math.abs((actual[key]||0)-expected[key])>0.01)sourceDiff.push({ship:hull.class,key,actual:actual[key],expected:expected[key]});
 }
}
const known=JSON.parse(fs.readFileSync(path.join(root,'tests/source_differences.json')));
assert.deepEqual(JSON.parse(JSON.stringify(sourceDiff)),known.differences,'New or changed source/model difference needs review');
console.log(`${db.ships.length} pinned source comparisons: total burst and cooling match all; ${known.differences.length} explicitly tracked split-DPS/shield differences, not in-game verified.`);
const tac=stats(ship('MISC_Starlancer_TAC'));
near(tac.pilotBurst,18866);near(tac.turretBurst,14102.2);assert.equal(tac.guns.length,14);assert.equal(tac.mslCount,28);

const tiburon=stats(ship('AEGS_Tiburon'));
near(tiburon.dpsBurst,32000.4);assert.ok(tiburon.guns.every(w=>w.class!=='HRST_LaserBeam_Tiburon'));
assert.equal(slots.filter(s=>s.class==='AEGS_Tiburon'&&s.port.category==='special_weapon').length,1);
assert.ok(vm.runInContext("optionsFor('weapon',10).every(w=>w.class!=='HRST_LaserBeam_Tiburon')",ctx));

// The compact readouts distinguish missing, zero, off and partial output.
ctx.__hull = marauder;
const readout = () => vm.runInContext('pwrReadouts(fitStats({ uncapped: true }), __hull)',ctx);
const withCoolers = stats(marauder);
assert.ok(withCoolers.perCooler.length >= 2);
near(withCoolers.coolingMax, withCoolers.cooling);
assert.equal(readout().coolingPct, 100);
assert.equal(readout().axis, 'X');
const bothOff = Object.fromEntries(withCoolers.perCooler.map(c => [c.slotId, true]));
stats(marauder,{coolerOff:bothOff,segOff:{radar:4}});
assert.equal(readout().coolingPct, 0);
assert.equal(readout().aim, '꺼짐');
stats(marauder,{coolerOff:{[withCoolers.perCooler[0].slotId]:true}});
assert.ok(readout().coolingPct > 0 && readout().coolingPct < 100);
assert.equal(vm.runInContext('pwrReadouts({ cooling: 0, coolingMax: 0, radars: [] }, {}).coolingPct', ctx),null);
assert.equal(vm.runInContext('pwrReadouts({ cooling: 0, coolingMax: 0, radars: [] }, { cs: { X: null, Y: 0, Z: null } }).cs', ctx),0);
assert.equal(vm.runInContext('pwrNumber(null)', ctx),'—');
assert.equal(vm.runInContext('pwrNumber(0)', ctx),'0');

// Active PWR budget uses installed generation, leaving the old max-demand
// evaluation available for source comparisons and fitting optimizer decisions.
const active = (hull, state = null, equip = {}) => {
  stats(hull, {}, equip);
  ctx.__saved = state;
  return vm.runInContext('pwr=restorePwr(__saved); fitStats()',ctx);
};
// Scramble the installed row order and vary the budget to prove the preset's
// priority is explicit, including both coolers, and utilities come last.
const expectedOrder = ['radar','shield','weapon','lifeSupport','cooler:a','cooler:b','engine','utility'];
ctx.__priorityRows = ['utility','weapon','engine','shield','radar','cooler:a','cooler:b','lifeSupport'].map(key => ({key,target:1,steps:[1],cost:n=>n}));
for (let budget = 0; budget <= expectedOrder.length; budget++) {
  ctx.__budget = budget;
  const { units, requested } = vm.runInContext('planPwr(__priorityRows, __budget, false)',ctx);
  assert.equal(requested,expectedOrder.length);
  assert.deepEqual(expectedOrder.filter(key => units[key] === 1),expectedOrder.slice(0,budget));
}
// Coolers fill in displayed slot order, rather than sharing pips or sorting slot IDs.
ctx.__priorityRows = ['cooler:z-first','cooler:a-second'].map(key => ({key,target:3,steps:[1,2,3],cost:n=>n}));
const coolerPlan = (budget, manual = false) => {
  ctx.__budget = budget; ctx.__manual = manual;
  return Object.values(vm.runInContext('planPwr(__priorityRows, __budget, __manual).units',ctx));
};
assert.deepEqual(coolerPlan(2),[2,0]);
assert.deepEqual(coolerPlan(4),[3,1]);
assert.deepEqual(coolerPlan(2,true),[1,1]); // unchanged over-budget manual fallback
// A remaining pip can go to the next group if the higher-priority group lacks
// enough pips to reach its first selectable operating level.
ctx.__priorityRows = [{key:'radar',target:2,steps:[2],cost:n=>n}, {key:'shield',target:2,steps:[1,2],cost:n=>n}];
assert.equal(vm.runInContext('planPwr(__priorityRows,1,false).units.shield',ctx),1);
let budgetedCount = 0;
for (const hull of db.ships) {
  const actual = active(hull);
  const max = stats(hull);
  assert.ok(actual.power <= actual.avail + 1e-7, hull.name);
  near(actual.maxDemand,max.power);
  assert.equal(actual.short,0);
  assert.equal(actual.pwrManual,false);
  if (max.short) budgetedCount++;
  else {
    near(actual.power,max.power); near(actual.dps,max.dps); near(actual.regen,max.regen);
  }
}
assert.ok(budgetedCount > 100);
const titan = ship('AEGS_Avenger_Titan');
const automatic = active(titan);
assert.equal(automatic.avail,15);
near(automatic.maxDemand,25.1);
near(automatic.power,14.1);
const cols = (f) => ['radar','shield','weapon','lifeSupport','coolers','engine'].map(k => f.perGroup[k].units);
assert.deepEqual(cols(automatic),[5,6,4,0,0,0]);
assert.equal(automatic.perGroup.weapon.maxUnits,4);
assert.equal(automatic.pwrMissing,true); // No minimum is reserved for engines or life support.
// Reject raises at the limit, then let the user move pips without altering other groups.
assert.equal(vm.runInContext('editPwrColumn("engine",false,{k:1,repeat:false})',ctx),false);
assert.deepEqual(cols(vm.runInContext('fitStats()',ctx)),cols(automatic));
assert.equal(vm.runInContext('editPwrColumn("shield",false,{k:4,repeat:false})',ctx),true);
assert.deepEqual(cols(vm.runInContext('fitStats()',ctx)),[5,4,4,0,0,0]);
assert.equal(vm.runInContext('editPwrColumn("engine",false,{k:2,repeat:false})',ctx),true);
const manual = vm.runInContext('fitStats()',ctx);
near(manual.power,automatic.power);
assert.equal(manual.pwrManual,true);
assert.deepEqual(cols(manual),[5,4,4,0,0,2]);
near(manual.dps,automatic.dps);
assert.ok(manual.regen<automatic.regen);
// Server/local use the same serialized power state. Off/on retains the value.
assert.equal(vm.runInContext('editPwrColumn("weapon",false,{toggle:true})',ctx),true);
assert.equal(vm.runInContext('fitStats().perGroup.weapon.units',ctx),0);
const saved = vm.runInContext('JSON.parse(JSON.stringify(savedPwr()))',ctx);
assert.equal(active(titan,saved).perGroup.weapon.units,0);
assert.equal(vm.runInContext('editPwrColumn("weapon",false,{toggle:true})',ctx),true);
assert.deepEqual(cols(vm.runInContext('fitStats()',ctx)),cols(manual));
assert.deepEqual(cols(active(titan)),cols(automatic));
const replacedPlant = slots.find(s=>s.slug===titan.slug && /powerplant/i.test(s.port.category)).port;
const smallerPlant = db.powerplants.filter(c=>c.size===replacedPlant.maxSize && Number.isFinite(c.pwGen)).sort((a,b)=>a.pwGen-b.pwGen)[0];
const reduced = active(titan,null,{[replacedPlant.id]:smallerPlant.class});
assert.ok(reduced.avail<15 && reduced.power<=reduced.avail);
assert.deepEqual(cols(reduced),[5,6,2,0,0,0]);
const strongerPlant = db.powerplants.find(c=>c.name==='JS-300' && c.size===replacedPlant.maxSize);
const stronger = active(titan,null,{[replacedPlant.id]:strongerPlant.class});
assert.deepEqual(cols(stronger),[5,6,4,1,1,0]);
assert.deepEqual(Array.from(stronger.perCooler,c=>c.units),[1,0]);
const none = active(titan,null,{[replacedPlant.id]:''});
assert.equal(none.avail,0); assert.equal(none.power,0); assert.equal(none.pwrMissing,true);
assert.equal(none.hp,0); assert.equal(none.dps,0);
// A displayed zero gets the reason from this fit, never a changed DPS value.
const firepowerNote = f => {
  ctx.__firepowerFit = f;
  return vm.runInContext('firepowerPowerNote(__firepowerFit)',ctx);
};
near(automatic.dps,2745.2309734513274);
near(automatic.dpsBurst,4593.2);
assert.equal(firepowerNote(automatic),'');
const noWeaponPips = active(titan,{groupUnits:{radar:5,shield:6,weapon:0}});
assert.equal(noWeaponPips.dps,0);
assert.equal(noWeaponPips.dpsBurst,0);
assert.match(firepowerNote(noWeaponPips),/무기에 배분된 전력이 없어요/);
assert.match(firepowerNote(none),/발전량이 0핍/);
assert.equal(firepowerNote(manual),'');
const weaponsOff = active(titan,saved);
assert.equal(weaponsOff.dps,0);
assert.equal(weaponsOff.dpsBurst || 0,0);
assert.match(firepowerNote(weaponsOff),/무기 전원이 꺼져 있어요/);
const unarmed = db.ships.find(hull => active(hull).perGroup.weapon.maxUnits === 0);
assert.ok(unarmed);
const unarmedFit = active(unarmed);
assert.equal(unarmedFit.dps,0);
assert.equal(firepowerNote(unarmedFit),'');
assert.equal(firepowerNote(active(ship('AEGS_Javelin'))),'');
const legacy = active(titan,{segOff:{shield:5},grpOff:{radar:true},coolerSegs:{},coolerOff:{},poolSel:2});
assert.equal(legacy.pwrManual,true);
assert.equal(legacy.perGroup.radar.units,0);
assert.equal(legacy.perGroup.shield.units,1);
assert.ok(legacy.power<=legacy.avail);
console.log(`${budgetedCount} underpowered stock fits now capped; priority, lower/zero generation, manual budget, legacy and save/reset passed.`);

// Clicking a high empty cell fills only the affordable cells in that column.
const edit = expr => vm.runInContext(expr, ctx);
const now = () => edit('fitStats()');
active(titan);
assert.equal(edit('editPwrColumn("engine",false,{k:4,fillToFit:true})'),false);
assert.equal(now().pwrManual,false);
assert.deepEqual(cols(now()),cols(automatic));
assert.equal(edit('editPwrColumn("shield",false,{k:4,fillToFit:true})'),true);
assert.equal(edit('editPwrColumn("engine",false,{k:4,fillToFit:true})'),true);
assert.deepEqual(cols(now()),[5,4,4,0,0,2]);
near(now().power,14.1);
assert.equal(edit('editPwrColumn("engine",false,{k:4,fillToFit:true})'),false);
assert.deepEqual(cols(now()),[5,4,4,0,0,2]);
assert.equal(edit('editPwrColumn("engine",false,{k:2,fillToFit:true})'),true);
assert.equal(now().perGroup.engine.units,1); // repeat at the current amount removes one
assert.equal(edit('editPwrColumn("radar",false,{k:2,fillToFit:true})'),true);
assert.equal(now().perGroup.radar.units,2); // a lower cell still lowers directly
assert.equal(edit('editPwrColumn("engine",false,{k:3,fillToFit:true})'),true);
assert.equal(now().perGroup.engine.units,3); // stop at the requested cell, not available max

// Coolers use the same pointer behavior; an unsuccessful request must leave OFF intact.
active(titan);
ctx.__cooler = now().perCooler[0].slotId;
assert.equal(edit('editPwrColumn(__cooler,true,{toggle:true})'),true);
assert.equal(edit('editPwrColumn(__cooler,true,{k:3,fillToFit:true})'),false);
assert.equal(now().perCooler.find(c => c.slotId === ctx.__cooler).off,true);
assert.equal(edit('editPwrColumn("shield",false,{k:5})'),true);
assert.equal(edit('editPwrColumn(__cooler,true,{k:3,fillToFit:true})'),true);
assert.equal(now().perCooler.find(c => c.slotId === ctx.__cooler).units,1);
near(now().power,14.1);

// The last cell on a fractional weapon pool does not require a full spare pip.
ctx.__plantSlot = replacedPlant;
const titanPlant = edit('findComp("power", matchDefault("power", __plantSlot.component))');
const ratedPower = titanPlant.pwGen;
try {
  titanPlant.pwGen = 14.2;
  active(titan,{groupUnits:{radar:5,shield:6,weapon:3}});
  near(now().power,14);
  assert.equal(edit('editPwrColumn("weapon",false,{k:4,fillToFit:true})'),true);
  assert.equal(now().perGroup.weapon.units,4);
  near(now().power,14.1);
} finally {
  titanPlant.pwGen = ratedPower;
}
console.log('Upper-cell filling, no-budget rejection, removal, coolers and fractional draw passed.');
