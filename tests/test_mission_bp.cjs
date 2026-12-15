// node tests/test_mission_bp.cjs — 미션도감 청사진 검색 회귀 테스트 (실제 missions.json 사용).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const B = require('../public/mission_bp.js');
const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../public/missions.json')));
const idx = B.buildIndex(data.items);
// 1) 색인: 청사진 수는 데이터의 고유 이름 수와 같고(NBSP 정리 후), 모든 미션 참조가 유효하다.
const uniq = new Set(data.items.flatMap(m => (m.bp || []).map(b => B.norm(b.n))));
assert.equal(idx.length, uniq.size);
assert.ok(idx.length > 600);
idx.forEach(e => e.missions.forEach(r => assert.ok((data.items[r.mi].bp || []).some(b => B.norm(b.n) === e.key))));
// 2) 영문 검색: 정확히 일치가 맨 앞, 부분 일치도 된다.
const r1 = B.search(idx, 'monde arms');
assert.equal(r1[0].key, 'monde arms');
assert.ok(r1.length >= 2);
assert.ok(B.search(idx, 'MONDE').length >= 4);
// 3) NBSP/대소문자 무시.
assert.ok(B.search(idx, 'lynx legs').some(e => e.key === 'lynx legs'));
// 4) 한글 보조어 검색.
assert.ok(B.search(idx, '헬멧').length > 5);
assert.ok(B.search(idx, '헬멧').every(e => /helmet/.test(e.key)));
assert.ok(B.search(idx, '저격').some(e => /sniper/.test(e.key)));
// 5) 빈 검색어/없는 이름은 빈 결과. 확률 없는 항목은 max=null(추정 안 함).
assert.equal(B.search(idx, '').length, 0);
assert.equal(B.search(idx, 'zzzz-no-such').length, 0);
idx.forEach(e => { if (e.max != null) assert.ok(e.max >= 0 && e.max <= 1.0001); });
console.log('test_mission_bp OK', idx.length, 'blueprints');
