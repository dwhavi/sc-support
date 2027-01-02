// SC Support MVP — db.json + FleetYards live hardpoints
let DB = null, FY = [];
let SHIP_STATUS = null; // public/ship_status.json — 인게임 구현 감사 결과 (2026-11-21)
let curShip = '';
let build = {}; // slotId -> component class
// PWR state: Erkul-style — per-group pip blocks + weapon pool + ON/OFF
// 비행 모드 기준(2026-11-14): QD는 게임 데이터상 전력 세그먼트 집계에 없음(컬럼 제외),
// 추진(FlightController)·생명유지·유틸은 함선 고정 세그먼트값(stockMax) 컬럼,
// 복수 파워플랜트는 게임 결합식(Σ round(X/n)+(n-1)Σsize), 실드는 함선 풀(spool) 상한.
// 검증: 144척 부품 합계와 외부 덤프를 별도 대조, 인게임 실측과 구분.
// Erkul model (NQEKEKTP Ln/U + Qr, main IF pips):
//  계통핍(segOff/grpOff) = 전력 on/off. 무기 풀(poolSel) = 무기 출력, 별도 분리.
//  Ln(): poolRatio=min(1,selected/consumption) — 에너지 무기에만 적용.
//  탄도는 풀 영향 없음. poolSize = 함선 PowerPools.WeaponGun.Size (-1=무제한).
//  blocks from item resource flows Power units; weapon = poolSize cap;
//  coolers individually selectable; click = block on/off, icon = whole group power.
//  PowerDraw(⚡) is display-only; pips are the allocation unit.
// coolerOff: 쿨러 슬롯별 개별 ON/OFF (Erkul 은 쿨러마다 독립 컬럼/pool 을 준다)
// 장착 발전량은 전력 배분의 상한. 구버전 저장본의 계통 오프셋도 읽는다.
// 칸 클릭 = 그 칸까지 직접 배분 / 아이콘 클릭 = 계통 전체 ON·OFF. 미사일은 전력 계통 없음.
// 인게임 캐패시터 삼각형은 '전력이 부족할 때만' 작동하는데, 여기서는 핍을 직접 빼는 방식이
// 그 역할을 대신하므로 스로틀·삼각형 UI 는 두지 않는다.
// 무기 풀: Erkul U()/Ln() — selected=min(poolSize, poolSel), poolRatio=min(1,selected/소모).
const defaultPwr = () => ({ segOff: {}, grpOff: {}, coolerSegs: {}, coolerOff: {}, poolSel: null, groupUnits: null, erkul: false });
let pwr = defaultPwr();
const PWR_EPSILON = 1e-7;
const savedPwr = () => ({ ...pwr });
function restorePwr(saved) {
  const state = defaultPwr();
  for (const key of ['segOff', 'grpOff', 'coolerSegs', 'coolerOff', 'groupUnits']) {
    const value = saved?.[key];
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const valid = key === 'grpOff' || key === 'coolerOff' ? x => typeof x === 'boolean' : x => Number.isFinite(x) && x >= 0;
      state[key] = Object.fromEntries(Object.entries(value).filter(([, x]) => valid(x)));
    }
  }
  if (Number.isFinite(saved?.poolSel)) state.poolSel = saved.poolSel;
  state.erkul = saved?.erkul === true; // Erkul식 Auto 모드 여부
  return state;
}
function pwrIsManual() {
  return pwr.groupUnits != null || pwr.poolSel != null ||
    Object.values(pwr.segOff).some(Boolean) || Object.values(pwr.grpOff).some(Boolean) ||
    Object.keys(pwr.coolerSegs).length > 0 || Object.values(pwr.coolerOff).some(Boolean);
}
const PWR_GROUPS = [
  { id: 'weapon', icon: '🔫', label: '무기', kinds: ['weapon', 'turret', 'turretbase', 'mount'] },
  { id: 'engine', icon: '🚀', label: '추진', kinds: ['engine'] },
  { id: 'shield', icon: '🛡️', label: '실드', kinds: ['shield'] },
  { id: 'qdrive', icon: '🌀', label: '퀀텀', kinds: ['qd'] },
  { id: 'radar', icon: '📡', label: '레이더', kinds: ['radar'] },
  { id: 'lifeSupport', icon: '💨', label: '생명유지', kinds: ['life'] },
  { id: 'coolers', icon: '❄️', label: '쿨러', kinds: ['cooler'] },
  { id: 'utility', icon: '⚙️', label: '유틸', kinds: [] },
];
function kindToGroup(kind) {
  for (const g of PWR_GROUPS) if (g.kinds.includes(kind)) return g.id;
  return 'utility';
}
// 미사일은 전력을 소비하지 않는다 — 인게임 PWR 패널에도 미사일 계통이 없다.
// db.json 의 랙 power=20 은 PowerDraw 추정치(실제 SPowerSegmentResourceUnit 없음)라
// 그대로 쓰면 무기 계통에 랙당 20핍이 잡혀 핍 배분이 망가진다 → 계통 자체에서 제외.
const NO_POWER_KINDS = new Set(['missile']);
// 핍 출처: data/power_units.json → db.json(pw/pwGen), scunpacked items/*.json 원본.
// blocks = ceil(pw), min 1 if fitted — selectable per block, icon toggles group.
// pw 미보유 부품만 PowerDraw 추정치로 폴백(estCount 로 집계).

const $ = id => document.getElementById(id);
// 왼쪽 상단 타이틀 클릭 시 현재 페이지를 새로고침한다.
$('brandTitle')?.addEventListener('click',()=>location.reload());
const fmt = n => n == null ? '—' : (Math.round(n * 10) / 10).toLocaleString('en-US');

// 병합된 무기 별칭 클래스 -> 대표 클래스 (2026-11-28 무기 중복 정리, weapon_variants.py)
let WALIAS = {};
function buildWeaponAliases() {
  WALIAS = {};
  for (const w of (DB.weapons || [])) for (const a of (w.ac || [])) {
    WALIAS[a] = w.class;
    WALIAS[String(a).toLowerCase()] = w.class;
  }
}
// 별칭(구 스킨/장착 변형 클래스)까지 풀어서 무기를 찾는다 — 구 저장 빌드·순정 매칭 유지용
function weaponByClass(cls) {
  if (!cls) return null;
  const pool = DB.weapons || [];
  const hit = pool.find(w => w.class === cls);
  if (hit) return hit;
  if (!Object.keys(WALIAS).length) buildWeaponAliases(); // init() 미경유 컨텍스트 대비 지연 생성
  return pool.find(w => w.class === WALIAS[cls])
      || pool.find(w => w.class === WALIAS[String(cls).toLowerCase()])
      || null;
}

// 표시 시각은 현재 읽은 DB의 생성 시각. 패치 확인이나 사이트 배포 시각과 다르다.
function renderFittingDataTimestamp(generated) {
  const target = $('fittingDataTimestamp');
  // build_db.py가 기록하는 UTC ISO 값만 사용한다. 구버전 DB는 시각을 추정하지 않는다.
  const instant = typeof generated === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(generated)
    ? new Date(generated) : null;
  if (!instant || !Number.isFinite(instant.getTime()) || instant.toISOString() !== generated.replace('Z', '.000Z')) {
    target.textContent = '확인 불가';
    target.removeAttribute('datetime');
    return;
  }
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(instant);
  const { year, month, day, hour, minute } = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  target.textContent = `${year}-${month}-${day} ${hour}:${minute} KST`;
  target.dateTime = generated;
}

async function init() {
  $('status').textContent = 'DB 로딩 중…';
  const r = await fetch('db.json?v=151', {cache:'no-store'});
  if (!r.ok) throw new Error('DB HTTP ' + r.status);
  const raw = await r.text();
  const baseline = JSON.parse(raw);
  DB = baseline;
  renderFittingDataTimestamp(DB.meta?.generated);
  buildWeaponAliases();
  try { const rs = await fetch('ship_status.json?v=1', {cache:'no-store'}); if (rs.ok) SHIP_STATUS = await rs.json(); } catch (e) { /* 감사 파일 없으면 뱃지만 생략 */ }
  loadPatchStatus();
  const ships = DB.ships;
  renderShipList(ships);
  $('status').textContent = `DB 로드 완료 — 함선 ${DB.meta.ships} · 무기 ${DB.meta.weapons} · 실드 ${DB.meta.shields} · 파워 ${DB.meta.powerplants}`;
  $('shipBtn').addEventListener('click', openShipModal);
  $('saveBtn').onclick = saveBuild; $('loadBtn').onclick = loadBuild; $('resetBtn').onclick = resetBuild;
  // 변화량 기준 다시 잡기 (기획안 1)
  const dr = $('deltaReset'); if (dr) dr.onclick = () => deltaSetBaseline('현재 화면');
  // 상단 대메뉴 및 모바일 섹션 탭
  document.querySelectorAll('#mainNav button').forEach(b => b.onclick = () => switchView(b.dataset.view));
  document.querySelectorAll('#mtabbar button').forEach(b => b.onclick = () => setMtab(b.dataset.mtab));
  // 모바일 하단 탭바 (기획안 6): 피팅/도감 전환 + 저장/최적 바로가기
  document.querySelectorAll('#mbbar button').forEach(b => b.onclick = () => {
    const k = b.dataset.mb;
    if (VIEW_NAMES.has(k)) { switchView(k); return; }
    switchView('fitting');
    if (k === 'save') $('saveBtn').click();
    else if (k === 'opt') $('fitBtn').click();
  });
  window.addEventListener('hashchange', openHashView);
  setMtab('summary');
  const hasFitLink = !!new URLSearchParams(location.search).get('fit');
  if (hasFitLink && !location.hash.startsWith('#mission/')) switchView('fitting', true);
  else openHashView();
}

