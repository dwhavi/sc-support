// 채광도감 — mining.json(Sc_PadSupport 데이터 스냅샷)만 표시. 없는 값은 '없음', 추정 안 함.
// 방법·항성계·광물 체크박스 선택 → 위치별 확률 합산 내림차순. 정제·판매는 체크한 광물만 표시.
(function () {
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const fmtInt = n => n == null || n === '' ? '없음' : Math.round(Number(n)).toLocaleString('en-US');
  const fmtPct = n => (Math.round(Number(n || 0) * 10) / 10).toString().replace(/\.0$/, '') + '%';

  let DATA = null, built = false;
  let NYX = null, nyxLoading = false;
  let REFINE5 = null, refine5Loading = false;
  let MARKET5 = null, market5Task = null;
  let subTab = 'mining';

  function checkedValues(boxId) {
    return [...document.querySelectorAll('#' + boxId + ' input[type="checkbox"]:checked')].map(e => e.value);
  }
  function fillChecks(boxId, values, labels, defaults, onChange) {
    const box = $(boxId);
    if (!box || box.dataset.built) return;
    box.dataset.built = '1';
    box.replaceChildren();
    values.forEach(v => {
      const label = document.createElement('label');
      label.className = 'mm-check';
      const cb = document.createElement('input');
      cb.type = 'checkbox'; cb.value = v; cb.checked = defaults.includes(v);
      cb.addEventListener('change', onChange);
      label.append(cb, document.createTextNode(labels[v] || v));
      box.appendChild(label);
    });
  }
  function buildFilters() {
    if (!DATA) return;
    const methods = DATA.methods || ['Ship', 'ROC', 'Hand'];
    const systems = DATA.systems || [];
    const minerals = (DATA.minerals || []).map(m => m.name).sort();
    fillChecks('mmMethodChecks', methods, { Ship: 'Ship (함선)', ROC: 'ROC (차량)', Hand: 'Hand (손채굴)' }, methods, drawAll);
    fillChecks('mmSystemChecks', systems, {}, systems, drawAll);
    fillChecks('mmMineralChecks', minerals, {}, minerals, drawAll);
    // 정제·판매 탭 전용 광물 선택: 기본 해제, 전용 체크만 해당 탭에 표시한다.
    fillChecks('mmRefineMineralChecks', minerals, {}, [], drawRefine);
    fillChecks('mmSellMineralChecks', minerals, {}, [], drawSell);
  }
  function aggregated() {
    const methods = checkedValues('mmMethodChecks');
    const systems = checkedValues('mmSystemChecks');
    const mineralsSel = checkedValues('mmMineralChecks');
    const boxesBuilt = $('mmMethodChecks')?.dataset.built === '1';
    const methodSet = (!boxesBuilt || methods.length === 0) ? null : new Set(methods);
    const systemSet = (!boxesBuilt || systems.length === 0) ? null : new Set(systems);
    const mineralSet = mineralsSel.length ? new Set(mineralsSel) : null;
    const byLoc = new Map();
    for (const m of (DATA.minerals || [])) {
      if (mineralSet && !mineralSet.has(m.name)) continue;
      for (const s of (m.locations || [])) {
        if (methodSet && !methodSet.has(s.method)) continue;
        if (systemSet && !systemSet.has(s.system)) continue;
        const key = s.location + '|' + s.system;
        if (!byLoc.has(key)) byLoc.set(key, { location: s.location, system: s.system, planet: s.planet || '', total: 0, parts: [] });
        const row = byLoc.get(key);
        row.total += Number(s.chance || 0);
        row.parts.push({ name: m.name, chance: Number(s.chance || 0), method: s.method });
      }
    }
    const rows = [...byLoc.values()].map(r => {
      r.parts.sort((a, b) => b.chance - a.chance);
      return r;
    }).sort((a, b) => b.total - a.total || a.location.localeCompare(b.location));
    return { rows, mineralsSel };
  }
  function drawLocations() {
    const grid = $('mmGrid');
    if (!grid || !DATA) return;
    const q = ($('mmSearch')?.value || '').trim().toLowerCase();
    const { rows, mineralsSel } = aggregated();
    let shown = rows;
    if (q) shown = rows.filter(r => (r.location + ' ' + r.system + ' ' + (r.planet || '') + ' ' + r.parts.map(p => p.name).join(' ')).toLowerCase().includes(q));
    const meta = $('mmMeta');
    if (meta) {
      const bits = [];
      bits.push('위치 후보 ' + shown.length + '곳');
      if (mineralsSel.length) bits.push('선택 광물 ' + mineralsSel.length + '종');
      if (DATA.version) bits.push('위치 데이터 패치 ' + DATA.version);
      if (DATA.sell_collected_at) bits.push('판매처 수집 ' + String(DATA.sell_collected_at).slice(0, 10));
      meta.textContent = bits.join(' · ');
    }
    if (!shown.length) {
      grid.innerHTML = '<div class="cx-empty">조건에 맞는 위치가 없습니다. 방법·항성계·광물 선택을 확인하세요.</div>';
      return;
    }
    grid.replaceChildren();
    shown.forEach((r, idx) => {
      const card = document.createElement('article');
      card.className = 'mm-loc';
      const where = [r.system, r.planet ? ('행성: ' + r.planet) : ''].filter(Boolean).join(' · ');
      const head = document.createElement('div');
      head.innerHTML = '<span class="mm-rank">' + (idx + 1) + '위</span> <b>' + esc(r.location) + '</b><div class="cx-sub">' + esc(where) + ' · 확률 합산 <span class="mm-total">' + fmtPct(r.total) + '</span></div>';
      card.appendChild(head);
      const box = document.createElement('div'); box.className = 'mm-parts';
      r.parts.forEach(p => {
        const d = document.createElement('div'); d.className = 'mm-part';
        d.innerHTML = '<span><span class="mm-tag">' + esc(p.name) + '</span> <span class="cx-sub">' + esc(p.method) + '</span></span><b>' + fmtPct(p.chance) + '</b>';
        box.appendChild(d);
      });
      card.appendChild(box);
      grid.appendChild(card);
    });
  }
  // 정제와 판매를 분리: 정제 탭은 모든 방식을 보여준다(빠른 정제가 필요할 수도 있다).
  // 효율량 = 시간당 정제 산출량(SCU/h) = (수율 ÷ 100 × 32 SCU) ÷ 정제 시간(h/32 SCU).
  // 판매가는 섞지 않는다 — 정제는 맡겨 두고 나중에 판매하므로 시간당 가치는 쓰지 않는다.
  function refiningOutput(meth) {
    const y = Number(meth.yield_pct || 0) / 100;
    const t = Number(meth.time_h_per_32 || 0);
    return { out32: y * 32, perHourScu: t > 0 ? y * 32 / t : 0 };
  }
  function refiningRows() {
    const methods = DATA?.refining_methods || [];
    if (!methods.length) return [];
    const maxYield = Math.max(...methods.map(m => Number(m.yield_pct || 0)));
    const minTime = Math.min(...methods.map(m => Number(m.time_h_per_32 || Infinity)));
    return methods.map(meth => {
      const badges = [];
      if (Number(meth.yield_pct || 0) === maxYield) badges.push('★ 최고 수율');
      if (Number(meth.time_h_per_32 || Infinity) === minTime) badges.push('⚡ 가장 빠름');
      return { meth, out: refiningOutput(meth), badges };
    }).sort((a, b) => (Number(b.meth.yield_pct || 0) - Number(a.meth.yield_pct || 0))
      || (Number(a.meth.time_h_per_32 || 0) - Number(b.meth.time_h_per_32 || 0))
      || (Number(a.meth.fee_per_batch || 0) - Number(b.meth.fee_per_batch || 0)));
  }
  function selectedMinerals(boxId) {
    const selected = new Set(checkedValues(boxId));
    const boxesBuilt = $(boxId)?.dataset.built === '1';
    if (!boxesBuilt || !selected.size) return null;
    return (DATA.minerals || []).filter(m => selected.has(m.name))
      .sort((a, b) => (b.price || 0) - (a.price || 0) || a.name.localeCompare(b.name));
  }
  const REFINE5_RATING = {Low:'낮음', Moderate:'중간', High:'높음'};
  function refine5HTML(data) {
    const rows = data.processes.map((r, i) => `<tr><td><b>${esc(r.ko)}</b><br><span class="cx-sub">${esc(r.name)}</span></td><td>${esc(REFINE5_RATING[r.yield])}</td><td>${esc(REFINE5_RATING[r.cost])}</td><td>${i+1}위</td></tr>`).join('');
    return `<h3>5.0 LIVE 정제 방식 ${data.processes.length}종</h3>
      <p class="cx-sub">원본의 상대 등급입니다. 속도는 빠른 순입니다. 실제 수율·시간·수수료·시설별 할증은 확인되지 않았습니다.</p>
      <table class="mm-ref-table mm-ref-live-table" aria-label="정제 수율, 비용, 속도 상대 등급"><thead><tr><th scope="col">정제 방식</th><th scope="col">수율</th><th scope="col">비용</th><th scope="col">속도</th></tr></thead><tbody>${rows}</tbody></table>
      <details class="pf-var" style="margin-top:12px"><summary>원료 → 산출물 ${data.pairs.length}쌍</summary>
        <label for="mmRefine5Query">원료·산출물 검색</label><input id="mmRefine5Query" type="search" placeholder="예: Quantanium" style="display:block;width:100%;margin:6px 0">
        <div id="mmRefine5Pairs" aria-live="polite"></div>
      </details>
      <p class="cx-sub">${esc(data.meta.build)} · <a style="color:var(--acc)" href="${esc(data.meta.url)}" target="_blank" rel="noopener noreferrer">5.0 원본 ↗</a></p>`;
  }
  function refine5Pairs(pairs, query = '') {
    const norm = v => v.toLowerCase().replaceAll('quantainium', 'quantanium');
    const q = norm(query.trim());
    return pairs.filter(r => norm(`${r.id} ${r.raw} ${r.refined}`).includes(q));
  }
  function loadRefine5() {
    const box = $('mmRefine5');
    if (!box || REFINE5 || refine5Loading) return;
    refine5Loading = true;
    fetch('refining_alpha5.json?v=1').then(r => { if (!r.ok) throw new Error('Refining data missing'); return r.json(); })
      .then(data => {
        if (!Array.isArray(data.processes) || !data.processes.length || !Array.isArray(data.pairs) || !data.meta?.build) throw new Error('Refining format invalid');
        REFINE5 = data;
        box.innerHTML = refine5HTML(data);
        const query = $('mmRefine5Query'), list = $('mmRefine5Pairs');
        const draw = () => { const rows = refine5Pairs(data.pairs, query.value); list.innerHTML = rows.length
          ? `<ul>${rows.map(r => `<li>${esc(r.raw)} → ${esc(r.refined)}</li>`).join('')}</ul>`
          : '<p>일치하는 원료 또는 산출물이 없습니다.</p>'; };
        query.addEventListener('input', draw);
        draw();
      }).catch(() => { box.innerHTML = '<p class="cx-sub">5.0 LIVE 정제 자료를 불러오지 못했습니다. 아래 이전 참고표는 계속 볼 수 있습니다.</p>'; })
      .finally(() => { refine5Loading = false; });
  }
  function drawRefine() {
    const list = $('mmRefineList');
    if (!list || !DATA) return;
    const minerals = selectedMinerals('mmRefineMineralChecks');
    if (!minerals) { list.innerHTML = '<p class="cx-sub">위에서 광물을 체크하세요. 체크한 광물의 모든 정제 방식을 보여줍니다.</p>'; return; }
    if (!minerals.length) { list.innerHTML = '<p class="cx-sub">선택한 광물의 정제 정보가 없습니다.</p>'; return; }
    const rows = refiningRows();
    if (!rows.length) { list.innerHTML = '<p class="cx-sub">정제 방식 데이터가 없습니다.</p>'; return; }
    list.replaceChildren();
    minerals.forEach(m => {
      const card = document.createElement('article');
      card.className = 'mm-loc';
      card.style.marginBottom = '10px';
      const h = document.createElement('h3');
      h.style.margin = '0';
      h.innerHTML = esc(m.name) + ' <span class="cx-sub">' + esc([m.rarity, m.rs ? ('RS ' + m.rs) : ''].filter(Boolean).join(' · ')) + '</span>';
      card.appendChild(h);
      const tbl = document.createElement('table'); tbl.className = 'mm-ref-table';
      tbl.innerHTML = '<thead><tr><th>정제 방식</th><th>수율</th><th>시간(32SCU)</th><th>수수료(32SCU)</th><th>산출량</th><th>효율량</th></tr></thead>';
      const tbody = document.createElement('tbody');
      rows.forEach(r => {
        const meth = r.meth;
        const hrs = Number(meth.time_h_per_32 || 0);
        const timeTxt = hrs >= 1 ? hrs.toFixed(1).replace(/\.0$/, '') + 'h' : Math.round(hrs * 60) + 'm';
        const tr = document.createElement('tr');
        tr.innerHTML = '<td>' + esc(meth.name_ko) + '<br><span class="cx-sub">' + esc(meth.name) + ' · ' + esc(meth.speed) + (r.badges.length ? ' · ' + esc(r.badges.join(' ')) : '') + '</span></td>' +
          '<td>' + meth.yield_pct + '%</td><td>' + timeTxt + '</td><td>' + fmtInt(meth.fee_per_batch) + '</td>' +
          '<td class="' + (r.badges.includes('★ 최고 수율') ? 'best' : '') + '">' + r.out.out32.toFixed(1).replace(/\.0$/, '') + ' SCU</td>' +
          '<td>' + r.out.perHourScu.toFixed(2) + ' SCU/h</td>';
        tbody.appendChild(tr);
      });
      tbl.appendChild(tbody);
      card.appendChild(tbl);
      const note = document.createElement('p'); note.className = 'cx-sub'; note.style.marginTop = '6px';
      note.textContent = '산출량 = 32 SCU × 수율 ÷ 100 · 효율량 = 산출량 ÷ 시간 (SCU/h). 예: 수율 45% · 시간 9.6h → 산출량 14.4 SCU, 효율량 1.50 SCU/h. 수수료는 32 SCU(1배치) 기준입니다.';
      card.appendChild(note);
      list.appendChild(card);
    });
  }
  const marketDate = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23'});
  const marketNum = new Intl.NumberFormat('en-US', {maximumFractionDigits:6});
  function sell5HTML(mineral, overlay) {
    if (overlay?.meta?.version !== '5.0.0') return '';
    const rows = overlay.sales[mineral] || [];
    const url = overlay.meta.url;
    return `<section class="mm-sell-live5" data-sell-live5><b>5.0.0 판매 제보 · UEX</b>
      ${rows.length ? rows.map(o => `<div class="uex-price-row"><span>${esc(o.terminal)}${o.system ? ` · ${esc(o.system)}` : ''}
        <small>${esc(marketDate.format(o.at * 1000))} KST · <a href="${esc(url)}/commodities_prices_history?id_terminal=${o.terminalId}&amp;id_commodity=${o.commodityId}&amp;game_version=5.0.0" target="_blank" rel="noopener noreferrer">제보 원본 ↗</a></small></span><strong>${marketNum.format(o.price)} aUEC/SCU</strong></div>`).join('') : '<div>이 자원의 5.0.0 제보는 이 스냅샷에 없습니다.</div>'}
      <p class="cx-sub">선별한 판매 제보입니다. 현재 매입 여부, 재고 및 전체 지역 최고가는 확인하지 않았습니다.</p>
    </section>`;
  }
  function loadMarket5() {
    if (market5Task) return;
    market5Task = fetch('market_alpha5.json?v=1').then(r => r.ok ? r.json() : null).then(data => {
      if (!data?.sales || data.meta?.version !== '5.0.0') return;
      MARKET5 = data;
      if (subTab === 'sell') drawSell();
    }).catch(() => {});
  }
  function drawSell() {
    const list = $('mmSellList');
    if (!list || !DATA) return;
    const minerals = selectedMinerals('mmSellMineralChecks');
    if (!minerals) { list.innerHTML = '<p class="cx-sub">위에서 광물을 체크하세요. 체크한 광물의 판매처를 보여줍니다.</p>'; return; }
    if (!minerals.length) { list.innerHTML = '<p class="cx-sub">선택한 광물의 판매 정보가 없습니다.</p>'; return; }
    list.replaceChildren();
    minerals.sort((a,b) => a.name.localeCompare(b.name)).forEach(m => {
      const card = document.createElement('article');
      card.className = 'mm-loc';
      card.style.marginBottom = '10px';
      const h = document.createElement('h3');
      h.style.margin = '0';
      h.textContent = m.name;
      card.appendChild(h);
      card.insertAdjacentHTML('beforeend', sell5HTML(m.name, MARKET5));
      const archived = document.createElement('details'); archived.className = 'pf-var';
      archived.innerHTML = '<summary>이전 판매처 참고 · 5.0 미확인</summary><p class="cx-sub">이전 기준 판매가 ' + (m.price ? fmtInt(m.price) + ' aUEC/SCU' : '정보 없음') + '</p>';
      const sellBox = document.createElement('div'); sellBox.className = 'mm-sell';
      const spots = (m.sell_spots || []).slice(0, 5);
      if (spots.length) {
        spots.forEach((s, idx) => {
          const d = document.createElement('div');
          const where = [s.system, s.planet].filter(Boolean).map(esc).join(' · ');
          d.innerHTML = '<span>' + (idx === 0 ? '★ ' : '') + esc(s.terminal || '') + (where ? ' · ' + where : '') + '</span><b>' + fmtInt(s.price) + ' aUEC/SCU</b>';
          sellBox.appendChild(d);
        });
      } else {
        sellBox.innerHTML = '<div><span>판매처 정보 없음</span></div>';
      }
      archived.appendChild(sellBox);
      card.appendChild(archived);
      list.appendChild(card);
    });
    const src = document.createElement('p'); src.className = 'cx-sub';
    src.textContent = '이전 판매처 출처: ' + (DATA.sell_source || 'UEX') + (DATA.sell_collected_at ? (' · 수집 ' + String(DATA.sell_collected_at).slice(0, 19).replace('T', ' ')) : '') + '. 가격은 실시간으로 변동됩니다. 위치 데이터 패치 ' + (DATA.version || '없음') + '.';
    list.appendChild(src);
  }
  const NYX_METHODS = {ship:'함선', vehicle:'차량', hand:'손채굴'};
  const NYX_GROUND = {granite_01:'화강암 01', granite_02:'화강암 02', semi_arid_01:'반건조 01',
    limestone_02:'석회암 02', balanced_01:'균형 01', arid_01:'건조 01', LooseRock:'돌 지형',
    Grass_Low:'낮은 풀', Grass_High:'높은 풀', Water_Stagnant:'고인 물'};
  function nyxGroups(entries, method) {
    const groups = new Map();
    for (const r of entries) {
      if (method !== 'all' && r.kind !== method) continue;
      const key = `${r.kind}/${r.ground}`;
      if (!groups.has(key)) groups.set(key, {kind:r.kind, ground:r.ground, rows:[]});
      groups.get(key).rows.push(r);
    }
    return [...groups.values()];
  }
  function drawNyx() {
    const meta = $('mmNyxMeta'), grid = $('mmNyxGrid');
    if (!meta || !grid || !NYX) return;
    const groups = nyxGroups(NYX.entries, $('mmNyxMethod')?.value || 'all');
    meta.textContent = `${NYX.build} · ${groups.reduce((n, g) => n + g.rows.length, 0)}개 지형·광상 기록`;
    grid.innerHTML = groups.map(g => `<article class="mm-loc" style="margin-bottom:8px">
      <b>${esc(NYX_METHODS[g.kind])} · ${esc(NYX_GROUND[g.ground] || g.ground)}</b>
      <div class="cx-sub">${esc(g.ground)}</div><div class="mm-parts">
      ${g.rows.map(r => `<div class="mm-part"><span>${esc(r.deposit)}</span><span>밀도 ${esc(r.density)}</span></div>`).join('')}</div></article>`).join('');
    const link = $('mmNyxSource');
    if (link) { link.href = NYX.source; link.hidden = false; }
  }
  function loadNyx() {
    if (NYX || nyxLoading) return;
    nyxLoading = true;
    const meta = $('mmNyxMeta'); if (meta) meta.textContent = 'Nyx I 기록 불러오는 중…';
    fetch('mining_nyx5.json?v=1').then(r => {
      if (!r.ok) throw new Error('Nyx terrain load failed');
      return r.json();
    }).then(d => { NYX = d; drawNyx(); }).catch(() => {
      if (meta) meta.textContent = 'Nyx I 기록을 불러오지 못했습니다. 다른 채광 자료는 계속 볼 수 있습니다.';
    }).finally(() => { nyxLoading = false; });
  }
  function applySubTab() {
    const mining = subTab === 'mining';
    const refine = subTab === 'refine';
    if (refine) loadRefine5();
    const sell = subTab === 'sell';
    if (sell) loadMarket5();
    const nyx = $('mmSubNyx'); if (nyx) nyx.hidden = subTab !== 'nyx';
    if (subTab === 'nyx') loadNyx();
    const a = $('mmSubMining'); if (a) a.hidden = !mining;
    const b = $('mmBody'); if (b) b.hidden = !mining;
    const r = $('mmSubRefine'); if (r) r.hidden = !refine;
    const s = $('mmSubSell'); if (s) s.hidden = !sell;
    document.querySelectorAll('#mmSubTabs button').forEach(btn => {
      const on = btn.dataset.mmSub === subTab;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }
  function drawAll() {
    drawLocations();
    drawRefine();
    drawSell();
    applySubTab();
  }
  function build() {
    const grid = $('mmGrid');
    if (grid) grid.innerHTML = '<div class="cx-empty">채광 정보를 불러오는 중…</div>';
    fetch('mining.json?v=1').then(r => {
      if (!r.ok) throw new Error('mining load failed');
      return r.json();
    }).then(d => {
      DATA = d;
      buildFilters();
      drawAll();
    }).catch(() => {
      if (grid) grid.innerHTML = '<div class="cx-empty">채광 정보를 불러오지 못했습니다.</div>';
      const list = $('mmRefineList');
      if (list) list.innerHTML = '<p class="cx-sub">채광 정보를 불러오지 못했습니다.</p>';
      const sellList = $('mmSellList');
      if (sellList) sellList.innerHTML = '<p class="cx-sub">채광 정보를 불러오지 못했습니다.</p>';
    });
    $('mmNyxMethod')?.addEventListener('change', drawNyx);
    const tabs = $('mmSubTabs');
    if (tabs && !tabs.dataset.bound) {
      tabs.dataset.bound = '1';
      tabs.querySelectorAll('button').forEach(btn => {
        btn.addEventListener('click', () => {
          subTab = btn.dataset.mmSub || 'mining';
          drawAll();
        });
      });
    }
    const search = $('mmSearch');
    if (search && !search.dataset.bound) {
      search.dataset.bound = '1';
      search.addEventListener('input', drawLocations);
    }
    const rAll = $('mmRefineSelectAll'), rClr = $('mmRefineClearAll'), sAll = $('mmSellSelectAll'), sClr = $('mmSellClearAll');
    if (rAll && !rAll.dataset.bound) { rAll.dataset.bound = '1'; rAll.addEventListener('click', () => { document.querySelectorAll('#mmRefineMineralChecks input[type="checkbox"]').forEach(e => { e.checked = true; }); drawRefine(); }); }
    if (rClr && !rClr.dataset.bound) { rClr.dataset.bound = '1'; rClr.addEventListener('click', () => { document.querySelectorAll('#mmRefineMineralChecks input[type="checkbox"]').forEach(e => { e.checked = false; }); drawRefine(); }); }
    if (sAll && !sAll.dataset.bound) { sAll.dataset.bound = '1'; sAll.addEventListener('click', () => { document.querySelectorAll('#mmSellMineralChecks input[type="checkbox"]').forEach(e => { e.checked = true; }); drawSell(); }); }
    if (sClr && !sClr.dataset.bound) { sClr.dataset.bound = '1'; sClr.addEventListener('click', () => { document.querySelectorAll('#mmSellMineralChecks input[type="checkbox"]').forEach(e => { e.checked = false; }); drawSell(); }); }
    const all = $('mmSelectAll'), clr = $('mmClearAll');
    if (all && !all.dataset.bound) {
      all.dataset.bound = '1';
      all.addEventListener('click', () => {
        document.querySelectorAll('#mmMineralChecks input[type="checkbox"]').forEach(e => { e.checked = true; });
        drawAll();
      });
    }
    if (clr && !clr.dataset.bound) {
      clr.dataset.bound = '1';
      clr.addEventListener('click', () => {
        document.querySelectorAll('#mmMineralChecks input[type="checkbox"]').forEach(e => { e.checked = false; });
        drawAll();
      });
    }
  }
  window.miningShow = function () {
    if (built) return;
    built = true;
    build();
  };
})();
