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
  const typeOf = b => (b.t === 'DockingCollar' && b.s === 'Fuel' ? '급유 노즐' : koTypes[b.t]) || b.t || MISSING;
  const fmt = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 12 });
  const statFmt = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
  let recipes5 = null;
  let data, byId, searchIndex, results, limit = PAGE_SIZE, loadTask, wired = false;
  let missionData, missionError, currentId;
  let categoryCounts, ammoCounts, group = 'all', chip = 'all', ammo = 'all', shipSelected = {};
  const titleOf = b => b.n || b.k || MISSING;

  const statLabels = [
    ['damage', '발당 피해', ''], ['rpm', '연사', ' rpm'], ['capacity', '탄창', '발'],
    ['powerPips', '소모 전력', ' 핍'],
    ['burst', '순간 DPS', ''], ['power', '출력', '핍'], ['cooling', '냉각량', ''],
    ['shield', '실드 HP', ''], ['regen', '재생', ' HP/s'], ['cooldown', '재사용', '초'],
    ['time10gm', '10 Gm 이동', '초'], ['optimal', '최적 거리', ' m'], ['slots', '모듈 슬롯', '개'],
    ['charges', '사용 횟수', '회'], ['duration', '지속', '초'], ['salvage', '회수 속도', '배'],
    ['efficiency', '회수 효율', '배'], ['range', '최대 거리', ' m'],
  ];
  function equipmentDetails(b) {
    const e = b.eq;
    if (!e) return '';
    const { shipRoles, shipGrades, miningModes } = window.CraftingCategories;
    const grade = shipGrades.get(e.grade) || (e.grade ? `${e.grade}등급` : '');
    const description = [e.maker, shipRoles.get(e.role) || e.role, grade, miningModes.get(e.mode) || e.type].filter(Boolean);
    const stats = statLabels.filter(([key]) => Number.isFinite(e[key])).map(([key, label, unit]) => {
      const value = key === 'powerPips' ? Math.ceil(e[key]) : e[key];
      return `<span><span>${label}</span> <b>${statFmt.format(value)}${unit}</b></span>`;
    }).join('');
    return `${description.length ? `<span class="cx-sub cr-equip-text">${description.map(esc).join(' · ')}</span>` : ''}
      ${stats ? `<span class="cx-sub cr-equip-stats">${stats}</span>` : ''}`;
  }
  function equipmentBadges(b, ship) {
    const { ammoOf, ammoLabel, gunForms, gunAmmo } = window.CraftingCategories;
    const tag = ammoOf(b);
    if (tag) return `<span class="cr-mark cr-ammo-${tag}">${esc(ammoLabel.get(tag))}</span>`;
    if (!ship) return '';
    const size = ship.size !== null ? `<span class="cr-mark">S${fmt.format(ship.size)}</span>` : '';
    const form = ship.form ? `<span class="cr-mark">${esc(gunForms.get(ship.form))}</span>` : '';
    const shot = ship.shot ? `<span class="cr-mark cr-ammo-${ship.shot}">${esc(gunAmmo.get(ship.shot))}</span>` : '';
    return size + form + shot;
  }

  function categoryButton(id, label, count, selected, style) {
    return `<button type="button" class="${style}${selected ? ' on' : ''}" data-cr-filter="${id}" aria-pressed="${selected}">${esc(label)} <span class="n">${count.toLocaleString('ko-KR')}</span></button>`;
  }
  function markSelected(box, value) {
    box.querySelectorAll('[data-cr-filter]').forEach(button => {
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
  function renderAmmo() {
    const box = $('crAmmo');
    box.hidden = group !== 'personal' || !ammoCounts.size;
    box.innerHTML = box.hidden ? '' : '<span class="cr-filter-label">탄종</span>' +
      categoryButton('all', '전체', categoryCounts.get('personal'), ammo === 'all', 'chip') +
      window.CraftingCategories.ammoOptions.filter(([id]) => ammoCounts.has(id)).map(([id, label]) =>
        categoryButton(id, label, ammoCounts.get(id), ammo === id, 'chip')).join('');
  }
  function renderShipFacets() {
    const element = $('crShipFacets');
    element.hidden = group !== 'ship';
    if (element.hidden) {
      element.replaceChildren();
      return;
    }
    const { shipFacets, shipFacetOptions } = window.CraftingCategories;
    const fields = searchIndex.filter(r => r.ship && (chip === 'all' || r.chip === chip)).map(r => r.ship);
    element.innerHTML = shipFacets.filter(f => f.forChip(chip)).map(f => {
      const options = shipFacetOptions(f, fields);
      if (!options.length) return '';
      const buttons = [['all', '전체', fields.length], ...options].map(([id, label, count]) =>
        categoryButton(id, label, count, (shipSelected[f.key] ?? 'all') === id, 'chip')).join('');
      return `<div class="cr-detail-row"><span class="cr-filter-label" id="crLabel-${f.key}">${f.label}</span>
        <div class="cx-tabs" role="group" aria-labelledby="crLabel-${f.key}" data-cr-facet="${f.key}">${buttons}</div></div>`;
    }).join('');
  }

  function buildFilters() {
    categoryCounts = new Map();
    ammoCounts = new Map();
    for (const row of searchIndex) {
      for (const key of [row.group, row.chip]) categoryCounts.set(key, (categoryCounts.get(key) || 0) + 1);
      if (row.ammo) ammoCounts.set(row.ammo, (ammoCounts.get(row.ammo) || 0) + 1);
    }
    $('crGroups').innerHTML = categoryButton('all', '전체', searchIndex.length, group === 'all', 'ms-sys-btn') +
      window.CraftingCategories.groups.filter(({ id }) => categoryCounts.has(id)).map(({ id, label }) =>
        categoryButton(id, label, categoryCounts.get(id), group === id, 'ms-sys-btn')).join('');
    renderChips();
    renderAmmo();
    renderShipFacets();
    $('crCategories').hidden = false;
  }

  function match() {
    const tokens = $('crSearch').value.trim().split(/\s+/).filter(Boolean);
    const sizes = group === 'ship' ? tokens.filter(token => /^s\d+$/i.test(token)) : [];
    const query = tokens.filter(token => !sizes.includes(token)).join(' ');
    const { shipMatches } = window.CraftingCategories;
    const scoped = group === 'all' ? searchIndex : searchIndex.filter(r => r.group === group &&
      (chip === 'all' || r.chip === chip) && (ammo === 'all' || r.ammo === ammo) &&
      (group !== 'ship' || (shipMatches(r.ship, shipSelected) && sizes.every(size => r.ship.size === Number(size.slice(1))))));
    results = query ? window.MissionBp.search(scoped, query) : scoped;
    limit = PAGE_SIZE;
    $('crGrid').replaceChildren();
    renderMore();
  }
  function renderMore() {
    const grid = $('crGrid');
    if (!results.length) grid.innerHTML = '<div class="cx-empty">조건에 맞는 청사진이 없습니다.</div>';
    const shown = Math.min(limit, results.length);
    grid.insertAdjacentHTML('beforeend', results.slice(grid.childElementCount, shown).map(({ item: b, duplicate, ship }) =>
      `<button type="button" class="cx-card" data-cr-id="${esc(b.id)}" aria-haspopup="dialog">
        <span class="cx-cat cr-type">${esc(typeOf(b))} ${equipmentBadges(b, ship)}</span><span class="cx-name">${esc(titleOf(b))}</span>
        ${equipmentDetails(b)}
        ${duplicate || !b.n ? `<span class="cx-sub">${esc(duplicate ? b.k : '아이템 이름 데이터 없음')}</span>` : ''}
        <span class="cx-sub">${b.m?.length ? `보상 미션 ${b.m.length}개` : b.d ? '기본 해금' : '보상 미션 데이터 없음'}</span>
      </button>`).join(''));
    $('crMore').hidden = shown >= results.length;
    $('crMeta').textContent = `청사진 ${results.length.toLocaleString('ko-KR')}개${shown < results.length ? ` 중 ${shown}개 표시` : ''} · 도감·보상 ${data.meta.gameVersion}${recipes5 ? ` · 5.0 재료 ${recipes5.meta.count}건 확인` : ''}`;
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
    const mul = Number.isFinite(node.mul) ? ` <small>· 원본 수량 배율 ×${fmt.format(node.mul)}</small>` : '';
    return `<li>${esc(node.n || MISSING)} <b>× ${amount}</b>${quality}${mul}</li>`;
  }
  function newerLive(candidate, current) {
    const version = s => /^(\d+)\.(\d+)\.(\d+)-LIVE\.(\d+)$/.exec(s ?? '')?.slice(1).map(Number);
    const a = version(candidate), b = version(current);
    if (!a || !b) return false;
    const idx = a.findIndex((v, i) => v !== b[i]);
    return idx >= 0 && a[idx] > b[idx];
  }
  function materialList(b) {
    const updated = recipes5?.recipes[b.id];
    const layers = updated || b.r;
    if (!layers?.length) return `<p class="cx-sub">${MISSING}</p>`;
    const label = updated ? `<p class="cx-sub" data-cr-recipe-live>제작 재료: ${esc(recipes5.meta.gameVersion)} · <a style="color:var(--acc)" href="${esc(recipes5.meta.sourceUrl)}" target="_blank" rel="noopener noreferrer">5.0 LIVE 원본 ↗</a></p>` : `<p class="cx-sub">제작 재료: ${esc(data.meta.gameVersion)}${recipes5 ? ' · 5.0 자료 미확인' : ''}</p>`;
    return label + layers.map(({ i, r, seconds }) => {
      const heading = layers.length > 1 && Number.isInteger(i) ? `<p><b>제작 단계 ${i + 1}</b></p>` : '';
      const time = Number.isFinite(seconds) ? `<p class="cx-sub">제작 시간 ${fmt.format(seconds)}초</p>` : '';
      const rows = requirementRows(r);
      return heading + time + (rows ? `<ul class="cr-req">${rows}</ul>` : `<p class="cx-sub">${MISSING}</p>`);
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
      return `<li><a href="#mission/${id}" data-cr-mission="${id}"><b>${esc(title)}</b>${translated ? `<span class="ms-title-ko">${esc(translated)}</span>` : ''}
        <small>${esc(m.c || MISSING)} · ${esc((m.g || []).join(', ') || `발주처 ${MISSING}`)} · ${esc(systems)}</small>
        <small>청사진 보상 묶음 확률: ${chances} · 미션 상세 보기</small></a></li>`;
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
      <h4>제작 재료</h4><div id="crMaterials">${materialList(b)}</div><h4>보상으로 주는 미션</h4><p class="cx-sub" id="crRewardVersion">미션 보상: ${esc(data.meta.gameVersion)}</p><div id="crMissions">${missionList(b)}</div>
      <div class="cx-sub cr-source">장비·보상 데이터 ${esc(data.meta.gameVersion)} · 출처: <a href="https://github.com/StarCitizenWiki/scunpacked-data" target="_blank" rel="noopener noreferrer">StarCitizenWiki / scunpacked-data</a></div>`;
    const dialog = $('crDialog');
    dialog.showModal();
    dialog.scrollTop = 0;
    if (b.m?.length && !missionData) loadMissionLinks();
  }

  async function load() {
    $('crMeta').textContent = '청사진 데이터 불러오는 중…';
    const response = await fetch('crafting_blueprints.json?v=3', { cache: 'no-store' });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    data = await response.json();
    // Secondary data does not block the existing crafting and mission catalogs.
    fetch('crafting_recipes_alpha5.json?v=1').then(r => r.ok ? r.json() : null).then(snapshot => {
      if (!snapshot?.recipes || !newerLive(snapshot.meta?.gameVersion, data.meta.gameVersion)) return;
      recipes5 = snapshot;
      if (searchIndex) renderMore();
      const area = $('crMaterials');
      if (area && $('crDialog')?.open && currentId && byId.has(currentId)) area.innerHTML = materialList(byId.get(currentId));
    }).catch(() => {});
    byId = new Map(data.items.map(b => [b.id, b]));
    const norm = window.MissionBp.norm;
    const { classify, labelFor, ammoOf, ammoLabel, shipFields, gunForms, gunAmmo, shipRoles, shipGrades, miningModes } = window.CraftingCategories;
    const counts = new Map();
    data.items.forEach(b => { const key = norm(titleOf(b)); counts.set(key, (counts.get(key) || 0) + 1); });
    searchIndex = data.items.map(b => {
      const name = titleOf(b), key = norm(name);
      const [group, chip] = classify(b);
      const ammo = ammoOf(b);
      const ammoText = ammo === 'both' ? '실탄 에너지' : ammoLabel.get(ammo) || '';
      const ship = group === 'ship' ? shipFields(b) : null;
      const shipText = !ship ? '' : [ship.size !== null ? `S${ship.size}` : '', b.eq?.type,
        gunForms.get(ship.form), gunAmmo.get(ship.shot), shipRoles.get(ship.role), shipGrades.get(ship.grade),
        miningModes.get(ship.mode)].filter(Boolean).join(' ');
      return { item: b, name, key, group, chip, ammo, ship, hay: norm(`${name} ${b.k || ''} ${typeOf(b)} ${labelFor(chip)} ${ammoText} ${shipText} ${b.eq?.maker || ''} ${window.MissionBp.koTags(name)}`),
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
        ammo = 'all';
        shipSelected = {};
        markSelected($('crGroups'), group);
        renderChips();
        renderAmmo();
        renderShipFacets();
        match();
      });
      $('crChips').addEventListener('click', e => {
        const button = e.target.closest('[data-cr-filter]');
        if (!button) return;
        if (chip === button.dataset.crFilter) return;
        chip = button.dataset.crFilter;
        shipSelected = {};
        markSelected($('crChips'), chip);
        renderShipFacets();
        match();
      });
      $('crAmmo').addEventListener('click', e => {
        const button = e.target.closest('[data-cr-filter]');
        if (!button) return;
        ammo = button.dataset.crFilter;
        markSelected($('crAmmo'), ammo);
        match();
      });
      $('crShipFacets').addEventListener('click', e => {
        const button = e.target.closest('[data-cr-filter]');
        const row = button?.closest('[data-cr-facet]');
        if (!row) return;
        shipSelected[row.dataset.crFacet] = button.dataset.crFilter;
        markSelected(row, button.dataset.crFilter);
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
        const trigger = e.target.closest('[data-cr-mission]');
        if (!trigger || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        if (window.msOpenCraftingPreview?.(trigger.dataset.crMission, trigger, dialog)) e.preventDefault();
      });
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
  window.craftingHide = () => {
    const mission = $('crMissionDialog');
    if (mission?.open) mission.close();
    if ($('crDialog').open) $('crDialog').close();
  };
})();
