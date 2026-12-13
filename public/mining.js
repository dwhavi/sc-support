// 채광도감 — mining.json(SC 도우미 /api/mining-info 스냅샷)만 표시. 없는 값은 '없음', 추정 안 함.
// 방법·항성계·광물 체크박스 선택 → 위치별 확률 합산 내림차순. 정제·판매는 체크한 광물만 표시.
(function () {
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const fmtInt = n => n == null || n === '' ? '없음' : Math.round(Number(n)).toLocaleString('en-US');
  const fmtPct = n => (Math.round(Number(n || 0) * 10) / 10).toString().replace(/\.0$/, '') + '%';

  let DATA = null, built = false;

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
  // 정제와 판매를 분리: 정제 효율은 판매가와 분리해 본다. 시간당 가치는 쓰지 않는다.
  function refiningOutput(meth) {
    const y = Number(meth.yield_pct || 0) / 100;
    const t = Number(meth.time_h_per_32 || 0);
    return { out32: y * 32, perHourScu: t > 0 ? y * 32 / t : 0 };
  }
  function drawRefine() {
    const list = $('mmRefineList');
    if (!list || !DATA) return;
    const selected = new Set(checkedValues('mmMineralChecks'));
    const boxesBuilt = $('mmMineralChecks')?.dataset.built === '1';
    if (!boxesBuilt) { list.innerHTML = '<p class="cx-sub">불러오는 중…</p>'; return; }
    if (!selected.size) { list.innerHTML = '<p class="cx-sub">위에서 광물을 체크하세요. 체크한 광물의 정제·판매 정보만 표시됩니다.</p>'; return; }
    let minerals = (DATA.minerals || []).filter(m => selected.has(m.name));
    minerals.sort((a, b) => (b.price || 0) - (a.price || 0) || a.name.localeCompare(b.name));
    if (!minerals.length) { list.innerHTML = '<p class="cx-sub">선택한 광물의 정제 정보가 없습니다.</p>'; return; }
    list.replaceChildren();
    minerals.forEach(m => {
      const card = document.createElement('article');
      card.className = 'mm-loc';
      card.style.marginBottom = '10px';
      const h = document.createElement('h3');
      h.style.margin = '0';
      h.innerHTML = esc(m.name) + ' <span class="cx-sub">' + esc([m.rarity, m.rs ? ('RS ' + m.rs) : ''].filter(Boolean).join(' · ')) + '</span>';
      card.appendChild(h);
      const sec = document.createElement('p'); sec.className = 'cx-sub';
      sec.textContent = '정제 정보 — 판매가와 분리해서 봅니다. 맡겨 둔 뒤 나중에 판매하므로 시간당 가치는 쓰지 않습니다.';
      card.appendChild(sec);
      const tbl = document.createElement('table'); tbl.className = 'mm-ref-table';
      tbl.innerHTML = '<thead><tr><th>정제 방식</th><th>수율</th><th>시간(32SCU)</th><th>수수료</th><th>정제 산출량(32 SCU)</th><th>시간당 SCU</th></tr></thead>';
      const tbody = document.createElement('tbody');
      const scored = (DATA.refining_methods || []).map(meth => ({ meth, met: refiningOutput(meth) }))
        .sort((a, b) => b.met.perHourScu - a.met.perHourScu);
      scored.forEach((row, idx) => {
        const tr = document.createElement('tr');
        const hrs = Number(row.meth.time_h_per_32 || 0);
        const timeTxt = hrs >= 1 ? hrs.toFixed(1).replace(/\.0$/, '') + 'h' : Math.round(hrs * 60) + 'm';
        tr.innerHTML = '<td>' + esc(row.meth.name_ko) + '<br><span class="cx-sub">' + esc(row.meth.name) + ' · ' + esc(row.meth.speed) + '</span></td>' +
          '<td>' + row.meth.yield_pct + '%</td><td>' + timeTxt + '</td><td>' + fmtInt(row.meth.fee_per_batch) + '</td>' +
          '<td>' + row.met.out32.toFixed(1).replace(/\.0$/, '') + ' SCU</td>' +
          '<td class="' + (idx === 0 ? 'best' : '') + '">' + row.met.perHourScu.toFixed(2) + ' SCU/h</td>';
        tbody.appendChild(tr);
      });
      tbl.appendChild(tbody);
      card.appendChild(tbl);
      const sellTitle = document.createElement('p'); sellTitle.className = 'cx-sub';
      sellTitle.textContent = '판매 정보 — 정제와 분리해서, 나중에 팔 때 확인하세요. 기준 판매가 ' + (m.price ? fmtInt(m.price) + ' aUEC/SCU' : '정보 없음') + (DATA.sell_collected_at ? (' · 판매처 수집 ' + String(DATA.sell_collected_at).slice(0, 10)) : '');
      card.appendChild(sellTitle);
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
      card.appendChild(sellBox);
      list.appendChild(card);
    });
    const src = document.createElement('p'); src.className = 'cx-sub';
    src.textContent = '판매처 출처: ' + (DATA.sell_source || 'UEX') + (DATA.sell_collected_at ? (' · 수집 ' + String(DATA.sell_collected_at).slice(0, 19).replace('T', ' ')) : '') + '. 가격은 실시간으로 변동됩니다. 위치 데이터 패치 ' + (DATA.version || '없음') + '.';
    list.appendChild(src);
  }
  function drawAll() {
    drawLocations();
    drawRefine();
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
    });
    const search = $('mmSearch');
    if (search && !search.dataset.bound) {
      search.dataset.bound = '1';
      search.addEventListener('input', drawLocations);
    }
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
