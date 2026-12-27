const assert = require('node:assert/strict');
const {webcrypto} = require('node:crypto');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.join(__dirname, '../public');
const read = p => fs.readFileSync(path.join(root,p), 'utf8');
const api = require('../public/alpha5_fitting_inputs');
const raw = read('db.json'), db = JSON.parse(raw), overlay = JSON.parse(read('fitting_inputs_alpha5.json'));
const by = (d,g,k) => d[g].find(x => x.class === k);
const result = api.applyVerified(db,overlay);
assert.notEqual(result,db);
assert.equal(result.meta.gameVersion,db.meta.gameVersion);
assert.deepEqual(result.meta.fittingInputsAlpha5.counts,{weapons:128,shields:65,missiles:64,racks:4});
for (const group of ['ships','turrets','powerplants','radars','coolers','qds']) assert.equal(result[group],db[group]);
for (const [group,rows] of Object.entries(overlay.groups)) {
  for (const base of db[group]) {
    const actual = by(result,group,base.class), expected = rows[base.class];
    assert.equal(actual.class,base.class);
    assert.equal(actual.size,base.size);
    if (!expected) {assert.equal(actual,base); continue;}
    assert.equal(actual.alpha5Input.id,expected.id);
    for (const key of Object.keys(base).filter(k => !Object.hasOwn(expected.fields,k))) assert.deepEqual(actual[key],base[key],`${group}/${base.class} ${key}`);
    assert.equal(actual.pranges,base.pranges);
  }
}
const panther=by(result,'weapons','KLWE_LaserRepeater_S3');
assert.equal(panther.dps,1470.5); assert.equal(panther.alpha,117.64); assert.equal(panther.rpm,750); assert.equal(panther.sustain,751.53);
const tarantula=by(result,'weapons','GATS_BallisticCannon_S3');
assert.equal(tarantula.dps,983.67); assert.equal(tarantula.sustain,337.8);
assert.equal(tarantula.alpha5Input.crosscheck,'crosschecked_burst_only');
assert.equal(by(result,'weapons','RSI_Meteor_LaserRepeater_S5'),by(db,'weapons','RSI_Meteor_LaserRepeater_S5'));
assert.equal(by(result,'weapons','GLSN_LaserRepeater_S3').modes[0].name,'Sequence');
assert.equal(by(result,'weapons','HRST_LaserScatterGun_S3').alpha,2734.24);
assert.equal(by(result,'weapons','RPOD_S1_HRST_6x_S1'),by(db,'weapons','RPOD_S1_HRST_6x_S1'),'rocket is fully held');
const bulwark=by(result,'shields','SHLD_BASL_S01_Bulwark_SCItem');
assert.equal(bulwark.hp,2527); assert.equal(bulwark.regen,533);assert.equal(bulwark.absorption.Physical.Maximum,.8);
const marksman=by(result,'missiles','MISL_S01_IR_BEHR_Marksman');
assert.equal(marksman.damage,1592.5);assert.deepEqual(marksman.alpha5Input.damageByType,{Physical:1592.5});
for (const change of [
  z=>z.meta.baseCommit='newer',
  z=>z.meta.build='5.0.0-PTU.13468618',
  z=>z.groups.weapons.KLWE_LaserRepeater_S3.size=2,
  z=>z.groups.shields.SHLD_BASL_S01_Bulwark_SCItem.fields.absorption.Physical.Maximum=1.1,
  z=>z.groups.weapons.KLWE_LaserRepeater_S3.fields.pw=999,
  z=>z.groups.weapons.GATS_BallisticCannon_S3.fields.sustain=749.88,
  z=>z.groups.weapons.KLWE_LaserRepeater_S3.crosscheck='crosschecked_burst_only',
  z=>z.groups.weapons.KLWE_LaserRepeater_S3.fields.alphaRaw.Energy=1,
  z=>z.groups.missiles.MISL_S01_IR_BEHR_Marksman.fields.damage=1,
  z=>z.meta.url='https://example.com/',
  z=>z.groups.racks.MRCK_S10_RSI_Polaris_Torpedo_lb.fields.missiles=8,
  z=>delete z.groups.racks.MRCK_S10_RSI_Polaris_Torpedo_rb,
]) {
  const bad=structuredClone(overlay);change(bad);assert.equal(api.applyVerified(db,bad),db,'any failed check holds the whole overlay');
}
const newBase={...db,meta:{...db.meta,gameVersion:'5.0.0-LIVE.13468618'}};
assert.equal(api.applyVerified(newBase,overlay),newBase);

