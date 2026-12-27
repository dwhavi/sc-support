const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const publicDir = path.join(__dirname, '../public');
const app = fs.readFileSync(path.join(publicDir, 'app.js'), 'utf8').replace(/\binit\(\);\s*$/, '');
const patch = JSON.parse(fs.readFileSync(path.join(publicDir, 'patch-status.json')));
const older = '4.9.0-LIVE.12232306';
function element() {
  return { children: [], classList: { toggle() {} }, append(x) { this.children.push(x); }, replaceChildren() { this.children = []; } };
}
async function render(version, response, overlay=null) {
  const nodes = {patchSummary: element(), patchInfo: element()};
  const document = { getElementById: id => nodes[id], addEventListener() {}, createElement: element };
  const ctx = vm.createContext({ window: {}, document, documentVersion: version, overlay, fetch: response });
  vm.runInContext(app, ctx);
  await vm.runInContext('DB = {meta:{gameVersion:documentVersion,fittingInputsAlpha5:overlay}}; loadPatchStatus()', ctx);
  return nodes;
}
(async () => {
  const response = async () => ({ok: true, json: async () => patch});
  const {patchSummary, patchInfo} = await render(older, response);
  assert.equal(patchSummary.textContent, `LIVE ${patch.liveVersion} · 피팅 데이터 버전 다름`);
  assert.match(patchInfo.children[0].textContent, /현재 불러온 DB 기준/);
  assert.equal(patchInfo.children[1].textContent, `공식 LIVE 클라이언트: ${patch.liveClientBuild} (${patch.checkedAt})`);
  assert.equal(patchInfo.children[4].textContent, `현재 피팅 데이터: ${older}`);
  assert.deepEqual(patchInfo.children.slice(-3).map(p => p.children[0].href), [patch.sourceUrl, patch.spectrumUrl, patch.hotfixUrl]);
  const match = await render(patch.liveClientBuild, response);
  assert.match(match.patchSummary.textContent, /피팅 데이터 일치/);
  assert.doesNotMatch(match.patchInfo.children[0].textContent, /현재 불러온 DB 기준/);
  const mixed = await render(older,response,{build:patch.verifiedFittingHotfix.base,burstOnly:40,counts:{weapons:128,shields:65,missiles:64,racks:4}});
  const lines = mixed.patchInfo.children.map(x=>x.textContent||'').join('\n');
  assert.match(mixed.patchSummary.textContent,/일부 반영/);
  assert.match(lines,/13486822.*원본과 수치가 같습니다/);
  assert.match(lines,/Polaris.*랙당 7발, 총 28발/);
  assert.match(lines,/기본 LIVE 서버: 5.0.0-LIVE.13468618/);
  assert.match(lines,/피팅 기본 DB: 4.9.0-LIVE.12232306/);
  const error = await render(older, async () => ({ok: false,status: 503}));
  assert.equal(error.patchSummary.textContent, `계산 데이터: ${older}`);
  console.log('LIVE patch and fitting data version checks passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
