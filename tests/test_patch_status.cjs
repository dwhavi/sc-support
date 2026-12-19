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
async function render(version, response) {
  const nodes = {patchSummary: element(), patchInfo: element()};
  const document = { getElementById: id => nodes[id], addEventListener() {}, createElement: element };
  const ctx = vm.createContext({ window: {}, document, documentVersion: version, fetch: response });
  vm.runInContext(app, ctx);
  await vm.runInContext('DB = {meta:{gameVersion:documentVersion}}; loadPatchStatus()', ctx);
  return nodes;
}
(async () => {
  const response = async () => ({ok: true, json: async () => patch});
  const {patchSummary, patchInfo} = await render(older, response);
  assert.equal(patchSummary.textContent, `LIVE ${patch.liveVersion} · 피팅 데이터 버전 다름`);
  assert.match(patchInfo.children[0].textContent, /현재 불러온 DB 기준/);
  assert.equal(patchInfo.children[1].textContent, `공식 LIVE 출시 빌드: ${patch.liveClientBuild} (${patch.checkedAt})`);
  assert.equal(patchInfo.children[2].textContent, `현재 피팅 데이터: ${older}`);
  assert.deepEqual(patchInfo.children.slice(-2).map(p => p.children[0].href), [patch.sourceUrl, patch.spectrumUrl]);
  const match = await render(patch.liveClientBuild, response);
  assert.match(match.patchSummary.textContent, /피팅 데이터 일치/);
  assert.doesNotMatch(match.patchInfo.children[0].textContent, /현재 불러온 DB 기준/);
  const error = await render(older, async () => ({ok: false,status: 503}));
  assert.equal(error.patchSummary.textContent, `계산 데이터: ${older}`);
  console.log('LIVE patch and fitting data version checks passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