const VIEW_NAMES = new Set(['fitting', 'codex', 'mission', 'mining', 'crafting']);
function openHashView() {
  const id = location.hash.match(/^#mission\/([0-9a-f]{20})$/)?.[1];
  switchView(id ? 'mission' : location.hash.slice(1), true, id);
}

// 기존 탭 주소는 유지하면서 미션 하나를 여는 #mission/<id> 링크도 지원한다.
function switchView(view, fromHash, missionId) {
  const v = VIEW_NAMES.has(view) ? view : 'fitting';
  for (const name of VIEW_NAMES) $(name + 'View').hidden = name !== v;
  const mt = $('mtabbar'); if (mt) mt.style.display = v === 'fitting' ? '' : 'none';
  const mst = $('mstats'); if (mst) mst.style.display = v === 'fitting' ? '' : 'none';
  document.querySelectorAll('#mainNav button').forEach(b => b.classList.toggle('active', b.dataset.view === v));
  document.querySelectorAll('#mbbar button').forEach(b => b.classList.toggle('active', b.dataset.mb === v));
  if (!fromHash && (('#' + v) !== location.hash)) history.pushState(null, '', '#' + v);
  if (v !== 'crafting') window.craftingHide?.();
  if (!missionId) window.msDismissRoute?.();
  if (v === 'codex') window.codexShow?.();
  if (v === 'mission') window.missionShow?.(missionId);
  if (v === 'mining') window.miningShow?.();
  if (v === 'crafting') window.craftingShow?.();
}
window.switchView = switchView;
function setMtab(tab) {
  $('mstats')?.classList.toggle('ov-mobile-summary', tab === 'summary');
  document.querySelectorAll('#mtabbar button').forEach(b => b.classList.toggle('active', b.dataset.mtab === tab));
  document.querySelectorAll('#fittingView [data-mtab]').forEach(p => p.classList.toggle('mtab-on', p.dataset.mtab === tab));
}

async function loadPatchStatus() {
  const summary = $('patchSummary'), info = $('patchInfo');
  try {
    const response = await fetch('patch-status.json?v=2', {cache:'no-store'});
    if (!response.ok) throw new Error('patch status HTTP ' + response.status);
    const patch = await response.json();
    const dataBuild = DB.meta.gameVersion || '버전 미확인';
    const fittingInputs = DB.meta.fittingInputsAlpha5;
    const dataMatches = !fittingInputs && patch.liveClientBuild === dataBuild;
    summary.classList.toggle('patch-version-mismatch', !dataMatches);
    summary.textContent = `LIVE ${patch.liveVersion} · ${fittingInputs ? '피팅 수치 일부 반영' : dataMatches ? '피팅 데이터 일치' : '피팅 데이터 버전 다름'}`;
    const lines = [
      `공식 LIVE 클라이언트: ${patch.liveClientBuild} (${patch.checkedAt})`,
      ...(patch.liveReleaseBuild ? [`최초 출시 빌드: ${patch.liveReleaseBuild}`] : []),
      ...(patch.liveServerBuild ? [`기본 LIVE 서버: ${patch.liveServerBuild} (일부 서버는 최신 핫픽스 시험 중)`] : []),
      fittingInputs ? `피팅 기본 DB: ${dataBuild} · 확인되지 않은 값은 이전 값 유지` : `현재 피팅 데이터: ${dataBuild}`,
      patch.summary,
      '피팅 수치는 게임에서 직접 잰 값이 아닙니다. 지속 DPS는 탄수·연사 시간·재충전 주기로 계산합니다.',
      '전력 배분은 게임의 공급 부족, 열화 및 손상을 모두 재현하지는 않습니다.',
    ];
    if (fittingInputs) {
      const c = fittingInputs.counts;
      lines.unshift(`5.0 입력 반영: 함선 무기 ${c.weapons}종(버스트만 ${fittingInputs.burstOnly}종), 실드 ${c.shields}종, 미사일 ${c.missiles}종 (${fittingInputs.build}). 장착 규칙과 계산식은 그대로입니다.`);
      if (c.racks) lines.splice(1,0,`Polaris S10 어뢰 랙 ${c.racks}개: 랙당 7발, 총 28발. 슬롯과 장착 규칙은 그대로입니다.`);
      if (patch.verifiedFittingHotfix?.base === fittingInputs.build && patch.verifiedFittingHotfix.client === patch.liveClientBuild) {
        lines.splice(1,0,`위 5.0 반영 범위는 클라이언트 핫픽스 ${patch.liveClientBuild} 원본과 수치가 같습니다. 전체 DB가 5.0이라는 뜻은 아닙니다.`);
      }
      if (fittingInputs.stockSlots) lines.splice(1,0,'Razor EX 순정 시스템 6슬롯도 대조했습니다. 실제 적용 여부는 함선 선택 후 표시합니다.');
    } else if (!dataMatches) {
      lines.unshift('아래 피팅 수치와 추천은 현재 불러온 DB 기준입니다. 현재 LIVE 버전과 일치하지 않으니 최신 LIVE 밸런스로 보지 마세요.');
    }
    info.replaceChildren();
    for (const line of lines) {
      const p = document.createElement('p'); p.textContent = line; info.append(p);
    }
    for (const [href, label] of [[patch.sourceUrl, '공식 LIVE 패치 노트 ↗'], [patch.spectrumUrl, 'Spectrum 요약 ↗'], [patch.hotfixUrl, '공식 LIVE 핫픽스 ↗'], [fittingInputs?.url, '부분 반영 수치 원본 ↗'], [fittingInputs && patch.verifiedFittingHotfix?.sourceUrl, '핫픽스 교차 검증 원본 ↗']]) {
      if (!href) continue;
      const a = document.createElement('a');
      a.href = href; a.textContent = label;
      a.target = '_blank'; a.rel = 'noopener noreferrer';
      const p = document.createElement('p'); p.append(a); info.append(p);
    }
  } catch (error) {
    const inputs = DB.meta.fittingInputsAlpha5;
    summary.textContent = `계산 데이터: ${DB.meta.gameVersion || '버전 미확인'}${inputs ? ' + 5.0 일부 입력' : ''}`;
    info.textContent = inputs ? `공식 패치 기록은 불러오지 못했습니다. 기본 DB에 검증된 ${inputs.build} 무기·실드·미사일 수치만 일부 반영했습니다.` : '패치 확인 기록을 불러오지 못했습니다. 피팅 계산은 표시된 DB 버전을 사용합니다.';
  }
}

const CAREER_ICON = {'Combat':'⚔️','Ground':'🛞','Industrial':'⛏️','Competition':'🏁','Transporter':'🚚','Exploration':'🔭','Support':'🛟','Multi-Role':'🔀','Personal Transport':'🚐','Starter':'🌱'};
function shipSuper(career){ if(career==='Combat'||career==='Ground') return {t:'군사',i:'⚔️'}; if(career==='Industrial') return {t:'산업',i:'⛏️'}; if(career==='Competition') return {t:'경기',i:'🏁'}; return {t:'민간',i:'🛸'}; }
function shipBadge(s){ const sp=shipSuper(s.career||''); const ic=CAREER_ICON[s.career]||sp.i; return `<span class="badge">${sp.i} ${sp.t}</span><span class="badge">${ic} ${s.career||'?'}</span><span class="badge">S${s.size}</span>`; }
function closeModal(){ $('modalRoot').innerHTML=''; }
// 사이트 공통: 모달 바깥(배경) 영역 클릭으로 닫기 — × 버튼과 병행 (2026-11-30 사용자 요청)
document.addEventListener('click', e => {
  const t = e.target;
  if (!(t instanceof Element)) return;
  if (t.classList.contains('modal-ov')) {
    if (t.id === 'cq-ov' && window.cqClose) window.cqClose();
    else if (t.id === 'mov') closeModal();
    else t.remove(); // 클라우드 저장/댓글 등 독립 오버레이
  } else if (t.classList.contains('cx-modal-back')) {
    if (t.id === 'cxModal' && window.cxCloseModal) window.cxCloseModal();
    else if (t.id === 'msModal' && window.msCloseModal) window.msCloseModal();
    else { t.remove(); if (!document.querySelector('.cx-modal-back')) document.body.classList.remove('cx-modal-open'); }
  }
});
function shipStatusOf(s){ return (SHIP_STATUS && SHIP_STATUS.ships && SHIP_STATUS.ships[s.class]) || null; }
function shipWarnHTML(s){ const st = shipStatusOf(s); return (st && st.st === 'special') ? `<span style="color:var(--warn)">⚠ ${st.note || '구현됐으나 획득 경로가 제한된 특수 함선'}</span>` : ''; }
function shipCurHTML(s){ const sp=shipSuper(s.career||''); const ic=CAREER_ICON[s.career]||sp.i; const warn=shipWarnHTML(s); return `${ic} <b>${s.name}</b>${warn?' <span class="badge" style="color:var(--warn)">⚠ 특수</span>':''}<br><span style="color:var(--dim)">${sp.t} · ${s.career||''}${s.role?' · '+s.role:''} · S${s.size} · 👥 ${s.crew??'—'} · 📦 ${s.cargo??'—'}</span>${warn?'<br>'+warn:''}`; }
let shipFGroup='ALL', shipFQ='';
function openShipModal(){
  shipFGroup='ALL'; shipFQ='';
  $('modalRoot').innerHTML=`<div class="modal-ov" id="mov"><div class="modal">
    <div class="modal-h"><b>🚀 함선 선택</b><span class="sub">${DB.ships.length}종 · 분류 뱃지${SHIP_STATUS&&SHIP_STATUS.meta?' · <a href="validation.html" target="_blank" rel="noopener" style="color:var(--dim);text-decoration:underline">커뮤니티 소스 구현 검토 '+SHIP_STATUS.meta.checkedAt+'</a>(이용 가능 여부와 별개)':''}</span><button class="modal-x" id="mx">✕</button></div>
    <div class="modal-search"><input id="mShipQ" placeholder="함선 검색 (예: avenger, cutlass…)"></div>
    <div class="chips" id="mShipChips"></div>
    <div class="modal-list" id="mShipList"></div></div></div>`;
  $('mx').onclick=closeModal;
  $('mShipQ').addEventListener('input',e=>{ shipFQ=e.target.value.toLowerCase().trim(); renderShipModalList(); });
  $('mShipQ').focus();
  renderShipModalList();
}
function renderShipModalList(){
  const groups=[['ALL','전체'],['military','⚔️ 군사'],['industrial','⛏️ 산업'],['racing','🏁 경기'],['civilian','🛸 민간']];
  const gmap={military:'군사',industrial:'산업',racing:'경기',civilian:'민간'};
  const cnt=g=>g==='ALL'?DB.ships.length:DB.ships.filter(s=>shipSuper(s.career||'').t===gmap[g]).length;
  $('mShipChips').innerHTML=groups.map(([k,t])=>`<button class="chip${shipFGroup===k?' on':''}" data-g="${k}">${t} ${cnt(k)}</button>`).join('');
  document.querySelectorAll('#mShipChips .chip').forEach(c=>c.onclick=()=>{ shipFGroup=c.dataset.g; renderShipModalList(); });
  const list=DB.ships.filter(s=>{
    if(shipFGroup!=='ALL'&&shipSuper(s.career||'').t!==gmap[shipFGroup]) return false;
    if(shipFQ&&!(s.name+' '+s.class+' '+(s.role||'')).toLowerCase().includes(shipFQ)) return false;
    return true;
  });
  $('mShipList').innerHTML=(list.length?list.map(s=>{ const sp=shipSuper(s.career||''); const ic=CAREER_ICON[s.career]||sp.i; const st=shipStatusOf(s); const special=st&&st.st==='special';
    return `<button class="ship-card${s.slug===curShip?' sel':''}" data-slug="${s.slug}"><span class="ic">${ic}</span><span><span class="nm">${s.name}</span>${special?' <span class="badge" style="color:var(--warn)">⚠ 특수</span>':''}<div class="mt">${sp.t} · ${s.career||''}${s.role?' · '+s.role:''} · S${s.size} · 👥 ${s.crew??'—'} · 📦 ${s.cargo??'—'}</div>${special?`<div class="mt" style="color:var(--warn)">⚠ ${st.note}</div>`:''}</span></button>`; }).join(''):'<p style="color:var(--dim)">검색 결과 없음</p>');
  document.querySelectorAll('#mShipList .ship-card').forEach(b=>b.onclick=()=>{ closeModal(); selectShip(b.dataset.slug); });
}
function emFmt(c){ return c.em!=null?` · EM ${fmt(c.em)}`:''; }
function irFmt(c){ return c.ir!=null?` · IR ${fmt(c.ir)}`:''; }
function sigFmt(c){ return emFmt(c)+irFmt(c); }
function pipFmt(c){ if(c.pw!=null) return `${fmt(Math.ceil(c.pw))}핍`; if(c.power!=null) return `~${fmt(Math.ceil(c.power))}핍?`; return ''; }
function compShort(kind,c){
  if(!c) return '';
  const cb=clsBadge(c.cls);
  const provenance = c.alpha5Input ? ' · 5.0 입력' : '';
  if(kind==='weapon'){ const fam=c.family?` · ${c.family}`:''; const ft=fireBadge(c); return `${c.name}${fam} · ${fmt(c.dps)} DPS${susFmt(c)}${ft}${speedFmt(c)} · ${pipFmt(c)}${sigFmt(c)}${provenance}`; }
  if(kind==='shield') return `${cb}${c.name} · HP ${fmt(c.hp)} · ${pipFmt(c)}${sigFmt(c)}${provenance}`;
  if(kind==='power') return `${cb}${c.name} · ${fmt(c.pwGen!=null?c.pwGen:c.output)}p${sigFmt(c)}`;
  if(kind==='cooler') return `${cb}${c.name} · ${fmt(c.rate)} · ${pipFmt(c)}${sigFmt(c)}`;
  if(kind==='qd') return `${cb}${c.name} · ${(c.speed/1e6).toFixed(0)}M m/s · ${pipFmt(c)}${sigFmt(c)}`;
  if(kind==='missile') return `${cb}${c.name} · ${c.missiles}xS${c.msize}`;
  if(kind==='radar') return `${cb}${c.name} · ${pipFmt(c)}${sigFmt(c)}`;
  if(kind==='mount'||kind==='turret'||kind==='turretbase'){ const lay=isGimbalCard(c)?('S'+c.size+' 짐벌'):((c.guns?' · '+c.guns:'')); return `${c.name}${lay}`; }
  return (c.cls?clsBadge(c.cls):'')+c.name;
}
const CLS_META={'Military':['⚔️','군사'],'Civilian':['🛸','민간'],'Industrial':['⛏️','산업'],'Competition':['🏁','경기'],'Stealth':['👤','스텔스']};
function clsBadge(cls){ const m=CLS_META[cls||'']; return m?`<span class="badge">${m[0]} ${m[1]}</span>`:'<span class="badge">— 미분류</span>'; }
// 발사방식 뱃지 (2026-11-01): Erkul fireKind. charged 풀차지/beam 지속 구분.
function fireBadge(c){
  if(!c || !c.fireType) return '';
  const ft = c.fireType;
  if (ft === 'charged') return ' · ⚡풀차지';
  if (ft === 'beam') return ' · 🔆지속빔';
  if (ft === 'burst') return ' · 💥점사';
  if (ft === 'rapid') return ' · 🔥연사';
  return '';
}
// 탄속 표시 (2026-11-21): 게임 Ammunition.Speed (m/s, 발사체 속도). 연사속도(rpm)와 다름.
function speedFmt(c){
  if(!c || c.speed==null) return '';
  return ` · 탄속 ${fmt(c.speed)}m/s`;
}
// sustain 표시: 게임 Damage.Sustained (Erkul En()/ye() 대응).
function susFmt(c){
  if (c.sustain == null) return '';
  return ` (지속 ${fmt(c.sustain)}${c.alpha5Input?.crosscheck==='crosschecked_burst_only' ? ' · 4.10.3' : ''})`;
}
// Each picker column uses the same raw value for display and sorting. Missing values are not zero.
const COMP_NAME_SORT = [{ key: 'name', dir: 1 }];
const compNumber = (key, label, unit, read = c => c[key], digits = 1) => ({ key, label, unit, read, digits, dir: -1 });
const COMP_PIPS = compNumber('pw', '소모 전력', '핍', c => Number.isFinite(c.pw) ? Math.ceil(c.pw) : null, 0);
const COMP_EM = compNumber('em', 'EM', '');
const COMP_IR = compNumber('ir', 'IR', '');
const COMP_CARD_STATS = [
  compNumber('slots', '무기 슬롯 수', '개', c => cardGuns(c).length, 0),
  { key: 'layout', label: '무기 슬롯 구성', read: c => cardGuns(c).map(s => `S${s}`).join(' + '), dir: 1 },
];
const COMP_STATS = {
  qd: [compNumber('speed', '최고 속도', 'km/s', c => Number.isFinite(c.driveSpeed ?? c.speed) ? (c.driveSpeed ?? c.speed) / 1000 : null),
    compNumber('t10gm', '10 Gm 이동', '초'), compNumber('fuelReq', '연료 소비', 'SCU/Gm', c => c.fuelReq, 8),
    compNumber('spool', '스풀', '초'), compNumber('cooldown', '쿨다운', '초'), COMP_PIPS, COMP_EM, COMP_IR],
  shield: [compNumber('hp', '실드 HP', ''), compNumber('regen', '재생량', 'HP/s'),
    compNumber('damagedDelay', '피격 후 지연', '초'), compNumber('downedDelay', '파괴 후 지연', '초'), COMP_PIPS, COMP_EM, COMP_IR],
  power: [compNumber('pwGen', '발전량', '핍', c => c.pwGen ?? c.output), COMP_EM, COMP_IR],
  cooler: [compNumber('rate', '냉각량', ''), COMP_PIPS, COMP_EM, COMP_IR],
  weapon: [compNumber('dps', 'DPS', ''), compNumber('sustain', '지속 DPS', ''), compNumber('alpha', '발당 피해', ''),
    compNumber('range', '사거리', 'm'), compNumber('speed', '탄속', 'm/s'), compNumber('rpm', '연사 속도', 'RPM'),
    COMP_PIPS, COMP_EM, COMP_IR],
  radar: ['EM', 'IR', 'CS'].map(sig => compNumber(`sense${sig}`, `${sig} 감도`, '', c => c.detection?.Sensitivity?.[sig], 3))
    .concat(compNumber('radarCooldown', '쿨다운', '초', c => c.detection?.Cooldown), COMP_PIPS, COMP_EM),
  missile: [compNumber('capacity', '미사일 수', '발', c => c.capacity ?? c.missiles, 0),
    compNumber('msize', '미사일 크기', '', c => c.msize, 0)],
  mount: COMP_CARD_STATS, turret: COMP_CARD_STATS, turretbase: COMP_CARD_STATS,
};
const COMP_NAME = { key: 'name', label: '부품명', read: c => c.name, dir: 1 };
const compValueMissing = value => value == null || value === '' || (typeof value === 'number' && !Number.isFinite(value));
const compTableEscape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const compTableCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function compTableColumns(kind, list) {
  const price = compNumber('price', '최저가', 'aUEC', c => window.SCFIT?.offers?.(c.class)?.[0]?.[1], 0);
  return [COMP_NAME, ...(COMP_STATS[kind] || []).concat(price)
    .filter(col => list.some(c => !compValueMissing(col.read(c))))];
}
function compTableNextSort(sort, column, append) {
  const current = sort.find(entry => entry.key === column.key);
  const next = { key: column.key, dir: current ? -current.dir : column.dir };
  if (!append) return [next];
  return current ? sort.map(entry => entry.key === column.key ? next : entry) : sort.concat(next);
}
function compTableSort(list, columns, sort) {
  const get = new Map(columns.map(c => [c.key, c.read]));
  return [...list].sort((a, b) => {
    for (const { key, dir } of sort) {
      const av = get.get(key)(a), bv = get.get(key)(b);
      if (compValueMissing(av)) { if (!compValueMissing(bv)) return 1; continue; }
      if (compValueMissing(bv)) return -1;
      const cmp = typeof av === 'number' && typeof bv === 'number' ? av - bv : compTableCollator.compare(av, bv);
      if (cmp) return cmp * dir;
    }
    return compTableCollator.compare(a.name ?? '', b.name ?? '') || compTableCollator.compare(a.class ?? '', b.class ?? '');
  });
}
function compTableCell(column, component) {
  const value = column.read(component);
  if (compValueMissing(value)) return '—';
  if (column.key === 'msize') return `S${value}`;
  const provenance = column.key==='sustain' && component.alpha5Input?.crosscheck==='crosschecked_burst_only' ? ' <small>(4.10.3)</small>' : '';
  return typeof value === 'number'
    ? value.toLocaleString('en-US', { maximumFractionDigits: column.digits ?? 1 }) + provenance : compTableEscape(value);
}
function compTableHeaders(cols) {
  return cols.map(col => `<th scope="col"><button class="comp-sort-btn" type="button" data-sort="${col.key}">${col.label}${col.unit ? `<span class="comp-unit">${col.unit}</span>` : ''}<span class="comp-sort-arrow" aria-hidden="true"></span></button></th>`).join('');
}
function compTableSyncHeaders(headers, cols, compSort) {
  headers.forEach((button, i) => {
    const rank = compSort.findIndex(entry => entry.key === button.dataset.sort);
    const dir = compSort[rank]?.dir;
    const th = button.closest('th');
    if (rank === 0) th.setAttribute('aria-sort', dir === 1 ? 'ascending' : 'descending');
    else th.removeAttribute('aria-sort');
    button.classList.toggle('is-sorted', rank >= 0);
    button.querySelector('.comp-sort-arrow').textContent = rank < 0 ? '↕' : `${dir === 1 ? '▲' : '▼'}${compSort.length > 1 ? rank + 1 : ''}`;
    const col = cols[i];
    button.setAttribute('aria-label', `${col.label}${col.unit ? ` (${col.unit})` : ''}${rank < 0 ? '' : `, 정렬 ${rank + 1}순위 ${dir === 1 ? '오름차순' : '내림차순'}`}`);
  });
}
function compTableCompactSort(cols) {
  if (cols.length <= 3) return '';
  return `<div class="comp-compact-sort">
    <label>정렬 <select class="comp-sort-field">${cols.map(col => `<option value="${col.key}">${col.label}</option>`).join('')}</select></label>
    <button type="button" class="comp-sort-dir"></button>
  </div>`;
}
function compTableScroll(label, contents) {
  return `<div class="comp-table-frame">
    <div class="comp-table-wrap" role="region" aria-label="${label}" tabindex="0">${contents}</div>
    <input class="comp-scroll-slider" type="range" min="0" max="0" value="0" aria-label="목록 스크롤 위치">
    <button class="comp-scroll-step comp-scroll-up" type="button" aria-label="목록 위로" aria-disabled="true"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 8l4-4 4 4"/></svg></button>
    <button class="comp-scroll-step comp-scroll-down" type="button" aria-label="목록 아래로" aria-disabled="true"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4"/></svg></button>
  </div>`;
}
function compTableConnect(region, cols, onSort) {
  const viewport = region.querySelector('.comp-table-wrap');
  const headers = [...viewport.querySelectorAll('[data-sort]')];
  const field = region.querySelector('.comp-sort-field');
  const dir = region.querySelector('.comp-sort-dir');
  const frame = viewport.parentElement;
  const slider = frame.querySelector('.comp-scroll-slider');
  const up = frame.querySelector('.comp-scroll-up'), down = frame.querySelector('.comp-scroll-down');
  const updateScroll = () => {
    const remaining = viewport.scrollHeight - viewport.clientHeight;
    frame.classList.toggle('can-scroll', remaining > 1);
    slider.max = remaining;
    slider.value = Math.round(viewport.scrollTop);
    slider.setAttribute('aria-valuetext', `${Math.round(viewport.scrollTop / Math.max(1, remaining) * 100)}%`);
    slider.style.setProperty('--scroll-thumb', `${Math.max(22, (viewport.clientHeight - 48) * viewport.clientHeight / Math.max(1, viewport.scrollHeight))}px`);
    up.setAttribute('aria-disabled', String(viewport.scrollTop <= 1));
    down.setAttribute('aria-disabled', String(viewport.scrollTop >= remaining - 1));
  };
  const step = sign => viewport.scrollBy({ top: sign * Math.max(48, Math.floor(viewport.clientHeight * .7)) });
  up.onclick = () => { if (up.getAttribute('aria-disabled') === 'false') step(-1); };
  down.onclick = () => { if (down.getAttribute('aria-disabled') === 'false') step(1); };
  viewport.addEventListener('scroll', updateScroll, { passive: true });
  slider.oninput = () => { viewport.scrollTop = Number(slider.value); };
  region.addEventListener('toggle', updateScroll, true);
  // Observe only while this comparison is active; filters and modal closes remove old tables.
  const observer = new ResizeObserver(() => {
    if (viewport.isConnected) updateScroll(); else observer.disconnect();
  });
  observer.observe(viewport);
  observer.observe(viewport.querySelector('table'));
  headers.forEach((button, i) => button.onclick = e => onSort(cols[i], e.ctrlKey || e.metaKey));
  if (field) {
    const selectCol = () => cols.find(col => col.key === field.value);
    field.onchange = () => onSort(selectCol(), false);
    dir.onclick = () => onSort(selectCol(), false);
  }
  return sort => {
    compTableSyncHeaders(headers, cols, sort);
    if (field) {
      field.value = sort[0].key;
      dir.textContent = sort[0].dir === 1 ? '▲ 오름차순' : '▼ 내림차순';
      dir.setAttribute('aria-label', `현재 ${dir.textContent.slice(2)}, 정렬 방향 바꾸기`);
    }
    viewport.scrollTop = 0;
    updateScroll();
  };
}
function compTableMore(cols, component, cell = compTableCell) {
  if (cols.length <= 3) return '';
  return `<details class="comp-extra-details"><summary>수치 더 보기</summary><dl>${cols.slice(3).map(col =>
    `<div class="comp-extra-stat"><dt>${col.label}${col.unit ? ` (${col.unit})` : ''}</dt><dd>${cell(col, component)}</dd></div>`).join('')}</dl></details>`;
}
function compTableMeta(c) {
  const size = c.size == null ? '' : `<span class="comp-table-size">S${compTableEscape(c.size)}</span>`;
  const grade = compValueMissing(c.grade) ? '' : `<span class="comp-table-grade" aria-label="등급 ${compTableEscape(c.grade)}">${compTableEscape(c.grade)}</span>`;
  const meta = [c.mfr, CLS_META[c.cls]?.[1] || c.cls, c.family, c.dmgtype?.join(' + ')].filter(Boolean).join(' · ');
  return `<span class="comp-table-meta">${size}${grade}<span>${compTableEscape(meta)}</span></span>`;
}

function openCompModal(slotId, kind, opts = {}) {
  const h = (FY || []).find(x => x.id === slotId);
  const maxSize = opts.gunSize || (h ? h.maxSize : 0);
  const list = (opts.card && h ? compatCards(h, kind) : null) || optionsFor(kind, maxSize);
  const cur = slotId in build ? build[slotId] : opts.gunSize ? stockGunFor(slotId) : matchDefault(kind, h?.component);
  const category = { ...SYS_LABEL, weapon: '무기', mount: '마운트·짐벌', turret: '터렛', turretbase: '터렛 베이스', missile: '미사일 랙' }[kind];
  const title = `${category || opts.title || (h ? shortName(h.name) : slotId)} 교체`;
  const defName = h?.component?.name;
  const slotName = h?._disp || (!SYS_LABEL[kind] && opts.title);
  const detail = slotName && slotName !== category ? ` · ${slotName}` : '';
  const cols = compTableColumns(kind, list);
  $('modalRoot').innerHTML = `<div class="modal-ov" id="mov"><div class="modal comp-modal" role="dialog" aria-modal="true" aria-labelledby="mCompTitle">
    <div class="modal-h"><b id="mCompTitle">${compTableEscape(title)}</b><span class="sub">S${maxSize}${compTableEscape(detail)}${defName ? ' · 기본: ' + compTableEscape(defName) : ''}</span><button class="modal-x" id="mx" type="button" aria-label="닫기">✕</button></div>
    <div class="modal-search"><input id="mCompQ" type="search" aria-label="부품 검색" placeholder="부품 검색 (이름·제조사·계열…)"></div>
    <div class="chips" id="mCompChips"></div>
    <div class="comp-table-region comp-picker-table">
      ${compTableCompactSort(cols)}
      ${compTableScroll('부품 성능 비교', `<table class="comp-table" aria-labelledby="mCompTitle"><thead><tr>${compTableHeaders(cols)}</tr></thead><tbody id="mCompList"></tbody></table>`)}
    </div>
    <div class="comp-table-footer"><div><div id="mCompCount" role="status"></div><small class="comp-table-hint">열 제목을 눌러 정렬</small><small class="comp-secondary-hint">Ctrl/⌘ + 클릭으로 정렬 기준 추가</small></div>
    <div class="comp-table-actions">${cur ? '<button id="mCompRemove" type="button">장착 해제</button>' : '<span>미장착</span>'}<button id="mCompCancel" type="button">닫기</button></div></div>
    </div></div>`;
  const overlay = $('mov');
  const opener = document.activeElement;
  const closePicker = () => { closeModal(); opener?.focus({ preventScroll: true }); };
  $('mx').onclick = $('mCompCancel').onclick = closePicker;
  overlay.onclick = e => { if (e.target === overlay) closePicker(); };
  let compFCls = 'ALL', compFSz = 'ALL', compFGr = 'ALL', compSort = COMP_NAME_SORT;
  const hasCls=list.some(c=>c.cls);
  const sizes=[...new Set(list.map(c=>c.size).filter(v=>v!=null))].sort((a,b)=>a-b);
  const grades=[...new Set(list.map(c=>String(c.grade??'')).filter(v=>v))].sort();
  const drawChips=()=>{
    let html='';
    if(hasCls){
      const keys=['ALL', ...Object.keys(CLS_META)];
      const lbl=k=>k==='ALL'?'전체':CLS_META[k][1];
      html+=`<span class="grp-lbl">분류</span>`+keys.map(k=>{
        const n=k==='ALL'?list.length:list.filter(c=>(c.cls||'')===k).length;
        return n?`<button class="chip${compFCls===k?' on':''}" data-g="cls" data-c="${k}">${lbl(k)} ${n}</button>`:'';
      }).join('');
    }
    if(sizes.length>1){
      html+=`<span class="grp-lbl">사이즈</span><button class="chip sz${compFSz==='ALL'?' on':''}" data-g="sz" data-c="ALL">전체</button>`+sizes.map(s=>`<button class="chip sz${String(compFSz)===String(s)?' on':''}" data-g="sz" data-c="${s}">S${s}</button>`).join('');
    }
    if(grades.length>1){
      html+=`<span class="grp-lbl">등급</span><button class="chip gr${compFGr==='ALL'?' on':''}" data-g="gr" data-c="ALL">전체</button>`+grades.map(g=>`<button class="chip gr${compFGr===g?' on':''}" data-g="gr" data-c="${compTableEscape(g)}">${compTableEscape(g)}</button>`).join('');
    }
    $('mCompChips').innerHTML=html;
    document.querySelectorAll('#mCompChips .chip').forEach(b=>b.onclick=()=>{ const g=b.dataset.g; if(g==='cls')compFCls=b.dataset.c; else if(g==='sz')compFSz=b.dataset.c; else compFGr=b.dataset.c; drawChips(); redraw(); });
  };
  const search = $('mCompQ'), body = $('mCompList');
  const syncTable = compTableConnect(body.closest('.comp-table-region'), cols, (col, append) => {
    compSort = compTableNextSort(compSort, col, append);
    redraw();
  });
  const choose = value => {
    build[slotId] = value;
    if (opts.card) Object.keys(build).filter(k => k.startsWith(slotId + ':')).forEach(k => delete build[k]);
    closeModal(); renderSlots(); updateStats();
    [...document.querySelectorAll('button.comp-btn[data-cslot]')]
      .find(button => button.dataset.cslot === slotId)?.focus({ preventScroll: true });
  };
  if (cur) $('mCompRemove').onclick = () => choose(null);
  const redraw = () => {
    const q = search.value.toLowerCase().trim();
    const matches = list.filter(c => (compFCls === 'ALL' || c.cls === compFCls)
      && (compFSz === 'ALL' || String(c.size) === String(compFSz))
      && (compFGr === 'ALL' || String(c.grade ?? '') === String(compFGr))
      && [c.name, c.class, c.mfr, c.cls, CLS_META[c.cls]?.[1], c.family, ...(c.dmgtype || [])].join(' ').toLowerCase().includes(q));
    const rows = compTableSort(matches, cols, compSort);
    $('mCompCount').textContent = `${rows.length} / ${list.length}종 표시 중`;
    body.innerHTML = rows.length ? rows.map(c => {
      const selected = c.class === cur;
      return `<tr data-cls="${compTableEscape(c.class)}"${selected ? ' class="is-equipped"' : ''}>
        <th scope="row"><button class="comp-table-pick" type="button"><span class="comp-table-name">${compTableEscape(c.name)}${selected ? '<span class="comp-equipped">장착 중</span>' : ''}</span>${compTableMeta(c)}</button>${compTableMore(cols, c)}</th>
        ${cols.slice(1).map(col => `<td>${compTableCell(col, c)}</td>`).join('')}</tr>`;
    }).join('') : `<tr><td class="comp-table-empty" colspan="${cols.length}">검색 결과 없음</td></tr>`;
    syncTable(compSort);
  };
  body.onclick = e => {
    if (e.target.closest('details')) return;
    const row = e.target.closest('tr[data-cls]');
    if (row) choose(row.dataset.cls);
  };
  search.addEventListener('input', redraw);
  overlay.addEventListener('keydown', e => {
    if (e.key === 'Escape') { closePicker(); return; }
    if (e.key !== 'Tab') return;
    const stops = [...overlay.querySelectorAll('button, input, select, summary, [tabindex="0"]')];
    const visible = stops.filter(el => el.getClientRects().length);
    const first = visible[0], last = visible.at(-1);
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  drawChips();
  redraw();
  $('mx').focus({ preventScroll: true });
}
function renderShipList(ships) {
  // shortcut: ships param unused — modal renders from DB.ships directly. Keep signature (called from init).
}

async function selectShip(slug) {
  curShip = slug;
  build = {};
  deltaBase = null; // 함선 전환 중에는 이전 함선 기준 변화량이 섞이지 않게 지운다
  pwr = defaultPwr(); // 함선 변경 시 핍 배분 리셋
  
  // Load ship slots from local snapshot
  if (!window.SHIP_SLOTS) {
    try {
      const response = await fetch('ship_slots.json?v=146', {cache:'no-store'});
      if (!response.ok) throw new Error('슬롯 HTTP ' + response.status);
      window.SHIP_SLOTS = await response.json();
      console.log('Loaded ship slots:', window.SHIP_SLOTS.ships.length, 'ships,', window.SHIP_SLOTS.slots.length, 'slots');
    } catch (e) {
      $('status').textContent = '슬롯 데이터 로드 실패: ' + e;
      return;
    }
  }
  
  const shipSlots = window.SHIP_SLOTS.slots.filter(s => s.slug === slug);
  FY = shipSlots.map(s => s.port);
  
  $('status').textContent = `${slug} — 슬롯 ${FY.length}개 (로컬 스냅샷)`;
  const _s = DB.ships.find(x => x.slug === slug);
  if (_s) {
    $('shipCur').innerHTML = shipCurHTML(_s);
    $('shipPanel').classList.add('ov-ship-selected');
  }
  renderSlots();
  updateStats();
  deltaSetBaseline('스톡'); // 불러온 피팅이 없으면 스톡이 비교 기준
}

function slotKind(h) {
  if (h.source !== 'game_files') return null; // ship_matrix 큐레이션 중복 제외
  const cat = (h.category || '').toLowerCase();
  const grp = (h.group || '').toLowerCase();
  const nm = (h.name || '').toLowerCase();
  // 터렛 마운트 베이스는 별도 섹션
  if (cat === 'turret' && grp === 'auxiliary') return 'turretbase';
  if (cat === 'turret' && (grp === 'weapon')) return 'turret';
  if (cat.includes('weapon_mount')) return 'mount';    // 마운트·터렛 카드 (교체 가능, 무기는 하위 선택)
  if (cat === 'special_weapon') return 'special';
  if (cat === 'weapons') return 'weapon';                    // VariPuck 등 실제 장착 무기
  if (cat.includes('missile') && nm.startsWith('hardpoint_')) return 'missile'; // 하드포인트만 (장착된 랙 중복 제외)
  if (cat.includes('shieldgenerator')) return 'shield';
  if (cat.includes('powerplant')) return 'power';
  if (cat === 'cooler') return 'cooler';
  if (cat.includes('quantumdrive')) return 'qd';
  if (cat === 'radar') return 'radar';
  if (cat.includes('lifesupport')) return 'life';
  if (cat.includes('thruster')) return 'engine'; // 추진부: 교체 불가 고정 슬롯 (전력은 함선 세그먼트값 사용)
  return null;
}

function optionsFor(kind, size) {
  // 슬롯 사이즈와 동일한 부품만 나열 (하위 사이즈 표시 안 함), 성능순 정렬
  const perf = {
    weapon: w => w.dps || 0,
    turret: w => 0, turretbase: w => 0,
    mount: w => (w.guns ? w.guns.split('+').length : 0),
    shield: w => w.hp || 0,
    power: w => w.output || 0,
    cooler: w => w.rate || 0,
    qd: w => w.speed || 0,
    radar: w => 0,
    missile: w => (w.missiles || 0) * 10 + (w.msize || 0),
  }[kind] || (w => 0);
  const byPerf = (a, b) => (perf(b) - perf(a)) || ((a.name || '').localeCompare(b.name || ''));
  const f = {
    weapon: DB.weapons.filter(w => w.size === size && !w.specialWeapon).sort(byPerf),
    turret: (DB.turrets || []).filter(w => w.size === size),
    turretbase: (DB.turrets || []).filter(w => w.size === size),
    mount: [...(DB.turrets || []).filter(w => w.size === size)].sort(byPerf),
    shield: DB.shields.filter(w => w.size === size).sort(byPerf),
    power: DB.powerplants.filter(w => w.size === size).sort(byPerf),
    cooler: DB.coolers.filter(w => w.size === size).sort(byPerf),
    qd: DB.qds.filter(w => w.size === size).sort(byPerf),
    radar: (DB.radars || []).filter(w => w.size === size).sort(byPerf),
    missile: DB.racks.filter(w => w.size === size).sort(byPerf),
  }[kind] || [];
  return f;
}

// 피팅 화면의 표시 순서만 정한다. 실제 PWR 자동 배분 순서와는 별개다.
const SYSTEM_GROUPS = [
  { kind: 'cooler', label: '쿨러', icon: 'coolers', stats: ['rate', 'pw', 'em', 'ir'] },
  { kind: 'shield', label: '실드', icon: 'shield', stats: ['hp', 'pw', 'em', 'ir'] },
  { kind: 'power', label: '파워', slotLabel: '파워플랜트', icon: 'em', stats: ['pwGen', 'em', 'ir'] },
  { kind: 'radar', label: '레이더', icon: 'radar', stats: ['pw', 'em'] },
  { kind: 'qd', label: '퀀텀', slotLabel: '퀀텀 드라이브', icon: 'quantum', stats: ['speed', 'pw', 'em', 'ir'] },
];
const SYS_LABEL = Object.fromEntries(SYSTEM_GROUPS.map(({ kind, label, slotLabel }) => [kind, slotLabel || label]));

function renderSystemGroups(slots) {
  const groups = new Map(SYSTEM_GROUPS.map(group => [group.kind, []]));
  for (const slot of slots) groups.get(slotKind(slot))?.push(slot);
  const html = SYSTEM_GROUPS.map(group => {
    const matching = groups.get(group.kind);
    if (!matching.length) return '';
    const id = `system-group-${group.kind}`;
    const cards = matching.map((slot, i) => {
      const label = SYS_LABEL[group.kind];
      slot._disp = matching.length > 1 ? `${label} ${i + 1}` : label;
      return systemSlotHTML(slot, group);
    }).join('');
    return `<section class="sys-group" data-system="${group.kind}" aria-labelledby="${id}">
      <header class="sys-group-head"><h3 id="${id}">${pwrIcon(group.icon)}${group.label}</h3><span>${matching.length} 슬롯</span></header>
      <ul class="sys-group-slots">${cards}</ul></section>`;
  }).join('');
  return html ? `<div class="sys-groups">${html}</div>` : '<p class="sys-empty">이 함선에는 표시할 시스템 컴포넌트 슬롯이 없습니다.</p>';
}

function systemSlotHTML(slot, { kind, stats }) {
  const esc = compTableEscape;
  const label = esc(slot._disp);
  const size = `S${esc(slot.maxSize)}`;
  const defName = slot.component?.name;
  const opts = optionsFor(kind, slot.maxSize);
  const cur = slot.id in build ? build[slot.id] : matchDefault(kind, slot.component);
  const fitted = cur ? opts.find(c => c.class === cur) : null;
  const readouts = fitted ? stats.map(key => {
    const col = COMP_STATS[kind].find(c => c.key === key);
    const value = col.read(fitted);
    if (compValueMissing(value)) return '';
    return `<span>${esc(col.label)} <b>${compTableCell(col, fitted)}${col.unit ? ` ${esc(col.unit)}` : ''}</b></span>`;
  }).join('') : '';
  const card = opts.length ? `<button class="comp-btn sys-pick" type="button" data-cslot="${esc(slot.id)}">
    <span class="sys-pick-main"><b>${fitted ? esc(fitted.name) : '미장착'}</b>${fitted?.cls ? clsBadge(fitted.cls) : ''}<span class="sys-pick-action" aria-hidden="true">${fitted ? '교체' : '장착'} <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m6 3 5 5-5 5"/></svg></span></span>
    ${readouts ? `<span class="sys-stats">${readouts}</span>` : ''}
    <span class="sys-sr">${label} ${fitted ? '교체' : '장착'}</span>
  </button>` : `<div class="sys-fixed"><b>${defName ? esc(defName) : '고정 부품'}</b><span>고정 · DB 미지원</span></div>`;
  return `<li class="sys-slot"><div class="sys-slot-meta"><span class="sys-size">${size}</span><b>${label}</b>${defName && opts.length ? `<span class="sys-stock">기본: ${esc(defName)}</span>` : ''}</div>${card}</li>`;
}
function shortName(n) {
  return (n || '').replace(/^hardpoint_/, '').replace(/_/g, ' ').replace(/^(weapon|controller|missile|power|cooler|shield|quantum|radar|fuel)\s+/, '');
}

function engSummary(slots) {
  // 추진부는 함선 고정 부품이라 교체 대상이 아님 — 이름·사이즈별 개수만 요약
  const by = {};
  for (const h of slots) {
    const nm = (h.component && h.component.name) || h.name || 'Thruster';
    const key = `${nm} S${h.maxSize}`;
    by[key] = (by[key] || 0) + 1;
  }
  return Object.entries(by).map(([k, v]) => `${k} ×${v}`).join(' · ');
}

function subWeaponHTML(subId, gunSize, idx) {
  // turret/mount guns[i] -> same-size weapon button + modal
  const opts = optionsFor('weapon', gunSize);
  const cur = subId in build ? build[subId] : stockGunFor(subId);
  const c = cur ? findComp('weapon', cur) : null;
  const disp = c ? compShort('weapon', c) : `<span class="ph">— 미장착 (${opts.length}) — 선택</span>`;
  if (!opts.length)
    return `<div class="slot" style="margin-left:14px" title="${subId} (S${gunSize} 무기 DB 없음)"><div class="meta"><span class="sz">S${gunSize}</span><b>↳ 무기 ${idx + 1}</b></div>`
      + `<div style="flex:1;font-size:11px;color:var(--dim)">DB 미지원</div></div>`;
  return `<div class="slot" style="margin-left:14px" title="${subId} · S${gunSize} 무기 선택"><div class="meta"><span class="sz">S${gunSize}</span><b>↳ 무기 ${idx + 1}</b></div>`
    + `<button class="comp-btn" data-cslot="${subId}" data-gsize="${gunSize}">${disp}</button></div>`;
}
function stockGunFor(subId) {
  // 순정 하위 무기: 'portId:w{i}' -> childGuns[i].stock || .class.
  //   2단계 체인(해머헤드: childGuns[].class=Mount 짐벌)일 때는
  //   stock 필드에 기록된 실제 무기 class를 쓴다.
  const m = String(subId).match(/^(.*):w(\d+)$/);
  if (!m) return '';
  const port = (FY || []).find(x => x.id === m[1]);
  // 순정이 아닌 다른 터렛 카드를 단 슬롯: 원래 순정 터렛의 스톡 무기는 미리 채우지 않는다
  // (호환 터렛의 포트 사이즈가 다를 수 있음 — 예: F7A Mk II 센터 TMSB-5 는 S4 전용).
  const selCard = port && (port.id in build) ? build[port.id] : '';
  if (selCard && port.turretClass && selCard !== port.turretClass) return '';
  const g = port && port.childGuns && port.childGuns[parseInt(m[2], 10)];
  if (!g) return '';
  return g.stock || g.class || '';
}
function cardSlotHTML(h, cardKind) {
  // layer 1: mount/turret card (replaceable). layer 2: guns[i] weapon dropdowns.
  // 호환 카드가 식별되면 선택지를 그 범위로 좁힌다 (순정 먼저).
  const narrowed = compatCards(h, cardKind);
  const cards = narrowed || optionsFor(cardKind, h.maxSize);
  const narrowedNote = narrowed ? ` · 호환 ${narrowed.length}종` : '';
  const comp = h.component || {};
  const defName = comp.name || '';
  const title = `${h.name}${defName ? ' · 기본: ' + defName : ''}`;
  const raw = (h.id in build) ? build[h.id] : matchDefault(cardKind, comp);
  const cur = raw || '';
  let selObj = (cards.find(c => c.class === cur)) || ((DB.turrets || []).find(c => c.class === cur)) || null;
  if (!selObj) selObj = findTurret(comp.scKey, comp.name);
  if ((h.id in build) && !build[h.id]) selObj = null; // user explicitly cleared
  let subs = '';
  const gunLayout = weaponLayout(h, selObj);
  // 카드에 guns 없어도 체인 레이아웃이 있으면 하위 무기 선택 표시 (Manned 터렛 등).
  if (gunLayout.length) {
    subs = gunLayout.map((gs, i) => subWeaponHTML(h.id + ':w' + i, gs, i)).join('');
  }
  const selCard = cur ? ((cards.find(c => c.class === cur)) || ((DB.turrets || []).find(c => c.class === cur)) || null) : null;
  const cardSel = cards.length
    ? `<button class="comp-btn" data-cslot="${h.id}" data-card="${cardKind}">${selCard ? compShort(cardKind, selCard) : `— 미장착 (${cards.length}) — 선택`}</button>`
    : `<div style="flex:1;font-size:11px;color:var(--dim)">고정${narrowedNote} · DB 미지원</div>`;
  const compatTag = narrowedNote ? `<div style="font-size:10px;color:var(--acc)">호환 ${cards.length}종 표시 중</div>` : '';
  return `<div style="margin-bottom:8px"><div class="slot" title="${title}${narrowedNote}"><div class="meta"><span class="sz">S${h.maxSize}</span><b>${shortName(h.name)}</b>${defName ? '<br>기본: ' + defName : ''}</div>`
    + cardSel + `</div>${compatTag}${subs}</div>`;
}
function renderSlots() {
  const wslots = FY.filter(h => slotKind(h) === 'weapon');
  const mounts = FY.filter(h => slotKind(h) === 'mount');
  const tslots = FY.filter(h => slotKind(h) === 'turret');
  const tbase = FY.filter(h => slotKind(h) === 'turretbase');
  const mslots = FY.filter(h => slotKind(h) === 'missile');
  $('weaponSlots').innerHTML =
    (mounts.length ? '<div class="sec-h">마운트·짐벌 (카드 교체 → 무기 하위 선택)</div>' + mounts.map(h => cardSlotHTML(h, 'mount')).join('') : '')
    + (wslots.length ? '<div class="sec-h">주포 직결 (3.23+ 동일 사이즈)</div><div class="slots-grid">' + wslots.map(h => slotHTML(h, 'weapon')).join('') + '</div>' : '')
    + (tslots.length ? '<div class="sec-h">터렛 (카드 교체 → 무기 하위 선택)</div>' + tslots.map(h => cardSlotHTML(h, 'turret')).join('') : '')
    + (tbase.length ? '<div class="sec-h">터렛 베이스·특수</div><div class="slots-grid">' + tbase.map(h => slotHTML(h, 'turretbase')).join('') + '</div>' : '')
    + (mslots.length ? '<div class="sec-h">미사일 랙</div><div class="slots-grid">' + mslots.map(h => slotHTML(h, 'missile')).join('') + '</div>' : '')
    || '<p>무장 슬롯 없음</p>';
  const special = FY.filter(h => h.category === 'special_weapon');
  const specialNote = special.map(h => {
    const c = weaponByClass(h.specialClass) || {};
    return `<div style="border:1px solid var(--warn);padding:12px;margin:8px 0;color:var(--warn)"><b>특수 고정 빔: ${c.name || h.specialClass}</b><br>부품 원본 DPS ${fmt(c.dps || 0)}. 발사·충전 주기와 실효 피해 미검증. 일반 DPS·지속 DPS·추천 점수에서 제외합니다. 피해가 0이라는 뜻이 아닙니다. 전용 무장이며 일반 무기로 교체하지 않습니다.</div>`;
  }).join('');
  $('weaponSlots').innerHTML = specialNote + $('weaponSlots').innerHTML;
  const engSlots = FY.filter(h => slotKind(h) === 'engine');
  $('sysSlots').innerHTML = renderSystemGroups(FY)
    + (engSlots.length ? `<details class="sys-engines"><summary><span>${pwrIcon('engine')}추진부 <small>고정 슬롯 · ${engSlots.length}개</small></span></summary><p>${compTableEscape(engSummary(engSlots))}</p><small>전력은 PWR의 추진 아이콘에서 조절할 수 있어요.</small></details>` : '');
  $('sysValidation').hidden = false;
  document.querySelectorAll('button.comp-btn[data-cslot]').forEach(btn => {
    btn.addEventListener('click', () => {
      const slot = btn.dataset.cslot;
      if (btn.dataset.card) openCompModal(slot, btn.dataset.card, { card: true, title: shortName((FY.find(x => x.id === slot) || {}).name || slot) });
      else if (btn.dataset.gsize) openCompModal(slot, 'weapon', { gunSize: parseInt(btn.dataset.gsize, 10), title: '↳ 무기' });
      else {
        const h = (FY || []).find(x => x.id === slot);
        openCompModal(slot, slotKind(h), { title: shortName(h.name) });
      }
    });
  });
}

function slotHTML(h, kind) {
  const opts = optionsFor(kind, h.maxSize);
  const defName = h.component ? h.component.name : '';
  const title = `${h.name}${defName ? ' · 기본: ' + defName : ''}`;
  if (!opts.length) {
    // 고정 슬롯 (추진부·생명유지 등): 교체 불가, FY 기본값 표시のみ
    const disp0 = h._disp || shortName(h.name);
    return `<div class="slot" title="${title} (고정 슬롯 — 교체 불가)"><div class="meta"><span class="sz">S${h.maxSize}</span><b>${disp0}</b>${defName ? '<br>기본: ' + defName : ''}</div>`
      + `<div style="flex:1;font-size:11px;color:var(--dim)">고정 · DB 미지원</div></div>`;
  }
  const rawCur = (h.id in build) ? build[h.id] : (h.component ? matchDefault(kind, h.component) : '');
  const selObj = rawCur ? (opts.find(c => c.class === rawCur) || null) : null;
  const disp = h._disp || shortName(h.name);
  return `<div class="slot" title="${title}"><div class="meta"><span class="sz">S${h.maxSize}</span><b>${disp}</b>${defName ? '<br>기본: ' + defName : ''}</div>
  <button class="comp-btn" data-cslot="${h.id}">${selObj ? compShort(kind, selObj) : `— 미장착 (${opts.length}) — 선택`}</button></div>`;
}

function normCls(s) {
  // ship slots carry lowercase scKeys with occasional _gs_ infix
  // (aegs_hammerhead_gs_scitem_...) vs DB class (AEGS_Hammerhead_SCItem_...)
  return (s || '').toLowerCase().replace(/_gs_/g, '_');
}
function findTurret(scKey, name) {
  const pool = DB.turrets || [];
  if (scKey) {
    let hit = pool.find(c => (c.class || '').toLowerCase() === String(scKey).toLowerCase());
    if (hit) return hit;
    const n = normCls(scKey);
    hit = pool.find(c => normCls(c.class) === n);
    if (hit) return hit;
  }
  if (name) {
    const hit = pool.find(c => (c.name || '') === name);
    if (hit) return hit;
  }
  return null;
}
function turretCompat(h) {
  // 이 포트에 달리는 카드: 순정 turretClass + 호환 childGuns[].class (게임 파일 체인)
  // + 포트 태그·타입 규칙으로 호환되는 다른 터렛 카드 (h.compat, enrich_turret_slots.py).
  // 정보 없으면 null = 구동작.
  const tc = h.turretClass || null;
  const kids = h.childGuns || [];
  const compat = h.compat || [];
  if (!tc && !kids.length && !compat.length) return null;
  const set = new Set();
  if (tc) set.add(String(tc).toLowerCase());
  for (const k of kids) if (k.class) set.add(String(k.class).toLowerCase());
  for (const c of compat) set.add(String(c).toLowerCase());
  return set;
}
function compatCards(h, cardKind) {
  // 포트 호환 카드만 좁힌다. 없으면 null (호출자가 구동작 유지).
  const set = turretCompat(h);
  if (!set) return null;
  const pool = DB.turrets || [];
  const sameSize = pool.filter(c => c.size === h.maxSize);
  const hit = sameSize.filter(c => set.has(String(c.class).toLowerCase()));
  if (!hit.length) return null;
  return hit.sort((a, b) => {
    const aStock = a.class && h.turretClass &&
      String(a.class).toLowerCase() === String(h.turretClass).toLowerCase() ? 0 : 1;
    const bStock = b.class && h.turretClass &&
      String(b.class).toLowerCase() === String(h.turretClass).toLowerCase() ? 0 : 1;
    return (aStock - bStock) || ((a.name || '').localeCompare(b.name || ''));
  });
}
function parseGuns(g) {
  // 'S4 + S4 + S4 + S4' -> [4,4,4,4]
  return (String(g || '').match(/S(\d+)/g) || []).map(x => parseInt(x.slice(1), 10));
}
function isGimbalCard(c) {
  // VariPuck 계열 + Gilroy 짐벌: 3.23+ 동일 사이즈 규칙 적용 대상
  const cls = c.class || '', nm = c.name || '';
  return cls.startsWith('Mount_Gimbal_') || /varipuck|gimbal/i.test(nm);
}
function weaponLayout(h, card) {
  if ((h.id in build) && !build[h.id]) return [];
  const stock = h.turretClass || '';
  if (h.childGuns && h.childGuns.length && (!card || card.class === stock))
    return h.childGuns.filter(g => g.max > 0).map(g => g.max);
  return card ? cardGuns(card) : [];
}
function cardGuns(card) {
  // 짐벌: S(n) 카드 → S(n) 무기 (optionsFor가 동일 사이즈만 나열)
  // 고정 마운트·터렛: DB guns 그대로 (멀티건 레이아웃 유지)
  if (isGimbalCard(card)) return [card.size];
  return parseGuns(card.guns);
}
function matchDefault(kind, comp) {
  // try to preselect stock component if in DB
  comp = comp || {};
  if (kind === 'mount' || kind === 'turret' || kind === 'turretbase') {
    const hit = findTurret(comp.scKey, comp.name);
    return hit ? hit.class : '';
  }
  const pool = { weapon: DB.weapons, shield: DB.shields, power: DB.powerplants, cooler: DB.coolers, qd: DB.qds, missile: DB.racks, radar: DB.radars || [] }[kind] || [];
  // 2026-11-13: missile 풀 추가(미사일 랙 기본 선택 복구) + scKey 대소문자 무시 (FY scKey 는 소문자)
  const sk = String(comp.scKey || '').toLowerCase();
  const hit = (sk && (pool.find(c => (c.class || '').toLowerCase() === sk) || (kind === 'weapon' && weaponByClass(comp.scKey))))
           || pool.find(c => c.class === comp.scKey || c.name === comp.name || (c.vn || []).includes(comp.name));
  return hit ? hit.class : '';
}

function findComp(kind, cls) {
  const pool = { weapon: DB.weapons, turret: DB.turrets, turretbase: DB.turrets, mount: DB.turrets, shield: DB.shields, power: DB.powerplants, cooler: DB.coolers, qd: DB.qds, missile: DB.racks, radar: DB.radars || [] }[kind] || [];
  if (kind === 'weapon') return weaponByClass(cls);
  return pool.find(c => c.class === cls);
}
// 동사이즈 대표 미사일 (2026-11-01): 최고 damage 1종. 랙 합산 추정치용.
function bestMissile(size) {
  const list = (DB.missiles || []).filter(m => m.size === size);
  if (!list.length) return null;
  return list.reduce((a, b) => ((b.damage || 0) > (a.damage || 0) ? b : a));
}

// Full drain, cooldown, refill cycle. Rounded ammo count is intentional.
// Formula cross-checked against Erkul's public energy capacitor calculation.
function capacitorCycle(c, ratio) {
  if (!(c.capAmmo > 0 && c.capRegen > 0 && c.rpm > 0)) return null;
  const ammo = Math.round(c.capAmmo * Math.max(0, Math.min(1, ratio)));
  const regen = c.capRegen * Math.max(0, Math.min(1, ratio));
  if (ammo <= 0 || regen <= 0) return { dps: 0, ammo: 0, fire: 0, refill: 0 };
  const fire = ammo / (c.rpm / 60);
  const refill = (c.capCooldown || 0) + ammo / regen;
  const alpha = c.cycleAlpha != null ? c.cycleAlpha : Object.values(c.alphaRaw || {}).reduce((a,b)=>a+b,0) || c.alpha || 0;
  return { dps: ammo * alpha / (fire + refill), ammo, fire, refill };
}

// Allocate whole, selectable cells but charge the same raw pip cost as fitStats.
// The order is an app preset for flight, not an in-game load-shedding claim.
function planPwr(rows, budget, manual) {
  const installed = new Map(rows.map(row => [row.key, row]));
  const units = Object.fromEntries(rows.map(row => [row.key, 0]));
  const requested = rows.reduce((sum, row) => sum + row.cost(row.target), 0);
  if (requested <= budget + PWR_EPSILON) {
    return { units: Object.fromEntries(rows.map(row => [row.key, row.target])), requested };
  }
  let used = 0;
  const put = (row, n) => {
    if (!row) return false;
    const previous = units[row.key];
    const next = Math.min(row.target, n);
    if (next <= previous) return true;
    const delta = row.cost(next) - row.cost(previous);
    if (used + delta > budget + PWR_EPSILON) return false;
    units[row.key] = next;
    used += delta;
    return true;
  };
  const fill = row => {
    if (!row) return;
    for (const n of row.steps) {
      // In manual mode the user may intentionally request a sub-start amount.
      if (n > row.target && !manual) break;
      if (!put(row, n) || units[row.key] === row.target) break;
    }
  };
  const coolers = rows.filter(r => r.key.startsWith('cooler:'));
  const engine = installed.get('engine');
  if (manual) {
    // Preserve the fallback for saved manual allocations that exceed generation.
    fill(installed.get('lifeSupport'));
    for (const cooler of coolers) put(cooler, cooler.steps[0]);
    if (engine) put(engine, 1);
    for (let n = 1, max = Math.max(0, ...coolers.map(r => r.target)); n <= max; n++) {
      for (const cooler of coolers) {
        if (n >= cooler.steps[0] && units[cooler.key] > 0) put(cooler, n);
      }
    }
    fill(installed.get('shield'));
    fill(installed.get('weapon'));
    fill(installed.get('radar'));
  } else {
    for (const key of ['radar', 'shield', 'weapon', 'lifeSupport']) fill(installed.get(key));
    // Same slot order as the PWR columns. Fill each before moving to the next.
    for (const cooler of coolers) fill(cooler);
  }
  fill(engine);
  fill(installed.get('utility'));
  return { units, requested };
}

// ---- Erkul식 Auto (관찰 기반 가설 v0.1, 미검증) ------------------------------
// 2027-01-02 사용자가 전달한 제보 문서("Star Citizen Alpha 5.0 LIVE · 관찰 기반 알고리즘 v0.1")를
// 그대로 옮긴 별도 배분 모드. 기존 우선순위 자동 배분(planPwr)을 대체하지 않고 나란히 둔다.
// 문서 스스로 미확인으로 표시한 항목은 여기서도 확정하지 않는다:
//   · ⑧ 이후 반복 순서 (문서 3장)          → 아래 ERKUL_FILL_ORDER 는 실측(16·17핍)으로 정한 잠정값
//   · 냉각 부족 판정 기준·안전 여유 (문서 4장) → 5.0 데이터에 냉각 요구량이 없어 판정 불가(미검증)
//   · 레이더 초기 요구량 (문서 10장 ③)      → 레이더의 최소 작동 핍(pwMinFrac)을 초기 요구량으로 본다
// 실측 대조(Erkul 5.0.0-LIVE.13486822, Avenger Titan 기준 장비)는 docs/ERKUL_AUTO.md 참고.
// 최소 동작 핍을 먼저 확보하는 순서 (Erkul 13~17핍 실측에서 확인).
// 문서 3장의 초기 순서(엔진→무기→실드→레이더→생명유지→무기→레이더)를 최소 핍 기준으로 다시 세운 것이다:
// 발전량이 모자랄 때 Erkul 은 실드를 '실드마다' 최소 핍으로 지키고 무기를 줄였다(13핍 실측).
const ERKUL_MINIMUMS = ['engine', 'radar', 'shield', 'lifeSupport'];
// 최소 핍 이후: 무기를 풀까지 채우고, 그다음 실드를 최대로, 마지막에 나머지 계통.
const ERKUL_FILL_ORDER = [['weapon'], ['shield'], ['radar', 'engine', 'utility']];

function erkulAutoPlan(rows, budget) {
  const installed = new Map(rows.map(row => [row.key, row]));
  const units = Object.fromEntries(rows.map(row => [row.key, 0]));
  const usedPower = () => rows.reduce((sum, row) => sum + row.cost(units[row.key]), 0);
  const coolers = rows.filter(row => row.key.startsWith('cooler:'));
  // 1핍 추가를 임시 배분해 보고, 총전력 조건을 넘으면 되돌린다(문서 6장).
  const put = (row, target) => {
    if (!row) return false;
    const next = Math.min(row.max, Math.max(0, Math.floor(target)));
    if (next <= units[row.key]) return false;
    const delta = row.cost(next) - row.cost(units[row.key]);
    if (usedPower() + delta > budget + PWR_EPSILON) return false;
    units[row.key] = next;
    return true;
  };
  const putOne = key => put(installed.get(key), units[key] + 1);
  const minimum = row => (row.minUnits != null ? row.minUnits : row.steps[0]);
  // ① 쿨러 최소 작동 전력
  for (const cooler of coolers) put(cooler, cooler.steps[0]);
  // ②~⑤ 최소 동작 핍: 엔진 → 레이더 → 실드(실드마다) → 생명유지
  for (const key of ERKUL_MINIMUMS) {
    const row = installed.get(key);
    if (row) put(row, minimum(row));
  }
  // ⑥ 남는 전력으로 무기를 풀까지
  for (const tier of ERKUL_FILL_ORDER) {
    for (let progress = true; progress;) {
      progress = false;
      for (const key of tier) {
        const row = installed.get(key);
        if (!row) continue;
        if (units[key] < minimum(row)) { if (put(row, minimum(row))) progress = true; continue; }
        if (putOne(key)) progress = true;
      }
    }
  }
  // ⑦ 냉각 부족 시 쿨러 +1 — 미검증: 5.0 데이터에 부품별 냉각 요구량이 없어 판정할 수 없다.
  //    Erkul 실측으로는 쿨러 핍이 수요에 따라 2~3핍으로 바뀐다(같은 함선·같은 발전량에서 쿨러만 교체:
  //    Bracer 3핍 78% ↔ Glacier 2핍 99%). 수요 모델이 생기면 여기서 coolers 에 1핍씩 더한다.
  return { units, requested: usedPower() };
}

function pwrStart(it) {
  return Math.min(it.maxU, Math.max(1, Math.round(it.maxU * (it.c.pwMinFrac || 1 / it.maxU))));
}

function fitStats({ uncapped = false } = {}) {
  // Erkul-style: 2-pass. 1차: 그룹별 장착품 수집 → 2차: segOff(끈 핍 수) 분배.
  // 핍 = 실제 게임값 data/power_units.json 반영(db.json의 pw/pwGen).
  //   pw     : 소비 SPowerSegmentResourceUnit.units (실드1 Shimmer=1, 무기 1.2 등)
  //   pwGen  : 발전 SPowerSegmentResourceUnit.units (파워플랜트 10~25)
  //   블럭 수 = ceil(raw), 총량 계산은 raw. 값이 없으면 PowerDraw 추정 + estCount++.
  const s = { dps: 0, alpha: 0, power: 0, output: 0, powerBase: 0, heat: 0, cooling: 0, coolingMax: 0, hp: 0, regen: 0, guns: 0, qdspeed: 0, wregen: 0, avail: 0, short: 0, ppPips: 0, estCount: 0, shieldAbs: {}, downedDelay: 0, damagedDelay: 0, radars: [], fittedEm: null, fittedIr: null };
  const typeDps = {};
  const guns = [];
  const poolItems = []; // 에너지 무기 풀 스케일 대상 {c, sus, ratio}
  const perGroup = {};
  for (const g of PWR_GROUPS) perGroup[g.id] = { power: 0, heat: 0, units: 0, maxUnits: 0 };
  const items = [];
  const pps = []; // 장착 파워플랜트 (루프 밖에서 발전핍 결합)
  const coolerList = [];
  const effVal = (h, kind) => ((h.id in build) ? build[h.id] : (h.component ? matchDefault(kind, h.component) : ''));
  const pushWeaponSub = (slotId, cls, src) => {
    if (!cls) return;
    const c = findComp('weapon', cls);
    if (!c) return;
    const grp = kindToGroup('weapon');
    // 그룹 OFF 여도 아이템은 수집한다 — 컬럼(핍 영역) 유지용 maxUnits 집계. 스탯·핍 배분만 건너뛴다.
    const grpOff = !!pwr.grpOff[grp];
    const real = c.pw != null;
    const pwRaw = real ? c.pw : (c.power || 0);
    const maxU = Math.max(1, Math.ceil(pwRaw));
    items.push({ slotId, c, kind: 'weapon', grp, grpOff, maxU, real, pwRaw, src: src || 'pilot' });
  };
  for (const h of (FY || [])) {
    const kind = slotKind(h);
    if (!kind || kind === 'engine' || kind === 'turretbase') continue; // 추진부 고정 슬롯은 전력 집계 제외
    if (kind === 'special') {
      pushWeaponSub(h.id, h.specialClass, 'pilot');
      if (items.length) items[items.length - 1].special = true;
      continue;
    }
    if (kind === 'mount' || kind === 'turret') {
      // 카드 구조물 자체는 전력 없음 — 하위 무기만 집계
      const cardCls = effVal(h, kind);
      let selObj = cardCls ? (((DB.turrets || []).find(c => c.class === cardCls)) || null) : findTurret((h.component || {}).scKey, (h.component || {}).name);
      if (cardCls && !selObj) selObj = null;
      if ((h.id in build) && !build[h.id]) selObj = null;
      weaponLayout(h, selObj).forEach((gs, i) => pushWeaponSub(h.id + ':w' + i,
        (h.id + ':w' + i in build) ? build[h.id + ':w' + i] : stockGunFor(h.id + ':w' + i),
        h.weaponControl || (kind === 'turret' ? 'turret' : 'pilot')));
      continue;
    }
    const val = effVal(h, kind);
    if (!val) continue;
    const c = findComp(kind, val);
    if (!c) continue;
    if (kind === 'power') {
      // 발전핍(pwGen)은 루프 밖에서 결합한다 (복수 PP는 단순 합산이 아님).
      pps.push(c);
      continue;
    }
    // 미사일 랙 합산 (Erkul fn() 대응 2026-11-01): capacity × 동사이즈 대표 미사일.
    // 랙에 개별 미사일 장착 UI가 없으므로 동일 S 최고 damage 미사일로 추정치 계산.
    if (kind === 'missile') {
      const cap = c.capacity || c.missiles || 0;
      const rep = bestMissile(c.msize);
      const dmg = rep ? (rep.damage || 0) : 0;
      s.mslCount = (s.mslCount || 0) + cap;
      s.mslDmg = (s.mslDmg || 0) + dmg * cap;
      if (rep) {
        const key = rep.seeker || '미사일';
        s.mslBy = s.mslBy || {};
        s.mslBy[key] = (s.mslBy[key] || 0) + dmg * cap;
        if (!s.mslRep || dmg > (s.mslRep.damage || 0)) s.mslRep = rep;
      }
      continue;
    }
    if (NO_POWER_KINDS.has(kind)) continue; // 미사일 등: 전력 배분 대상 아님 (핍·열·추정 모두 제외)
    if (kind === 'qd') {
      // 비행 모드 기준(2026-11-14): 게임 함선 데이터(UsedSegmentsShields/Quantum)에서
      // QD는 비행·퀀텀 두 모드 모두 전력 세그먼트 집계에 없다. PWR 컬럼·전력·열 집계에서
      // 제외하고, 양자항행 정보(속도/스풀/이동시간) 표시용 스펙만 수집한다.
      s.qdspeed = Math.max(s.qdspeed, c.speed || 0);
      if (!s.qd || (c.speed || 0) > (s.qd.speed || 0)) s.qd = c;
      continue;
    }
    const grp = kindToGroup(kind);
    // 그룹 OFF 여도 아이템은 수집한다 (위와 동일 — 핍 영역 유지). 스탯·핍 배분은 2차 루프에서 제외.
    const grpOff = !!pwr.grpOff[grp]; // 그룹 전체 OFF (Erkul powerToggle)
    // 핍 = 실제 게임값 pw(SPowerSegmentResourceUnit.units).
    // 없을 때만 PowerDraw 기반 추정치로 폴백하고 real=false 로 표시한다.
    const real = c.pw != null;
    const pwRaw = real ? c.pw : (c.power || 0);
    const maxU = Math.max(1, Math.ceil(pwRaw));
    items.push({ slotId: h.id, c, kind, grp, grpOff, maxU, real, pwRaw });
  }
  // 비행 모드 기준 고정 계통(2026-11-14): 추진(FlightController)·생명유지(LifeSupportGenerator)는
  // 교체 불가 고정 슬롯이라 아이템 덤프에 전력치가 없지만, 함선 데이터의 계통별 세그먼트
  // (Power.UsedSegmentsGrouped/MaxSegments → stockUsed/stockMax)에 실제 게임값이 있다.
  // 1핍=1세그먼트(pwRaw=1) 고정 컬럼으로 추가한다 (비행 모드에서 상시 ON).
  {
    const ship0 = (DB.ships || []).find(x => (x.slug === curShip || x.class === curShip)) || {};
    for (const gid of ['engine', 'lifeSupport']) {
      const mx = ship0.stockMax && ship0.stockMax[gid];
      if (mx == null || mx <= 0) continue;
      const maxU = Math.max(1, Math.ceil(mx));
      // pwRaw=maxU 여야 eff=pwRaw×units/maxU=units 가 된다 (1핍=1세그먼트).
      items.push({ slotId: '__' + gid, c: { name: gid }, kind: gid, grp: gid, grpOff: !!pwr.grpOff[gid], maxU, real: true, pwRaw: maxU });
    }
    // 유틸 고정 계통: 트랙터빔·마이닝헤드·살비지헤드·QED·휠컨트롤러 등
    // 표준 그룹 밖 스톡 세그먼트(게임값)를 유틸 컬럼 하나로 합산한다.
    const KNOWN = new Set(['weapon', 'coolers', 'shield', 'radar', 'lifeSupport', 'engine', 'qd', 'power']);
    let ux = 0;
    for (const [k, v] of Object.entries(ship0.stockMax || {})) if (!KNOWN.has(k) && v > 0) ux += v;
    if (ux > 0) {
      const maxU = Math.max(1, Math.ceil(ux));
      items.push({ slotId: '__utility', c: { name: 'utility' }, kind: 'utility', grp: 'utility', grpOff: !!pwr.grpOff.utility, maxU, real: true, pwRaw: maxU });
    }
  }
  // 복수 파워플랜트 결합(2026-11-14): 게임 GenerationSegments는 단순 합산이 아니라
  //   segments = Σ round(X_i/n) + (n-1)×Σ size_i   (스톡 141/142척 일치)
  // 단일 PP면 그대로.
  {
    const gen = p => (p.pwGen != null ? p.pwGen : (p.output || 0));
    const n = pps.length;
    if (n === 1) s.output = gen(pps[0]);
    else if (n > 1) s.output = pps.reduce((a, p) => a + Math.round(gen(p) / n), 0)
      + (n - 1) * pps.reduce((a, p) => a + (p.size || 0), 0);
    s.ppPips = s.output;
  }
  // 실드 풀 캡(2026-11-14): 게임은 PowerPools.Shield.Size(동시에 켜지는 실드 수)만큼만
  // 세그먼트를 쓴다 (스톡 121/123척 일치). 풀을 넘는 실드는 전력·열·핍에서 제외(기본 OFF).
  // HP/재생 등 방어 스탯 표시는 기존대로 장착분 전체 합산.
  {
    const ship0 = (DB.ships || []).find(x => (x.slug === curShip || x.class === curShip)) || {};
    const sh = items.filter(i => i.kind === 'shield');
    if (sh.length) {
      let n = ship0.spool;
      if (n == null || n === -1) n = sh.length;
      [...sh].sort((a, b) => b.pwRaw - a.pwRaw).forEach((it, i) => { it.poolOff = i >= n; });
    }
  }
  // 계통별 핍은 아이템 비례 반올림 대신 슬롯 순서대로 채운다.
  const grpLeft = {}, grpPranges = {};
  for (const it of items) {
    // P0: 그룹별 pranges 수집 — 슬롯 중 최대 Start 범위를 가진 대표 pranges 사용.
    // (동일 계통 내 아이템 pranges가 다르면 Start 최대값이 가장 보수적)
    const pr = it.c.pranges;
    if (pr && pr.length) {
      const cur = grpPranges[it.grp];
      const span = Math.max(...pr.map(p => p.s != null ? p.s : 0));
      const curSpan = cur ? Math.max(...cur.map(p => p.s != null ? p.s : 0)) : -1;
      if (!cur || span > curSpan) grpPranges[it.grp] = pr;
    }
  }
  // Weapon items share a ship-level power pool. Seven 1-pip guns on a
  // 4-pip pool consume 4 ship pips, not 7. Keep the item/pool DPS scaling
  // separate: reducing the shared group changes capacitor cycles for all guns.
  const poolShip = (DB.ships || []).find(x => x.slug === curShip || x.class === curShip) || {};
  const weaponItems = items.filter(it => it.kind === 'weapon');
  const weaponRawPower = weaponItems.reduce((sum, it) => sum + it.pwRaw, 0);
  const weaponCap = Math.min(Math.ceil(weaponRawPower), poolShip.wpool > 0 ? poolShip.wpool : Infinity);
  const weaponPooled = weaponItems.length > 0;
  const selected = (gid, max) => pwr.grpOff[gid] ? 0 : Math.max(0, Math.min(max,
    Math.floor(pwr.groupUnits == null ? max - (pwr.segOff[gid] || 0) : (pwr.groupUnits[gid] ?? 0))));
  const weaponTarget = Math.min(selected('weapon', weaponCap),
    pwr.poolSel == null ? weaponCap : Math.max(0, Math.floor(pwr.poolSel)));
  // Use the same active-item order in the allocator and the performance pass.
  const shields = items.filter(i => i.kind === 'shield').sort((a, b) => b.pwRaw - a.pwRaw);
  let shieldIndex = 0;
  const orderedItems = items.map(i => i.kind === 'shield' ? shields[shieldIndex++] : i);
  const groupItems = new Map();
  const rows = [];
  const seq = (start, end) => Array.from({ length: Math.max(0, end - start + 1) }, (_, n) => n + start);
  const independent = (it, key, target, start) => ({ key, max: it.maxU, target,
    steps: seq(start, it.maxU), cost: units => it.pwRaw * units / it.maxU });
  for (const it of orderedItems) {
    if (it.kind === 'cooler') {
      const target = it.grpOff || pwr.coolerOff[it.slotId] ? 0 :
        Math.max(0, Math.min(it.maxU, Math.floor(pwr.coolerSegs[it.slotId] ?? (pwr.groupUnits == null ? it.maxU : 0))));
      rows.push(independent(it, 'cooler:' + it.slotId, target, pwrStart(it)));
    } else if (it.kind !== 'weapon' && !it.poolOff) {
      if (!groupItems.has(it.grp)) groupItems.set(it.grp, []);
      groupItems.get(it.grp).push(it);
    }
  }
  for (const [gid, group] of groupItems) {
    let max = 0;
    const steps = [];
    const starts = [];
    for (const it of group) {
      const start = (gid === 'shield' || gid === 'radar') ? pwrStart(it) : 1;
      starts.push(start);
      steps.push(...seq(max + start, max + it.maxU));
      max += it.maxU;
    }
    // minUnits: 계통이 동작하는 최소 핍 합계. 실드는 '실드마다' 최소 핍이 필요하다(Erkul 실측).
    const minUnits = starts.reduce((a, b) => a + b, 0);
    rows.push({ key: gid, max, minUnits, target: selected(gid, max), steps,
      cost: units => {
        let left = units;
        return group.reduce((sum, it) => {
          const portion = Math.min(left, it.maxU);
          left -= portion;
          return sum + it.pwRaw * portion / it.maxU;
        }, 0);
      } });
  }
  if (weaponPooled) rows.push({ key: 'weapon', max: weaponCap, target: weaponTarget,
    steps: seq(1, weaponCap), cost: units => Math.min(weaponRawPower, units) });
  const manual = pwrIsManual();
  // Erkul식 Auto 는 별도 모드다 — 수동 편집이 없을 때만 적용하고, 핍을 직접 만지면 해제된다.
  const erkulMode = pwr.erkul === true && !manual;
  const plan = uncapped ? { units: Object.fromEntries(rows.map(row => [row.key, row.target])) } :
    erkulMode ? erkulAutoPlan(rows, s.output) : planPwr(rows, s.output, manual);
  const weaponSelected = plan.units.weapon || 0;
  // Explain zero firepower only for installed guns included in the DPS model.
  const hasModeledGun = weaponItems.some(it => !it.special && (it.c.dps > 0 || it.c.sustain > 0));
  if (hasModeledGun && pwr.grpOff.weapon) s.weaponPowerIssue = 'off';
  else if (hasModeledGun && weaponSelected === 0 && weaponRawPower > 0) {
    s.weaponPowerIssue = s.output > 0 ? 'unallocated' : 'no-generation';
  }
  Object.assign(grpLeft, plan.units);
  s.maxDemand = rows.reduce((sum, row) => sum + row.cost(row.max), 0);
  s.requestedPower = plan.requested ?? rows.reduce((sum, row) => sum + row.cost(row.target), 0);
  s.pwrManual = manual;
  s.pwrErkul = erkulMode;
  s.pwrMissing = !uncapped && rows.some(row => {
    const key = row.key;
    if (key !== 'lifeSupport' && key !== 'engine' && !key.startsWith('cooler:')) return false;
    return row.target >= row.steps[0] && plan.units[key] < row.steps[0];
  });
  const liveShield = groupItems.get('shield')?.[0];
  const shieldOperating = liveShield && plan.units.shield >= pwrStart(liveShield);
  for (const it of orderedItems) {
    if (it.grpOff) { perGroup[it.grp].maxUnits += it.poolOff ? 0 : it.maxU; continue; } // OFF 계통: 총핍(maxUnits)만 집계해 컬럼 유지, 스탯·핍 배분 제외
    let units = it.poolOff ? 0 : it.maxU;
    const slotId = it.slotId;
    if (it.kind === 'cooler') {
      // 쿨러는 그룹이 아니라 슬롯 단위로 관리 (Erkul: 쿨러마다 독립 컬럼)
      units = plan.units['cooler:' + slotId] || 0;
    } else if (it.kind === 'weapon' && weaponPooled) {
      // Power allocation changes capacitor refill, not projectile damage or RPM.
      units = weaponSelected > 0 || weaponRawPower === 0 ? it.maxU : 0;
    } else if (!it.poolOff) {
      const take = Math.max(0, Math.min(it.maxU, grpLeft[it.grp] || 0));
      grpLeft[it.grp] = (grpLeft[it.grp] || 0) - take;
      units = take;
    }
    if (it.kind === 'radar') s.radars.push({ slotId, c: it.c, units, maxUnits: it.maxU, pwRaw: it.pwRaw, off: !!pwr.grpOff[it.grp] });
    const eff = it.maxU > 0 ? it.pwRaw * units / it.maxU * (it.kind === 'weapon' ? 0 : 1) : 0;
    s.power += eff; s.powerBase += it.c.powerBase || 0;
    if (!it.real) s.estCount = (s.estCount || 0) + 1;
    s.heat += it.poolOff ? 0 : (it.c.heat || 0);
    perGroup[it.grp].power += eff;
    perGroup[it.grp].heat += it.poolOff ? 0 : (it.c.heat || 0);
    perGroup[it.grp].units += units;
    perGroup[it.grp].maxUnits += it.poolOff ? 0 : it.maxU;
    if (it.kind === 'cooler') {
      const minimum = Math.max(1, Math.round(it.maxU * (it.c.pwMinFrac || 1 / it.maxU)));
      s.coolingMax += (it.c.rate || 0) * qnSpv(it.maxU, it.c.pranges);
      s.cooling += units >= minimum ? (it.c.rate || 0) * units / it.maxU * qnSpv(units, it.c.pranges) : 0;
      coolerList.push({ slotId, name: it.c.name || '', units, maxUnits: it.maxU, pwRaw: it.pwRaw, off: !!pwr.coolerOff[slotId], pranges: it.c.pranges || null });
    }
    if (it.kind === 'weapon' && !it.special) {
      // Enabled guns keep projectile damage and RPM. Energy sustained DPS is
      // calculated below from the shared-pool capacitor cycle, not scaled twice.
      const c = it.c;
      const ratio = it.maxU > 0 ? units / it.maxU : 1;
      const isEnergy = (c.capAmmo || 0) > 0 && (c.capRegen || 0) > 0;
      const bval = (c.dps || 0) * ratio, aval = (c.alpha || 0) * ratio;
      s.dpsBurst = (s.dpsBurst || 0) + bval;
      s.alpha += aval; s.guns++;
      // 파일럿/터렛 분리 합산 (정답지 stockDps/turretDps 대조용).
      if (it.src === 'turret') {
        s.turretBurst = (s.turretBurst || 0) + bval;
        s.turretAlpha = (s.turretAlpha || 0) + aval;
      } else {
        s.pilotBurst = (s.pilotBurst || 0) + bval;
        s.pilotAlpha = (s.pilotAlpha || 0) + aval;
      }
      s.wregen += (c.regen || 0) * ratio;
      guns.push(c);
      // 에너지 무기의 타입별 DPS는 2차 패스에서 sustain 비례로 넣는다 (1차 skip).
      if (!isEnergy) {
        const bSus = (c.sustain != null ? c.sustain : c.dps) || 0;
        for (const [k, v] of Object.entries(c.dpsRaw || {})) typeDps[k] = (typeDps[k] || 0) + v * ratio * (bSus / ((c.dps || 0) || 1));
        // 탄도 sustain 분리 합산 (sustain 없으면 버스트 폴백).
        if (it.src === 'turret') s.turretDps = (s.turretDps || 0) + bSus * ratio;
        else s.pilotDps = (s.pilotDps || 0) + bSus * ratio;
        if (c.sustain != null) s.hasSustain = true;
      }
      // 에너지 무기는 풀 스케일 대상 → 2차 패스에서 poolRatio 확정 후 적용.
      if (isEnergy) {
        let sus = null;
        if (c.sustain != null) sus = c.sustain;
        poolItems.push({ c, sus, ratio, src: it.src || 'pilot' });
        if (sus != null || (c.capAmmo || 0) > 0) s.hasSustain = true;
      } else {
        s.dps += ((c.sustain != null ? c.sustain : c.dps) || 0) * ratio;
      }
    }
    if (it.kind === 'shield' && (uncapped || shieldOperating)) {
      s.hp += it.c.hp || 0;
      const minimum = Math.max(1, Math.round(it.maxU * (it.c.pwMinFrac || 1 / it.maxU)));
      if (!it.poolOff && units >= minimum) s.regen += (it.c.regen || 0) * units / it.maxU * qnSpv(units, it.c.pranges);
      // 실효 탱킹용: 흡수율(absorption) + 재생 지연 수집.
      // absorption[t] = 피격 피해 중 실드가 흡수(경감)하는 비율.
      // 남은 (1-avg) 는 실드를 관통해 선체로 들어간다(탄도 관통 특성).
      const ab = it.c.absorption || {};
      for (const t of ['Physical', 'Energy', 'Distortion']) {
        const v = ab[t];
        if (!v) continue;
        const lo = v.Minimum != null ? v.Minimum : 1;
        const hi = v.Maximum != null ? v.Maximum : 1;
        const a = s.shieldAbs[t] || (s.shieldAbs[t] = { sum: 0, n: 0, min: 1, max: 0, lo: 1, hi: 1 });
        a.sum += (lo + hi) / 2; a.n++; a.min = Math.min(a.min, lo); a.max = Math.max(a.max, hi);
      }
      if (it.c.downedDelay != null) s.downedDelay = Math.max(s.downedDelay, it.c.downedDelay);
      if (it.c.damagedDelay != null) s.damagedDelay = Math.max(s.damagedDelay, it.c.damagedDelay);
    }
  } // end for (FY slots)
  if (weaponPooled) {
    perGroup.weapon.maxUnits = weaponCap;
    perGroup.weapon.units = weaponSelected;
    perGroup.weapon.power = Math.min(weaponRawPower, weaponSelected);
    s.power += perGroup.weapon.power;
  }
  // (QD 집계용 코드는 제거됨 — QD 스펙은 슬롯 수집 단계에서 s.qd/s.qdspeed로 직접 수집)
  // ---- 2차 패스: Erkul Ln() 무기 풀 (2026-11-01) ----
  // poolSize = 함선 PowerPools.WeaponGun.Size (-1=무제한, null=정보없음→풀없음).
  // consumption = Σ장착 에너지무기 pw(계통핍 배분 후 실소모).
  // selected = poolSel(사용자 선택, 기본 poolSize) → poolRatio=min(1,selected/consumption).
  // Energy capacitor cycles use the shared pool; ballistic sustain is item-derived.
  {
    // Ballistic standby consumption also shares the weapon power pool.
    const consumption = weaponRawPower;
    const hasPool = weaponItems.length > 0;
    const selected = weaponSelected;
    const poolRatio = consumption > 0 ? Math.min(1, selected / consumption) : (selected > 0 ? 1 : 0);
    s.pool = hasPool ? { size: weaponCap, selected, consumption, ratio: poolRatio } : null;
    s.weaponCycles = [];
    for (const p of poolItems) {
      const c = p.c;
      let scaled = 0;
      const cycle = capacitorCycle(c, poolRatio);
      if (cycle) {
        scaled = cycle.dps;
        s.weaponCycles.push({ name: c.name, ...cycle });
      } else {
        scaled = ((p.sus != null ? p.sus : c.dps) || 0) * poolRatio;
        s.dpsApprox = true;
      }
      s.dps += scaled * p.ratio;
      // 에너지 sustain도 파일럿/터렛 분리 합산.
      if (p.src === 'turret') s.turretDps = (s.turretDps || 0) + scaled * p.ratio;
      else s.pilotDps = (s.pilotDps || 0) + scaled * p.ratio;
      // 타입별 DPS: 1차에서 skip했으므로 sustain 비례로 전량 반영.
      {
        const val = scaled * p.ratio;
        const tot = Object.values(c.dpsRaw || {}).reduce((a, b) => a + b, 0);
        if (tot > 0) {
          for (const [k, v] of Object.entries(c.dpsRaw || {})) typeDps[k] = (typeDps[k] || 0) + val * v / tot;
        } else if (val > 0) {
          typeDps['Energy'] = (typeDps['Energy'] || 0) + val;
        }
      }
    }
  }
  s.avail = s.output;   // 스로틀 없음: 발전핍을 100% 사용
  s.short = s.power > s.avail + PWR_EPSILON ? s.power - s.avail : 0;
  s.typeDps = typeDps; s.guns = guns; s.perGroup = perGroup; s.perCooler = coolerList;
  // ---- P0: spviewer식 Qn 병행 집계 (Erkul식과 나란히 표시, 검증용) ----
  //  rt = units × Qn(units, pranges) — Qn은 Start 구간별 Modifier 조회.
  //  덤프가 UnitPerSec/Segment 분리형이 아니라 Rate 단일값이라
  //  nt=UnitPerSec+Segment 재현은 불가, Qn 스케일만 적용한다.
  //  쉴드 nt = pw × currentModifier는 perGroup.units/maxUnits로 근사.
  for (const gid of Object.keys(s.perGroup)) {
    const pg = s.perGroup[gid];
    pg.pranges = grpPranges[gid] || null;
    pg.spv = pg.units * qnSpv(pg.units, pg.pranges);
  }
  return s;
}

// spviewer Qn() 그대로: e(인가 칸수)가 속한 Start 구간의 Modifier 반환.
// pranges = [{s:Start, m:Modifier}] (db.json 단축형). 없으면 1.
function qnSpv(units, pranges) {
  if (!pranges || !pranges.length) return 1;
  let mod = 1, best = -Infinity;
  for (const p of pranges) {
    const st = p.s != null ? p.s : 0;
    if (units >= st && st >= best) { best = st; mod = (p.m != null ? p.m : 1); }
  }
  return mod;
}

// Compact, monochrome instrument icons. The adjacent control carries the accessible name.
const PWR_ICON_PATH = {
  ir: '<path d="M5 21c5-5-5-9 0-16m7 16c5-5-5-9 0-16m7 16c5-5-5-9 0-16"/>',
  em: '<path d="m13 2-9 12h7l-1 8 10-12h-8z"/>',
  cs: '<path d="m2 12 10-6 10 6-10 6zM8 12l4-2 4 2-4 2z"/>',
  weapon: '<circle cx="12" cy="12" r="7"/><path d="M12 2v5m0 10v5M2 12h5m10 0h5"/><circle cx="12" cy="12" r="1.5"/>',
  engine: '<path d="m3 5 7 7-7 7m7-14 7 7-7 7m7-14 5 7-5 7"/>',
  shield: '<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="M12 7v9m-4-5h8"/>',
  radar: '<path d="M4 12a8 8 0 0 1 8 8M4 7a13 13 0 0 1 13 13M4 2a18 18 0 0 1 18 18"/><circle cx="4" cy="20" r="1"/>',
  lifeSupport: '<path d="M20.8 4.6a5.2 5.2 0 0 0-7.4 0L12 6l-1.4-1.4a5.2 5.2 0 0 0-7.4 7.4L12 21l8.8-9A5.2 5.2 0 0 0 20.8 4.6Z"/><path d="M3 11h5l2-3 3 7 2-4h6"/>',
  utility: '<path d="M4 7h16M4 12h16M4 17h16M8 4v6m8-1v6m-6-1v6"/>',
  coolers: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2"/><path d="M11 10C8 6 11 4 14 5m0 7c5-1 6 2 4 4m-7-2c-1 5-4 5-6 2"/>',
  quantum: '<circle cx="12" cy="12" r="2"/><ellipse cx="12" cy="12" rx="10" ry="5" transform="rotate(-45 12 12)"/><path d="M3 21l2-2m14-14 2-2"/>',
  assist: '<path d="M9 3H3v6m12-6h6v6m0 6v6h-6m-6 0H3v-6"/><path d="M12 8v8m-4-4h8"/>',
};
const pwrIcon = id => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PWR_ICON_PATH[id]}</svg>`;
const pwrNumber = n => !Number.isFinite(n) ? '—' : n >= 1000 ? `${fmt(n / 1000)}k` : fmt(n);

function pwrReadouts(f, ship) {
  const axes = ['X', 'Y', 'Z'].filter(k => Number.isFinite(ship.cs?.[k]));
  const axis = axes.reduce((best, k) => !best || ship.cs[k] > ship.cs[best] ? k : best, null);
  const coolingPct = f.coolingMax > 0 ? Math.round(Math.min(1, Math.max(0, f.cooling / f.coolingMax)) * 100) : null;
  const working = f.radars.filter(r => !r.off && r.units > 0);
  const ranges = working.map(r => r.c.detection?.AimAssist?.DistanceMaxAssignment).filter(Number.isFinite);
  const aim = ranges.length ? `${fmt(Math.max(...ranges))} m` : f.radars.length && !working.length ? '꺼짐' : '—';
  return { axis, cs: axis ? ship.cs[axis] : null, coolingPct, aim };
}

function renderPwrBlocks(f, ship) {
  const { axis, cs, coolingPct, aim } = pwrReadouts(f, ship);
  const sig = (id, value, label, suffix = '') => `<div class="pwr-sig" title="${label}: ${fmt(value)}${suffix ? ' · ' + suffix + '축' : ''}">${pwrIcon(id)}<span><small>${id.toUpperCase()}${suffix ? ' · ' + suffix : ''}</small><strong aria-label="${label} ${fmt(value)}${suffix ? ' ' + suffix + '축' : ''}">${pwrNumber(value)}</strong></span></div>`;
  $('pwrSignature').innerHTML = sig('ir', ship.irTotal, '순정 적외선') + sig('em', ship.emTotal, '순정 전자기') + sig('cs', cs, '순정 단면적 최대', axis);
  const overLimit = f.short > 0;
  const demandShort = f.maxDemand > f.avail + PWR_EPSILON;
  const mode = f.pwrErkul ? 'Erkul식 Auto · 관찰 기반 가설(미검증)' : f.pwrManual ? '수동 배분' : '우선순위 자동 배분';
  const limitNotice = f.pwrManual && f.requestedPower > f.avail + PWR_EPSILON ? ' · 수동 배분 일부 제한' : '';
  const reserveNotice = f.pwrMissing ? ' · 필수 계통 전력 부족' : '';
  $('pwrTotalBar').innerHTML = `<div class="${overLimit ? 'bad' : 'ok'}" title="실제 배분 / 발전 출력">실배분 <strong>${fmt(f.power)} / ${fmt(f.avail)}</strong> 핍</div><div class="pwr-balance" title="장착 계통을 모두 최대로 쓸 때의 요구 전력"><span class="${demandShort ? 'bad' : ''}">최대 요구 ${fmt(f.maxDemand)}핍</span> · ${mode}</div>`;
  $('pwrFeedback').textContent = pwrFeedback || (!f.avail ? '가용 전력 없음' : (limitNotice + reserveNotice).replace(/^ · /, ''));
  pwrFeedback = '';
  $('pwrTotalDelta').innerHTML = ovDelta('power', '소모') + ovDelta('avail', '가용');
  $('pwrCoolingDetail').innerHTML = ovLines(ovLine('냉각 자원 출력', fmt(f.cooling), 'cooling'));
  $('pwrCooling').innerHTML = `${pwrIcon('coolers')}<span>냉각 출력</span><span class="pwr-meter" aria-hidden="true"><i style="width:${coolingPct ?? 0}%"></i></span><strong>${coolingPct == null ? '—' : coolingPct + '%'}</strong>`;
  $('pwrCooling').title = coolingPct == null ? '비교할 장착 쿨러의 최대 냉각 출력 데이터가 없습니다.' : '현재 냉각 출력 ÷ 장착 쿨러에 모두 최대 핍을 배분했을 때의 냉각 출력';
  $('pwrAim').innerHTML = `${pwrIcon('assist')}<span>조준 보조</span><strong>${aim}</strong>`;

  const cols = PWR_GROUPS.filter(g => g.id !== 'coolers' && g.id !== 'qdrive' && f.perGroup[g.id].maxUnits > 0).map(g => ({
    key: g.id, icon: g.id, label: g.label, delta: 'grp_' + g.id, off: !!pwr.grpOff[g.id], ...f.perGroup[g.id],
  }));
  for (const [i, cc] of f.perCooler.entries()) cols.push({
    ...cc, key: 'cooler:' + cc.slotId, icon: 'coolers', index: i + 1, label: `쿨러 ${i + 1} · ${cc.name}`, delta: 'cool_' + cc.slotId, off: !!pwr.coolerOff[cc.slotId],
  });
  const blocks = $('pwrBlocks');
  const focus = blocks.contains(document.activeElement) ? document.activeElement : null;
  const focusGrp = focus?.closest('.pwr-col')?.dataset.grp;
  const focusKind = focus?.classList.contains('pips') ? '.pips' : '.pwr-ico';
  // Every pip stays addressable. Short stacks are bottom-aligned; tall stacks pack their cells more tightly.
  const cellHeight = Math.max(4, Math.min(12, Math.floor(82 / Math.max(1, ...cols.map(c => c.maxUnits)))));
  blocks.style.setProperty('--pip-cell', `${cellHeight}px`);
  blocks.innerHTML = cols.map(({ key, icon, label, delta, off, units, maxUnits, index }) => {
    const name = ovEsc(label);
    const cells = Array.from({ length: maxUnits }, (_, i) => {
      const k = maxUnits - i;
      return `<span class="pip${k <= units && !off ? ' filled' : ''}" data-pip="${k}" aria-hidden="true"></span>`;
    }).join('');
    return `<div class="pwr-col${off ? ' off' : ''}" data-grp="${ovEsc(key)}">
      <div class="pwr-numbers"><b>${off ? 'OFF' : units}</b><span>/${maxUnits}</span></div>
      <div class="pips" role="slider" tabindex="0" aria-orientation="vertical" aria-label="${name} 전력 배분" aria-valuemin="0" aria-valuemax="${maxUnits}" aria-valuenow="${units}" aria-valuetext="${off ? '꺼짐' : units + '핍'}" title="${name} · ${off ? '꺼짐' : units + '/' + maxUnits + '핍'}">${cells}</div>
      <button type="button" class="pwr-ico" aria-label="${name} 전원" aria-pressed="${!off}" title="${name} 전원 ${off ? '켜기' : '끄기'}">${pwrIcon(icon)}${index ? `<small aria-hidden="true">${index}</small>` : ''}</button>
      <span class="pwr-delta dlt" data-delta="${ovEsc(delta)}"></span></div>`;
  }).join('') || '<p class="pwr-empty">전력 배분 데이터가 있는 계통이 없어요.</p>';
  const rendered = [...blocks.querySelectorAll('.pwr-col')];
  rendered.forEach((el, i) => {
    const { key, off, units, maxUnits } = cols[i];
    const isCooler = key.startsWith('cooler:');
    const id = isCooler ? key.slice(7) : key;
    const stack = el.querySelector('.pips');
    const change = (next, repeat = false, fillToFit = false) => {
      editPwrColumn(id, isCooler, { k: next, repeat, fillToFit });
      updateStats();
    };
    el.querySelector('.pwr-ico').onclick = () => {
      editPwrColumn(id, isCooler, { toggle: true });
      updateStats();
    };
    stack.onclick = e => {
      const cell = e.target.closest('[data-pip]');
      if (cell) change(Number(cell.dataset.pip), true, true);
    };
    stack.oncontextmenu = e => {
      e.preventDefault();
      if (!off && units > 0) change(units - 1);
    };
    stack.onkeydown = e => {
      const next = { ArrowUp: units + 1, ArrowRight: units + 1, ArrowDown: units - 1, ArrowLeft: units - 1, Home: 0, End: maxUnits }[e.key];
      if (next == null) return;
      e.preventDefault();
      if (Math.max(0, Math.min(maxUnits, next)) !== units) change(next);
    };
  });
  rendered.find(el => el.dataset.grp === focusGrp)?.querySelector(focusKind)?.focus({ preventScroll: true });
  const erkulBtn = $('pwrErkul');
  if (erkulBtn) {
    erkulBtn.setAttribute('aria-pressed', String(!!f.pwrErkul));
    erkulBtn.classList.toggle('on', !!f.pwrErkul);
  }
}

let pwrFeedback = '';
function editPwrColumn(id, cooler, { k, repeat = true, toggle = false, fillToFit = false } = {}) {
  const actual = fitStats();
  const entry = cooler ? actual.perCooler.find(c => c.slotId === id) : actual.perGroup[id];
  if (!entry?.maxUnits) return false;
  const previous = pwr;
  const state = restorePwr(previous);
  state.erkul = false; // 핍을 직접 만지면 Erkul식 Auto 에서 빠져나온다
  const existingOffs = cooler ? state.coolerOff : state.grpOff;
  const wasOff = !!existingOffs[id];
  // Copy the actual table into manual state, retaining remembered values for switched-off rows.
  state.groupUnits = Object.fromEntries(Object.entries(actual.perGroup)
    .filter(([key, group]) => key !== 'coolers' && group.maxUnits > 0)
    .map(([key, group]) => [key, state.grpOff[key] ? (previous.groupUnits?.[key] ?? Math.max(0, group.maxUnits - (previous.segOff[key] || 0))) : group.units]));
  state.coolerSegs = Object.fromEntries(actual.perCooler.map(c => [c.slotId,
    state.coolerOff[c.slotId] ? (previous.coolerSegs[c.slotId] ?? c.maxUnits) : c.units]));
  state.segOff = {};
  state.poolSel = null;
  const amounts = cooler ? state.coolerSegs : state.groupUnits;
  if (toggle) {
    existingOffs[id] = !wasOff;
    if (wasOff && !amounts[id]) amounts[id] = 1;
  } else {
    let next = Math.max(0, Math.min(entry.maxUnits, k));
    if (repeat && !wasOff && entry.units === next) next = Math.max(0, next - 1);
    existingOffs[id] = false;
    amounts[id] = next;
  }
  // Manual controls never take pips from a different row without the user's action.
  pwr = state;
  if (fitStats({ uncapped: true }).short > 0) {
    if (!toggle && fillToFit && amounts[id] > entry.units) {
      // Find the highest affordable whole cell below the clicked one. The
      // uncapped model accounts for fractional draw and weapon pool limits.
      let low = entry.units + 1;
      let high = amounts[id] - 1;
      let best = entry.units;
      while (low <= high) {
        const mid = Math.floor((low + high) / 2);
        amounts[id] = mid;
        if (fitStats({ uncapped: true }).short > 0) high = mid - 1;
        else { best = mid; low = mid + 1; }
      }
      if (best > entry.units) {
        amounts[id] = best;
        pwrFeedback = '가용 전력만큼 배분했어요.';
        return true;
      }
    }
    pwr = previous;
    pwrFeedback = '가용 핍 부족 · 다른 계통부터 줄이세요.';
    return false;
  }
  return true;
}

const OVERVIEW_DAMAGE = { Energy: '에너지', Physical: '물리', Distortion: '왜곡' };
const ovEsc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ovDelta = (key, label) => key ? `<span class="dlt" data-delta="${key}"${label ? ` data-delta-label="${label}"` : ''}></span>` : '';
const ovLine = (label, value, delta) => `<div class="ov-line"><dt>${label}</dt><dd><span>${value}</span>${ovDelta(delta)}</dd></div>`;
const ovLines = (...rows) => `<dl class="ov-lines">${rows.join('')}</dl>`;
const ovNote = text => `<p class="ov-note">${text}</p>`;
const ovUnit = (value, unit) => value == null ? '—' : `${fmt(value)} ${unit}`;
const ovPct = (value, scale) => scale > 0 ? Math.max(0, Math.min(100, value / scale * 100)) : 0;

function renderShieldTank(f) {
  const el = $('shieldTank'), details = $('shieldDetails');
  $('shieldStats').innerHTML = `<dl class="ov-shield-stats">
    <div><dt>기본 실드 HP</dt><dd><strong>${fmt(f.hp)}</strong>${ovDelta('hp')}</dd></div>
    <div><dt>초당 재생</dt><dd><strong>${ovUnit(f.regen, 'HP/s')}</strong>${ovDelta('regen')}</dd></div>
  </dl>` + (f.hp ? ovNote(`재생 지연: 피격 ${fmt(f.damagedDelay)}초 · 다운 ${fmt(f.downedDelay)}초`) : ovNote('작동 중인 실드가 없어요.'));
  if (!f.hp) {
    el.innerHTML = '';
    details.innerHTML = ovNote('작동 중인 실드가 없어요.');
    return;
  }
  const types = ['Physical', 'Energy', 'Distortion'];
  const values = types.map(type => {
    const a = f.shieldAbs[type];
    if (!a?.n) return { type, available: false };
    const avg = a.sum / a.n;
    return { type, available: true, avg,
      hp: avg > 0 ? f.hp / avg : f.hp,
      sustain: avg > 0 ? f.regen / avg : f.regen,
      range: a.min !== a.max ? `${(a.min*100).toFixed(0)}~${(a.max*100).toFixed(0)}%` : '' };
  });
  if (!values.some(v => v.available)) {
    el.innerHTML = ovNote('이 실드의 피해 유형별 흡수율 데이터가 없어요.');
    details.innerHTML = el.innerHTML;
    return;
  }
  el.innerHTML = `<h4 class="ov-shield-caption">피해 유형별 비교</h4><ul class="ov-shield-types">${values.map(v => `<li>
    <h5>${OVERVIEW_DAMAGE[v.type]}</h5>
    <dl>
      <div><dt>흡수율</dt><dd>${v.available ? `<strong>${fmt(v.avg*100)}%</strong>${ovDelta('sha_' + v.type)}<span class="ov-track" aria-hidden="true"><i style="width:${ovPct(v.avg, 1)}%"></i></span><small class="ov-shield-range">${v.range ? `범위 ${v.range}` : ''}</small>` : '—'}</dd></div>
      <div><dt>실효 HP</dt><dd>${v.available ? `<strong>${fmt(v.hp)}</strong>${ovDelta('shp_' + v.type)}` : '—'}</dd></div>
    </dl></li>`).join('')}</ul>`;
  details.innerHTML = `<div class="ov-detail-lines">${values.filter(v => v.available).map(v => `<section><h4>${OVERVIEW_DAMAGE[v.type]}</h4>${ovLines(
    ovLine('선체 관통', `${fmt((1 - v.avg)*100)}%`),
    ovLine('지속 흡수 상한', ovUnit(v.sustain, 'DPS'), 'shs_' + v.type))}</section>`).join('')}</div>`
    + ovNote(`실효 HP는 실드가 깨질 때까지 받는 원시 피해량(실드 HP ÷ 흡수율)입니다. 관통 피해는 선체에 들어갑니다. 피격 후 ${fmt(f.damagedDelay)}초, 다운 후 ${fmt(f.downedDelay)}초 동안은 재생이 멈춥니다.`);
}

function renderTravel(f, ship) {
  const qd = f.qd;
  const spd = qd && (qd.driveSpeed || qd.speed || 0);
  const t10 = qd ? (qd.t10gm ?? (spd > 0 ? 1e10 / spd : null)) : null;
  const spool = qd && (qd.spool ?? qd.cdSpool);
  $('travelPanel').innerHTML = ovLines(
    ovLine('10 Gm 이동', t10 == null ? '—' : `약 ${fmt(Math.round(t10))}초`, 'qdT10'),
    ovLine('양자항행 속도', f.qdspeed ? `${(f.qdspeed / 299792458 * 100).toFixed(1)}% c` : '—', 'qdspeedPct'),
    ovLine('스풀', ovUnit(spool, '초'))) + (!qd ? ovNote('QD 미장착') : '');
  const speed = ship.ifcs;
  const a = ship.agility;
  $('mobilityPanel').innerHTML = ovLines(
    ovLine('SCM 속도', ovUnit(speed?.ScmSpeed, 'm/s')),
    ovLine('최고 / 부스트', speed?.MaxSpeed != null || speed?.BoostSpeedForward != null ? `${fmt(speed?.MaxSpeed)} / ${fmt(speed?.BoostSpeedForward)} m/s` : '—'),
    ovLine('회전 P / Y / R', a ? `${fmt(a.Pitch)} / ${fmt(a.Yaw)} / ${fmt(a.Roll)} °/s` : '—'),
    ovLine('가속 주 / 기동', ship.accel?.Main != null || ship.accel?.Maneuver != null ? `${fmt(ship.accel.Main)} / ${fmt(ship.accel.Maneuver)} m/s²` : '—'));
  $('flightDetails').innerHTML = `<section><h4>양자항행</h4>${ovLines(
    ovLine('연료 소비', ovUnit(qd?.fuelReq, 'SCU/Gm')),
    ovLine('PO→Arc · 스톡', ovUnit(ship.qt?.PortOlisarToArcCorpTime, '초')))}</section>`;
}

function renderMissiles(f) {
  const r = f.mslRep || {};
  const by = Object.entries(f.mslBy || {});
  $('flightDetails').insertAdjacentHTML('afterbegin', `<section><h4>미사일 피해 · 추정</h4>${!f.mslCount ? ovNote('미사일 랙 없음') : ovLines(
    ovLine('총 피해', fmt(f.mslDmg), 'mslDmg'), ovLine('장탄 수', ovUnit(f.mslCount, '발')),
    ovLine('대표 미사일', ovEsc(r.name || '—')),
    ovLine('락온', ovUnit(r.lockTime, '초')),
    ovLine('속도', ovUnit(r.speed, 'm/s')),
    ovLine('최대 사거리', ovUnit(r.rangeMax, 'm')),
    ...by.map(([k, v]) => ovLine(`${OVERVIEW_DAMAGE[k] || ovEsc(k)} 피해 합계`, fmt(v))))
    + ovNote('랙 용량 × 같은 크기의 대표 미사일 피해')}</section>`);
}

// ---- 변화량 표시 (2026-11-27 기획안 1) ----
// 기준: 피팅을 불러온 순간의 요약값. 불러온 피팅 없이 함선만 고르면 스톡값.
// 증가 ▲ 형광 녹색 / 감소 ▼ 빨강 (좋고 나쁨과 무관하게 숫자 방향 고정).
// 양(DPS·핍·HP)은 절대값 차이, %인 값(흡수율·양자 속도 %c)은 %p 차이만 표시.
let deltaBase = null; // {label, m:{key:{v,pct}}}
function metricSnapshot(f) {
  const m = {};
  const put = (k, v, pct) => { if (v != null && isFinite(v)) m[k] = { v, pct: !!pct }; };
  put('dps', f.dps); put('dpsBurst', f.dpsBurst || 0); put('alpha', f.alpha);
  put('power', f.power); put('avail', f.avail); put('cooling', f.cooling);
  put('hp', f.hp); put('regen', f.regen);
  put('qdspeedPct', f.qdspeed ? f.qdspeed / 299792458 * 100 : null, true);
  const qdc = f.qd || null;
  const qspd = qdc ? (qdc.driveSpeed || qdc.speed || 0) : 0;
  put('qdT10', qdc ? (qdc.t10gm != null ? qdc.t10gm : (qspd > 0 ? 1e10 / qspd : null)) : null);
  for (const t of ['Physical', 'Energy', 'Distortion']) {
    const a = f.shieldAbs && f.shieldAbs[t];
    if (a && a.n) {
      const avg = a.sum / a.n;
      put('shp_' + t, avg > 0 ? f.hp / avg : f.hp);
      put('shs_' + t, avg > 0 ? f.regen / avg : f.regen);
      put('sha_' + t, avg * 100, true);
    }
  }
  put('mslDmg', f.mslDmg || 0);
  for (const gid of Object.keys(f.perGroup || {})) put('grp_' + gid, f.perGroup[gid].units);
  for (const cc of (f.perCooler || [])) put('cool_' + cc.slotId, cc.units);
  return m;
}
function renderDeltas(f) {
  const cur = metricSnapshot(f);
  // 카드 글로우는 대표 수치(카드 첫 칩)의 방향만 따른다 — 한 카드에 오름/내림이 섞일 때 마지막 칩이 덮어쓰지 않게.
  document.querySelectorAll('.stat.d-up, .stat.d-down').forEach(c => c.classList.remove('d-up', 'd-down'));
  document.querySelectorAll('[data-delta]').forEach(el => {
    const c = cur[el.dataset.delta];
    const b = deltaBase && deltaBase.m[el.dataset.delta];
    let html = '', dir = '';
    if (c && b) {
      const diff = c.v - b.v;
      if (Math.abs(diff) >= 0.05) {
        const up = diff > 0; dir = up ? 'up' : 'down';
        const num = c.pct ? Math.abs(diff).toFixed(1) + '%p' : fmt(Math.abs(diff));
        html = ` ${el.dataset.deltaLabel ? el.dataset.deltaLabel + ' ' : ''}${up ? '▲' : '▼'} ${up ? '+' : '−'}${num}`;
      }
    }
    el.textContent = html;
    el.classList.remove('up', 'down');
    if (dir) el.classList.add(dir);
    if (html && el.dataset.delta === 'power') el.title = '전력 소모 변화';
    if (html && el.dataset.delta === 'avail') el.title = '가용 전력 변화';
    const card = el.closest('.stat');
    if (card && dir && !card.classList.contains('d-up') && !card.classList.contains('d-down')) card.classList.add(dir === 'up' ? 'd-up' : 'd-down');
  });
  const lbl = $('deltaBaseName');
  if (lbl) lbl.textContent = deltaBase ? deltaBase.label : '—';
}
function deltaSetBaseline(label) {
  if (!DB || !curShip) { deltaBase = null; return; }
  const f = fitStats();
  deltaBase = { label, m: metricSnapshot(f) };
  renderDeltas(f);
}
window.deltaSetBaseline = deltaSetBaseline;

function firepowerPowerNote(f) {
  if (f.dps !== 0 || (f.dpsBurst || 0) !== 0) return '';
  switch (f.weaponPowerIssue) {
    case 'off': return 'DPS 0: 무기 전원이 꺼져 있어요. PWR에서 무기 전원을 켜세요.';
    case 'no-generation': return 'DPS 0: 발전량이 0핍이에요. 파워플랜트 장착 상태를 확인하세요.';
    case 'unallocated': return 'DPS 0: 무기에 배분된 전력이 없어요. PWR에서 무기에 핍을 배분하세요.';
    default: return '';
  }
}

function renderFirepower(f) {
  const burst = f.dpsBurst || 0;
  const maxDps = Math.max(f.dps, burst);
  const dpsTitle = f.hasSustain ? '지속' : '총 DPS';
  const sustainUsesOld = f.guns.some(c=>c.alpha5Input?.crosscheck==='crosschecked_burst_only');
  const typeLine = Object.entries(f.typeDps).filter(([, n]) => n > 0)
    .map(([t, n]) => `${OVERVIEW_DAMAGE[t] || ovEsc(t)} ${fmt(n)}`).join(' · ');
  const chartRow = (label, value, cls = '', delta) => `<div class="ov-chart-row"><span>${label}</span><span class="ov-track" aria-hidden="true"><i class="${cls}" style="width:${ovPct(value, maxDps)}%"></i></span><b>${fmt(value)}${ovDelta(delta)}</b></div>`;
  $('stats').innerHTML = `
    <div class="ov-big"><strong>${fmt(f.dps)}</strong><small>${f.hasSustain ? '지속 DPS' : '총 DPS'}</small>${ovDelta('dps')}</div>
    <div class="ov-chart" role="group" aria-label="DPS 비교, 두 막대는 같은 눈금">
      ${chartRow(dpsTitle, f.dps)}${chartRow('버스트', burst, 'ov-burst', 'dpsBurst')}
    </div>
    ${ovLines(ovLine('일제 사격 피해 (α)', `${fmt(f.alpha)} · ${f.guns.length}문`, 'alpha'))}
    ${typeLine ? ovNote(`${f.hasSustain ? '지속 DPS' : 'DPS'} 유형별: ${typeLine}`) : ''}
    ${sustainUsesOld ? ovNote('장착 탄도 무기 일부는 버스트만 5.0입니다. 지속 DPS에는 기존 4.10.3 입력이 포함됩니다.') : ''}
    ${FY.some(h => h.category === 'special_weapon') ? '<p class="ov-note ov-warning">특수 빔 제외 · 무장 슬롯 안내 참고</p>' : ''}`;
  const note = $('firepowerPowerNote');
  const explanation = firepowerPowerNote(f);
  if (note && note.textContent !== explanation) note.textContent = explanation;
  $('mstats').innerHTML = `
    <div class="ms"><div class="k">${f.hasSustain ? sustainUsesOld ? '지속 DPS · 혼합' : '지속 DPS' : '총 DPS'}</div><div class="v">${fmt(f.dps)}${ovDelta('dps')}</div></div>
    <div class="ms"><div class="k">실드 HP</div><div class="v">${fmt(f.hp)}${ovDelta('hp')}</div></div>
    <div class="ms"><div class="k">전력 핍</div><div class="v${f.short > 0 ? ' bad' : ''}">${fmt(f.power)} / ${fmt(f.avail)}${ovDelta('power')}</div></div>`;
}

$('pwrReset')?.addEventListener('click', () => {
  pwr = defaultPwr();
  updateStats();
});
// Erkul식 Auto 토글: 켜면 문서 순서대로 배분하고, 끄면 기존 우선순위 자동 배분으로 돌아간다.
$('pwrErkul')?.addEventListener('click', () => {
  const next = restorePwr(pwr);
  next.erkul = !next.erkul;
  if (next.erkul) {
    // 모드를 켜는 순간 수동 배분 상태는 버린다 — 두 배분을 같은 조건에서 비교하기 위해서다.
    next.groupUnits = null; next.poolSel = null; next.segOff = {};
    next.coolerSegs = {}; next.coolerOff = {};
  }
  pwr = next;
  updateStats();
});

// ---------- 플래그쉽 데미지 바 ----------
// 장갑 편향 임계값: 탄 한 발의 피해가 임계값보다 작으면 장갑·선체·컴포넌트 모두 0.
// 기준 함선은 사이즈 등급별 대표 1척, 임계값은 5.0 실탄(Physical)/에너지(Energy).
// 왜곡(Distortion)은 편향 임계값이 없어 항상 통과로 본다 (선체 피해와는 별개).
// S1·S2는 어떤 함선 무기로도 사실상 다 뚫려서 S3부터 표시한다.
const FLAGSHIP_TIERS = [
  { size: 'S3', cls: '중형', ship: '프리랜서', img: 'flagship/freelancer-top.webp', bal: 67, en: 65 },
  { size: 'S4', cls: '대형', ship: '컨스텔레이션', img: 'flagship/constellation-andromeda-top.webp', bal: 190, en: 189 },
  { size: 'S5', cls: '초대형', ship: '헐 C', img: 'flagship/hull-c-top.webp', bal: 517, en: 540 },
  { size: 'S6', cls: '캐피털', ship: '폴라리스', img: 'flagship/polaris-top.webp', bal: 864, en: 830 },
];
// 무기 1문의 대표 타입·발당 피해. alphaRaw 의 최대 항목을 쓴다
// (왜곡 산탄총의 Energy 0.002 같은 부수 항목으로 판정하지 않기 위함).
function flagshipGun(c) {
  const raw = c && c.alphaRaw;
  if (!raw) return null;
  let best = null;
  for (const [type, v] of Object.entries(raw)) {
    if (Number.isFinite(v) && v > 0 && (!best || v > best.alpha)) best = { type, alpha: v };
  }
  return best;
}
function flagshipPass(gun, tier) {
  if (gun.type === 'Physical') return gun.alpha >= tier.bal;
  if (gun.type === 'Energy') return gun.alpha >= tier.en;
  return true; // Distortion 등 편향 임계값이 없는 타입
}
// guns: 장착 무기 컴포넌트 배열 -> 등급별 'ok'|'part'|'no' (무기 없으면 null)
function flagshipStates(guns) {
  const list = (guns || []).map(flagshipGun).filter(Boolean);
  if (!list.length) return null;
  return FLAGSHIP_TIERS.map(t => {
    const pass = list.filter(g => flagshipPass(g, t)).length;
    return pass === list.length ? 'ok' : pass > 0 ? 'part' : 'no';
  });
}
function renderFlagship(f) {
  const el = $('flagshipBar');
  if (!el) return;
  const list = (f.guns || []).map(flagshipGun).filter(Boolean);
  const states = flagshipStates(f.guns);
  if (!states) { el.innerHTML = ''; return; }
  const range = type => {
    const a = list.filter(g => g.type === type).map(g => g.alpha);
    if (!a.length) return '';
    const lo = Math.min(...a), hi = Math.max(...a);
    const label = { Energy: '에너지', Physical: '실탄', Distortion: '왜곡' }[type] || type;
    return `${label} 한 발 <b>${fmt(lo)}${hi !== lo ? '–' + fmt(hi) : ''}</b>`;
  };
  const myAlpha = ['Energy', 'Physical', 'Distortion'].map(range).filter(Boolean).join(' · ');
  const lastOk = states.lastIndexOf('ok');
  const lastPart = states.lastIndexOf('part');
  let verdict;
  if (lastOk === FLAGSHIP_TIERS.length - 1) verdict = '<b>캐피털까지 전부 통과</b>';
  else if (lastPart > lastOk) {
    verdict = (lastOk >= 0 ? `<b>${FLAGSHIP_TIERS[lastOk].ship}</b>까지 전부 통과 · ` : '')
      + `${FLAGSHIP_TIERS[lastPart].ship}은 일부 무기만`
      + (lastPart < FLAGSHIP_TIERS.length - 1 ? ` · <span class="fs-no">${FLAGSHIP_TIERS[lastPart + 1].ship} 이상은 데미지 없음</span>` : '');
  } else if (lastOk >= 0) {
    verdict = `<b>${FLAGSHIP_TIERS[lastOk].ship}</b>까지 통과 · <span class="fs-no">${FLAGSHIP_TIERS[lastOk + 1].ship} 이상은 데미지 없음</span>`;
  } else verdict = '<span class="fs-no">S3 중형 이상은 데미지 없음</span>';
  const stateKo = { ok: '통과', part: '일부 통과', no: '데미지 없음' };
  el.innerHTML = `<div class="fs-bar">
    <div class="fs-head"><span class="fs-title">상대 가능 함선</span>
      <span><span class="fs-verdict">${verdict}</span>
      <div class="fs-myalpha">내 무기 ${myAlpha}</div></span></div>
    <div class="fs-tiers">${FLAGSHIP_TIERS.map((t, i) => `<div class="fs-tier ${states[i]}">
      <img src="${t.img}" alt="${t.ship}" loading="lazy">
      <div class="fs-ship"><span class="fs-badge">${t.size}</span>${t.ship}</div><div class="fs-cls">${t.size} ${t.cls}급</div>
      <div class="fs-state">${stateKo[states[i]]}</div>
      <div class="fs-thresh">실탄 ${t.bal} · 에너지 ${t.en}</div></div>`).join('')}
    </div>
    <p class="fs-note">수치는 편향 임계값 · 온전한 장갑 기준 · 장갑이 닳으면 임계값이 내려가 작은 무기도 통합니다 · 터렛/추진기 등 부위는 본체보다 임계값이 낮습니다 · 미사일 제외 · 산탄총 발당 피해는 펠릿 합계라 실제 통과는 펠릿 단위로 갈릴 수 있습니다</p>
  </div>`;
}

function updateStats() {
  const f = fitStats();
  window.__fitCache = f;
  const ship = (DB.ships || []).find(x => x.slug === curShip || x.class === curShip);
  $('overviewData').hidden = !ship;
  $('overviewEmpty').hidden = !!ship;
  $('deltaBar').hidden = !ship;
  if (!ship) { const fb = $('flagshipBar'); if (fb) fb.innerHTML = ''; return; }
  renderPwrBlocks(f, ship);
  renderFirepower(f);
  renderFlagship(f);
  renderTravel(f, ship);
  renderShieldTank(f);
  renderMissiles(f);
  renderSig(ship);
  renderDetect();
  renderStockCheck(f);
  renderDeltas(f);
}

// ---------- 감지 거리 추정 ----------
// 공개 가이드(Doctrine Radar Guide 2024-03-13) 단순식 + 게임 덤프 실측값:
//   거리(m) = max(0, 배출값 - 배경잡음) × 레이더 상수 × 감도 × 전력 Qn
// 배출값은 EM/IR/CS 중 가장 큰 값 하나만 쓴다. CS는 축(X/Y/Z)별로 결과가 다르므로
// 세 축을 각각 계산한다. 레이더 상수는 크기로 결정 (S0 .7 / S1 .8 / S2 .9 / S3+ .95).
// S3 상수는 가이드에서 추정값이라 감도 최댓값(0.95)으로 보수적으로 둔다.
// 전력 Qn 은 SPViewer 규칙을 그대로 쓴다 (PowerRanges 구간 Modifier).
let DETECT = { targetSlug: '', targetRadar: '', targetPips: null, noise: 0 };
function radarConst(size) {
  const s = Number(size || 0);
  return s <= 0 ? 0.7 : s === 1 ? 0.8 : s === 2 ? 0.9 : 0.95;
}
function opponentRadarSlots(slug) {
  const all = (window.SHIP_SLOTS && window.SHIP_SLOTS.slots) || [];
  return all.filter(s => s.slug === slug && s.port && s.port.category === 'radar' && s.port.source === 'game_files');
}
function opponentRadarOptions(tgt) {
  // 상대 함선 레이더 슬롯(크기)마다 탑재 가능한 플레이 레이더 전체를 나열한다.
  // 순정 장착품(scKey)은 기본 선택으로 표시한다. DB에 없는 순정품은 옵션에 넣되 수치는 —.
  const out = [];
  const seen = new Set();
  for (const s of opponentRadarSlots(tgt.slug)) {
    const sz = s.port.maxSize;
    const stockKey = (s.port.component || {}).scKey || '';
    const stockCls = stockKey ? ((DB.radars || []).find(c => (c.class || '').toLowerCase() === String(stockKey).toLowerCase()) || null) : null;
    for (const c of (optionsFor('radar', sz) || [])) {
      if (!c || seen.has(c.class)) continue;
      // placeholder/스톡 전용 변형은 선택 목록에서 제외한다 (fit.js okName 규칙과 동일)
      if (/PLACEHOLDER/i.test(c.name || '') || c.radarStockOnly) continue;
      seen.add(c.class);
      out.push({ c, stock: !!(stockCls && c.class === stockCls.class), slotSize: sz });
    }
    if (stockCls && !seen.has(stockCls.class)) {
      seen.add(stockCls.class);
      out.push({ c: stockCls, stock: true, slotSize: sz });
    }
  }
  out.sort((a, b) => (a.c.size - b.c.size) || ((a.c.name || '').localeCompare(b.c.name || '')));
  return out;
}
function opponentRadarQn(c, pips) {
  // 상대 전력 배분: 선택한 핍 수(기본 최대 pw)에서 Qn을 구한다.
  const maxU = c && c.pw != null ? Math.max(1, Math.ceil(c.pw)) : 1;
  const units = pips == null ? maxU : Math.max(0, Math.min(maxU, Math.round(pips)));
  return { qn: qnSpv(units, c ? c.pranges : null), units, maxUnits: maxU };
}
function aimAssistText(c) {
  const aa = c && c.detection && c.detection.AimAssist;
  if (!aa || aa.DistanceMaxAssignment == null) return '조준보조 —';
  return `조준보조 ${fmt(aa.DistanceMaxAssignment)}m`;
}
function renderDetect(keepControls = false) {
  const el = $('detectPanel');
  const ship = (DB.ships || []).find(x => x.slug === curShip || x.class === curShip);
  if (!ship) return;
  const f = window.__fitCache;
  const tgt = (DB.ships || []).find(x => x.slug === DETECT.targetSlug) || ship;
  DETECT.targetSlug = tgt.slug;
  const sources = s => [['EM', s.emTotal], ['IR', s.irTotal], ['CS', s.cs ? Math.max(s.cs.X || 0, s.cs.Y || 0, s.cs.Z || 0) : null]];
  const strongest = values => values.filter(([, value]) => value != null).sort((a, b) => b[1] - a[1])[0];
  // Keep the existing strongest-emission model. The graph-free readout distinguishes OFF and missing data from zero range.
  const range = (c, qn, source) => {
    if (!source || source[1] == null) return null;
    const sens = c.detection?.Sensitivity || {};
    return Math.max(0, (source[1] - DETECT.noise) * radarConst(c.size) * (sens[source[0]] || 1) * qn);
  };
  const oppRanks = opponentRadarOptions(tgt);
  const oppSel = oppRanks.find(o => o.c.class === DETECT.targetRadar) || oppRanks.find(o => o.stock) || oppRanks[0];
  DETECT.targetRadar = oppSel?.c.class || '';
  const oppMax = oppSel ? Math.max(1, Math.ceil(oppSel.c.pw ?? 1)) : 0;
  DETECT.targetPips = Math.max(0, Math.min(oppMax, Math.round(DETECT.targetPips ?? oppMax)));
  const mySources = sources(ship), theirSources = sources(tgt);
  const myBest = strongest(mySources), theirBest = strongest(theirSources);
  const radarName = c => `${ovEsc(c.name || '레이더')} S${c.size}`;
  const fmtRange = value => ovUnit(value, 'm');
  let longest = null;
  const rows = (f?.radars || []).map(r => {
    const qn = qnSpv(r.off ? 0 : r.units, r.c.pranges);
    const ownRange = (r.off || !r.units) ? null : range(r.c, qn, theirBest);
    const fmtOwn = value => r.off || !r.units ? 'OFF' : fmtRange(value);
    if (ownRange != null && (longest == null || ownRange > longest)) longest = ownRange;
    const each = theirSources.map(source => `${source[0]} ${fmtOwn(range(r.c, qn, source))}`).join(' · ');
    return `<section><h4>${radarName(r.c)}</h4>${ovLines(ovLine('탐지 거리', fmtOwn(ownRange)))}
      ${ovNote(each + (theirBest ? ` · ${theirBest[0]} 기준` : ''))}
      ${ovNote(`${r.units}/${r.maxUnits}핍 · Qn ${qn} · EM ${fmt(r.c.em)} · ${aimAssistText(r.c)}`)}</section>`;
  });
  let detection = '—';
  if (longest != null) detection = fmtRange(longest);
  else if (pwr.grpOff.radar || (rows.length && f.radars.every(r => r.off || !r.units))) detection = 'OFF';
  let exposed = '—', leakNote = '상대 레이더 정보 없음';
  if (oppSel) {
    const oq = opponentRadarQn(oppSel.c, DETECT.targetPips);
    exposed = oq.units ? fmtRange(range(oppSel.c, oq.qn, myBest)) : 'OFF';
    leakNote = `${myBest ? `${myBest[0]} 기준 · ` : ''}${radarName(oppSel.c)} · ${oq.units}핍 · Qn ${oq.qn} · EM ${fmt(oppSel.c.em)} · ${aimAssistText(oppSel.c)}`;
  }
  $('detectSummary').innerHTML = ovLines(ovLine('상대 탐지', detection), ovLine('내가 잡히는 거리', exposed)) + ovNote(`상대: ${ovEsc(tgt.name)}`);

  if (!keepControls) {
    const opts = (DB.ships || []).slice().sort((a, b) => (a.name || '').localeCompare(b.name || ''))
      .map(s => `<option value="${ovEsc(s.slug)}"${s.slug === DETECT.targetSlug ? ' selected' : ''}>${ovEsc(s.name)}</option>`).join('');
    const oppOpts = oppRanks.length ? oppRanks.map(o => `<option value="${ovEsc(o.c.class)}"${o.c.class === DETECT.targetRadar ? ' selected' : ''}>${radarName(o.c)}${o.stock ? ' · 순정' : ''}</option>`).join('') : '<option value="">탑재 가능한 레이더 없음</option>';
    el.innerHTML = `<fieldset><legend>탐지 조건</legend><div class="detect-ctl">
      <label>상대 함선<select id="detectTarget">${opts}</select></label>
      <label>상대 레이더<select id="detectRadar"${oppRanks.length ? '' : ' disabled'}>${oppOpts}</select></label>
      <label>상대 레이더 핍 <span id="detectPipsVal">${DETECT.targetPips}</span>/${oppMax}<input id="detectPips" type="range" min="0" max="${oppMax}" step="1" value="${DETECT.targetPips}"${oppMax ? '' : ' disabled'} aria-label="상대 레이더 전력 핍"></label>
      <label>배경 잡음<input id="detectNoise" type="number" min="0" step="100" value="${DETECT.noise}"></label>
    </div></fieldset><div id="detectReadout"></div>`;
    // Preserve keyboard focus when changing a select. Keep the range input in the DOM while dragging.
    $('detectTarget').onchange = e => { DETECT.targetSlug = e.target.value; DETECT.targetRadar = ''; DETECT.targetPips = null; renderDetect(); $('detectTarget').focus({preventScroll:true}); };
    $('detectRadar').onchange = e => { DETECT.targetRadar = e.target.value; DETECT.targetPips = null; renderDetect(); $('detectRadar').focus({preventScroll:true}); };
    $('detectPips').oninput = e => { DETECT.targetPips = Number(e.target.value); renderDetect(true); };
    $('detectNoise').onchange = e => { DETECT.noise = Math.max(0, Number(e.target.value) || 0); e.target.value = DETECT.noise; renderDetect(true); };
  }
  $('detectPipsVal').textContent = DETECT.targetPips;
  const top = Object.entries(ship.emGroups || {}).sort((a, b) => b[1] - a[1]).slice(0, 3)
    .map(([k, v]) => `${ovEsc(k)} ${fmt(v)}`).join(' · ');
  const emissions = s => `EM ${fmt(s.emTotal)} · IR ${fmt(s.irTotal)} · ${s.cs ? `CS X ${fmt(s.cs.X)} / Y ${fmt(s.cs.Y)} / Z ${fmt(s.cs.Z)}` : 'CS 원본값 없음'}`;
  $('detectReadout').innerHTML = `<div class="ov-detail-lines">${rows.join('') || ovNote('작동 중인 레이더 없음')}
    <section><h4>내가 잡히는 거리</h4>${ovLines(ovLine('상대 레이더 기준', exposed))}${ovNote(leakNote)}</section></div>`
    + ovNote(`내 배출: ${emissions(ship)}<br>상대 배출: ${emissions(tgt)}`)
    + (ship.emQuantum != null ? ovNote(`내 양자항행 중 EM ${fmt(ship.emQuantum)} · 스톡`) : '')
    + (top ? ovNote(`내 EM 기여 상위: ${top} · 스톡`) : '')
    + ovNote('공개 가이드의 추정식: max(0, 배출값 − 배경 잡음) × 레이더 크기 상수 × 감도 × 전력 Qn. 배출값은 스톡 EM·IR·CS 중 가장 큰 값입니다. 같은 크기의 레이더는 최대 핍 탐지 거리가 같으며, 조준보조 거리와 자체 EM은 다를 수 있습니다. 실제 탐지 거리는 환경과 각도에 따라 달라집니다.');
}

function renderSig(ship) {
  $('sigPanel').innerHTML = ovLines(ovLine('EM / IR', `${fmt(ship.emTotal)} / ${fmt(ship.irTotal)}`));
}

function renderStockCheck(f) {
  const el = $('stockCheck');
  const ship = (DB.ships || []).find(x => x.slug === curShip || x.class === curShip) || {};
  const changed = Object.keys(build).length > 0 || pwrIsManual() || f.maxDemand > f.power + PWR_EPSILON;
  const inputOverlay = DB.meta?.fittingInputsAlpha5;
  const compare = (label, value, ref, cls = '') => {
    if (ref == null) return '';
    const gap = !inputOverlay && ref > 0 ? Math.abs(value - ref) / ref * 100 : null;
    return ovLine(label, `${fmt(value)} / ${fmt(ref)}${gap == null ? '' : ` <span class="${cls || (gap < 5 ? 'ok' : 'warn')}">(${gap.toFixed(1)}%)</span>`}`);
  };
  const values = ship.stockDps == null ? ovNote('스톡 DPS 데이터 없음') : changed ? ovNote('부품 또는 전력 배분이 바뀌었습니다. 순정 피팅에서 대조할 수 있어요.') : ovLines(
    compare('파일럿 버스트 DPS', f.pilotBurst || 0, ship.stockDps),
    compare('터렛 버스트 DPS', f.turretBurst || 0, ship.turretDps),
    compare('파일럿 지속 DPS', f.pilotDps || 0, ship.stockSus, 'warn'),
    compare('터렛 지속 DPS', f.turretDps || 0, ship.turretSus, 'warn'),
    ovLine('파일럿 일제 사격 피해', `${fmt(f.pilotAlpha || 0)} / ${fmt(ship.stockAlpha)}`),
    ovLine('터렛 일제 사격 피해', `${fmt(f.turretAlpha || 0)} / ${fmt(ship.turretAlpha)}`));
  el.innerHTML = (inputOverlay
    ? ovNote(`현재 피팅(5.0 일부 반영) / 이전 순정 기준(${ovEsc(DB.meta.gameVersion)}). 버전이 달라 오차율을 표시하지 않습니다.`)
    : ovNote('피팅 계산값 / 게임 덤프 순정값 · 인게임 실측 아님')) + values
    + ovNote('지속 DPS의 덤프 합계에는 공유 전력 풀 제한이 없어 동일 조건이 아닙니다. 일부 함선의 예비 실드와 파일럿·터렛 분류도 다릅니다. <a href="validation.html" target="_blank" rel="noopener">함선별 검증 보고서 ↗</a>');
}

function saveBuild() {
  const ship = curShip;
  const data = { ship, build, pwr: savedPwr(), savedAt: new Date().toISOString() };
  localStorage.setItem('scfit:' + ship, JSON.stringify(data));
  $('saveStatus').textContent = `저장됨 — ${ship} (${Object.keys(build).filter(k => build[k]).length}개 슬롯)`;
}
function loadBuild() {
  const ship = curShip;
  const raw = localStorage.getItem('scfit:' + ship);
  if (!raw) { $('saveStatus').textContent = '저장된 빌드 없음'; return; }
  const saved = JSON.parse(raw);
  build = saved.build || {};
  renderSlots(); // 카드 확정 후 하위 무기 슬롯 재생성 (reapply에서 값 일괄 반영)
  pwr = restorePwr(saved.pwr);
  renderSlots();
  updateStats();
  deltaSetBaseline('불러온 피팅');
  $('saveStatus').textContent = '불러옴 — ' + ship;
}
function resetBuild() {
  build = {};
  pwr = defaultPwr();
  renderSlots(); updateStats();
}

init();
