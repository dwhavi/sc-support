// Read-only Star Codex search. This module does not use fitting, accounts, saves or market data.
(function () {
  'use strict';
  const BUILD = '5.0.0-LIVE.13468618';
  const SNAPSHOT = '5.0.205.33738';
  const SOURCE = 'https://github.com/voidput/sc-gamedata-dumps/releases/tag/5.0.205.33738';
  const SECTIONS = { all: '전체', armor: '방어구·의류', fps: 'FPS 장비·소비품', mining: '채광 장비·광물' };
  const KINDS = {
    armor: '방어구', clothing: '의류', tool: '휴대 도구', deployable: '설치형 장비', medical: '의료 소모품',
    food: '음식', drink: '음료', magazine: '탄창·배터리', optic: '조준경', barrel: '총구 부착물',
    underbarrel: '하단 부착물', attachment: '도구 부착물', active: '능동 채광 모듈', passive: '수동 채광 모듈',
    vehicleModule: '차량 채광 모듈', gadget: '채광 가젯', laser: '채광 레이저', ore: '광석', gem: '보석', material: '채광 자원',
  };
  const SLOTS = { Helmet: '헬멧', Core: '몸통', Legs: '다리', Arms: '팔', Undersuit: '언더슈트',
    Backpack: '백팩', Hat: '모자', Torso_0: '이너 상의', Torso_1: '겉옷', Torso_2: '외투',
    Feet: '신발', Hands: '장갑', Eyes: '안경', Mask: '마스크', Liner: '내피', Head: '머리 장식' };
  const FACETS = {
    armor: {title:'장착 부위', all:'부위 전체', unknown:'부위 미확인', groups:[
      {label:'', keys:['Helmet','Hat','Head','Eyes','Mask','Core','Torso_0','Torso_1','Torso_2','Liner','Arms','Hands','Legs','Feet','Undersuit','Backpack']},
    ]},
    fps: {title:'FPS 파츠·소모품', all:'파츠 전체', unknown:'파츠 미확인', groups:[
      {label:'파츠·도구', keys:['optic','barrel','underbarrel','magazine','attachment','tool','deployable']},
      {label:'소모품', keys:['medical','food','drink']},
    ]},
    mining: {title:'채광 유형', all:'채광 전체', unknown:'유형 미확인', groups:[
      {label:'장비·모듈', keys:['laser','active','passive','vehicleModule','gadget','attachment']},
      {label:'광물·자원', keys:['ore','gem','material']},
    ]},
  };
  const DAMAGE = { physical: '물리', energy: '에너지', distortion: '왜곡', thermal: '열', biochemical: '생화학', stun: '기절' };
  const MODIFIERS = {
    resistanceModifier: '저항', shatterDamageModifier: '파쇄 피해', optimalChargeWindowSizeModifier: '최적 충전 구간 폭',
    optimalChargeWindowRateModifier: '최적 구간 충전율', catastrophicChargeWindowRateModifier: '과충전 구간 충전율',
    laserInstability: '레이저 불안정성',
  };
  const METHODS = { hand: '도보', vehicle: '지상 차량', ship: '함선' };
  const state = { section: 'all', facet: '', kind: '', query: '', page: 1 };
  const pageSize = 24;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : null;
  const norm = s => String(s ?? '').normalize('NFKC').toLowerCase().trim();
  const num = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 4 });
  const fmt = n => Number.isFinite(n) ? num.format(n) : '미확인';
  const signed = n => Number.isFinite(n) ? `${n > 0 ? '+' : ''}${fmt(n)}` : '미확인';
  let pending, data, mountPoint;

  function facetOf(item) {
    const config = own(FACETS, item.section);
    if (!config) return 'unknown';
    const value = item.section === 'armor' ? item.slot : item.kind;
    return config.groups.some(group => group.keys.includes(value)) ? value : 'unknown';
  }
  function facetLabel(section, facet) {
    if (facet === 'unknown') return own(FACETS, section)?.unknown || '미확인';
    return (section === 'armor' ? own(SLOTS, facet) : own(KINDS, facet)) || '미확인';
  }
  function facetOptions(items, section) {
    const config = own(FACETS, section);
    if (!config) return null;
    const counts = new Map();
    let total = 0;
    for (const item of items) {
      if (item.section !== section) continue;
      const key = facetOf(item);
      counts.set(key, (counts.get(key) || 0) + 1);
      total++;
    }
    const option = key => ({key, text:facetLabel(section,key), count:counts.get(key)});
    const groups = config.groups.map(({label,keys}) => ({label, options:keys.filter(k => counts.has(k)).map(option)}));
    if (counts.has('unknown')) groups.push({label:'',options:[option('unknown')]});
    return {title:config.title, all:{key:'',text:config.all,count:total}, groups:groups.filter(g => g.options.length)};
  }
  function label(item) {
    const manufacturer = /^consumable$/i.test(item.manufacturer || '') ? null : item.manufacturer;
    const parent = item.section === 'armor' ? own(KINDS, item.kind) : null;
    return [parent, facetLabel(item.section, facetOf(item)), manufacturer].filter(Boolean).join(' · ');
  }
  function searchIndex(item) {
    return norm([item.name, item.class, item.id, label(item), own(SECTIONS, item.section), item.kind, item.slot].join(' '));
  }
  function hits(items, {query, section, kind, facet}) {
    const words = norm(query).split(/\s+/).filter(Boolean);
    return items.filter(item => (section === 'all' || item.section === section) && (!kind || item.kind === kind)
      && (!facet || facetOf(item) === facet) && words.every(w => (item.search || searchIndex(item)).includes(w)));
  }
  function line(key, value) {
    return `<div><dt>${esc(key)}</dt><dd>${esc(value)}</dd></div>`;
  }
  function detail(item, meta) {
    const s = item.stats || {};
    let html = '';
    if (item.section === 'armor') {
      html += line('장착 부위', facetLabel(item.section, facetOf(item)));
      const t = s.temperature;
      html += line('온도 범위', Array.isArray(t) && t.length === 2 && t.every(Number.isFinite) ? `${fmt(t[0])} ~ ${fmt(t[1])} °C` : '미확인');
      html += line('내장 수납', Number.isFinite(s.storage) ? `${fmt(s.storage)} µSCU` : '미확인');
      if (item.kind === 'armor') {
        const ds = Object.entries(DAMAGE).filter(([k]) => Number.isFinite(s.damageMultiplier?.[k]));
        html += line('피해 배율 (원본)', ds.length ? ds.map(([k, n]) => `${n} ×${fmt(s.damageMultiplier[k])}`).join(' · ') : '미확인');
      }
    } else if (item.section === 'fps') {
      if (['medical', 'food', 'drink'].includes(item.kind)) html += line('아이템 부피', Number.isFinite(s.volume) ? `${fmt(s.volume)} µSCU` : '미확인');
    } else if (['active', 'passive', 'vehicleModule'].includes(item.kind)) {
      const entries = Object.entries(MODIFIERS).filter(([k]) => Array.isArray(s.modifiers?.[k]) && Number.isFinite(s.modifiers[k][0]));
      for (const [k, name] of entries) {
        const [value, mode] = s.modifiers[k];
        html += line(name, `${signed(value)} (${mode === 'multiplicative' ? '곱셈형' : '덧셈형'} · 원본 값)`);
      }
      if (!entries.length) html += line('모듈 보정', '미확인');
    } else if (item.kind === 'laser') {
      html += line('레이저 크기', Number.isFinite(s.size) ? `S${fmt(s.size)}` : '미확인');
      html += line('장착 호환·채광 출력', '미확인');
    } else if (['ore', 'gem', 'material'].includes(item.kind)) {
      const methods = Array.isArray(s.methods) ? s.methods.map(m => own(METHODS, m)).filter(Boolean) : [];
      html += line('원본에 연결된 채광 방식', methods.join(' · ') || '미확인');
    }
    if (!html) html = line('세부 효과·호환성', '미확인');
    html += line('실제 획득·재고', '미확인');
    const files = item.sources.map(id => own(meta.files, id)).filter(Boolean).join(' · ');
    html += line('원본 항목', item.class) + line('UUID', item.id) + line('데이터 파일', files || '미확인');
    return `<dl class="a5c-dl">${html}</dl>`;
  }
  function card(item, meta) {
    return `<details class="a5c-card"><summary><strong>${esc(item.name)}</strong><span>${esc(label(item))}</span>${item.sharedName ? `<span class="a5c-disambiguate">${esc(item.class)}</span>` : ''}</summary>${detail(item, meta)}</details>`;
  }
  function valid(payload) {
    if (payload?.meta?.schema !== 1 || payload.meta.build !== BUILD || payload.meta.sourceBuild !== SNAPSHOT
        || payload.meta.url !== SOURCE || !payload.meta.files || !Array.isArray(payload.items) || !payload.items.length) return false;
    const seen = new Set();
    return payload.items.every(x => {
      if (!x || !own(SECTIONS, x.section) || x.section === 'all' || (x.kind != null && typeof x.kind !== 'string')
          || typeof x.class !== 'string' || typeof x.name !== 'string' || !x.class || !x.name
          || typeof x.id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x.id)
          || !Array.isArray(x.sources) || !x.sources.length || !x.sources.every(k => own(payload.meta.files, k))) return false;
      const key = `${x.class.toLowerCase()}:${x.id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  function load() {
    if (!pending) pending = fetch('catalog_alpha5.json?v=1').then(r => {
      if (!r.ok) throw Error('catalog unavailable');
      return r.json();
    }).then(payload => {
      if (!valid(payload)) throw Error('invalid catalog');
      const counts = new Map();
      for (const item of payload.items) counts.set(norm(item.name), (counts.get(norm(item.name)) || 0) + 1);
      data = {meta:payload.meta, items:payload.items.map(x => ({...x, search:searchIndex(x), sharedName:counts.get(norm(x.name)) > 1}))};
      return data;
    }).catch(error => { pending = null; throw error; });
    return pending;
  }
  function controls(host) {
    host.querySelectorAll('[data-a5c-section]').forEach(el => {
      const selected = el.dataset.a5cSection === state.section;
      el.setAttribute('aria-pressed', String(selected));
      el.classList.toggle('on', selected);
    });
    const select = host.querySelector('#a5c-kind');
    const showKind = state.section === 'all' || state.section === 'armor';
    host.querySelector('#a5c-kind-label').hidden = !showKind;
    const kinds = [...new Set(data.items.filter(x => state.section === 'all' || x.section === state.section).map(x => x.kind).filter(k => own(KINDS,k)))];
    select.innerHTML = '<option value="">유형 전체</option>' + kinds.sort((a, b) => KINDS[a].localeCompare(KINDS[b], 'ko')).map(k => `<option value="${k}">${KINDS[k]}</option>`).join('');
    select.value = state.kind;
    const region = host.querySelector('#a5c-facets');
    const options = facetOptions(data.items,state.section);
    region.hidden = !options;
    region.innerHTML = '';
    if (!options) return;
    const chip = o => `<button type="button" class="chip a5c-facet" data-a5c-facet="${esc(o.key)}">${esc(o.text)} <span>${fmt(o.count)}</span></button>`;
    region.innerHTML = `<div class="a5c-facet-heading"><h3 id="a5c-facets-title">${esc(options.title)}</h3>${chip(options.all)}</div>`
      + options.groups.map(g => `<div class="a5c-set" role="group" aria-label="${esc(g.label || options.title)}">`
      + (g.label ? `<span class="a5c-set-title">${esc(g.label)}</span>` : '')
      + `<div class="a5c-choices">${g.options.map(chip).join('')}</div></div>`).join('');
    region.querySelectorAll('[data-a5c-facet]').forEach(btn => btn.onclick = () => {
      state.facet = btn.dataset.a5cFacet;
      state.page = 1;
      selectedFacet(host);
      render(host);
    });
    selectedFacet(host);
  }
  function selectedFacet(host) {
    host.querySelectorAll('[data-a5c-facet]').forEach(btn => {
      const active = btn.dataset.a5cFacet === state.facet;
      btn.classList.toggle('on',active);
      btn.setAttribute('aria-pressed',String(active));
    });
  }
  function render(host, moveFocus = false) {
    if (host !== mountPoint) return;
    const results = hits(data.items, state);
    const pages = Math.max(1, Math.ceil(results.length / pageSize));
    state.page = Math.min(state.page, pages);
    const offset = (state.page - 1) * pageSize;
    const status = host.querySelector('#a5c-status');
    const active = state.facet ? facetLabel(state.section,state.facet) + ' · ' : '';
    status.textContent = active + (results.length ? `${fmt(results.length)}개${results.length === 1 ? '' : ` · ${offset + 1}~${Math.min(offset + pageSize, results.length)} 표시`}` : '조건에 맞는 항목이 없습니다.');
    host.querySelector('#a5c-grid').innerHTML = results.slice(offset, offset + pageSize).map(it => card(it, data.meta)).join('');
    host.querySelector('#a5c-pagination').hidden = pages === 1;
    host.querySelector('#a5c-prev').disabled = state.page === 1;
    host.querySelector('#a5c-next').disabled = state.page === pages;
    host.querySelector('#a5c-page').textContent = `${state.page} / ${pages} 페이지`;
    if (moveFocus) status.focus();
  }
  function ready(host) {
    if (host !== mountPoint || !host.isConnected) return;
    host.innerHTML = `<section class="a5c-wrap" aria-labelledby="a5c-title">
      <header class="a5c-hero"><div><p class="a5c-eyebrow">스타도감 / 5.0 정적 자료</p><h2 id="a5c-title">방어구·FPS 장비·채광</h2>
      <p class="a5c-dek">장비와 광물을 찾아보세요. 피팅 수치·상점 가격·재고에는 반영되지 않습니다.</p></div>
      <div class="a5c-source"><strong>${BUILD}</strong><a href="${SOURCE}" target="_blank" rel="noopener noreferrer">원본 · voidput ${SNAPSHOT} ↗</a></div></header>
      <div class="a5c-tools"><div class="a5c-sections" role="group" aria-label="도감 분류">
      ${Object.entries(SECTIONS).map(([id, name]) => `<button type="button" class="chip" data-a5c-section="${id}">${name}</button>`).join('')}</div>
      <div class="a5c-controls"><label for="a5c-query">검색<input id="a5c-query" type="search" autocomplete="off" placeholder="이름, 분류, 제조사, 클래스, UUID" value="${esc(state.query)}"></label>
      <label for="a5c-kind" id="a5c-kind-label">유형<select id="a5c-kind"></select></label></div></div>
      <section id="a5c-facets" class="a5c-facets" aria-labelledby="a5c-facets-title" hidden></section>
      <p class="a5c-scope">대표 항목 기준입니다. 템플릿과 식별된 스킨·NPC 변형을 제외했으며, 목록에 있다고 게임 내에서 얻을 수 있는 것은 아닙니다.</p>
      <p id="a5c-status" class="a5c-status" role="status" aria-live="polite" tabindex="-1"></p>
      <div id="a5c-grid" class="a5c-grid"></div>
      <nav id="a5c-pagination" class="a5c-pagination" aria-label="장비 도감 페이지" hidden>
        <button type="button" class="chip" id="a5c-prev">이전</button><span id="a5c-page"></span><button type="button" class="chip" id="a5c-next">다음</button>
      </nav></section>`;
    host.querySelectorAll('[data-a5c-section]').forEach(btn => btn.onclick = () => {
      if (state.section === btn.dataset.a5cSection) return;
      state.section = btn.dataset.a5cSection; state.kind = ''; state.facet = ''; state.page = 1;
      controls(host); render(host);
    });
    host.querySelector('#a5c-query').addEventListener('input', e => {
      if (e.isComposing) return;
      state.query = e.target.value; state.page = 1; render(host);
    });
    host.querySelector('#a5c-query').addEventListener('compositionend', e => {
      if (state.query === e.target.value) return;
      state.query = e.target.value; state.page = 1; render(host);
    });
    host.querySelector('#a5c-kind').onchange = e => { state.kind = e.target.value; state.page = 1; render(host); };
    host.querySelector('#a5c-prev').onclick = () => { state.page--; render(host, true); };
    host.querySelector('#a5c-next').onclick = () => { state.page++; render(host, true); };
    controls(host); render(host);
  }
  function mount(host) {
    if (host === mountPoint && host.dataset.a5cActive === 'yes') return;
    mountPoint = host;
    host.dataset.a5cActive = 'yes';
    if (data) { ready(host); return; }
    host.innerHTML = '<p class="cx-empty" role="status">5.0 장비 도감을 불러오는 중…</p>';
    load().then(() => ready(host)).catch(() => {
      if (mountPoint !== host || !host.isConnected) return;
      host.innerHTML = '<div class="cx-empty"><p role="status">5.0 장비 도감을 불러오지 못했습니다.</p><button type="button" class="chip">다시 시도</button></div>';
      host.querySelector('button').onclick = () => { host.dataset.a5cActive = ''; mount(host); };
    });
  }
  const api = {mount, hits, valid, detail, facetOptions, facetOf};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else window.alpha5Catalog = api;
}());
