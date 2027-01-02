// SC Support — 최적 피팅 템플릿 + 구매처 (app.js 뒤에 로드, app.js 전역을 사용)
// - 취향(전투/스텔스/이동/방어/균형) 프리셋 -> 부품 조합 탐색 (fitStats 를 평가 함수로 재사용)
// - 구매처: shops.json (fetch_shops.py 가 UEX Corp API 에서 생성한 스냅샷, 커뮤니티 제보 기반)
(function () {
  'use strict';
  const $q = id => document.getElementById(id);
  const nf = n => (n == null || !isFinite(n)) ? '—' : Math.round(n).toLocaleString('en-US');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---------- 옵션 (지역 · 예산 · 구매 가능만) ----------
  const SYS_KO = { Stanton: '스탠턴', Pyro: '파이로', Nyx: '닉스' };
  const ALL = 'ALL';
  const sysLabel = s => s === ALL ? '전체' : (SYS_KO[s] || s);
  const OPT_KEY = 'scfit:opts';
  const opt = (() => {
    const d = { sys: ['Stanton'], onlyBuy: true, budget: 0, preset: 'combat', range: 'mid', lock: [] };
    try { Object.assign(d, JSON.parse(localStorage.getItem(OPT_KEY) || '{}')); } catch (e) { /* ignore */ }
    return d;
  })();
  const saveOpt = () => { try { localStorage.setItem(OPT_KEY, JSON.stringify(opt)); } catch (e) { /* ignore */ } };

  // ---------- 상점 데이터 ----------
  let SHOPS = null; // null=로딩전, false=실패
  async function loadShops() {
    if (SHOPS !== null) return SHOPS;
    try { const r = await fetch('shops.json?v=4', { cache: 'no-store' }); SHOPS = await r.json(); }
    catch (e) { SHOPS = false; }
    return SHOPS;
  }
  const sysOK = t => opt.sys.includes(ALL) || opt.sys.includes(SHOPS.terms[t].sys);
  // 허용 지역 내 판매처 [[termIdx, price]] (가격 오름차순)
  function offers(cls) {
    if (!SHOPS || !SHOPS.items[cls]) return [];
    return SHOPS.items[cls].filter(o => sysOK(o[0]));
  }
  function minPrice(cls) { const o = offers(cls); return o.length ? o[0][1] : null; }
  function anyPrice(cls) { return SHOPS && SHOPS.items[cls] ? SHOPS.items[cls][0][1] : null; }
  // 상점 제보가 없을 때 이유: 제작 청사진 / 전리품 / 제보 자체가 없음 (shops.json acq = SC Wiki 획득 경로)
  function missWhy(cls) {
    if (anyPrice(cls) != null) return '다른 지역에는 있음 (지역 칩 확인)';
    const a = SHOPS && SHOPS.acq && SHOPS.acq[cls];
    if (a && a.craft && a.loot) return '상점 판매 기록 없음 · 제작 청사진 또는 전리품으로 획득';
    if (a && a.craft) return '상점 판매 기록 없음 · 제작 청사진으로 제작' + (a.bp ? ` (${a.bp})` : '');
    if (a && a.loot) return '상점 판매 기록 없음 · 전리품으로 획득';
    if (SHOPS && SHOPS.notSold && SHOPS.notSold.includes(cls)) return 'UEX·UIF 모두 판매처 제보 없음 · 제작/전리품 경로도 확인되지 않음';
    return '데이터 없음 · 인게임 확인 필요';
  }

  // ---------- 슬롯 열거 ----------
  const STOCK_KINDS = ['weapon', 'shield', 'power', 'cooler', 'qd', 'radar'];
  const KIND_KO = { weapon: '무기', shield: '실드', power: '파워플랜트', cooler: '쿨러', qd: '퀀텀드라이브', radar: '레이더', mount: '마운트', turret: '터렛', turretbase: '터렛' };
  const WORD_KO = { turret: '터렛', side: '측면', front: '앞', back: '뒤', left: '좌', right: '우', top: '상단', bottom: '하단', rear: '후방', nose: '기수', wing: '날개', center: '중앙', centre: '중앙', gun: '주포', remote: '원격', manned: '유인', chin: '턱', belly: '하부', tail: '후미' };
  const pretty = n => String(n || '').split(/\s+/).map(w => WORD_KO[w.toLowerCase()] || w).join(' ');
  const okName = c => c && !/PLACEHOLDER/i.test(c.name || '');
  // Sale records do not verify hardpoints. Until a source confirms a broader
  // mount rule, keep special weapon classes on their original slot only.
  const weaponStockOnly = cls => /Bespoke|^Bengal_|(?:^|_)Nova_/i.test(cls || '');
  function eligibleComponent(s, c) {
    return !!c && (c.class === s.stock || (s.kind !== 'radar' || !c.radarStockOnly)
      && (s.kind !== 'weapon' || (!c.specialWeapon && !weaponStockOnly(c.class))));
  }
  function enumSlots() {
    const out = [];
    const mk = (id, kind, size, label, src, stock) => {
      let opts = optionsFor(kind, size).filter(okName);
      if (!opts.length) return;
      out.push({ id, kind, size, label, src, stock: stock || '', opts, key: kind + '|' + size + '|' + src });
    };
    for (const h of (FY || [])) {
      const kind = slotKind(h);
      if (!kind) continue;
      if (STOCK_KINDS.includes(kind)) {
        mk(h.id, kind, h.maxSize, `${KIND_KO[kind]} S${h.maxSize}`, 'pilot', matchDefault(kind, h.component));
      } else if (kind === 'mount' || kind === 'turret') {
        const raw = (h.id in build) ? build[h.id] : matchDefault(kind, h.component || {});
        let selObj = raw ? ((DB.turrets || []).find(c => c.class === raw) || null) : findTurret((h.component || {}).scKey, (h.component || {}).name);
        if ((h.id in build) && !build[h.id]) selObj = null;
        const sizes = weaponLayout(h, selObj);
        sizes.forEach((gs, i) => {
          const sid = h.id + ':w' + i;
          mk(sid, 'weapon', gs, `${pretty(shortName(h.name))} ↳ 무기 ${i + 1} S${gs}`, h.weaponControl || (kind === 'turret' ? 'turret' : 'pilot'), stockGunFor(sid));
        });
      }
    }
    return out;
  }
  const curOf = (s, asg) => (s.id in asg) ? asg[s.id] : s.stock;

  const RANGE_T = { short: 1000, mid: 1800, long: 2600, any: 0 };
  const RANGE_KO = { short: '근거리 1 km', mid: '중거리 1.8 km', long: '원거리 2.6 km', any: '상관없음' };
  const PROFILES = {
    combat: { dogfight: ['도그파이트', '선택 거리, 탄속과 한 조준점에서의 탄속 차이를 봐요. 유인 터렛은 제외해요.'], endurance: ['장기 PvE', '재충전 가능한 무기 우선. 실탄은 보급이 필요한 점을 감점해요.'], crew: ['터렛 포함', '실제 팀원이 전부 운용한다고 가정해 터렛을 함께 봐요.'] },
    stealth: { approach: ['조용한 접근', '무장과 퀀텀을 유지하고 비스풀 비행의 EM·IR 추정치를 줄여요.'], fight: ['교전 대비', '실드·파일럿 화력을 함께 챙기면서 신호를 낮춰요.'] },
    travel: { single: ['1회 점프', '10 Gm 항행 + 스풀. 무장은 그대로 두고, 필수 전력에 필요한 경우만 실드·레이더를 검토해요.'], hops: ['연속 점프', '10 Gm 두 구간과 중간 쿨다운. 무장은 그대로 두고, 필수 전력에 필요한 경우만 실드·레이더를 검토해요.'], fuel: ['연료 절약', '같은 거리의 연료 소비를 우선해요. 탱크 용량 없는 항속거리 계산은 하지 않아요.'] },
    tank: { buffer: ['첫 교전 버티기', '작동 중 실드 HP와 물리 피해 흡수를 봐요.'], recovery: ['반복 교전', '피격이 멈춘 뒤 8초간 실제로 재생할 실드를 비교해요.'] },
    balanced: { minimal: ['최소 교체', '작은 성능 차이에는 비용을 들이지 않고 기존 부품을 우선해요.'], core: ['필수 계통 우선', '먼저 필수 계통이 켜지는 적은 수의 교체를 찾아요.'] }
  };
  const profileOf = k => Object.hasOwn(PROFILES[k], opt.profiles?.[k]) ? opt.profiles[k] : Object.keys(PROFILES[k])[0];
  const selectedPreset = () => Object.hasOwn(PRESETS, opt.preset) ? opt.preset : 'combat';
  const nonWeapons = { travel: new Set(['weapon']), tank: new Set(['weapon', 'radar']) };
  // 퀀텀 드라이브는 모든 취향에서 후보. 이동은 자체 기준(항행·연속·연비)으로 크게 보고,
  // 나머지 취향은 이동 시간(10 Gm 1회 + 스풀) 항을 작게 더해 확실히 빠른 드라이브만 제안한다.
  // 퀀텀 핍은 비행 모드 전력 계산 밖이라는 기존 결정을 그대로 둔다.
  const QD_W = { combat: .12, stealth: .10, tank: .08 };
  const travelSupport = s => s.kind === 'shield' || s.kind === 'radar';
  // ---------- 평가 ----------
  const freshPwr = () => defaultPwr();
  function evalAsg(slots, asg, baseBuild) {
    const sb = build, sp = pwr;
    build = Object.assign({}, baseBuild, asg); pwr = freshPwr();
    let f;
    try { f = fitStats(); } finally { build = sb; pwr = sp; }
    const pilot = f.pilotDps || 0, turret = f.turretDps || 0;
    const qd = f.qd || null;
    const ship = (DB.ships || []).find(x => x.slug === curShip || x.class === curShip) || {};
    const weapons = { pilot: [], turret: [] };
    const powerGroups = { shield: 'shield', weapon: 'weapon', radar: 'radar', power: 'power', cooler: 'coolers' };
    const powerFraction = g => (g?.maxUnits > 0 ? g.units / g.maxUnits : 0);
    const coolerBySlot = new Map((f.perCooler || []).map((c, i) => [c.slotId, { ...c, i }]));
    const essential = ['lifeSupport', 'engine'].filter(k => f.perGroup?.[k]?.maxUnits > 0 && !f.perGroup[k].units);
    let em = 0, ir = 0;
    for (const s of slots) {
      const c = findComp(s.kind, curOf(s, asg));
      if (!c) continue;
      const cc = coolerBySlot.get(s.id);
      if (cc?.maxUnits > 0 && cc.units < Math.max(1, Math.round(cc.maxUnits * (c.pwMinFrac || 1 / cc.maxUnits)))) essential.push('cooler:' + (cc.i + 1));
      if (s.kind !== 'qd') {
        // Component ratings adjusted by allocated group fraction, not a measured
        // ship emission. QD emissions are excluded for unspooled flight.
        const fraction = s.kind === 'power' ? 1 : powerFraction(cc || f.perGroup?.[powerGroups[s.kind]]);
        em += (c.em || 0) * fraction; ir += (c.ir || 0) * fraction;
      }
      if (s.kind === 'weapon' && (f.perGroup?.weapon?.units || 0) > 0) weapons[s.src === 'turret' ? 'turret' : 'pilot'].push(c);
    }
    const combat = combatMetrics(weapons, pilot, turret, RANGE_T[opt.range] ?? RANGE_T.mid);
    const hp = f.hp || 0, regen = f.regen || 0;
    const absorb = f.shieldAbs?.Physical;
    const absorption = absorb?.n && hp > 0 ? absorb.sum / absorb.n : null;
    const damagedDelay = hp > 0 ? f.damagedDelay || 0 : null;
    const downedDelay = hp > 0 ? f.downedDelay || 0 : null;
    const t10 = qd?.t10gm ?? null;
    const spool = qd?.spool ?? null, cooldown = qd?.cooldown ?? null;
    const hop = Number.isFinite(t10) && Number.isFinite(spool) ? spool + t10 : null;
    return {
      dps: f.dps || 0, pilot, turret, combat, dpsEff: combat.dogfight, alpha: f.alpha || 0,
      hp, regen, damagedDelay, downedDelay, absorption, recovery: Math.min(hp, regen * Math.max(0, 8 - (damagedDelay || 0))),
      em, ir, cs: ship.cs || null, qdspeed: f.qdspeed || 0, t10, spool, cooldown, hop,
      twoHops: hop != null && Number.isFinite(cooldown) ? 2 * hop + cooldown : null,
      fuel: qd?.fuelReq ?? null, power: f.power || 0, avail: f.avail || 0,
      powerMissing: !!f.pwrMissing, essential, demandGap: Math.max(0, (f.maxDemand || 0) - (f.avail || 0))
    };
  }
  function costOf(slots, asg, baseAsg) {
    let sum = 0, unknown = 0;
    for (const s of slots) {
      const cur = curOf(s, asg);
      if (!cur || cur === s.stock || (baseAsg && cur === curOf(s, baseAsg))) continue;
      const p = minPrice(cur);
      if (p == null) unknown++; else sum += p;
    }
    return { sum, unknown };
  }

  // ---------- 프리셋 ----------
  function combatMetrics(weapons, pilot, turret, distance) {
    const group = list => {
      let mass = 0, range = 0, track = 0, renewable = 0, finite = 0;
      const speeds = [];
      for (const c of list) {
        const w = Math.max(0, c.sustain ?? c.dps ?? 0);
        const knownRange = Number.isFinite(c.range) && c.range > 0;
        // Out-of-range damage is not credited like in-range damage. Data
        // missing is not the same as within range or a confirmed ammo supply.
        const reach = !distance ? 1 : knownRange ? (c.range >= distance ? 1 : .2 * c.range / distance) : .35;
        const speed = Number.isFinite(c.speed) && c.speed > 0 ? c.speed : null;
        const use = c.dmgtype?.includes('Physical') ? .32 : (c.capAmmo > 0 && c.capRegen > 0 ? 1 : .65);
        mass += w; range += w * reach;
        track += w * reach * (speed ? Math.min(1, speed / 1480) : .65);
        renewable += w * reach * use;
        if (c.dmgtype?.includes('Physical')) finite++;
        if (speed) speeds.push(speed);
      }
      const span = speeds.length >= 2 ? Math.max(...speeds) - Math.min(...speeds) : 0;
      return { span: speeds.length ? span : null, range: mass ? range / mass : 0,
        track: mass ? track / mass / (1 + span / 320) : 0, renewable: mass ? renewable / mass : 0, finite };
    };
    const p = group(weapons.pilot), t = group(weapons.turret);
    return { dogfight: pilot * p.track, endurance: pilot * p.renewable, crew: pilot * p.range + turret * t.range,
      span: p.span, finite: p.finite, turretFinite: t.finite };
  }
  const gain = (x, y, scale = 1) => Math.log((Math.max(0, x || 0) + scale) / (Math.max(0, y || 0) + scale));
  const lower = (x, y, floor) => x == null ? (y == null ? 0 : -2) : (y == null ? .25 : -gain(x, y, floor));
  const PRESETS = {
    combat: { ico: '⚔️', t: '전투', d: '거리·탄속·탄약', f: (m, b, profile) => 1.45 * gain(m.combat[profile], b.combat[profile], 200) + .21 * gain(m.hp, b.hp, 2000) },
    stealth: { ico: '🥷', t: '스텔스', d: '접근·교전 신호', f: (m, b, profile) => lower(m.em, b.em, 1000) + .78 * lower(m.ir, b.ir, 1000)
      + (profile === 'fight' ? .63 * gain(m.pilot, b.pilot, 200) + .38 * gain(m.hp, b.hp, 2000) : .12 * gain(m.hp, b.hp, 2000)) },
    travel: { ico: '🚀', t: '이동', d: '단거리·연속·연료', f: (m, b, profile) => profile === 'fuel'
      ? 3 * lower(m.fuel, b.fuel, .000002) + .12 * lower(m.hop, b.hop, 5)
      : 4 * lower(m[profile === 'hops' ? 'twoHops' : 'hop'], b[profile === 'hops' ? 'twoHops' : 'hop'], 5)
        + .08 * lower(m.fuel, b.fuel, .000002) },
    tank: { ico: '🛡️', t: '방어', d: '순간 버퍼·회복 지연', f: (m, b, profile) => profile === 'buffer'
      ? 1.45 * gain(m.hp, b.hp, 1000) + .25 * gain(m.absorption, b.absorption, .1)
      : 1.05 * gain(m.recovery, b.recovery, 500) + .23 * gain(m.hp, b.hp, 1000) + .1 * lower(m.downedDelay, b.downedDelay, 2) },
    balanced: { ico: '⚖️', t: '균형', d: '최소 교체·필수 계통', f: (m, b, profile) => (profile === 'core' ? .3 : .62)
      * (gain(m.pilot, b.pilot, 200) + .7 * gain(m.hp, b.hp, 2000) + .34 * gain(m.recovery, b.recovery, 1000)
        + .26 * lower(m.hop, b.hop, 5) + .38 * lower(m.em, b.em, 1000)) }
  };
  // Near-equivalent fits prefer lower EM. Excess generation earns no score.
  const TIE_EM = .004;
  const swapPenalty = { combat: .005, stealth: .013, travel: .003, tank: .012, balanced: .063 };
  // ---------- 최적화 ----------
  function groupsOf(slots) {
    const g = {};
    for (const s of slots) (g[s.key] = g[s.key] || []).push(s);
    return Object.values(g);
  }
  const locked = k => (opt.lock || []).includes(k);
  const pinsOf = () => ((opt.pins = opt.pins || {})[curShip] = (opt.pins[curShip] || []));
  const pinned = s => pinsOf().includes(s.id);
  const allowed = (s, cls, baseAsg) => cls === curOf(s, baseAsg) ||
    (eligibleComponent(s, s.opts.find(c => c.class === cls)) && (cls === s.stock || !opt.onlyBuy || minPrice(cls) != null));
  const fixed = (s, preset) => locked(s.kind) || pinned(s) || nonWeapons[preset]?.has(s.kind)
    || (preset === 'stealth' && profileOf(preset) === 'approach' && ['weapon', 'qd'].includes(s.kind));

  // Combat radar is a hard detection-tier constraint, not a weighted score.
  // Pareto dominance avoids inventing exchange rates between signature types.
  function radarVector(c) {
    const d = c && c.detection;
    if (!d || !d.Sensitivity || !d.Piercing || !Array.isArray(d.SignatureDetection) || !Number.isFinite(d.Cooldown)) return null;
    const v = [];
    for (const key of ['Sensitivity', 'Piercing', 'GroundVehicleDetectionSensitivity']) {
      if (!d[key]) return null;
      for (const sig of ['IR', 'CS', 'EM', 'RS', 'dB']) {
        if (!Number.isFinite(d[key][sig])) return null;
        v.push(d[key][sig]);
      }
    }
    for (const sig of d.SignatureDetection) for (const key of ['Sensitivity', 'Piercing', 'PermitPassiveDetection', 'PermitActiveDetection']) {
      if (!Number.isFinite(sig[key])) return null;
      v.push(sig[key]);
    }
    v.push(-d.Cooldown);
    return v;
  }
  const dominatesRadar = (a, b) => a.length === b.length && a.every((v, i) => v >= b[i]) && a.some((v, i) => v > b[i]);
  // 장착 핍 = 게임값 pw(SPowerSegmentResourceUnit.units)를 올림한 값.
  const radarPips = c => Math.max(1, Math.ceil(c.pw != null ? c.pw : 1));
  function topRadars(s, baseAsg) {
    // Stock/current equipment can stay on its own hull. Bespoke variants must
    // not leak to unrelated hulls just because their nominal size matches.
    const current = curOf(s, baseAsg);
    const candidates = s.opts.filter(c => !c.radarStockOnly || c.class === s.stock || c.class === current);
    if (!candidates.length || candidates.some(c => !radarVector(c))) return { top: [], unknown: true };
    return { top: candidates.filter(c => !candidates.some(b => dominatesRadar(radarVector(b), radarVector(c)))), unknown: false };
  }
  function combatRadarRules(slots, baseAsg) {
    return slots.filter(s => s.kind === 'radar').map(s => {
      const rank = topRadars(s, baseAsg);
      const fixed = locked('radar') || pinned(s);
      const avail = fixed ? [] : rank.top.filter(c => allowed(s, c.class, baseAsg));
      // 하드 규칙의 근거는 탐지력이다. 탐지가 같다면 핍을 더 쓸 이유가 없다.
      // 최상위군이 하나의 탐지 벡터로 모일 때만 최소 핍을 우선하고, 그 안에서는
      // 기존 EM·가격 tie-break 를 쓴다. 항목별 우열이 갈리는 군에서는 핍으로
      // 탐지력을 맞바꾸지 않도록 예전 동작(비지배 후보 전체)을 유지한다.
      const equalTier = !rank.unknown && new Set(rank.top.map(c => JSON.stringify(radarVector(c)))).size === 1;
      const minPips = equalTier && avail.length ? Math.min(...avail.map(radarPips)) : null;
      const candidates = equalTier ? avail.filter(c => radarPips(c) === minPips) : avail;
      return { s, ...rank, fixed, equalTier, minPips, candidates };
    });
  }
  function radarNoteHTML(slots, asg, baseAsg) {
    const rules = combatRadarRules(slots, baseAsg);
    if (!rules.length) return '<div class="fit-note">📡 전투 레이더: 교체 가능한 레이더 슬롯 없음.</div>';
    return rules.map(r => {
      const c = findComp('radar', curOf(r.s, asg));
      const satisfied = r.top.some(t => t.class === (c && c.class));
      const vectors = new Set(r.top.map(t => JSON.stringify(radarVector(t))));
      const curPips = c ? radarPips(c) : null;
      let status = r.unknown ? '⚠️ 탐지 원본 누락: 최상위 판정 불가, 현재 장착 유지.'
        : !satisfied ? `⚠️ 최상위 탐지 조건 미충족: ${r.fixed ? '레이더 잠금 유지' : '구매 지역/구매 가능 조건 충돌'}.`
        : r.equalTier && r.minPips != null
          ? `최상위 탐지군 ${r.top.length}종이 탐지 성능 동률 → ${curPips === r.minPips ? `최소 소모 ${r.minPips}핍 유지` : `최소 소모 ${r.minPips}핍 우선 (현재 ${curPips}핍)`}.`
          : `최상위 탐지군 ${r.top.length}종 중 선택${r.top.length > 1 && vectors.size > 1 ? ' (항목별 우열이 달라 단일 1위 없음)' : ''}.`;
      const d = c && c.detection;
      return `<div class="fit-note">📡 <b>전투 레이더 S${r.s.size}: ${esc(c ? c.name : '미장착')}</b><br>${status}${d ? `<br>원본 감도 IR/CS/EM/RS: ${['IR','CS','EM','RS'].map(k => esc(d.Sensitivity[k])).join('/')} · 원본 Cooldown ${esc(d.Cooldown)}s` : ''}<br>감도·관통·탐지 허용·원본 Cooldown 원본값 비교. 등급/가격/조준 보조 거리는 탐지 거리로 환산하지 않음. 실제 게임 탐지 거리 실측 아님.</div>`;
    }).join('');
  }

  function optimize(slots, preset, baseBuild, base0, baseAsg, extra, support = false) {
    const radarRules = preset === 'combat' ? combatRadarRules(slots, baseAsg) : [];
    const ruleFor = s => radarRules.find(r => r.s.id === s.id);
    const searchFixed = s => fixed(s, preset) || (preset === 'travel' && !support && travelSupport(s));
    const eligible = (s, cls) => {
      const r = ruleFor(s);
      if (searchFixed(s)) return cls === curOf(s, baseAsg);
      if (!r) return allowed(s, cls, baseAsg);
      if (r.fixed || !r.candidates.length) return cls === curOf(s, baseAsg);
      return r.candidates.some(c => c.class === cls);
    };
    const normalize = asg => {
      const n = Object.assign({}, asg);
      for (const s of slots) if (!ruleFor(s) && !eligible(s, curOf(s, n))) n[s.id] = curOf(s, baseAsg);
      for (const r of radarRules) {
        if (r.fixed || !r.candidates.length) n[r.s.id] = curOf(r.s, baseAsg);
        else if (!eligible(r.s, curOf(r.s, n))) {
          const price = c => c.class === r.s.stock || c.class === curOf(r.s, baseAsg) ? 0 : (minPrice(c.class) ?? Infinity);
          const best = r.candidates.slice().sort((a, b) => (opt.budget ? price(a) - price(b) : 0) || (a.em ?? Infinity) - (b.em ?? Infinity) || price(a) - price(b))[0];
          n[r.s.id] = best.class;
        }
      }
      return n;
    };
    const seed = normalize(baseAsg);
    const profile = profileOf(preset);
    const free = slots.filter(s => !searchFixed(s));
    const groups = preset === 'combat' ? groupsOf(free.filter(s => s.kind !== 'radar')).concat(free.filter(s => s.kind === 'radar').map(s => [s])) : groupsOf(free);
    const feasible = asg => {
      if (!opt.budget) return true;
      const c = costOf(slots, asg, baseAsg);
      return !c.unknown && c.sum <= opt.budget;
    };
    const memo = new Map();
    const score = asg => {
      const k = slots.map(s => curOf(s, asg)).join('|');
      let v = memo.get(k);
      if (v === undefined) {
        const mm = evalAsg(slots, asg, baseBuild);
        // Explore incomplete seeds, but a valid operating fit always outranks them.
        // Use essential shortfalls only until all essential systems start.
        const count = slots.filter(s => curOf(s, asg) !== curOf(s, baseAsg)).length;
        const c = (preset === 'balanced' || preset === 'travel') ? costOf(slots, asg, baseAsg) : null;
        const cost = c ? (preset === 'balanced' ? .055 : .003) * Math.log1p((c.sum + 180000 * c.unknown) / 50000) : 0;
        const penalty = preset === 'balanced' && profile === 'core' ? .092 : swapPenalty[preset];
        const repairs = support ? slots.filter(s => travelSupport(s) && curOf(s, asg) !== curOf(s, baseAsg)).length : 0;
        v = PRESETS[preset].f(mm, base0, profile) - TIE_EM * gain(mm.em, base0.em, 1000) - penalty * count - cost - .13 * repairs
          - (mm.powerMissing ? 10000 + mm.essential.length * 20 + mm.demandGap : 0)
          + (QD_W[preset] || 0) * lower(mm.hop, base0.hop, 5);
        memo.set(k, v);
      }
      return v;
    };
    const withGroup = (asg, g, cls) => { const n = Object.assign({}, asg); for (const s of g) n[s.id] = (cls === '__stock' ? s.stock : cls); return n; };
    const candsOf = g => {
      if (searchFixed(g[0])) return [];
      const set = new Set();
      if (g.every(s => eligible(s, s.stock))) set.add('__stock');
      for (const c of g[0].opts) if (g.every(s => eligible(s, c.class))) set.add(c.class);
      return [...set];
    };
    const descend = start => {
      let cur = start, curS = feasible(cur) ? score(cur) : -1e9;
      for (let pass = 0; pass < 6; pass++) {
        let improved = false;
        for (const g of groups) {
          let bestA = null, bestS = curS;
          for (const c of candsOf(g)) {
            const a = withGroup(cur, g, c); if (!feasible(a)) continue;
            const sc = score(a); if (sc > bestS + 1e-9) { bestS = sc; bestA = a; }
          }
          if (bestA) { cur = bestA; curS = bestS; improved = true; }
        }
        // 슬롯 단위 정제 (같은 그룹 안에서 개별 선택)
        if (!improved) for (const s of slots) {
          if (searchFixed(s)) continue;
          let bestA = null, bestS = curS;
          for (const c of s.opts) {
            if (!eligible(s, c.class)) continue;
            const a = Object.assign({}, cur, { [s.id]: c.class }); if (!feasible(a)) continue;
            const sc = score(a); if (sc > bestS + 1e-9) { bestS = sc; bestA = a; }
          }
          if (bestA) { cur = bestA; curS = bestS; improved = true; }
        }
        if (!improved) {
          // 쌍 이동: 파워플랜트/실드/쿨러/무기 사이의 상호작용 (전력 균형). 단일 이동이 막혔을 때만.
          const topC = (g, k) => candsOf(g).map(c => [c, feasible(withGroup(cur, g, c)) ? score(withGroup(cur, g, c)) : -1e9]).sort((x, y) => y[1] - x[1]).slice(0, k).map(x => x[0]);
          const tops = groups.map(g => topC(g, 8));
          for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) {
            const ki = groups[i][0].kind, kj = groups[j][0].kind;
            if (!(ki === 'power' || kj === 'power' || (ki === 'shield' && kj === 'cooler') || (ki === 'cooler' && kj === 'shield'))) continue;
            let bestA = null, bestS = curS;
            for (const a of tops[i]) for (const b of tops[j]) {
              const n = withGroup(withGroup(cur, groups[i], a), groups[j], b); if (!feasible(n)) continue;
              const sc = score(n); if (sc > bestS + 1e-9) { bestS = sc; bestA = n; }
            }
            if (bestA) { cur = bestA; curS = bestS; improved = true; }
          }
        }
        if (!improved) break;
      }
      return { asg: cur, score: curS };
    };
    // 시작점: 현재 / 부품별 최고 성능 / 부품별 최저 EM
    const key = { weapon: c => c.dps || 0, shield: c => (c.hp || 0) + 10 * (c.regen || 0), power: c => (c.pwGen != null ? c.pwGen : c.output) || 0, cooler: c => c.rate || 0, qd: c => c.speed || 0, radar: c => 0 };
    const startBy = fn => {
      let a = Object.assign({}, seed);
      for (const g of groups) {
        const ok = g[0].opts.filter(c => g.every(s => eligible(s, c.class)));
        if (!ok.length || searchFixed(g[0])) continue;
        const best = ok.reduce((x, y) => fn(g[0].kind, y) > fn(g[0].kind, x) ? y : x);
        a = withGroup(a, g, best.class);
      }
      return a;
    };
    const starts = [seed, startBy((k, c) => key[k](c))];
    if (support) starts.push(startBy((k, c) => k === 'power' ? 10 * key[k](c) : ['shield', 'cooler', 'radar'].includes(k) ? -(c.pw ?? 1000) : 0));
    if (preset === 'stealth' || preset === 'balanced') starts.push(startBy((k, c) => -(c.em == null ? 1e9 : c.em)));
    for (const e of (extra || [])) starts.push(normalize(e));
    let best = null;
    for (const st of starts) {
      const r = descend(feasible(st) ? st : seed);
      if (!best || r.score > best.score) best = r;
    }
    if (preset === 'travel' && !support && evalAsg(slots, best.asg, baseBuild).powerMissing) {
      return optimize(slots, preset, baseBuild, base0, baseAsg, [...(extra || []), best.asg], true);
    }
    return best.asg;
  }

  // ---------- 구매 계획 (스테이션별 묶음) ----------
  function buildPlan(items, budget = 0) {
    // items: [{cls,name,qty,kind}] -> stops 그리디 커버
    const left = items.filter(i => offers(i.cls).length);
    const missing = items.filter(i => !offers(i.cls).length);
    const stops = [];
    let rest = left.slice();
    while (rest.length) {
      const cov = {};
      for (const it of rest) for (const [t, p] of offers(it.cls)) {
        const e = cov[t] = cov[t] || { n: 0, sum: 0 }; e.n++; e.sum += p * it.qty;
      }
      const best = Object.entries(cov).sort((a, b) => (b[1].n - a[1].n) || (a[1].sum - b[1].sum))[0];
      const t = +best[0];
      const got = rest.filter(it => offers(it.cls).some(o => o[0] === t));
      const lines = got.map(it => {
        const price = offers(it.cls).find(o => o[0] === t)[1];
        return Object.assign({}, it, { price, min: offers(it.cls)[0][1] });
      });
      stops.push({ t, lines, sub: lines.reduce((a, l) => a + l.price * l.qty, 0) });
      rest = rest.filter(it => !got.includes(it));
    }
    const total = stops.reduce((a, s) => a + s.sub, 0);
    const minTotal = left.reduce((a, it) => a + offers(it.cls)[0][1] * it.qty, 0);
    if (budget > 0 && !missing.length && total > budget && minTotal <= budget) {
      const cheapest = new Map();
      for (const it of left) {
        const [t, price] = offers(it.cls)[0];
        if (!cheapest.has(t)) cheapest.set(t, { t, lines: [], sub: 0 });
        const stop = cheapest.get(t);
        stop.lines.push({ ...it, price, min: price });
        stop.sub += price * it.qty;
      }
      return { stops: [...cheapest.values()], missing, total: minTotal, minTotal, budgetRoute: true };
    }
    return { stops, missing, total, minTotal };
  }
  function itemsFromAsg(slots, asg, baseAsg) {
    const by = {};
    for (const s of slots) {
      const cur = curOf(s, asg);
      if (!cur || cur === s.stock || (baseAsg && cur === curOf(s, baseAsg))) continue;
      const c = findComp(s.kind, cur);
      if (!c) continue;
      const e = by[cur] = by[cur] || { cls: cur, name: c.name, qty: 0, kind: s.kind, size: c.size };
      e.qty++;
    }
    return Object.values(by);
  }
  const lineSort = (a, b) => (((a.size || 0) - (b.size || 0)) || String(a.name || '').localeCompare(b.name || '', 'ko'));
  function planHTML(plan, opts) {
    opts = opts || {};
    const stopName = t => { const T = SHOPS.terms[t]; const src = T.src === 'C' ? 'UIF' : T.src === 'U' ? 'UEX' : ''; return `<div class="fit-stop-place"><b>${esc(T.n)}</b><span class="fit-dim">${esc(SYS_KO[T.sys] || T.sys)} · ${esc(T.loc)}${src ? ` · ${src} 제보` : ''}</span></div>`; };
    let h = '';
    plan.stops.forEach((st, i) => {
      h += `<div class="fit-stop"><div class="fit-stop-h">${i + 1}. ${stopName(st.t)}<span class="fit-sub">${nf(st.sub)} aUEC</span></div>`
        + st.lines.slice().sort(lineSort).map(l => `<div class="fit-line"><span>${esc(l.name)}${l.qty > 1 ? ' ×' + l.qty : ''} <span class="fit-dim">${KIND_KO[l.kind] || l.kind} S${l.size}</span></span><span>${nf(l.price * l.qty)}${l.price > l.min * 1.05 ? `<span class="fit-dim"> (최저 ${nf(l.min)})</span>` : ''}</span></div>`).join('')
        + '</div>';
    });
    if (plan.missing.length) {
      h += `<div class="fit-stop fit-miss"><div class="fit-stop-h">⚠️ 구매처 미확인 (선택 지역 ${opt.sys.map(sysLabel).join('/')} 기준)</div>`
        + plan.missing.slice().sort(lineSort).map(m => `<div class="fit-line"><span>${esc(m.name)}${m.qty > 1 ? ' ×' + m.qty : ''}</span><span class="fit-dim">${missWhy(m.cls)}</span></div>`).join('') + '</div>';
    }
    if (plan.budgetRoute) h += '<div class="fit-note">예산 안에 맞추기 위해 같은 정거장보다 품목별 최저가를 우선했어요.</div>';
    if (plan.stops.length) h += `<div class="fit-total">합계 ${nf(plan.total)} aUEC <span class="fit-dim">(스테이션 묶음 기준${plan.minTotal < plan.total ? ' · 품목별 최저가 합 ' + nf(plan.minTotal) : ''})</span></div>`;
    return h;
  }
  const shopNote = () => SHOPS ? `가격·판매처: UEX Corp + Cornerstone UIF (둘 다 커뮤니티 제보 기반) · 최신 제보 ${esc(SHOPS.meta.newestReport)} · 제보 게임 버전 ${esc(Object.keys(SHOPS.meta.reportVersions).sort().join('/'))} 혼합 (UEX는 과거 버전 제보도 유지). 상점 제보가 없는 부품의 획득 경로(제작·전리품)는 SC Wiki 기준. 3.20 이후 게임 파일에 상점 재고가 없어 모든 사이트가 제보 기반이라 실제와 다를 수 있음 — 구매 전 인게임에서 확인.` : '구매처 데이터를 불러오지 못했습니다.';

  // ---------- 지역 칩 ----------
  function sysChipsHTML(idAttr) {
    return `<span class="grp-lbl">지역</span>` + `<button class="chip${opt.sys.includes(ALL) ? ' on' : ''}" ${idAttr}="${ALL}">전체</button>`
      + Object.keys(SYS_KO).map(k => `<button class="chip${opt.sys.includes(k) ? ' on' : ''}" ${idAttr}="${k}">${SYS_KO[k]}</button>`).join('');
  }
  function bindSysChips(sel, after) {
    document.querySelectorAll(sel).forEach(b => b.onclick = () => {
      const k = b.dataset.fitsys;
      if (k === ALL) opt.sys = [ALL];
      else if (opt.sys.includes(ALL)) opt.sys = [k];
      else { const i = opt.sys.indexOf(k); if (i >= 0) { if (opt.sys.length > 1) opt.sys.splice(i, 1); } else opt.sys.push(k); }
      saveOpt(); after();
    });
  }

  // ---------- 메인 페이지: 구매 목록 패널 ----------
  function renderShopPanel() {
    const el = $q('shopPanel'); if (!el) return;
    if (!SHOPS) { el.innerHTML = `<div class="fit-dim">${SHOPS === false ? '구매처 데이터를 불러오지 못했습니다.' : '구매처 데이터 로딩 중…'}</div>`; return; }
    if (!curShip || !DB) { el.innerHTML = '<div class="fit-dim">함선을 선택하세요.</div>'; return; }
    const slots = enumSlots();
    const asg = {}; for (const s of slots) asg[s.id] = (s.id in build) ? build[s.id] : s.stock;
    const items = itemsFromAsg(slots, asg);
    // 마운트·터렛 카드 교체도 구매 대상에 포함 (enumSlots 는 하위 무기 슬롯만 본다)
    for (const h2 of (FY || [])) {
      const kind = slotKind(h2);
      if (kind !== 'mount' && kind !== 'turret') continue;
      const stockCls = matchDefault(kind, h2.component || {});
      const cur = (h2.id in build) ? build[h2.id] : stockCls;
      if (!cur || cur === stockCls) continue;
      const c = findComp(kind, cur);
      if (!c) continue;
      items.push({ cls: cur, name: c.name, qty: 1, kind, size: c.size });
    }
    let h = `<div class="chips" style="padding:0 0 8px" id="shopChips">${sysChipsHTML('data-fitsys')}</div>`;
    if (!items.length) h += '<div class="fit-dim">스톡 부품 그대로예요 — 새로 살 부품이 없습니다. 부품을 바꾸면 여기에 파는 곳이 나와요.</div>';
    else h += planHTML(buildPlan(items));
    h += `<div class="fit-note">${shopNote()}</div>`;
    el.innerHTML = h;
    bindSysChips('#shopChips .chip', renderShopPanel);
  }

  // 부품 선택 목록에 최저가 표시
  const _cs = compShort;
  compShort = function (kind, c) {
    const base = _cs(kind, c);
    if (!SHOPS || !c || !c.class) return base;
    const p = minPrice(c.class);
    return base + (p != null ? ` <span class="spec-mini price">💰 ${nf(p)}</span>` : '');
  };
  const _us = updateStats;
  updateStats = function () { _us(); renderShopPanel(); updateFitBtn(); };

  // ---------- 추천 모달 ----------
  let RES = null; // {slots, baseAsg, baseBuild, base0, results:{preset:{asg,m,cost,plan,changes}}, sel}
  const fitContextKey = () => JSON.stringify({ ship: curShip, build, sys: opt.sys, budget: opt.budget, range: opt.range, onlyBuy: opt.onlyBuy, lock: opt.lock, pins: pinsOf(), profiles: Object.keys(PROFILES).map(profileOf) });
  const resultStale = () => !RES || RES.contextKey !== fitContextKey();
  function auditFit(slots, asg, baseAsg, m, plan, preset) {
    const issues = [];
    if (slots.some(s => curOf(s, asg) !== curOf(s, baseAsg)
      && (fixed(s, preset) || !allowed(s, curOf(s, asg), baseAsg)))) issues.push('장착·잠금·구매 조건과 충돌합니다.');
    if (slots.some(s => {
      const cls = curOf(s, asg);
      return cls && cls !== s.stock && (s.kind === 'weapon' && weaponStockOnly(cls)
        || s.kind === 'radar' && findComp('radar', cls)?.radarStockOnly);
    })) issues.push('전용 부품의 이 슬롯 장착을 확인할 수 없습니다.');
    if (m.powerMissing) {
      const labels = { engine: '엔진', lifeSupport: '생명유지장치' };
      const names = m.essential.map(k => labels[k] || '쿨러 ' + k.split(':')[1]);
      issues.push('적용 후 필수 계통 전력 부족' + (names.length ? ': ' + names.join(', ') : '') + '.');
    }
    if (preset === 'combat' && combatRadarRules(slots, baseAsg).some(r => {
      // 탐지 동률에서 저핍 후보가 있으면 그쪽을 써야 한다. 살 수 있는 후보가 없을 때만
      // 예전처럼 최상위군 안에 있는지만 본다(구매 조건 충돌은 별도 문구로 안내).
      const want = r.candidates.length ? r.candidates : r.top;
      return r.unknown || !want.some(c => c.class === curOf(r.s, asg));
    })) issues.push('최상위 탐지 레이더 조건을 확인하거나 충족할 수 없습니다.');
    if ((opt.onlyBuy || opt.budget > 0) && plan.missing.length) issues.push('신규 부품의 구매처 또는 가격을 확인할 수 없습니다.');
    if (opt.budget > 0 && plan.total > opt.budget) issues.push('구매 경로 합계가 예산을 초과합니다.');
    return issues;
  }
  function updateFitBtn() {
    const b = $q('fitBtn'); if (!b) return;
    b.disabled = !curShip;
    const u = $q('fitUndo'); if (u) u.style.display = window._fitUndo && window._fitUndo.ship === curShip ? '' : 'none';
    renderTplPanel();
  }
  function openFitModal() {
    if (!curShip) return;
    $q('modalRoot').innerHTML = `<div class="modal-ov" id="mov"><div class="modal fit-modal">
      <div class="modal-h"><b>🎯 최적 피팅 템플릿</b><span class="sub">${esc((DB.ships.find(s => s.slug === curShip) || {}).name || curShip)}</span><button class="modal-x" id="mx">✕</button></div>
      <div class="fit-body" id="fitBody"></div></div></div>`;
    $q('mx').onclick = closeModal;
    drawFitForm();
  }
  function pinListHTML() {
    const slots = enumSlots(); const pins = pinsOf();
    const n = slots.filter(x => pins.includes(x.id)).length;
    const rows = slots.map(x => {
      const cur = (x.id in build) ? build[x.id] : x.stock; const c = cur ? findComp(x.kind, cur) : null;
      const on = pins.includes(x.id);
      return `<button class="pin-row${on ? ' on' : ''}" data-pin="${esc(x.id)}"><span class="pin-ic">${on ? '🔒' : '🔓'}</span><span class="pin-t"><span class="fit-dim">${esc(x.label)}</span><br>${esc(c ? c.name : '— 비어 있음')}</span></button>`;
    }).join('');
    return `<details class="pin-box"${n ? ' open' : ''}><summary>📌 슬롯 하나만 고정하기 <b>${n ? n + '개 고정됨' : '(선택)'}</b></summary><div class="fit-dim" style="padding:4px 0">원하는 무기/모듈을 먼저 장착한 뒤, 아래에서 그 슬롯을 눌러 🔒로 만드세요. 그 슬롯은 그대로 두고 나머지를 추천해요.</div><div class="pin-list">${rows}</div></details>`;
  }
  function drawFitForm() {
    const body = $q('fitBody');
    const selected = selectedPreset();
    const profile = profileOf(selected);
    const modes = Object.entries(PROFILES[selected]).map(([k, p]) => `<button type="button" aria-pressed="${profile === k}" class="chip${profile === k ? ' on' : ''}" data-profile="${k}">${p[0]}</button>`).join('');
    const cards = Object.entries(PRESETS).map(([k, p]) => `<button class="fit-card${selected === k ? ' on' : ''}" data-p="${k}"><span class="ic">${p.ico}</span><b>${p.t}</b><span class="fit-dim">${p.d}</span></button>`).join('');
    const bud = [0, 50000, 200000, 500000, 1000000].map(v => `<button class="chip${opt.budget === v ? ' on' : ''}" data-b="${v}">${v ? nf(v / 1000) + 'k' : '무제한'}</button>`).join('');
    body.innerHTML = `
      <div class="sec-h">1. 어떤 취향으로 맞출까요?</div>
      <div class="fit-cards">${cards}</div>
      <div class="chips" style="padding:8px 0 0" aria-label="취향 세부 기준">${modes}</div>
      <div class="fit-dim">${PROFILES[selected][profile][1]}</div>
      ${selected === 'combat' ? `<div class="chips" style="padding:8px 0 0"><span class="grp-lbl">교전 거리</span>${Object.keys(RANGE_KO).map(k => `<button type="button" aria-pressed="${opt.range === k}" class="chip${opt.range === k ? ' on' : ''}" data-r="${k}">${RANGE_KO[k]}</button>`).join('')}</div>` : ''}
      <div class="sec-h">2. 구매 조건</div>
      <div class="chips" style="padding:0">${sysChipsHTML('data-fitsys')}</div>
      <div class="chips" style="padding:8px 0 0"><span class="grp-lbl">예산</span>${bud}<input id="fitBud" type="number" min="0" step="10000" placeholder="직접 입력 (aUEC)" value="${opt.budget && ![50000, 200000, 500000, 1000000].includes(opt.budget) ? opt.budget : ''}" style="width:160px"></div>
      <div class="fit-lock"><div class="fit-lock-h">🔒 이 부품은 그대로 두기</div><div class="fit-dim">누른 종류는 지금 장착한 부품을 바꾸지 않고, 나머지만 추천해요. (켜짐 = 🔒)</div><div class="chips" style="padding:6px 0 0">${['weapon', 'shield', 'power', 'cooler', 'qd', 'radar'].map(k => { const on = (opt.lock || []).includes(k); return `<button class="chip lk${on ? ' on' : ''}" data-lk="${k}">${on ? '🔒 ' : ''}${KIND_KO[k]}</button>`; }).join('')}</div>${pinListHTML()}</div>
      <label class="fit-chk"><input type="checkbox" id="fitBuy" ${opt.onlyBuy ? 'checked' : ''}> 선택한 지역에서 살 수 있는 부품만 (끄면 구매처 없는 부품도 후보)</label>
      <div class="fit-dim" style="margin-top:4px">예산은 지금 장착한 부품과 스톡 복귀를 제외한 구매 경로 합계예요. 예산을 정하면 가격을 모르는 신규 부품은 제외해요.</div>
      <div style="margin-top:12px"><button id="fitGo" class="fit-go">🎯 추천 만들기</button></div>
      <div id="fitRes"></div>`;
    body.querySelectorAll('.fit-card').forEach(b => b.onclick = () => { opt.preset = b.dataset.p; saveOpt(); if (RES) RES.sel = opt.preset; drawFitForm(); });
    body.querySelectorAll('[data-profile]').forEach(b => b.onclick = () => { (opt.profiles ||= {})[selected] = b.dataset.profile; saveOpt(); drawFitForm(); });
    bindSysChips('#fitBody [data-fitsys]', drawFitForm);
    body.querySelectorAll('[data-b]').forEach(b => b.onclick = () => { opt.budget = +b.dataset.b; saveOpt(); drawFitForm(); });
    body.querySelectorAll('[data-pin]').forEach(b => b.onclick = () => { const a = pinsOf(); const i = a.indexOf(b.dataset.pin); if (i >= 0) a.splice(i, 1); else a.push(b.dataset.pin); saveOpt(); drawFitForm(); const d = body.querySelector('.pin-box'); if (d) d.open = true; });
    body.querySelectorAll('[data-lk]').forEach(b => b.onclick = () => { const a = opt.lock = opt.lock || []; const i = a.indexOf(b.dataset.lk); if (i >= 0) a.splice(i, 1); else a.push(b.dataset.lk); saveOpt(); drawFitForm(); });
    body.querySelectorAll('[data-r]').forEach(b => b.onclick = () => { opt.range = b.dataset.r; saveOpt(); drawFitForm(); });
    $q('fitBud').oninput = e => {
      opt.budget = Math.max(0, Number.isFinite(e.target.valueAsNumber) ? e.target.valueAsNumber : 0);
      saveOpt();
      body.querySelectorAll('[data-b]').forEach(b => b.classList.toggle('on', +b.dataset.b === opt.budget));
      if (RES?.ship === curShip) drawResult();
    };
    $q('fitBuy').onchange = e => { opt.onlyBuy = e.target.checked; saveOpt(); if (RES) drawResult(); };
    $q('fitGo').onclick = runFit;
    if (RES && RES.ship === curShip) drawResult();
  }
  async function runFit() {
    const go = $q('fitGo'); go.disabled = true; go.textContent = '계산 중…';
    await loadShops();
    await new Promise(r => setTimeout(r, 30));
    if (go !== $q('fitGo')) return;
    if (!SHOPS && (opt.onlyBuy || opt.budget > 0)) {
      const msg = $q('fitRes');
      if (msg) msg.textContent = '구매처 데이터를 불러오지 못해 예산·구매 조건을 확인할 수 없습니다.';
      go.disabled = false; go.textContent = '🎯 다시 만들기';
      return;
    }
    const contextKey = fitContextKey();
    const slots = enumSlots();
    const baseBuild = Object.assign({}, build);
    const baseAsg = {}; for (const s of slots) baseAsg[s.id] = (s.id in build) ? build[s.id] : s.stock;
    const base0 = evalAsg(slots, baseAsg, baseBuild);
    const stockAsg = {}; for (const s of slots) stockAsg[s.id] = s.stock;
    const results = {};
    const t0 = performance.now();
    let done = 0;
    const keys = Object.keys(PRESETS), first = {};
    for (const k of keys) {
      go.textContent = `계산 중… (${++done}/${keys.length * 2})`;
      await new Promise(r => setTimeout(r, 0));
      if (go !== $q('fitGo') || contextKey !== fitContextKey()) { go.disabled = false; go.textContent = '🎯 다시 만들기'; return; }
      first[k] = optimize(slots, k, baseBuild, base0, baseAsg);
    }
    for (const k of keys) {
      go.textContent = `다듬는 중… (${++done}/${keys.length * 2})`;
      await new Promise(r => setTimeout(r, 0));
      if (go !== $q('fitGo') || contextKey !== fitContextKey()) { go.disabled = false; go.textContent = '🎯 다시 만들기'; return; }
      // 다른 취향의 결과도 시작점으로 써서 지역 최적에서 벗어난다
      const asg = optimize(slots, k, baseBuild, base0, baseAsg, keys.filter(x => x !== k).map(x => first[x]));
      const m = evalAsg(slots, asg, baseBuild);
      const items = itemsFromAsg(slots, asg, baseAsg);
      const plan = SHOPS ? buildPlan(items, opt.budget) : { stops: [], missing: items, total: 0, minTotal: 0 };
      const changes = slots.filter(s => curOf(s, asg) !== curOf(s, baseAsg)).map(s => ({ s, from: curOf(s, baseAsg), to: curOf(s, asg) }));
      results[k] = { asg, m, plan, changes, cost: costOf(slots, asg, baseAsg), issues: auditFit(slots, asg, baseAsg, m, plan, k) };
    }
    RES = { ship: curShip, contextKey, slots, baseAsg, baseBuild, base0, results, sel: selectedPreset(), ms: performance.now() - t0 };
    go.disabled = false; go.textContent = '🎯 다시 만들기';
    drawResult();
  }
  // Color tracks numeric direction only, not whether a metric's value is desirable.
  const dir = Object.fromEntries(['dps', 'pilot', 'turret', 'combat', 'hp', 'regen', 'em', 'ir', 't10', 'spool', 'cooldown', 'hop', 'twoHops', 'fuel', 'recovery', 'damagedDelay', 'downedDelay', 'absorption', 'span', 'finite'].map(k => [k, 1]));
  const seconds = v => v == null ? '—' : (Math.round(v * 10) / 10) + '초';
  const fuelUnit = v => v == null ? '—' : (v * 1e6).toFixed(2);
  const combatLabels = { dogfight: '거리·탄속 보정 화력', endurance: '보급 고려 화력 지표', crew: '거리 보정 팀 화력' };
  function deltaCell(k, a, b, fmtFn) {
    fmtFn = fmtFn || nf;
    if (a == null || b == null) return `<td>${b == null ? '—' : fmtFn(b)}</td>`;
    const d = b - a, rel = a ? d / a : 0;
    let cls = '';
    if (Math.abs(rel) > 0.005 && dir[k]) cls = d > 0 ? 'delta-up' : 'delta-down';
    return `<td class="${cls}">${fmtFn(b)}${Math.abs(rel) > 0.005 ? `<span class="fit-dim"> ${rel > 0 ? '+' : ''}${(rel * 100).toFixed(0)}%</span>` : ''}</td>`;
  }
  function drawResult() {
    const el = $q('fitRes'); if (!el || !RES) return;
    const { slots, base0, results, sel } = RES;
    const r = results[sel];
    const stale = resultStale();
    const blocked = stale || r.issues.length > 0;
    const profile = profileOf(sel);
    const rows = {
      combat: [[combatLabels[profile], 'combat', m => m.combat[profile], nf], ['파일럿 지속 DPS', 'pilot', m => m.pilot, nf], ['터렛 지속 DPS', 'turret', m => m.turret, nf],
        ['파일럿 탄속 차이 (m/s)', 'span', m => m.combat.span, nf], ['파일럿 실탄 무기 수', 'finite', m => m.combat.finite, nf], ['실드 HP', 'hp', m => m.hp, nf],
        ['10 Gm 1회 + 스풀', 'hop', m => m.hop, seconds]],
      stealth: [['비행 EM 추정', 'em', m => m.em, nf], ['비행 IR 추정', 'ir', m => m.ir, nf],
        ['파일럿 지속 DPS', 'pilot', m => m.pilot, nf], ['실드 HP', 'hp', m => m.hp, nf], ['10 Gm 1회 + 스풀', 'hop', m => m.hop, seconds]],
      travel: [['10 Gm 항행', 't10', m => m.t10, seconds], ['스풀', 'spool', m => m.spool, seconds], ['쿨다운', 'cooldown', m => m.cooldown, seconds],
        ['10 Gm 1회 + 스풀', 'hop', m => m.hop, seconds], ['10 Gm × 2 + 중간 쿨다운', 'twoHops', m => m.twoHops, seconds], ['연료 (µSCU/Gm)', 'fuel', m => m.fuel, fuelUnit], ['실드 HP', 'hp', m => m.hp, nf]],
      tank: [['실드 HP', 'hp', m => m.hp, nf], ['평균 물리 피해 흡수', 'absorption', m => m.absorption, v => v == null ? '—' : nf(100 * v) + '%'],
        ['실드 재생 HP/s', 'regen', m => m.regen, nf], ['피격 후 재생 지연', 'damagedDelay', m => m.damagedDelay, seconds],
        ['완파 후 재생 지연', 'downedDelay', m => m.downedDelay, seconds], ['8초 휴식 회복량', 'recovery', m => m.recovery, nf],
        ['10 Gm 1회 + 스풀', 'hop', m => m.hop, seconds]],
      balanced: [['파일럿 지속 DPS', 'pilot', m => m.pilot, nf], ['실드 HP', 'hp', m => m.hp, nf],
        ['8초 휴식 회복량', 'recovery', m => m.recovery, nf], ['10 Gm 1회 + 스풀', 'hop', m => m.hop, seconds], ['비행 EM 추정', 'em', m => m.em, nf]]
    }[sel];
    const cs = ['X', 'Y', 'Z'].filter(k => Number.isFinite(r.m.cs?.[k])).map(k => k + ' ' + nf(r.m.cs[k])).join(' · ');
    const note = {
      combat: '보정 화력은 선택 거리와 해당 세부 기준의 비교 점수로, 명중률이나 목표물 피해량 실측이 아니에요. 탄창 데이터가 없어 실탄 소진 시간은 계산하지 않아요. 퀀텀 드라이브는 10 Gm 1회 이동 시간으로 작게 반영해요.',
      stealth: `자동 배분으로 가동하는 부품의 정격치 기반 추정이며 스풀을 제외해요. 실제 탐지 거리가 아니에요.${cs ? ' 순정 방향별 CS: ' + cs + ' (부품을 바꿔도 그대로).' : ' 순정 방향별 CS 데이터 없음.'}${profileOf('stealth') === 'approach' ? ' 조용한 접근은 퀀텀을 쓰지 않으므로 드라이브는 그대로 둬요.' : ' 퀀텀 드라이브는 이동 시간으로 작게 반영해요(비행 중 방출은 계산에서 빼요).'}`,
      travel: '10 Gm 항행값은 데이터 기준입니다. 실제 경로의 정렬·대기·급유 시간은 제외하고 함선별 최대 항속거리는 계산하지 않아요.'
        + (r.changes.some(c => travelSupport(c.s)) ? ' 기존 실드·레이더를 유지하면 필수 계통이 켜지지 않아 지원 부품도 바꿨어요.' : ''),
      tank: '8초 동안 피격이 멈추고 실드가 완파되지 않았다고 가정해요. 회복량은 최대 HP를 넘지 않으며, 선체 장갑이나 생존 시간은 계산하지 않아요. 퀀텀 드라이브는 이동 시간으로 작게 반영해요.',
      balanced: '부품 수와 구매비에 감점을 두고, 성능이 비슷하면 낮은 EM을 우선해요. 남는 발전 핍에 따로 점수를 주지 않아요. 퀀텀 드라이브는 이동 시간으로 작게 반영해요.'
    }[sel];
    const tabs = Object.entries(PRESETS).map(([k, p]) => `<button class="chip${sel === k ? ' on' : ''}" data-t="${k}">${p.ico} ${p.t}</button>`).join('');
    const cmp = rows.map(([lbl, k, g, f]) => `<tr><td>${lbl}</td><td>${f(g(base0))}</td>${deltaCell(k, g(base0), g(r.m), f)}</tr>`).join('');
    const chg = r.changes.length ? r.changes.slice().sort((a, b) => {
      // 변경 리스트 오름차순: 부품 사이즈 → 이름
      const ca = findComp(a.s.kind, a.to), cb = findComp(b.s.kind, b.to);
      return (((ca && ca.size) || 0) - ((cb && cb.size) || 0)) || String((ca && ca.name) || '').localeCompare((cb && cb.name) || '', 'ko');
    }).map(c => {
      const a = findComp(c.s.kind, c.from), b = findComp(c.s.kind, c.to);
      const p = minPrice(c.to);
      return `<div class="fit-line"><span><span class="fit-dim">${esc(c.s.label)}</span><br>${esc(a ? a.name : '— 없음')} → <b>${esc(b ? b.name : '— 없음')}</b></span><span>${c.to === c.s.stock ? '<span class="fit-dim">스톡 복귀</span>' : (p != null ? '💰 ' + nf(p) : '<span class="warn">구매처 미확인</span>')}</span></div>`;
    }).join('') : '<div class="fit-dim">이 조건에서 추가 교체를 권하지 않아요.</div>';
    const heading = stale ? '다시 계산 필요' : blocked ? '조건을 통과한 추천 없음' : (r.changes.length ? '추천' : '현재 장착 유지');
    const headline = `<div class="fit-head${blocked ? ' is-blocked' : ''}" role="status">${PRESETS[sel].ico} <b>${PRESETS[sel].t} · ${PROFILES[sel][profile][0]}</b><br>${heading}${blocked ? '' : ` · ${r.changes.length}개 교체 · 💰 ${nf(r.plan.total)} aUEC${r.cost.unknown ? ` (+구매처 미확인 ${r.cost.unknown}개)` : ''}`}</div>`;
    el.innerHTML = `
      <div class="sec-h" style="margin-top:16px">3. 결과 <span class="fit-dim">(${Object.keys(PRESETS).length}개 취향 계산 ${Math.round(RES.ms)}ms)</span></div>
      <div class="chips" style="padding:0 0 8px">${tabs}</div>
      ${headline}
      ${stale ? '<div class="fit-note warn">장착·잠금·구매 조건이 바뀌었습니다. 추천을 다시 만드세요.</div>' : ''}
      ${!stale && r.issues.length ? `<div class="fit-note warn">⚠️ ${r.issues.map(esc).join(' ')} 예산이나 잠금을 바꾸고 다시 시험해 볼 수 있어요.</div>` : ''}
      ${!stale && sel === 'combat' ? radarNoteHTML(slots, r.asg, RES.baseAsg) : ''}
      ${blocked ? '' : `<table class="fit-cmp"><tr><th></th><th>현재 부품</th><th>${PRESETS[sel].t} 결과</th></tr>${cmp}</table>`}
      ${base0.powerMissing ? '<div class="fit-dim warn">현재 부품에도 자동 배분 기준 필수 계통 전력 부족이 있어요.</div>' : ''}
      <div class="fit-dim">현재와 결과 모두 동일한 자동 전력 배분으로 비교해요. 적용하면 수동 핍 배분은 자동으로 초기화돼요.</div>
      ${blocked ? '' : `<div class="fit-note">${PROFILES[sel][profile][1]} ${esc(note)}</div>`}
      ${blocked ? '' : `<div class="sec-h">바뀌는 부품 ${r.changes.length}개</div>
      <div class="fit-list">${chg}</div>
      <div class="sec-h">🛒 어디서 살까</div>
      <div class="fit-list">${SHOPS && (r.plan.stops.length || r.plan.missing.length) ? planHTML(r.plan) : (r.plan.missing.length ? '<div class="warn">구매처 데이터를 불러오지 못했습니다.</div>' : '<div class="fit-dim">새로 살 부품 없음.</div>')}</div>
      <div class="fit-note">${shopNote()}</div>`}
      <div class="fit-foot"><button id="fitApply" class="fit-go" title="이 빌드 적용">피팅 적용</button><button id="fitCopy" title="쇼핑 리스트 복사">목록 복사</button><button id="fitTpl">템플릿 저장</button></div>`;
    el.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { RES.sel = b.dataset.t; opt.preset = b.dataset.t; saveOpt(); drawFitForm(); });
    $q('fitApply').disabled = blocked || !r.changes.length;
    $q('fitTpl').disabled = blocked;
    $q('fitCopy').disabled = blocked || !(r.plan.stops.length || r.plan.missing.length);
    $q('fitApply').onclick = () => applyFit(r);
    $q('fitCopy').onclick = () => copyList(r);
    $q('fitTpl').onclick = () => {
      if (resultStale() || r.issues.length) return;
      const n = prompt('템플릿 이름', `${(DB.ships.find(x => x.slug === curShip) || {}).name || curShip} ${PRESETS[RES.sel].t}`);
      if (n !== null) { saveTpl(n, Object.assign({}, RES.baseBuild, r.asg)); $q('fitTpl').textContent = '✅ 저장됨'; }
    };
  }
  function applyFit(r) {
    if (resultStale() || r.issues.length || !r.changes.length) return;
    const m = evalAsg(RES.slots, r.asg, RES.baseBuild);
    if (auditFit(RES.slots, r.asg, RES.baseAsg, m, r.plan, RES.sel).length) return;
    window._fitUndo = { ship: curShip, build: Object.assign({}, build), pwr: JSON.parse(JSON.stringify(pwr)) };
    build = Object.assign({}, RES.baseBuild, r.asg);
    pwr = freshPwr();
    closeModal(); renderSlots(); updateStats();
    const st = $q('saveStatus'); if (st) st.textContent = `추천 빌드 적용됨 (${PRESETS[RES.sel].t}) — 💾 저장하면 보관돼요`;
  }
  function undoFit() {
    const u = window._fitUndo; if (!u || u.ship !== curShip) return;
    build = u.build; pwr = u.pwr; window._fitUndo = null;
    renderSlots(); updateStats();
    const st = $q('saveStatus'); if (st) st.textContent = '추천 적용을 되돌렸어요';
  }
  function copyList(r) {
    const ship = (DB.ships.find(s => s.slug === curShip) || {}).name || curShip;
    if (resultStale() || r.issues.length) return;
    const L = [`[${ship}] ${PRESETS[RES.sel].t} 피팅 — 구매 목록`];
    const ls = (a, b) => (((a.size || 0) - (b.size || 0)) || String(a.name || '').localeCompare(b.name || '', 'ko'));
    r.plan.stops.forEach((st, i) => { const T = SHOPS.terms[st.t]; L.push(`${i + 1}) ${T.n} (${T.sys} · ${T.loc}) ${nf(st.sub)} aUEC`); st.lines.slice().sort(ls).forEach(l => L.push(`   - ${l.name}${l.qty > 1 ? ' x' + l.qty : ''} ${nf(l.price * l.qty)}`)); });
    r.plan.missing.slice().sort(ls).forEach(m => L.push(`? ${m.name} x${m.qty} (구매처 미확인)`));
    L.push(`합계 ${nf(r.plan.total)} aUEC · ${SHOPS ? 'UEX·Cornerstone 제보 ' + SHOPS.meta.newestReport : '구매처 데이터 없음'}`);
    const txt = L.join('\n');
    const done = () => { $q('fitCopy').textContent = '✅ 복사됨'; };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, () => { prompt('복사하세요', txt); });
    else prompt('복사하세요', txt);
  }

  // ---------- 내 템플릿 (이름 붙여 저장) ----------
  const TPL_KEY = 'scfit:tpls';
  const tplAll = () => { try { return JSON.parse(localStorage.getItem(TPL_KEY) || '[]'); } catch (e) { return []; } };
  const tplWrite = a => { try { localStorage.setItem(TPL_KEY, JSON.stringify(a)); } catch (e) { /* ignore */ } };
  function saveTpl(name, b) {
    const ship = (DB.ships.find(x => x.slug === curShip) || {}).name || curShip;
    name = (name || '').trim() || `${ship} ${new Date().toISOString().slice(5, 10)}`;
    const a = tplAll(); a.push({ id: Date.now(), name, ship: curShip, build: b, savedAt: new Date().toISOString() });
    tplWrite(a); renderTplPanel();
    return name;
  }
  function renderTplPanel() {
    const el = $q('tplPanel'); if (!el) return;
    const mine = tplAll().filter(t => t.ship === curShip);
    el.innerHTML = (mine.length ? mine.map(t => `<div class="fit-line"><button class="chip" data-tapply="${t.id}" style="text-align:left;flex:1">📂 ${esc(t.name)}</button><button class="chip" data-tdel="${t.id}" title="삭제">✕</button></div>`).join('') : '<div class="fit-dim">저장된 템플릿 없음</div>')
      + `<button id="tplSave" style="width:100%;margin-top:6px" ${curShip ? '' : 'disabled'}>➕ 현재 빌드를 템플릿으로 저장</button>`;
    el.querySelectorAll('[data-tapply]').forEach(b => b.onclick = () => {
      const t = tplAll().find(x => String(x.id) === b.dataset.tapply); if (!t) return;
      window._fitUndo = { ship: curShip, build: Object.assign({}, build), pwr: JSON.parse(JSON.stringify(pwr)) };
      build = Object.assign({}, t.build); pwr = freshPwr(); renderSlots(); updateStats();
      const st = $q('saveStatus'); if (st) st.textContent = `템플릿 적용: ${t.name}`;
    });
    el.querySelectorAll('[data-tdel]').forEach(b => b.onclick = () => { tplWrite(tplAll().filter(x => String(x.id) !== b.dataset.tdel)); renderTplPanel(); });
    const sv = $q('tplSave'); if (sv) sv.onclick = () => { const n = prompt('템플릿 이름', ''); if (n !== null) saveTpl(n, Object.assign({}, build)); };
  }

  // ---------- 초기화 ----------
  function boot() {
    const b = $q('fitBtn'); if (!b) return;
    b.onclick = openFitModal;
    const u = $q('fitUndo'); if (u) u.onclick = undoFit;
    loadShops().then(() => { renderShopPanel(); });
    updateFitBtn();
  }
  window.SCFIT = { missWhy, enumSlots, evalAsg, optimize, auditFit, eligibleComponent, itemsFromAsg, combatMetrics, PROFILES, fitContextKey, radarVector, topRadars, combatRadarRules, radarNoteHTML, PRESETS, opt, loadShops, offers, buildPlan, openFitModal, get RES() { return RES; } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
