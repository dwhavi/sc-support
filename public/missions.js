// 미션도감 — missions.json(scunpacked 게임 파일 추출 데이터)만 표시. 없는 값은 '데이터 없음', 추정 안 함.
// 항성계 탭: sys 필드는 starmap 부모 체인으로 계산한 소속 항성계. 지역 데이터가 없는 미션은 모든 탭에 표시하되 뱃지로 표기.
// 설명: desc(영문 원문, 정본) + missions_ko.json(기계번역 참고용) 병기.
(function () {
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const fmt0 = n => n == null ? '없음' : Math.round(n).toLocaleString('en-US');
  const dbgName = s => esc(String(s || '').replace(/^(PU_|FTL_)/, '').replace(/_/g, ' '));
  const titleHtml = t => {
    const ko = TITLE_KO[t];
    return `<span class="ms-title-stack"><span class="ms-title-en">${esc(t)}</span>${ko ? `<span class="ms-title-ko">${esc(ko)}</span>` : ''}</span>`;
  };
  const titleOf = m => m.t ? titleHtml(m.t) : `<span class="ms-dim">${dbgName(m.dbg)} (제목 데이터 없음 · 내부 이름)</span>`;
  // 설명 본문: <EM4> 강조를 살리고 줄바꿈 유지
  const fmtDesc = s => esc(s)
    .replace(/&lt;EM\d&gt;/g, '<b class="ms-em">').replace(/&lt;\/EM\d&gt;/g, '</b>')
    .replace(/\n/g, '<br>');

  const SYS = [['Stanton', '스탠턴'], ['Pyro', '파이로'], ['Nyx', '닉스']];
  const sysKo = id => (SYS.find(s => s[0] === id) || [id, id])[1];

  let DATA = null, KO = {}, TITLE_KO = {}, buildTask = null, infoTask = null, detailTask = null, routed = null;
  let BPX = null, bpSel = null, CONTRACTS5 = null;
  let sys = 'Stanton', cat = 'all', q = '', onlyBp = false, giver = 'all';

  const CAT_ORDER = ['용병', '현상금 사냥', '배달', '커리어', '운송', '운송 (로컬)', '운송 (행성 내)', '운송 (항성계 내)', '운송 (항성계간)', '조사', '우선 임무', '샐비지', '함선 채광', '지상 차량 채광', '수동 채광', '채광', '급유', '정비', '수집', '수색', '레이싱', '서비스 비컨', '약속', '위켈로 (탈것)', '위켈로 (기타 아이템)', '바탈리아', 'RSI 디스커버리 이벤트', 'PvP', '연구', 'ECN 경보', '기타'];

  // 지역 데이터가 없는 미션(sys 없음)은 어느 항성계에서든 나올 수 있으므로 모든 탭에 포함
  const inSys = m => !m.sys || !m.sys.length || m.sys.includes(sys);
  const sysItems = () => DATA.items.filter(inSys);

  function cats() {
    const seen = {};
    sysItems().forEach(m => { seen[m.c] = (seen[m.c] || 0) + 1; });
    return CAT_ORDER.filter(c => seen[c]).map(c => [c, seen[c]]);
  }
  const GIVER_KO = {"Adagio Holdings": "아다지오 홀딩스", "Anya Sugari": "아냐 슈가리", "ArcCorp": "아크코프", "Baylor Ward": "베일러 워드", "Bit Zeros": "비트 제로스", "BlacJac Security": "블랙잭 시큐리티", "BlacJacBountyDepartment": "블랙잭 현상금 부서", "Bounty Hunters Guild": "현상금 사냥꾼 길드", "CIVILIAN DEFENSE FORCE INITIATIVE": "민간 방위군 이니셔티브", "Citizens For Prosperity": "번영을 위한 시민들", "Citizens for Prosperity": "번영을 위한 시민들", "Civilian Defense Force": "민간 방위군", "Clovus Darneely": "클로버스 다닐리", "Constantine Hurston": "콘스탄틴 허스턴", "Cornerstone Developments": "코너스톤 디벨롭먼츠", "Covalex": "코발렉스", "Covalex Independent Contractors": "코발렉스 독립 계약자", "Crusader Industries": "크루세이더 인더스트리즈", "Crusader Security": "크루세이더 시큐리티", "CrusaderBountyDepartment": "크루세이더 현상금 부서", "Dead Saints": "데드 세인츠", "Eckhart Security": "에크하트 시큐리티", "Ed Biollo": "에드 비올로", "FTL Courier": "FTL 택배", "Foxwell Enforcement": "폭스웰 인포스먼트", "Gilly's Flight School": "길리 비행학교", "Gloria Theolone": "글로리아 테올론", "Headhunters": "헤드헌터스", "Highpoint Wilderness Specialists": "하이포인트 야생 전문가", "Hockrow Agency": "호크로 에이전시", "How to Play Guide": "플레이 가이드", "Hurston Dynamics": "허스턴 다이내믹스", "Hurston Security": "허스턴 시큐리티", "HurstonBountyDepartment": "허스턴 현상금 부서", "InterSec Defense Solutions": "인터섹 방위 솔루션", "Jo Jangles (WIP)": "조 쟁글스 (WIP)", "Klescher Rehabilitation Facilities": "클레셔 교정 시설", "Ling Family Hauling": "링 패밀리 운송", "MT Protection Services": "MT 보호 서비스", "MicroTechBountyDepartment": "마이크로텍 현상금 부서", "Miles Eckhart": "마일스 에크하트", "MissionGiver_CovalexIndependentContractors": "코발렉스 독립 계약자", "MissionGiver_LingFamilyHauling": "링 패밀리 운송", "MissionGiver_RedWindLinehaul": "레드 윈드 라인홀", "N/A": "해당 없음", "NorthRock_Bounty": "노스록 현상금", "Northrock Service Group": "노스록 서비스 그룹", "Olympus Principal": "올림푸스 프린시펄", "Rayari Inc.": "라야리", "Rayari Incorporated": "라야리", "Recco Battaglia": "레코 바타글리아", "Red Wind Linehaul": "레드 윈드 라인홀", "Roberts Space Industries": "로버츠 스페이스 인더스트리즈", "Rough & Ready": "러프 앤 레디", "Ruto": "루토", "SENDER NOT FOUND": "발신자 불명", "Sam Besser": "샘 베서", "Shubin Interstellar": "슈빈 인터스텔라", "Tar Pits": "타르 핏츠", "Tecia \"Twitch\" Pacheco": "테시아 \"트위치\" 파체코", "Tecia Pacheco": "테시아 파체코", "Thrace Pinter": "트레이스 핀터", "Unified Distribution Management": "통합 유통 관리", "United Wayfarers Club": "유나이티드 웨이페어러스 클럽", "Vaughn": "본", "Wallace Klim": "월리스 클림", "Wikelo": "위켈로", "Wildstar Racing": "와일드스타 레이싱", "XenoThreat": "제노스렛", "microTech": "마이크로텍"};
  const giverLabel = g => GIVER_KO[g] ? `${GIVER_KO[g]}[${g.replace(/^MissionGiver_/,'')}]` : g;
  function givers() {
    const seen = {};
    // 선택한 항성계 + 분류에 해당하는 미션의 발주처만 표시 (해석 안 된 '~mission(' 자리표시자 제외)
    sysItems().filter(m => cat === 'all' || m.c === cat).forEach(m => (m.g || []).forEach(g => { if (!g.startsWith('~mission(')) seen[g] = (seen[g] || 0) + 1; }));
    return Object.entries(seen).sort((a, b) => giverLabel(a[0]).localeCompare(giverLabel(b[0]), 'ko'));
  }
  function filtered() {
    return sysItems().filter(m =>
      (cat === 'all' || m.c === cat) &&
      (giver === 'all' || (m.g || []).includes(giver)) &&
      (!onlyBp || (m.bp || []).length > 0) &&
      (!q || (m.t + ' ' + (m.g || []).join(' ') + ' ' + (m.pre || []).join(' ') + ' ' + (m.bp || []).map(b => b.n).join(' ') + ' ' + (m.loc || []).join(' ')).toLowerCase().includes(q)));
  }

  // ── 청사진 검색: 청사진 이름(영문 원문 + 일부 한글 보조어)으로 찾아 보상으로 주는 미션을 나열 ──
  const chText = ch => (ch && ch.length) ? [...new Set(ch.map(c => Math.round(c * 100)))].join('/') + '%' : null;
  function bpRangeText(e) {
    if (e.max == null) return '확률 데이터 없음';
    const lo = Math.round(e.min * 100), hi = Math.round(e.max * 100);
    return '획득 확률 ' + (lo === hi ? lo : lo + '~' + hi) + '%';
  }
  function renderBpPanel() {
    const P = $('msBpPanel'), qv = $('msBpSearch').value;
    if (!qv.trim()) { P.hidden = true; P.innerHTML = ''; bpSel = null; return; }
    const res = window.MissionBp.search(BPX, qv);
    P.hidden = false;
    if (!res.length) { P.innerHTML = '<h4>청사진 검색 결과 없음</h4><div class="ms-dim">일치하는 청사진이 없습니다. 이름은 게임 데이터의 영문 원문 기준이고, 헬멧·다리·저격 등 일반 단어는 한글로도 검색됩니다.</div>'; return; }
    if (bpSel && !res.some(e => e.key === bpSel)) bpSel = null;
    if (!bpSel && res.length === 1) bpSel = res[0].key;
    const shown = res.slice(0, 40);
    let h = `<h4><span>📐 청사진 ${res.length}종${res.length > shown.length ? ' (상위 ' + shown.length + '종 표시)' : ''}</span><button type="button" class="ms-bpx" id="msBpClear">검색 닫기</button></h4>`;
    shown.forEach(e => {
      const on = e.key === bpSel;
      h += `<button type="button" class="ms-bpr${on ? ' on' : ''}" data-bpk="${esc(e.key)}"><span class="nm">${esc(e.name)}</span><span class="meta">미션 ${e.missions.length}개 · ${esc(bpRangeText(e))}</span><span class="meta" data-bpl="${esc(e.name)}"></span></button>`;
      if (on) {
        const ms = e.missions.slice().sort((a, b) => (Math.max.apply(null, (b.ch || [-1])) - Math.max.apply(null, (a.ch || [-1]))));
        h += ms.map(r => {
          const m = DATA.items[r.mi];
          const sysT = (m.sys && m.sys.length) ? m.sys.map(sysKo).join('·') : '지역 데이터 없음';
          return `<button type="button" class="ms-bpm" data-bpmi="${r.mi}"><b>${esc(m.t || dbgName(m.dbg))}</b>${m.tk ? '' : ''} <span class="ms-dim">${esc(m.c)} · ${esc((m.g || []).join(', ') || '발주처 데이터 없음')} · ${esc(sysT)}</span> — <span class="ch">${chText(r.ch) ? '획득 확률 ' + chText(r.ch) : '<span class="ms-dim">확률 데이터 없음</span>'}</span></button>`;
        }).join('');
      }
    });
    P.innerHTML = h;
    $('msBpClear').onclick = () => { $('msBpSearch').value = ''; renderBpPanel(); };
    P.querySelectorAll('[data-bpk]').forEach(b => b.onclick = () => { bpSel = bpSel === b.dataset.bpk ? null : b.dataset.bpk; renderBpPanel(); });
    P.querySelectorAll('[data-bpmi]').forEach(b => b.onclick = () => openModal(DATA.items[+b.dataset.bpmi]));
    if (window.cxBpLinks) {
      const spans = [...P.querySelectorAll('[data-bpl]')];
      window.cxBpLinks(spans.map(s => s.dataset.bpl)).then(ok => spans.forEach(s => {
        if (!ok[s.dataset.bpl] || !s.isConnected) return;
        s.innerHTML = '<a href="#" class="ms-bplink" title="스타도감 상세 팝업 열기">스타도감 🔍</a>';
        s.firstChild.onclick = ev => { ev.preventDefault(); ev.stopPropagation(); window.cxBpOpen(s.dataset.bpl); };
      })).catch(() => {});
    }
  }
  function searchBp(name) {
    closeModal();
    $('msBpSearch').value = name; bpSel = window.MissionBp.norm(name);
    renderBpPanel();
    $('msBpPanel').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function rewardText(m) {
    if (m.rw) {
      const [a, b] = m.rw;
      const t = a === b ? fmt0(a) : fmt0(a) + ' ~ ' + fmt0(b);
      return t + ' aUEC' + (m.rwm ? ' (일부 변형 동적 보상)' : '');
    }
    if (m.rwc) return '동적 계산 (데이터에 고정값 없음)';
    return '데이터 없음';
  }
  function reqText(m) {
    if (!m.req) return '데이터 없음';
    let t = (m.req.f ? m.req.f + ' ' : '') + (m.req.n ? m.req.n : '') + (m.req.r != null ? ' (평판 ' + fmt0(m.req.r) + ' 이상)' : (m.req.n ? ' 이상' : ''));
    t = t.trim();
    if (m.reqmax) t += ' ~ ' + m.reqmax.n + (m.reqmax.r ? ' (' + fmt0(m.reqmax.r) + ' 미만)' : '') + '까지';
    return t;
  }
  function repText(m) {
    if (!m.rep || !m.rep.length) return null;
    return m.rep.map(r => {
      const a = (r.a || []).map(x => '+' + fmt0(x)).join('/');
      return esc(r.f) + (r.s ? ' · ' + esc(r.s) : '') + (a ? ': <b>' + a + '</b>' : '') + (r.t ? ' <span class="ms-dim">(' + esc(r.t.join(', ')) + ')</span>' : '');
    }).join('<br>');
  }
  function repCardText(m) {
    if (!m.rep || !m.rep.length) return '데이터 없음';
    return m.rep.map(r => {
      const a = (r.a || []).map(x => '+' + fmt0(x)).join('/');
      return esc(r.f) + (a ? ' ' + a : '');
    }).join(' · ');
  }

  function card(m, i) {
    const bp = (m.bp || []).length;
    const noLoc = !m.sys || !m.sys.length;
    return `<button class="cx-card" data-mi="${i}">
      <div class="cx-top"><span class="cx-cat">${esc(m.c)}</span><span class="cx-sub">${m.n > 1 ? '변형 ' + m.n + '개' : ''}</span></div>
      <div class="cx-name">${titleOf(m)}</div>
      <div class="cx-sub">${esc((m.g || []).join(', ') || '발주처 데이터 없음')}</div>
      <div class="pf-stats">
        <div><span>보상</span><b>${esc(rewardText(m))}</b></div>
        <div><span>평판 획득</span><b class="ms-rep">${repCardText(m)}</b></div>
        <div><span>수행 가능 평판</span><b>${esc(reqText(m))}</b></div>
      </div>
      ${bp ? `<div class="ms-bp">📐 청사진 ${bp}종</div>` : ''}
      ${(m.fl || []).includes('불법') ? '<div class="ms-ill">⚠ 불법</div>' : ''}
      ${noLoc ? '<div class="ms-noloc">지역 데이터 없음 — 전 항성계 가능</div>' : ''}
    </button>`;
  }

  function render() {
    const list = filtered();
    const groups = {};
    list.forEach(m => { (groups[m.c] = groups[m.c] || []).push(m); });
    let h = '';
    for (const [c] of cats()) {
      const ms = groups[c];
      if (!ms) continue;
      h += `<div class="cx-group-h">${esc(c)} <span>${ms.length}개 미션 · 변형 ${ms.reduce((s, m) => s + m.n, 0)}개</span></div>`;
      h += ms.map(m => card(m, DATA.items.indexOf(m))).join('');
    }
    $('msGrid').innerHTML = h || '<div class="cx-empty">조건에 맞는 미션이 없습니다.</div>';
    $('msGrid').querySelectorAll('[data-mi]').forEach(b => b.onclick = () => openModal(DATA.items[+b.dataset.mi]));
  }

  function renderSysTabs() {
    $('msSys').innerHTML = SYS.map(([id, ko]) => {
      const n = DATA.items.filter(m => !m.sys || !m.sys.length || m.sys.includes(id)).length;
      return `<button class="ms-sys-btn${sys === id ? ' on' : ''}" data-sys="${id}">${ko} <span class="n">${n}</span></button>`;
    }).join('');
    $('msSys').querySelectorAll('[data-sys]').forEach(b => b.onclick = () => {
      sys = b.dataset.sys; cat = 'all'; giver = 'all';
      renderSysTabs(); renderTabs(); render();
    });
  }

  function renderTabs() {
    const cs = cats();
    const total = cs.reduce((s, [, n]) => s + n, 0);
    $('msTabs').innerHTML = `<button class="chip${cat === 'all' ? ' on' : ''}" data-cat="all">전체 <span class="pf-n">${total}</span></button>` +
      cs.map(([c, n]) => `<button class="chip${cat === c ? ' on' : ''}" data-cat="${esc(c)}">${esc(c)} <span class="pf-n">${n}</span></button>`).join('');
    $('msTabs').querySelectorAll('[data-cat]').forEach(b => b.onclick = () => { cat = b.dataset.cat; renderTabs(); render(); });
    const gs = givers();
    if (giver !== 'all' && !gs.some(([g]) => g === giver)) giver = 'all';
    $('msGiver').innerHTML = `<option value="all">발주처 전체</option>` + gs.map(([g, n]) => `<option value="${esc(g)}"${g === giver ? ' selected' : ''}>${esc(giverLabel(g))} (${n})</option>`).join('');
  }

  function descBlock(m) {
    if (!m.desc) {
      return `<div class="ms-desc"><h4>미션 내용</h4><div class="ms-dim">데이터 없음</div></div>`;
    }
    const ko = m.desch && KO[m.desch];
    const koPart = ko
      ? `<h4>미션 내용 · 한글 번역 (기계번역 참고용 — 정확한 내용은 아래 원문 기준)</h4><div class="ko">${fmtDesc(ko)}</div>`
      : `<h4>미션 내용</h4><div class="ms-dim">한글 번역 데이터 없음 — 원문만 표시합니다.</div>`;
    return `<div class="ms-desc">${koPart}
      <div class="en"><h4>원문 (English · 정본)</h4>${fmtDesc(m.desc)}</div>
      ${m.descv > 1 ? '<div class="ms-dim" style="margin-top:8px">지역·조건 변형마다 문구가 조금씩 다를 수 있으며, 대표 1건을 표시했습니다.</div>' : ''}
    </div>`;
  }

  function removeModal() {
    const o = $('msModal');
    if (o) o.remove();
    if (!document.querySelector('.cx-modal-back')) document.body.classList.remove('cx-modal-open');
  }
  function closeModal() {
    removeModal();
    if (routed && location.hash === '#mission/' + routed) history.replaceState(history.state, '', '#mission');
    routed = null;
  }
  window.msCloseModal = closeModal; // 사이트 공통: 바깥 영역 클릭 닫기 훅
  window.msDismissRoute = () => { if (routed) closeModal(); };
  function contractEvidence(m) {
    const entry = CONTRACTS5?.groups[m.id];
    if (!entry) return '';
    const types = entry.handlers.map(esc).join(' · ') || '유형 데이터 없음';
    const pay = Object.entries(entry.amounts).map(([unit, values]) => `${values.map(fmt0).join(' / ')} ${esc(unit)}`).join(' · ');
    const parts = [];
    if (pay) parts.push(`<div>확인된 기본 보상: ${pay}</div>`);
    if (entry.dynamic) parts.push(`<div>동적 보상 변형: ${entry.dynamic}개 (고정값 없음)</div>`);
    if (entry.poolCount) parts.push(`<div>청사진 보상 묶음: ${entry.poolCount}개${entry.blueprintExamples.length ? ` · 예: ${entry.blueprintExamples.map(esc).join(', ')}` : ''}</div>`);
    return `<section class="panel" data-contract-live5 style="margin:8px 0">
      <h4>5.0 LIVE 계약 대조</h4><p class="cx-sub">기존 계약 변형 ${entry.baselineVariants}개 중 ${entry.matched}개가 일치했습니다. 게임 안에서 수락할 수 있다는 뜻은 아닙니다.</p>
      <div>계약 유형(원본): ${types}</div>${parts.join('')}
      <div class="cx-sub">청사진은 묶음 예시이며 개별 획득률을 뜻하지 않습니다. ${esc(CONTRACTS5.meta.build)} · <a href="${esc(CONTRACTS5.meta.url)}" style="color:var(--acc)" target="_blank" rel="noopener noreferrer">원본 ↗</a></div>
    </section>`;
  }
  function missionDetail(m) {
    const rows = [];
    const row = (k, v) => { if (v) rows.push(`<tr><td>${k}</td><td>${v}</td></tr>`); };
    row('분류', esc(m.c) + (m.n > 1 ? ` · 같은 미션 변형 ${m.n}개(지역·조건별 계약 묶음)` : ''));
    if (m.tv && m.tv.length > 1) row('제목 변형', m.tv.map(titleHtml).join('<br>') + '<br><span class="ms-dim">같은 미션이 수락 때마다 이 중 하나의 제목으로 표시됨</span>');
    row('발주처', esc((m.g || []).join(', ') || '데이터 없음'));
    row('항성계', (m.sys && m.sys.length) ? esc(m.sys.map(sysKo).join(' · ')) : '<span class="ms-dim">데이터 없음 — 전 항성계에서 나올 수 있음</span>');
    row('보상', esc(rewardText(m)));
    row('평판 획득', repText(m) || '데이터 없음');
    if (m.replost && m.replost.length) row('평판 손실(실패 등)', m.replost.map(r => esc(r.f) + ': <b>' + r.a.map(x => fmt0(x)).join('/') + '</b>').join('<br>'));
    row('수행 가능 평판', esc(reqText(m)));
    if (m.pre && m.pre.length) row('선행 미션', m.pre.map(x => esc(x)).join('<br>'));
    if (m.pret && m.pret.length) row('선행 조건(태그)', '<span class="ms-dim">' + m.pret.map(x => esc(x)).join(', ') + ' — 게임 데이터상 태그 조건, 정확한 대상 미션명은 데이터에 없음</span>');
    if (m.bp && m.bp.length) row('청사진 보상', m.bp.map(b => '<span data-bpn="' + esc(b.n) + '">' + esc(b.n) + '</span>' + (b.ch ? ' <span class="ms-dim">(획득 확률 ' + b.ch.map(c => Math.round(c * 100) + '%').join('/') + ')</span>' : '')).join('<br>'));
    if (m.loc && m.loc.length) row('수락 가능 지역', esc(m.loc.join(', ')));
    if (m.fl && m.fl.length) row('특이사항', esc(m.fl.join(' · ')));
    if (m.tm) row('소요 시간(데이터 기준)', m.tm[0] === m.tm[1] ? m.tm[0] + '분' : m.tm[0] + ' ~ ' + m.tm[1] + '분');
    return `<div class="cx-d-sub"><b>${esc(m.c)}</b> · ${esc((m.g || []).join(', ') || '발주처 데이터 없음')}</div>
      ${contractEvidence(m)}
      <p class="cx-sub" data-contract-legacy>기존 미션 상세: ${esc(DATA.meta.gameVersion)}</p>
      ${descBlock(m)}
      <table class="cx-d-table">${rows.join('')}</table>
      <div class="cx-sub ms-note">출처: ${esc(DATA.meta.source)} · 게임 버전 ${esc(DATA.meta.gameVersion)}. 게임 파일 추출 값이라 실제 패치·서버 상태에 따라 다를 수 있습니다. 값이 없는 항목은 '데이터 없음'이며 추정값이 아닙니다.</div>`;
  }

  function openModal(m) {
    closeModal();
    const d = document.createElement('div');
    d.id = 'msModal'; d.className = 'cx-modal-back';
    d.innerHTML = `<div class="cx-modal panel" role="dialog" aria-modal="true" aria-labelledby="msModalTitle"><h3><span class="ms-modal-title" id="msModalTitle">${titleOf(m)}</span><button class="modal-x cx-close" id="msClose" aria-label="닫기">✕</button></h3>
      ${missionDetail(m)}</div>`;
    document.body.appendChild(d); document.body.classList.add('cx-modal-open');
    d.querySelectorAll('[data-bpn]').forEach(s => { s.classList.add('ms-bpn'); s.title = '이 청사진을 주는 다른 미션 검색'; s.style.cursor = 'pointer'; s.onclick = ev => { if (ev.target.closest('.ms-bplink')) return; searchBp(s.dataset.bpn); }; });
    if (m.bp && m.bp.length && window.cxBpLinks) {
      const spans = [...d.querySelectorAll('[data-bpn]')];
      window.cxBpLinks(spans.map(s => s.dataset.bpn)).then(ok => {
        spans.forEach(s => {
          if (!ok[s.dataset.bpn] || !s.isConnected) return;
          s.insertAdjacentHTML('beforeend', ' <a href="#" class="ms-bplink" title="스타도감 상세 팝업 열기">🔍</a>');
          s.lastElementChild.onclick = ev => { ev.preventDefault(); window.cxBpOpen(s.dataset.bpn); };
        });
      }).catch(() => {});
    }
    $('msClose').onclick = closeModal; // 바깥 영역 클릭 닫기는 공통 핸들러(app.js)가 처리
  }

  async function getJSON(url) {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    return response.json();
  }
  // 제작도감과 미션도감이 같은 미션 본문/제목 스냅샷을 한 번만 불러온다.
  window.missionInfo = () => {
    if (!infoTask) infoTask = Promise.all([
      getJSON('missions.json?v=3'), getJSON('missions_titles_ko.json?v=1').catch(() => ({}))
    ]).then(([data, titles]) => ({ data, titles: titles.ko || {} })).catch(error => {
      infoTask = null;
      throw error;
    });
    return infoTask;
  };
  function loadMissionDetail() {
    if (!detailTask) detailTask = Promise.all([
      window.missionInfo(), getJSON('missions_ko.json?v=1').catch(() => ({})),
      getJSON('mission_contracts_alpha5.json?v=1').catch(() => null),
    ]).then(([info, descriptions, coverage]) => {
      DATA = info.data;
      TITLE_KO = info.titles;
      KO = descriptions.ko || {};
      CONTRACTS5 = coverage?.meta?.legacyCommit === DATA.meta.sourceCommit ? coverage : null;
    }).catch(error => { detailTask = null; throw error; });
    return detailTask;
  }

  // Native dialog stays above the still-open blueprint dialog in the browser's top layer.
  window.msOpenCraftingPreview = function (id, trigger, parent) {
    if (!/^[0-9a-f]{20}$/.test(id) || !parent.open || $('crMissionDialog')) return false;
    const top = parent.scrollTop;
    const d = document.createElement('dialog');
    d.id = 'crMissionDialog'; d.className = 'cx-modal panel cr-dialog';
    d.setAttribute('aria-labelledby', 'crMissionTitle');
    d.innerHTML = `<div class="cr-dialog-head"><h3 id="crMissionTitle">미션 상세</h3>
      <button class="modal-x" type="button" aria-label="닫기" autofocus>✕</button></div>
      <div class="cr-mission-detail"><a class="cr-mission-route" href="#mission/${id}">미션도감에서 보기 →</a>
      <div id="crMissionBody"><p class="cx-sub" role="status">미션 데이터를 불러오는 중…</p></div></div>`;
    const closeButton = d.querySelector('button');
    closeButton.onclick = () => d.close();
    d.addEventListener('click', e => {
      if (e.target !== d) return;
      const r = d.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX >= r.right || e.clientY < r.top || e.clientY >= r.bottom) d.close();
    });
    d.addEventListener('close', () => {
      d.remove();
      if (!parent.open) return;
      if (trigger.isConnected) trigger.focus({ preventScroll: true });
      parent.scrollTop = top;
    }, { once: true });
    document.body.appendChild(d);
    d.showModal();
    closeButton.focus({ preventScroll: true });
    const body = d.querySelector('#crMissionBody');
    loadMissionDetail().then(() => {
      if (!d.open) return;
      const mission = DATA.items.find(m => m.id === id);
      if (!mission) { body.textContent = '미션을 찾을 수 없습니다.'; return; }
      d.querySelector('h3').innerHTML = titleOf(mission);
      body.innerHTML = missionDetail(mission);
    }).catch(() => { if (d.open) body.textContent = '미션 데이터를 불러오지 못했습니다. 닫은 뒤 다시 시도해 주세요.'; });
    return true;
  };

  async function build() {
    await loadMissionDetail();
    renderSysTabs();
    renderTabs();
    $('msSearch').oninput = () => { q = $('msSearch').value.trim().toLowerCase(); render(); };
    $('msGiver').onchange = () => { giver = $('msGiver').value; render(); };
    BPX = window.MissionBp.buildIndex(DATA.items);
    $('msBpSearch').oninput = () => { bpSel = null; renderBpPanel(); };
    $('msBp').onchange = () => { onlyBp = $('msBp').checked; render(); };
    $('msMeta').textContent = `미션 ${DATA.meta.missionGroups}개 (계약 ${DATA.meta.contractsReleased.toLocaleString('en-US')}개 묶음) · 출처: scunpacked-data · 게임 버전 ${DATA.meta.gameVersion}${CONTRACTS5 ? ` · ${CONTRACTS5.meta.groups}개 그룹에 5.0 계약 비교` : ''}`;
    render();
  }

  window.missionShow = async function (id) {
    $('msRouteStatus').hidden = true;
    if (!buildTask) buildTask = build().catch(error => { buildTask = null; throw error; });
    try { await buildTask; }
    catch (e) {
      $('msGrid').innerHTML = '<div class="cx-empty">미션 데이터를 불러오지 못했습니다.</div>';
      return;
    }
    if (!id || location.hash !== '#mission/' + id) return;
    const mission = DATA.items.find(m => m.id === id);
    if (!mission) {
      $('msRouteStatus').hidden = false;
      return;
    }
    // 직접 링크의 미션이 있는 항성계를 뒤에 표시한다.
    if (!inSys(mission)) {
      const system = SYS.find(([name]) => mission.sys.includes(name));
      if (system) {
        sys = system[0]; cat = 'all'; giver = 'all';
        renderSysTabs(); renderTabs(); render();
      }
    }
    openModal(mission);
    routed = id;
    $('msClose').focus();
  };
})();
