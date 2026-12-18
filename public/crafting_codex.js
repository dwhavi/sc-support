// 제작도감: 게임 파일의 청사진 레시피와 미션 UUID 연결만 표시한다.
(function () {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]);
  const MISSING = '데이터 없음';
  const PAGE_SIZE = 48;
  const koTypes = {
    Char_Armor_Helmet: '방어구 · 헬멧', Char_Armor_Torso: '방어구 · 몸통', Char_Armor_Arms: '방어구 · 팔',
    Char_Armor_Legs: '방어구 · 다리', Char_Armor_Backpack: '방어구 · 백팩', Char_Armor_Undersuit: '언더슈트',
    WeaponPersonal: '개인 화기', WeaponGun: '함선 무기', WeaponAttachment: '화기 부착물',
    WeaponMining: '채광 무기', MiningModifier: '채광 모듈', SalvageModifier: '샐비지 모듈', SalvageHead: '샐비지 헤드',
    PowerPlant: '동력원', Cooler: '쿨러', Shield: '실드', Radar: '레이더', QuantumDrive: '퀀텀 드라이브',
    TractorBeam: '트랙터 빔', DockingCollar: '도킹 칼라', Container: '컨테이너', Cargo: '화물', Misc: '기타',
  };
  const koSystems = { Stanton: '스탠턴', Pyro: '파이로', Nyx: '닉스' };
  const typeOf = b => koTypes[b.t] || b.t || MISSING;
  const fmt = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 12 });
  let data, byId, searchIndex, results, limit = PAGE_SIZE, loadTask, wired = false;
  let missionData, missionError, currentId;
  let categoryCounts, group = 'all', chip = 'all';
  const titleOf = b => b.n || b.k || MISSING;

  function categoryButton(id, label, count, selected, style) {
    return `<button type="button" class="${style}${selected ? ' on' : ''}" data-cr-filter="${id}" aria-pressed="${selected}">${esc(label)} <span class="n">${count.toLocaleString('ko-KR')}</span></button>`;
  }
  function markSelected(id, value) {
    $(id).querySelectorAll('[data-cr-filter]').forEach(button => {
      const on = button.dataset.crFilter === value;
      button.classList.toggle('on', on);
      button.setAttribute('aria-pressed', String(on));
    });
  }
  function renderChips() {
    const active = window.CraftingCategories.groups.find(g => g.id === group);
    const box = $('crChips');
    box.hidden = !active;
    box.innerHTML = !active ? '' : categoryButton('all', '전체', categoryCounts.get(group), chip === 'all', 'chip') +
      active.chips.filter(([id]) => categoryCounts.has(id)).map(([id, label]) =>
        categoryButton(id, label, categoryCounts.get(id), chip === id, 'chip')).join('');
  }
  function buildFilters() {
    categoryCounts = new Map();
    for (const row of searchIndex) {
      for (const key of [row.group, row.chip]) categoryCounts.set(key, (categoryCounts.get(key) || 0) + 1);
    }
    $('crGroups').innerHTML = categoryButton('all', '전체', searchIndex.length, group === 'all', 'ms-sys-btn') +
      window.CraftingCategories.groups.filter(({ id }) => categoryCounts.has(id)).map(({ id, label }) =>
        categoryButton(id, label, categoryCounts.get(id), group === id, 'ms-sys-btn')).join('');
    renderChips();
    $('crCategories').hidden = false;
  }

  function match() {
    const query = $('crSearch').value;
    const scoped = group === 'all' ? searchIndex : searchIndex.filter(r => r.group === group && (chip === 'all' || r.chip === chip));
    results = query.trim() ? window.MissionBp.search(scoped, query) : scoped;
    limit = PAGE_SIZE;
    $('crGrid').replaceChildren();
    renderMore();
  }
  function renderMore() {
    const grid = $('crGrid');
    if (!results.length) grid.innerHTML = '<div class="cx-empty">조건에 맞는 청사진이 없습니다.</div>';
    const shown = Math.min(limit, results.length);
    grid.insertAdjacentHTML('beforeend', results.slice(grid.childElementCount, shown).map(({ item: b, duplicate }) =>
      `<button type="button" class="cx-card" data-cr-id="${esc(b.id)}" aria-haspopup="dialog">
        <span class="cx-cat">${esc(typeOf(b))}</span><span class="cx-name">${esc(titleOf(b))}</span>
        ${duplicate || !b.n ? `<span class="cx-sub">${esc(duplicate ? b.k : '아이템 이름 데이터 없음')}</span>` : ''}
        <span class="cx-sub">${b.m?.length ? `보상 미션 ${b.m.length}개` : b.d ? '기본 해금' : '보상 미션 데이터 없음'}</span>
      </button>`).join(''));
    $('crMore').hidden = shown >= results.length;
    $('crMeta').textContent = `청사진 ${results.length.toLocaleString('ko-KR')}개${shown < results.length ? ` 중 ${shown}개 표시` : ''} · 게임 데이터 ${data.meta.gameVersion}`;
  }

  function requirementRows(node) {
    if (Array.isArray(node.c)) {
      const children = node.c.map(requirementRows).join('');
      const pick = Number.isInteger(node.pick) && node.pick < node.c.length ? ` <small>(${node.c.length}개 중 ${node.pick}개 필요)</small>` : '';
      if (node.n) return `<li><b>${esc(node.n)}</b>${pick}<ul class="cr-req">${children || `<li>${MISSING}</li>`}</ul></li>`;
      return children;
    }
    if (node.unknown) return `<li>재료 상세 정보: ${MISSING}</li>`;
    const amount = Number.isFinite(node.scu) ? `${fmt.format(node.scu)} SCU` : Number.isFinite(node.qty) ? `${fmt.format(node.qty)}개` : `수량 ${MISSING}`;
    const quality = Number.isFinite(node.q) ? ` <small>· 최소 품질 ${fmt.format(node.q)}</small>` : '';
    return `<li>${esc(node.n || MISSING)} <b>× ${amount}</b>${quality}</li>`;
  }
  function materialList(b) {
    if (!b.r?.length) return `<p class="cx-sub">${MISSING}</p>`;
    return b.r.map(({ i, r }) => {
      const heading = b.r.length > 1 && Number.isInteger(i) ? `<p><b>제작 단계 ${i + 1}</b></p>` : '';
      const rows = requirementRows(r);
      return heading + (rows ? `<ul class="cr-req">${rows}</ul>` : `<p class="cx-sub">${MISSING}</p>`);
    }).join('');
  }

  function missionList(b) {
    if (!b.m?.length) return `<p class="cx-sub">${MISSING}</p>`;
    if (missionError) return '<p class="cx-sub">미션 데이터를 불러오지 못했습니다.</p>';
    if (!missionData) return '<p class="cx-sub" role="status">미션 데이터 불러오는 중…</p>';
    if (missionData.sha !== data.meta.sourceCommit) return '<p class="cx-sub">미션과 제작 데이터의 버전이 일치하지 않습니다. 새로고침 후 다시 확인해 주세요.</p>';
    const links = b.m.map(({ id, ch }) => {
      const m = missionData.byId.get(id);
      if (!m || !/^[0-9a-f]{20}$/.test(id)) return '';
      const title = m.t || m.dbg || `제목 ${MISSING}`;
      const translated = m.t && missionData.titles[m.t];
      const systems = m.sys?.map(s => koSystems[s] || s).join(' · ') || `지역 ${MISSING}`;
      const chances = ch?.length ? ch.map(n => `${fmt.format(n * 100)}%`).join(' / ') : MISSING;
      return `<li><a href="#mission/${id}"><b>${esc(title)}</b>${translated ? `<span class="ms-title-ko">${esc(translated)}</span>` : ''}
        <small>${esc(m.c || MISSING)} · ${esc((m.g || []).join(', ') || `발주처 ${MISSING}`)} · ${esc(systems)}</small>
        <small>청사진 보상 묶음 확률: ${chances} · 미션 상세 보기 →</small></a></li>`;
    }).filter(Boolean);
    if (!links.length) return `<p class="cx-sub">${MISSING}</p>`;
    return `<p class="cx-sub">확률은 보상 묶음 기준이며, 개별 청사진 획득률과 다를 수 있습니다.</p>
      <ul class="cr-mission">${links.join('')}</ul>${links.length < b.m.length ? '<p class="cx-sub">일부 미션 상세 데이터 없음</p>' : ''}`;
  }

  function loadMissionLinks() {
    if (missionData) return;
    missionError = false;
    window.missionInfo().then(({ data: m, titles }) => {
      missionData = { byId: new Map(m.items.map(row => [row.id, row])), titles, sha: m.meta.sourceCommit };
    }).catch(() => { missionError = true; }).finally(() => {
      if ($('crDialog').open && currentId) $('crMissions').innerHTML = missionList(byId.get(currentId));
    });
  }
  function open(b) {
    currentId = b.id;
    $('crTitle').textContent = titleOf(b);
    $('crDetail').innerHTML = `<div class="cx-sub">${esc(typeOf(b))}${b.d ? ' · 기본 해금' : ''}${b.k ? ` · ${esc(b.k)}` : ''}</div>
      <h4>제작 재료</h4>${materialList(b)}<h4>보상으로 주는 미션</h4><div id="crMissions">${missionList(b)}</div>
      <div class="cx-sub cr-source">게임 데이터 ${esc(data.meta.gameVersion)} · 출처: <a href="https://github.com/StarCitizenWiki/scunpacked-data" target="_blank" rel="noopener noreferrer">StarCitizenWiki / scunpacked-data</a></div>`;
    const dialog = $('crDialog');
    dialog.showModal();
    dialog.scrollTop = 0;
    if (b.m?.length && !missionData) loadMissionLinks();
  }

  async function load() {
    $('crMeta').textContent = '청사진 데이터 불러오는 중…';
    const response = await fetch('crafting_blueprints.json?v=1', { cache: 'no-store' });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    data = await response.json();
    byId = new Map(data.items.map(b => [b.id, b]));
    const norm = window.MissionBp.norm;
    const { classify, labelFor } = window.CraftingCategories;
    const counts = new Map();
    data.items.forEach(b => { const key = norm(titleOf(b)); counts.set(key, (counts.get(key) || 0) + 1); });
    searchIndex = data.items.map(b => {
      const name = titleOf(b), key = norm(name);
      const [group, chip] = classify(b);
      return { item: b, name, key, group, chip, hay: norm(`${name} ${b.k || ''} ${typeOf(b)} ${labelFor(chip)} ${window.MissionBp.koTags(name)}`),
        duplicate: counts.get(key) > 1, missions: b.m || [] };
    });
    buildFilters();
    match();
  }
  window.craftingShow = () => {
    if (!wired) {
      wired = true;
      $('crSearch').addEventListener('input', () => { if (searchIndex) match(); });
      $('crGroups').addEventListener('click', e => {
        const button = e.target.closest('[data-cr-filter]');
        if (!button) return;
        group = button.dataset.crFilter;
        chip = 'all';
        markSelected('crGroups', group);
        renderChips();
        match();
      });
      $('crChips').addEventListener('click', e => {
        const button = e.target.closest('[data-cr-filter]');
        if (!button) return;
        chip = button.dataset.crFilter;
        markSelected('crChips', chip);
        match();
      });
      $('crGrid').addEventListener('click', e => {
        const button = e.target.closest('[data-cr-id]');
        if (button) open(byId.get(button.dataset.crId));
      });
      $('crMore').addEventListener('click', () => {
        const first = $('crGrid').childElementCount;
        limit += PAGE_SIZE; renderMore();
        $('crGrid').children[first]?.focus();
      });
      const dialog = $('crDialog');
      $('crClose').onclick = () => dialog.close();
      dialog.addEventListener('click', e => {
        if (e.target !== dialog) return;
        const r = dialog.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX >= r.right || e.clientY < r.top || e.clientY >= r.bottom) dialog.close();
      });
    }
    if (!loadTask) loadTask = load().catch(() => {
      loadTask = null;
      $('crMeta').textContent = '청사진 데이터를 불러오지 못했습니다. 탭을 다시 열어 주세요.';
    });
  };
  window.craftingHide = () => { if ($('crDialog').open) $('crDialog').close(); };
})();
