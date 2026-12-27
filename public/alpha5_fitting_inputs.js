// Read-only application of a version-pinned fitting input overlay. No fitting formulas here.
(function () {
  'use strict';
  const BASE_BUILD = '4.10.3-LIVE.13165946';
  const BASE_COMMIT = '997c6a2e221c432ab8dfd43cbbca640b4e2e8494';
  const BASE_SHA = '0003ad13b6910865631aa27e63ee3d08a7f90318ed202976340b0cc3e2abe4c2';
  const BUILD = '5.0.0-LIVE.13468618';
  const SOURCE_BUILD = '5.0.205.33738';
  const COMMIT = '05acfaa2defcbd29b984939bed91d561bf0e68f5';
  const URL = 'https://github.com/voidput/sc-gamedata-dumps/releases/tag/5.0.205.33738';
  const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
  const CLASS = /^[A-Za-z0-9_-]+$/;
  const TYPES = ['Physical','Energy','Distortion','Thermal','Biochemical','Stun'];
  const STOCK_SHA = 'e5ec0226bf03bf09dc6b0da00f00c6021d8c09a11886186edd2e1bb3ffbb27a1';
  const STOCK_SHIP = 'misc-razor-ex';
  const STOCK_SOURCE = 'https://api.fleetyards.net/v1/models/mrai-razor-ex/hardpoints/?scDataSource=live';
  const STOCK_GROUP = {cooler:'coolers',shieldgenerator:'shields',powerplant:'powerplants',radar:'radars',quantumdrive:'qds'};
  const CROSSCHECK = ['crosschecked_cycle','crosschecked_burst_only'];
  const GROUPS = ['weapons','shields','missiles','racks'];
  const POLARIS_RACKS = new Set(['lb','lt','rb','rt'].map(side=>`MRCK_S10_RSI_Polaris_Torpedo_${side}`));
  const MANDATORY = {
    weapons:['dps','alpha','rpm','sustain','cycleAlpha','dpsRaw','alphaRaw','dpsBy','alphaBy','modes'],
    shields:['hp','regen','downedDelay','damagedDelay','absorption'], missiles:['damage'], racks:['missiles'],
  };
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const obj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const num = v => Number.isFinite(v) && v >= 0;
  const sum = o => Object.values(o).reduce((a,b) => a+b,0);
  const close = (a,b) => Math.abs(a-b) <= .051;
  const dmg = o => obj(o) && Object.keys(o).length > 0 && Object.keys(o).every(k => TYPES.includes(k) && num(o[k]));
  const damageLabel = s => typeof s === 'string' && /^(?:(?:Phys|Ener|Dist|Therm|Bioc|Stun) \d+)(?:\+(?:Phys|Ener|Dist|Therm|Bioc|Stun) \d+)*$/.test(s);

  async function verifyHash(text, expected, crypto = globalThis.crypto) {
    if (!crypto?.subtle) return false;
    const bytes = new TextEncoder().encode(text);
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2,'0')).join('');
    return hash === expected;
  }
  // The display-only timestamp can change without new fitting data. Restore its reviewed
  // value in the first (flat) meta object, then hash every remaining byte unchanged.
  const BASE_GENERATED = /^(\{\"meta\": \{[^{}]*?\"generated\": \")[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z(\"\},)/;
  const verifiedBaseline = (text, crypto) => verifyHash(text.replace(BASE_GENERATED,(_, prefix, suffix) => prefix + '2026-12-16T00:10:03Z' + suffix),BASE_SHA,crypto);

  function validRow(group, entry, old) {
    if (!obj(entry) || !UUID.test(entry.id) || entry.size !== old.size || !obj(entry.fields)) return false;
    if (own(entry,'crosscheck') && (group!=='weapons' || !CROSSCHECK.includes(entry.crosscheck))) return false;
    const burstOnly = entry.crosscheck === 'crosschecked_burst_only';
    const f = entry.fields;
    const mandatory = burstOnly ? MANDATORY.weapons.filter(k => k!=='sustain') : MANDATORY[group];
    const allowed = group === 'weapons' ? mandatory.concat(['range','speed']) : mandatory;
    if (!mandatory.every(k => own(f,k)) || !Object.keys(f).every(k => allowed.includes(k))) return false;
    if (group === 'weapons') {
      const sustain = burstOnly ? old.sustain : f.sustain;
      if (!(num(sustain) && sustain>0) || (burstOnly && (old.capAmmo || old.capRegen || old.capCooldown
        || Object.keys(old.dpsRaw || {}).join()!=='Physical' || Object.keys(f.dpsRaw || {}).join()!=='Physical'
        || Object.keys(f.alphaRaw || {}).join()!=='Physical'))) return false;
      if (!['dps','alpha','rpm','cycleAlpha'].every(k => num(f[k]) && f[k]>0)
        || (own(f,'range') && !num(f.range)) || (own(f,'speed') && !num(f.speed))
        || !dmg(f.alphaRaw) || !dmg(f.dpsRaw) || !damageLabel(f.alphaBy) || !damageLabel(f.dpsBy)
        || !close(sum(f.alphaRaw),f.alpha) || !close(sum(f.dpsRaw),f.dps) || !close(f.cycleAlpha,f.alpha)
        || !Array.isArray(f.modes) || f.modes.length!==1 || !Array.isArray(old.modes) || old.modes.length!==1) return false;
      const m = f.modes[0], prior = old.modes[0];
      return obj(m) && Object.keys(m).every(k => ['name','rpm','alpha','alphaBy','dps','dpsBy','types'].includes(k))
        && (m.name===prior.name || (entry.crosscheck && prior.name==='Single' && m.name==='Sequence'))
        && Array.isArray(m.types) && Array.isArray(prior.types) && m.types.join('|')===prior.types.join('|')
        && ['rpm','alpha','alphaBy','dps','dpsBy'].every(k => m[k]===f[k]);
    }
    if (group === 'shields') {
      const a = f.absorption;
      return ['hp','regen','downedDelay','damagedDelay'].every(k => num(f[k])) && obj(a)
        && Object.keys(a).length===TYPES.length && TYPES.every(k => {
          const r = a[k];
          return obj(r) && Object.keys(r).length===2 && num(r.Minimum) && num(r.Maximum) && r.Minimum<=r.Maximum && r.Maximum<=1;
        });
    }
    if (group === 'racks') return POLARIS_RACKS.has(old.class) && old.size===10 && old.msize===10
      && !own(old,'capacity') && old.missiles===8 && f.missiles===7;
    return num(f.damage) && dmg(entry.damageByType) && close(sum(entry.damageByType),f.damage);
  }

  function applyVerified(db, overlay) {
    const m = overlay?.meta, patch = overlay?.groups;
    if (db?.meta?.gameVersion !== BASE_BUILD || db.meta.sourceCommit !== BASE_COMMIT
        || m?.schema !== 3 || m.baseBuild !== BASE_BUILD || m.baseCommit !== BASE_COMMIT || m.baseDbSha256 !== BASE_SHA
        || m.build !== BUILD || m.sourceBuild !== SOURCE_BUILD || m.commit !== COMMIT || m.url !== URL
        || !obj(patch) || Object.keys(patch).length !== GROUPS.length) return db;
    const next = {...db};
    for (const group of GROUPS) {
      const existing = db[group], set = patch[group];
      if (!Array.isArray(existing) || !obj(set) || !Object.keys(set).length || m.counts?.[group]!==Object.keys(set).length || (group==='racks' && Object.keys(set).length!==POLARIS_RACKS.size)) return db;
      const byClass = new Map(existing.map(row => [row.class, row]));
      if (byClass.size !== existing.length) return db;
      for (const [cls, entry] of Object.entries(set)) {
        const old = byClass.get(cls);
        if (!CLASS.test(cls) || !old || !validRow(group,entry,old)) return db;
      }
      next[group] = existing.map(row => {
        if (!own(set,row.class)) return row;
        const entry = set[row.class];
        const source = {build:BUILD,id:entry.id};
        if (entry.crosscheck) source.crosscheck = entry.crosscheck;
        if (group === 'missiles') source.damageByType = entry.damageByType;
        return {...row,...entry.fields,alpha5Input:source};
      });
    }
    const burstOnly = next.weapons.filter(w=>w.alpha5Input?.crosscheck==='crosschecked_burst_only').length;
    return {...next,meta:{...db.meta,fittingInputsAlpha5:{build:BUILD,sourceBuild:SOURCE_BUILD,url:URL,counts:m.counts,burstOnly,
      stockSlots:validStockSpec(db,overlay.stockSlots) ? overlay.stockSlots : null}}};
  }

  function validStockSpec(db, spec) {
    if (spec?.baseSha256!==STOCK_SHA || spec.ship!==STOCK_SHIP || spec.source!==STOCK_SOURCE
        || !Array.isArray(spec.ports) || spec.ports.length!==6 || new Set(spec.ports.map(p=>p?.id)).size!==6) return false;
    return spec.ports.every(p=>obj(p) && UUID.test(p.id) && /^hardpoint_[a-z_]+$/.test(p.port) && own(STOCK_GROUP,p.category)
      && p.size===1 && CLASS.test(p.from) && CLASS.test(p.to) && p.from!==p.to && typeof p.name==='string'
      && db[STOCK_GROUP[p.category]]?.some(c=>c.class.toLowerCase()===p.to && c.size===p.size && c.name===p.name));
  }

  async function applyStockSlots(data, raw, db, crypto) {
    const spec = db?.meta?.fittingInputsAlpha5?.stockSlots;
    if (!spec || !Array.isArray(data?.slots)) return data;
    try {
      if (!await verifyHash(raw,STOCK_SHA,crypto)) return data;
      const map = new Map();
      for (const p of spec.ports) {
        const found = data.slots.filter(s=>s.slug===spec.ship && s.port?.id===p.id);
        if (found.length!==1) return data;
        const h = found[0].port;
        if (h.name!==p.port || h.category!==p.category || h.source!=='game_files' || h.maxSize!==p.size || h.component?.scKey!==p.from) return data;
        map.set(found[0],{...found[0],port:{...h,component:{...h.component,scKey:p.to,name:p.name}}});
      }
      return {...data,alpha5StockShip:spec.ship,slots:data.slots.map(s=>map.get(s)||s)};
    } catch (_) { return data; }
  }

  async function apply(db, rawBaseline, overlay) {
    if (!overlay) return db;
    try { return await verifiedBaseline(rawBaseline) ? applyVerified(db,overlay) : db; }
    catch (_) { return db; }
  }
  const api = {apply,applyVerified,verifiedBaseline,applyStockSlots};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else window.alpha5FittingInputs = api;
}());
