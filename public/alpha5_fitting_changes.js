// Read-only patch comparison. Uses the fitter's initialized DB only to label current application status.
(function () {
  'use strict';
  const OLD = '4.10.3-LIVE.13165946';
  const BASE = '997c6a2e221c432ab8dfd43cbbca640b4e2e8494';
  const LIVE = '5.0.0-LIVE.13468618';
  const SOURCE = 'https://github.com/voidput/sc-gamedata-dumps/releases/tag/5.0.205.33738';
  const COMMIT = '05acfaa2defcbd29b984939bed91d561bf0e68f5';
  const GROUP = {all:'전체',weapon:'함선 무기',shield:'실드',missile:'미사일',rack:'미사일 랙'};
  const DB_GROUP = {weapon:'weapons',shield:'shields',missile:'missiles',rack:'racks'};
  const METRICS = {
    dps:['버스트 DPS','','dps'],alpha:['발당 피해','','alpha'],rpm:['발사 속도',' RPM','rpm'],
    speed:['탄속',' m/s','speed'],range:['사거리',' m','range'],sustain:['지속 DPS 원본값','','sustain'],
    hp:['실드 HP','','hp'],regen:['재생률',' HP/s','regen'],damagedDelay:['피격 후 지연','초','damagedDelay'],
    downedDelay:['다운 후 지연','초','downedDelay'],absorption:['물리 흡수 상한','%','absorption.Physical.Maximum'],
    damage:['폭발 피해','','damage'],capacity:['랙 장탄 수','발','missiles'],missileSize:['미사일 크기','','msize'],
  };
  const STATUS = {applied:'반영',partial:'일부 반영',held:'미반영·보류',unknown:'적용 미확인'};
  const GATE = {mode:'발사 모드가 달라 값의 직접 비교를 보류했습니다.',reference:'원본 참고값이며 현재 피팅에 적용하지 않았습니다.',ports:'기존 DB 수량과 원본에 있는 명시적 포트 수입니다. 실게임 장탄 수는 미확인입니다.'};
  const REASONS = {
    identity_or_size:'같은 클래스·사이즈를 5.0 원본에서 확정하지 못했습니다.',
    rack_ports_unknown:'비교할 수 있는 미사일 하위 포트가 없어 수량 변경은 미확인입니다.',
    special_or_utility:'특수·유틸리티 무장입니다. 기존 피팅 입력을 유지합니다.',
    mode_count:'발사 모드 구성이 달라 기존 입력을 유지합니다.',
    mode_identity:'발사 모드 대응을 확정하지 못해 기존 입력을 유지합니다.',
    multi_projectile_or_special_mode:'다중 투사체 또는 발사 방식이 달라 기존 입력을 유지합니다.',
    damage_type_or_ammo:'탄약과 피해 유형 대응을 확정하지 못했습니다.',
    missing_primary_stats:'검증에 필요한 원본 수치가 없습니다.',
    mode_projectile_mismatch:'탄약과 발사 모드의 수치가 서로 맞지 않습니다.',
    baseline_weapon_cycle:'이전 발사 주기 데이터를 같은 기준으로 검증하지 못했습니다.',
    sustain_unverified:'지속 DPS가 확인되지 않아 피팅에는 기존 값이 남아 있습니다.',
    capacitor_units_or_change_held:'캐패시터 입력의 단위 또는 변화를 확인하지 못했습니다.',
    sustain_cycle_mismatch:'기존 캐패시터 식으로 지속 수치를 교차 확인하지 못했습니다.',
    sustain_heat_or_reload_held:'과열·재장전 제한을 포함한 지속 DPS를 검증하지 못해 기존 피팅 값을 유지합니다.',
    sustain_source_conflict:'버스트 수치는 두 원본이 일치합니다. 지속 DPS는 출처가 서로 달라 기존 4.10.3 값을 유지합니다.',
    primary_source_conflict:'같은 버전으로 표시된 두 자료의 무기 수치가 달라 기존 피팅 값을 유지합니다.',
    variant_missing_or_mismatched:'기존 별칭 무장과 동일한 수치인지 확인하지 못했습니다.',
    template_or_internal:'템플릿 또는 내부 항목으로 피팅 입력에 반영하지 않았습니다.',
    incomplete_shield_numbers:'실드 핵심 값 일부를 확인하지 못했습니다.',
    incomplete_absorption:'실드 흡수 범위 값이 완전하지 않습니다.',
    absorption_bounds:'실드 흡수 상하한이 대조 조건에 맞지 않습니다.',
    missile_type_or_old_metadata:'미사일 유형과 기존 보조 입력을 동일한 기준으로 확인하지 못했습니다.',
    noncomparable_missile_damage:'이전 폭발 피해와 5.0 원본 피해를 같은 기준으로 확인하지 못했습니다.',
    missile_projectile_identity:'탄속·잠금·무장 시간 대조를 통과하지 못했습니다.',
  };
  const FOCUS = [
    ['weapon','KLWE_LaserRepeater_S3','Panther','버스트 DPS 545.6 → 1,470.5'],
    ['shield','SHLD_BASL_S01_Bulwark_SCItem','Bulwark','실드 HP 2,160 → 2,527'],
    ['missile','MISL_S01_IR_BEHR_Marksman','Marksman I','폭발 피해 650 → 1,592.5'],
  ];
  const PAGELEN=14;
  const state={group:'all',status:'all',size:'',query:'',page:1};
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
  const get = (o,k) => own(o,k) ? o[k] : null;
  const norm = x => String(x ?? '').normalize('NFKC').toLowerCase().trim();
  const fmt = new Intl.NumberFormat('ko-KR',{maximumFractionDigits:3});
  const plain=n=>fmt.format(Object.is(n,-0)?0:n);
  let pending, dataset, dialog, opener;

  function valid(payload) {
    const m=payload?.meta;
    if (m?.schema!==1 || m.build!==LIVE || m.commit!==COMMIT || m.url!==SOURCE || m.baseBuild!==OLD || m.baseCommit!==BASE
        || !Array.isArray(payload.items) || !payload.items.length) return false;
    const ids=new Set(), totals={};
    for (const row of payload.items) {
      if (!row || !own(DB_GROUP,row.category) || typeof row.class!=='string' || !row.class || typeof row.name!=='string'
          || !row.name || (row.size!=null && (!Number.isInteger(row.size) || row.size<0 || row.size>12))
          || !Array.isArray(row.changes) || (!row.changes.length && !get(REASONS,row.reason))) return false;
      const key=`${row.category}:${row.class.toLowerCase()}`;
      if (ids.has(key)) return false;
      ids.add(key); totals[row.category]=(totals[row.category] || 0)+1;
      if (row.mode!=null && (!Array.isArray(row.mode)||row.mode.length!==2||!row.mode.every(a=>Array.isArray(a)&&a.every(x=>typeof x==='string')))) return false;
      const metrics=new Set();
      for (const stat of row.changes) {
        if (!Array.isArray(stat) || stat.length!==4 || !own(METRICS,stat[0]) || metrics.has(stat[0])
            || !Number.isFinite(stat[1]) || !Number.isFinite(stat[2]) || (stat[3]!=='difference' && !own(GATE,stat[3]))) return false;
        metrics.add(stat[0]);
      }
    }
    return Object.keys(DB_GROUP).every(k=>totals[k] && totals[k]===m.counts?.[k]);
  }
  function field(row,key) {
    return METRICS[key][2].split('.').reduce((value,part)=>value && Object.hasOwn(value,part) ? value[part] : undefined,row);
  }
  function currentRows(data, db) {
    // 기본 DB 가 4.10.3 이든 5.0 이든, 지금 값이 5.0 원본값과 같은지만 본다.
    // 그 밖의 버전이면 숫자를 비교하지 않고 '적용 미확인'으로 남긴다.
    const build=db?.meta?.gameVersion;
    const ver=s=>/^(\d+)\.(\d+)\.(\d+)-LIVE\.(\d+)$/.exec(s||'')?.slice(1).map(Number)||null;
    // 같은 5.0.0-LIVE 계열(빌드 번호만 다름)이면 지금 값과 5.0 원본값을 비교할 수 있다.
    const sameLine=(s,ref)=>{const a=ver(s),b=ver(ref);return !!a&&!!b&&a[0]===b[0]&&a[1]===b[1]&&a[2]===b[2];};
    const comparable=build===OLD || sameLine(build,LIVE);
    const close=(active,source)=>Number.isFinite(active) && Math.abs(active-source)<=Math.max(.051,Math.abs(source)*1e-4);
    const appliedByGroup={};
    for (const [k,name] of Object.entries(DB_GROUP)) appliedByGroup[k]=new Map((db?.[name] || []).map(r=>[r.class,r]));
    return data.items.map(row=>{
      const runtime=appliedByGroup[row.category].get(row.class);
      const checks=row.changes.map(stat=>{
        if (!comparable || !runtime || runtime.size!==row.size) return 'unknown';
        return close(field(runtime,stat[0]),stat[2]) ? 'applied' : 'held';
      });
      const count=checks.filter(x=>x==='applied').length;
      const status=!comparable || (!runtime && row.changes.length) ? 'unknown' : count ? count===checks.length ? 'applied' : 'partial' : 'held';
      return {...row,checks,status,search:norm([row.name,row.class,get(GROUP,row.category),row.size!=null?`S${row.size}`:'',...row.changes.map(x=>METRICS[x[0]][0])].join(' '))};
    });
  }
  function hits(rows, spec) {
    const w=norm(spec.query).split(/\s+/).filter(Boolean);
    return rows.filter(r=>(spec.group==='all' || spec.group===r.category) && (spec.status==='all' || spec.status===r.status)
      && (spec.size==='' || (r.size!=null && String(r.size)===spec.size)) && w.every(s=>r.search.includes(s)));
  }
  function value(key,n) {
    if (key==='missileSize') return `S${plain(n)}`;
    return plain(key==='absorption'? n*100 : n);
  }
  function delta(key,a,b) {
    const d=(b-a)*(key==='absorption'?100:1);
    return `${d>0?'+':'−'}${plain(Math.abs(d))}${key==='absorption'?'%p':''}`;
  }
  function card(row) {
    const head=`<header class="pchg-item-top"><div><b>${esc(row.name)}</b><span class="pchg-item-code">${esc(GROUP[row.category])}${row.size!=null?` · S${row.size}`:''} · ${esc(row.class)}</span></div><span class="pchg-badge pchg-${row.status}">${esc(STATUS[row.status])}</span></header>`;
    const reason=get(REASONS,row.reason);
    const gate=[...new Set(row.changes.map(x=>x[3]).filter(x=>x!=='difference'))].map(x=>GATE[x]);
    const modes=row.mode ? `<p class="pchg-note">발사 모드: ${esc(row.mode[0].join(', ') || '미확인')} → ${esc(row.mode[1].join(', ') || '미확인')}</p>` : '';
    const foot=gate.map(t=>`<p class="pchg-note">${esc(t)}</p>`).join('');
    const stats=row.changes.length? `<table class="pchg-table" aria-label="${esc(row.name)} 수치 비교"><thead><tr><th scope="col">수치</th><th scope="col">이전</th><th scope="col">5.0 원본</th><th scope="col">차이</th></tr></thead><tbody>${row.changes.map(([key,a,b,qual],i)=>{
      const [label,unit]=METRICS[key];
      const status=row.checks[i];
      const tag=status==='applied'?'반영':status==='unknown'?'미확인':qual==='reference'?'참고':qual==='mode'?'모드 보류':qual==='ports'?'포트 기준':'미반영';
      const direction=b>a?'up':'down';
      return `<tr><th scope="row">${esc(label)}${unit?` <span>(${esc(unit.trim())})</span>`:''}<small class="pchg-row-${status}">${esc(tag)}</small></th><td>${value(key,a)}</td><td>${value(key,b)}</td><td class="pchg-delta-${direction}">${delta(key,a,b)}</td></tr>`;
    }).join('')}</tbody></table>` : '<p class="pchg-note">이전과 비교할 5.0 수치가 없습니다.</p>';
    return `<article class="pchg-item">${head}${stats}${modes}${reason?`<p class="pchg-note">${esc(reason)}</p>`:''}${foot}</article>`;
  }
  function render(host, rows, focusResults=false) {
    const filtered=hits(rows,state);
    const pages=Math.max(1,Math.ceil(filtered.length/PAGELEN));
    state.page=Math.min(Math.max(state.page,1),pages);
    const offset=(state.page-1)*PAGELEN;
    const status=host.querySelector('#pchg-result');
    status.textContent=filtered.length ? `${plain(filtered.length)}종${filtered.length>1?` · ${offset+1}~${Math.min(offset+PAGELEN,filtered.length)} 표시`:''}` : '조건에 맞는 변경 항목이 없습니다.';
    host.querySelector('#pchg-list').innerHTML=filtered.slice(offset,offset+PAGELEN).map(card).join('');
    host.querySelector('#pchg-pages').hidden=pages<2;
    host.querySelector('#pchg-prev').disabled=state.page<=1;
    host.querySelector('#pchg-next').disabled=state.page>=pages;
    host.querySelector('#pchg-page').textContent=`${state.page} / ${pages} 페이지`;
    if (focusResults) status.focus();
  }
  function ready(host, data) {
    if (!dialog.open || !host.isConnected) return;
    const db=typeof DB!=='undefined'?DB:null;
    const rows=currentRows(data,db);
    const runtime=db?.meta?.fittingInputsAlpha5;
    const active=runtime?.build===LIVE ? runtime.counts : null;
    const statusOptions=[['all','반영 상태 전체'],...Object.entries(STATUS)];
    host.innerHTML=`<section class="pchg-top">
      <div class="pchg-versions"><b>이전 피팅 ${OLD}</b><span aria-hidden="true">→</span><b>5.0 원본 ${LIVE}</b></div>
      ${active?`<p>현재 피팅에는 무기 <b>${plain(active.weapons)}</b>종(버스트만 ${plain(runtime.burstOnly)}종), 실드 <b>${plain(active.shields)}</b>종, 미사일 <b>${plain(active.missiles)}</b>종의 5.0 수치가 반영돼 있어요.</p>`:'<p>현재 피팅에서 이 스냅샷의 반영 여부를 확인할 수 없다면 각 항목에 표시합니다.</p>'}
      <p>전체 패치 노트나 인게임 실측이 아닙니다. 부품 장착 규칙은 기존대로예요. <a href="${SOURCE}" target="_blank" rel="noopener noreferrer">고정 원본 보기 ↗</a></p>
      <div class="pchg-picks" role="group" aria-label="대표 변경 항목">${FOCUS.map(([group,cls,name,movement])=>`<button type="button" data-pchg-example="${cls}" data-pchg-group="${group}"><b>${name}</b><span>${movement}</span></button>`).join('')}</div>
      </section>
      <div class="pchg-controls"><div class="pchg-tabs" role="group" aria-label="변경 분류">${Object.entries(GROUP).map(([id,name])=>`<button type="button" class="chip" data-pchg-tab="${id}" aria-pressed="false">${name} <span>${plain(id==='all'?rows.length:data.meta.counts[id])}</span></button>`).join('')}</div>
      <div class="pchg-filters"><label>검색<input id="pchg-query" type="search" value="${esc(state.query)}" placeholder="이름·클래스·수치" autocomplete="off"></label>
      <label>사이즈<select id="pchg-size"></select></label>
      <label>반영 상태<select id="pchg-status">${statusOptions.map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label></div></div>
      <p id="pchg-result" role="status" aria-live="polite" tabindex="-1"></p><div id="pchg-list" class="pchg-list"></div>
      <nav id="pchg-pages" class="pchg-pages" aria-label="변경 목록 페이지" hidden><button type="button" class="chip" id="pchg-prev">이전</button><span id="pchg-page"></span><button type="button" class="chip" id="pchg-next">다음</button></nav>`;
    const query=host.querySelector('#pchg-query'), size=host.querySelector('#pchg-size'), status=host.querySelector('#pchg-status');
    function controls() {
      host.querySelectorAll('[data-pchg-tab]').forEach(btn=>{
        const active=btn.dataset.pchgTab===state.group;
        btn.setAttribute('aria-pressed',String(active));btn.classList.toggle('on',active);
      });
      const seen=[...new Set(rows.filter(r=>r.size!=null&&(state.group==='all'||r.category===state.group)).map(r=>r.size))].sort((a,b)=>a-b);
      size.innerHTML='<option value="">전체</option>'+seen.map(s=>`<option value="${s}">S${s}</option>`).join('');
      size.value=state.size;status.value=state.status;query.value=state.query;
    }
    function search(e) { if (!e.isComposing && state.query!==query.value) {state.query=query.value;state.page=1;render(host,rows);} }
    query.addEventListener('input',search);query.addEventListener('compositionend',search);
    size.addEventListener('change',()=>{state.size=size.value;state.page=1;render(host,rows);});
    status.addEventListener('change',()=>{state.status=status.value;state.page=1;render(host,rows);});
    host.querySelectorAll('[data-pchg-tab]').forEach(btn=>btn.onclick=()=>{
      if (btn.dataset.pchgTab===state.group) return;
      state.group=btn.dataset.pchgTab;state.size='';state.page=1;controls();render(host,rows);
    });
    host.querySelectorAll('[data-pchg-example]').forEach(btn=>btn.onclick=()=>{
      state.group=btn.dataset.pchgGroup;state.query=btn.dataset.pchgExample;state.size='';state.status='all';state.page=1;
      controls();render(host,rows,true);
    });
    host.querySelector('#pchg-prev').onclick=()=>{state.page--;render(host,rows,true);};
    host.querySelector('#pchg-next').onclick=()=>{state.page++;render(host,rows,true);};
    controls();render(host,rows);
  }
  function load() {
    if (!pending) pending=fetch('fitting_changes_alpha5.json?v=3').then(r=>{
      if (!r.ok) throw Error('change list unavailable');
      return r.json();
    }).then(p=>{if (!valid(p)) throw Error('invalid change list');dataset=p;return p;})
      .catch(e=>{pending=null;throw e;});
    return pending;
  }
  function mount() {
    dialog=document.getElementById('alpha5FittingChanges');
    if (!dialog) return;
    const host=dialog.querySelector('#pchg-content');
    let observedDb=null;
    const fitDb=()=>typeof DB!=='undefined'?DB:null;
    const draw=p=>{observedDb=fitDb();ready(host,p);};
    const statusNode=document.getElementById('status');
    if (statusNode && typeof MutationObserver==='function') {
      new MutationObserver(()=>{if (dialog.open && dataset && fitDb()!==observedDb) draw(dataset);})
        .observe(statusNode,{childList:true,characterData:true,subtree:true});
    }
    const display=()=>{
      if (dataset) {draw(dataset);return;}
      host.innerHTML='<p class="pchg-loading" role="status">변경 목록을 불러오는 중…</p>';
      load().then(draw).catch(()=>{
        if (!dialog.open) return;
        host.innerHTML='<div class="pchg-loading"><p role="status">변경 목록을 불러오지 못했습니다.</p><button type="button">다시 시도</button></div>';
        host.querySelector('button').onclick=display;
      });
    };
    dialog.addEventListener('close',()=>{if (opener?.isConnected) opener.focus();});
    for (const btn of document.querySelectorAll('[data-open-pchg]')) btn.onclick=()=>{
      opener=btn;state.group=btn.dataset.openPchg;state.size='';state.query='';state.status='all';state.page=1;
      dialog.showModal();display();host.scrollTop=0;
    };
  }
  if (typeof module==='object' && module.exports) module.exports={valid,currentRows,hits,card};
  else mount();
}());