const ctx=vm.createContext({console,window:{},document:{getElementById:()=>null,addEventListener(){}},__db:result,__panther:panther});
vm.runInContext(read('app.js').replace(/\binit\(\);\s*$/,''),ctx);
vm.runInContext('DB=__db; buildWeaponAliases();',ctx);
assert.equal(vm.runInContext('weaponByClass("KLWE_LaserRepeater_S3_mr01").dps',ctx),1470.5);
const cy=vm.runInContext('capacitorCycle(__panther,1)',ctx);
assert.ok(Math.abs(cy.dps-panther.sustain)<.02);
const slots=JSON.parse(read('ship_slots.json')).slots;
let changed=0;
function stock(x,d) {
  ctx.__db=d; ctx.__ship=x.slug;ctx.__ports=slots.filter(s=>s.slug===x.slug).map(s=>s.port);
  return vm.runInContext('DB=__db; buildWeaponAliases(); curShip=__ship; FY=__ports; build={};pwr=defaultPwr();fitStats()',ctx);
}
for (const x of db.ships) {
  const old=stock(x,db), now=stock(x,result);
  for (const k of ['power','output','cooling','heat','qdspeed']) assert.equal(now[k],old[k],`${x.class} ${k}`);
  if (x.class==='RSI_Polaris') assert.equal(now.mslCount,old.mslCount-4);
  else assert.equal(now.mslCount,old.mslCount,x.class);
  assert.equal(now.guns.map(x=>x.class).join('|'),old.guns.map(x=>x.class).join('|'),x.class);
  for (const k of ['dps','hp','regen','mslDmg']) {
    if (old[k] == null) assert.equal(now[k],old[k],`${x.class} ${k} has no new guessed value`);
    else assert.ok(Number.isFinite(now[k]),`${x.class} ${k} must stay finite`);
  }
  if (['dps','hp','regen','mslDmg'].some(k=>old[k]!==now[k])) changed++;
}
assert.ok(changed>0);
(async()=>{
  assert.ok(await api.verifiedBaseline(raw,webcrypto));
  const nextRaw=raw.replace(`"generated": "${db.meta.generated}"`,'"generated": "2027-01-01T01:02:03Z"');
  const nextDb=JSON.parse(nextRaw);
  const live=await api.apply(nextDb,nextRaw,overlay,webcrypto);
  assert.equal(live.meta.generated,'2027-01-01T01:02:03Z');
  assert.deepEqual(live.meta.fittingInputsAlpha5.counts,{weapons:128,shields:65,missiles:64,racks:4});
  const badRaw=nextRaw.replace('Aegis Avenger Stalker','Changed fit data');
  assert.notEqual(badRaw,nextRaw);
  const badDb=JSON.parse(badRaw);
  assert.equal(await api.apply(badDb,badRaw,overlay,webcrypto),badDb);
  assert.ok(!(await api.verifiedBaseline(nextRaw.replace('2027-01-01T01:02:03Z','not-a-timestamp'),webcrypto)));
  assert.ok(!(await api.verifiedBaseline(raw+'\n',webcrypto)));
  assert.ok(!(await api.verifiedBaseline(raw,{})));
  const slotRaw=read('ship_slots.json'), oldSlots=JSON.parse(slotRaw);
  assert.equal(await api.applyStockSlots(oldSlots,slotRaw+' ',result,webcrypto),oldSlots);
  assert.equal(await api.applyStockSlots(oldSlots,slotRaw,db,webcrypto),oldSlots);
  const newSlots=await api.applyStockSlots(oldSlots,slotRaw,result,webcrypto);
  assert.equal(newSlots.alpha5StockShip,'misc-razor-ex');
  const diffs=newSlots.slots.filter((r,i)=>r!==oldSlots.slots[i]);
  assert.equal(diffs.length,6);
  assert.deepEqual(newSlots.slots.map(r=>r.port.id),oldSlots.slots.map(r=>r.port.id));
  ctx.__db=result; ctx.__ports=newSlots.slots.filter(r=>r.slug==='misc-razor-ex').map(r=>r.port);
  const razor=vm.runInContext('DB=__db; buildWeaponAliases(); curShip="misc-razor-ex"; FY=__ports; build={};pwr=defaultPwr();fitStats()',ctx);
  assert.equal(razor.dpsBurst,2419.2); assert.equal(razor.dps,1120); assert.equal(razor.hp,2625);
  assert.equal(razor.avail,13);
  const overridden=vm.runInContext('build={[FY.find(p=>p.category==="shieldgenerator").id]:"SHLD_YORM_S01_Targa_SCItem"}; fitStats()',ctx);
  assert.equal(overridden.hp,by(result,'shields','SHLD_YORM_S01_Targa_SCItem').hp);
  console.log(`${db.ships.length} fitting hulls finite: ${changed} show selected balance-input changes; power, cooling and QD unchanged; only Polaris rack count changes`);
})().catch(e=>{console.error(e);process.exitCode=1;});
