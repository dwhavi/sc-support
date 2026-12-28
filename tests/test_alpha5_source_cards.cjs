const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const root = path.join(__dirname,'../public'), read = p => fs.readFileSync(path.join(root,p),'utf8');
const ctx = vm.createContext({window:{}, document:{addEventListener(){},getElementById(){return null;}}});
vm.runInContext(read('app.js').replace(/\binit\(\);\s*$/, ''), ctx);
vm.runInContext(read('codex.js').replace(/\}\)\(\);\s*$/, 'window.fixt={pfItems,pf5Stats,pfUse5,equipment5Details,newVehicles,vehicle5Details};})();'),ctx);
const t=ctx.window.fixt, p=JSON.parse(read('personal_alpha5.json')), e=JSON.parse(read('equipment_alpha5.json'));
const legacy=JSON.parse(read('personal.json'));
// 기본 개인화기 DB 가 5.0 으로 재생성되어 personal_alpha5 는 이제 표시하지 않는다.
// 보조 자료 자체는 예전 기본 DB 위에서 그대로 동작해야 한다(되돌림·검토용).
const OLD='4.10.3-LIVE.13165946';
assert(!t.pfUse5(p.meta.build,legacy.meta.version));
assert(t.pfUse5(p.meta.build,OLD));
assert(!t.pfUse5(p.meta.build,'5.0.0-LIVE.13468618'));
assert(!t.pfUse5('5.0.0-PTU.13468618',legacy.meta.version));
// 5.0 기본 DB 에 Model-K2·Hellion 이 이미 들어 있어 보조 자료는 더하지 않는다.
assert.equal(t.pfItems(legacy.items,p).length,legacy.items.length);
assert.ok(legacy.items.some(r=>r.n==='Model-K2 Rifle'&&r.n===legacy.items.find(x=>x.n==='Model-K2 Rifle').n));
assert.equal(t.pfItems([...legacy.items,{n:'Later model',vn:['Model K2 Rifle']}],p).length,legacy.items.length+1);
// 5.0 기본 DB 가 K2 수치를 직접 갖는다. 보조 자료는 이 기본 DB 에서 더하지 않고
// 별도 수치 문구도 만들지 않는다(대체됨).
const k2=t.pfItems(legacy.items,p).find(r=>String(r.cn).startsWith('asad_rifle_energy_01'));
assert.equal(k2.d,16.5);
assert.equal(k2.r,560);
assert.equal(k2.c,55);
assert.equal(t.pf5Stats(k2,p),'');
assert(!t.pfUse5(e.meta.build,JSON.parse(read('db.json')).meta.gameVersion),'equipment overlay hidden on the 5.0 base');
const eq=t.equipment5Details({kind:'weapon',raw:{class:'KLWE_LaserRepeater_S3'}},e,OLD);
assert.match(eq,/버스트 DPS.*1,470\.5/);
assert.match(eq,/피팅 계산은 4\.10\.3-LIVE\.13165946 기준/);
assert.equal(t.equipment5Details({kind:'ship',raw:{class:'KLWE_LaserRepeater_S3'}},e,OLD),'');
console.log('5.0 source cards show exact provenance and do not feed fitting or personal DPS ranks');
const ships = JSON.parse(read('vehicles_alpha5.json'));
const liveShips = t.newVehicles(JSON.parse(read('db.json')).ships, ships);
assert.equal(liveShips.length, 5);
assert.equal(t.newVehicles([{name:'MISC PELICAN',class:'else'}], ships).length, 4);
assert.equal(liveShips.filter(r=>r.ground).length, 4);
const pelican=t.vehicle5Details({raw:liveShips.find(r=>r.name==='MISC Pelican')},ships);
assert.match(pelican,/화물 그리드.*미확인/);
assert.doesNotMatch(pelican,/cxFit/);
const verdict=t.pfItems(legacy.items,p).filter(r=>r.n==='Verdict LMG');
assert.equal(verdict.length,1);
assert.equal(t.pf5Stats(verdict[0],p),'');
