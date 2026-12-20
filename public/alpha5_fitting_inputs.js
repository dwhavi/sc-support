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
  const GROUPS = ['weapons','shields','missiles'];
  const MANDATORY = {
    weapons:['dps','alpha','rpm','sustain','cycleAlpha','dpsRaw','alphaRaw','dpsBy','alphaBy','modes'],
    shields:['hp','regen','downedDelay','damagedDelay','absorption'], missiles:['damage'],
  };
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const obj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const num = v => Number.isFinite(v) && v >= 0;
  const sum = o => Object.values(o).reduce((a,b) => a+b,0);
  const close = (a,b) => Math.abs(a-b) <= .051;
  const dmg = o => obj(o) && Object.keys(o).length > 0 && Object.keys(o).every(k => TYPES.includes(k) && num(o[k]));
  const damageLabel = s => typeof s === 'string' && /^(?:(?:Phys|Ener|Dist|Therm|Bioc|Stun) \d+)(?:\+(?:Phys|Ener|Dist|Therm|Bioc|Stun) \d+)*$/.test(s);

  async function verifiedBaseline(text, crypto = globalThis.crypto) {
    if (!crypto?.subtle) return false;
    const bytes = new TextEncoder().encode(text);
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2,'0')).join('');
    return hash === BASE_SHA;
  }

  function validRow(group, entry, old) {
    if (!obj(entry) || !UUID.test(entry.id) || entry.size !== old.size || !obj(entry.fields)) return false;
    const f = entry.fields;
    const mandatory = MANDATORY[group];
    const allowed = group === 'weapons' ? mandatory.concat(['range','speed']) : mandatory;
    if (!mandatory.every(k => own(f,k)) || !Object.keys(f).every(k => allowed.includes(k))) return false;
    if (group === 'weapons') {
      if (!['dps','alpha','rpm','sustain','cycleAlpha'].every(k => num(f[k]) && f[k]>0)
        || (own(f,'range') && !num(f.range)) || (own(f,'speed') && !num(f.speed))
        || !dmg(f.alphaRaw) || !dmg(f.dpsRaw) || !damageLabel(f.alphaBy) || !damageLabel(f.dpsBy)
        || !close(sum(f.alphaRaw),f.alpha) || !close(sum(f.dpsRaw),f.dps) || !close(f.cycleAlpha,f.alpha)
        || !Array.isArray(f.modes) || f.modes.length!==1 || !Array.isArray(old.modes) || old.modes.length!==1) return false;
      const m = f.modes[0], prior = old.modes[0];
      return obj(m) && Object.keys(m).every(k => ['name','rpm','alpha','alphaBy','dps','dpsBy','types'].includes(k))
        && m.name===prior.name && Array.isArray(m.types) && Array.isArray(prior.types) && m.types.join('|')===prior.types.join('|')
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
    return num(f.damage) && dmg(entry.damageByType) && close(sum(entry.damageByType),f.damage);
  }

  function applyVerified(db, overlay) {
    const m = overlay?.meta, patch = overlay?.groups;
    if (db?.meta?.gameVersion !== BASE_BUILD || db.meta.sourceCommit !== BASE_COMMIT
        || m?.schema !== 1 || m.baseBuild !== BASE_BUILD || m.baseCommit !== BASE_COMMIT || m.baseDbSha256 !== BASE_SHA
        || m.build !== BUILD || m.sourceBuild !== SOURCE_BUILD || m.commit !== COMMIT || m.url !== URL
        || !obj(patch) || Object.keys(patch).length !== GROUPS.length) return db;
    const next = {...db};
    for (const group of GROUPS) {
      const existing = db[group], set = patch[group];
      if (!Array.isArray(existing) || !obj(set) || !Object.keys(set).length || m.counts?.[group]!==Object.keys(set).length) return db;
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
        if (group === 'missiles') source.damageByType = entry.damageByType;
        return {...row,...entry.fields,alpha5Input:source};
      });
    }
    return {...next,meta:{...db.meta,fittingInputsAlpha5:{build:BUILD,sourceBuild:SOURCE_BUILD,url:URL,counts:m.counts}}};
  }

  async function apply(db, rawBaseline, overlay) {
    if (!overlay) return db;
    try { return await verifiedBaseline(rawBaseline) ? applyVerified(db,overlay) : db; }
    catch (_) { return db; }
  }
  const api = {apply,applyVerified,verifiedBaseline};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else window.alpha5FittingInputs = api;
}());
