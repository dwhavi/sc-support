// 미션도감 청사진 검색 로직(순수 함수). 브라우저(window.MissionBp)와 node 테스트 양쪽에서 사용.
(function (root) {
  const norm = s => String(s == null ? '' : s).replace(/[\u00a0\u2018\u2019\u201c\u201d]/g, m => (m === '\u00a0' ? ' ' : (m < '\u201c' ? "'" : '"'))).replace(/\s+/g, ' ').trim().toLowerCase();
  // 청사진 이름은 게임 데이터상 영문뿐이라, 이름에 들어가는 일반 단어만 한글 검색어를 붙인다(번역 데이터 아님, 검색 보조용).
  const KO_TERMS = {
    helmet: '헬멧', arms: '팔 암 암즈', legs: '다리 레그 레그스', core: '몸통 코어 흉갑', backpack: '백팩 배낭', undersuit: '언더슈트',
    magazine: '탄창 매거진', sniper: '저격 스나이퍼', shotgun: '샷건 산탄총', rifle: '라이플 소총', pistol: '권총 피스톨', smg: '기관단총',
    cannon: '캐논 대포', gatling: '개틀링', repeater: '리피터', scattergun: '스캐터건', laser: '레이저', ballistic: '실탄 발리스틱',
    scraper: '스크레이퍼', module: '모듈', lmg: '경기관총', knife: '칼 나이프', grenade: '수류탄', launcher: '런처 발사기', railgun: '레일건',
    battery: '배터리', armor: '아머 갑옷', mining: '채광', salvage: '샐비지'
  };
  function koTags(name) {
    const out = [];
    norm(name).split(/[^a-z0-9]+/).forEach(w => { if (KO_TERMS[w]) out.push(KO_TERMS[w]); });
    return out.join(' ');
  }
  // items: missions.json items. 반환: [{name, key, hay, missions:[{mi, ch:[...]}], max, min}]
  function buildIndex(items) {
    const map = new Map();
    items.forEach((m, mi) => (m.bp || []).forEach(b => {
      const key = norm(b.n); if (!key) return;
      let e = map.get(key);
      if (!e) { e = { name: String(b.n).replace(/\u00a0/g, ' ').trim(), key, hay: key + ' ' + koTags(b.n), missions: [], max: null, min: null }; map.set(key, e); }
      const ch = Array.isArray(b.ch) ? b.ch : null;
      e.missions.push({ mi, ch });
      if (ch && ch.length) {
        const hi = Math.max.apply(null, ch), lo = Math.min.apply(null, ch);
        if (e.max == null || hi > e.max) e.max = hi;
        if (e.min == null || lo < e.min) e.min = lo;
      }
    }));
    return [...map.values()];
  }
  // 검색: 공백으로 나눈 모든 단어가 (영문 이름 + 한글 보조어)에 포함. 이름이 검색어로 시작하는 항목을 앞에 둔다.
  function search(index, q) {
    const toks = norm(q).split(' ').filter(Boolean);
    if (!toks.length) return [];
    const nq = toks.join(' ');
    return index.filter(e => toks.every(t => e.hay.includes(t)))
      .sort((a, b) => (b.key === nq) - (a.key === nq) || (b.key.startsWith(nq)) - (a.key.startsWith(nq)) || b.missions.length - a.missions.length || a.name.localeCompare(b.name));
  }
  const api = { norm, koTags, buildIndex, search };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MissionBp = api;
})(typeof window !== 'undefined' ? window : globalThis);
