// FlorrDpsCal Live: a read-only overlay for florr.io.
// It only READS the game's memory to see mob health, positions and your petals, then draws labels.
// It never writes memory, never sends keys or clicks, and never touches network traffic.
(() => {
  'use strict';
  if (window.__FLL && window.__FLL.stop) window.__FLL.stop(); else if (window.__FLL) return;
  let stopped = false; window.__FLL = {stop(){ stopped = true; cv.remove(); hud.remove(); if (engine) engine.remove(); }};

  // ---- Memory layout for game build cf6185d2 (found by reading the client; changes every game update) ----
  const BUILD = 'cf6185d2dc13ee53eb001bc77cf608c2106c6e61';
  const L = {worldPointer:6373888, table:1504, segments:64, slots:512, stride:408, handle:28,
    basic:64, position:68, petal:72, player:76, size:80, health:84, mob:100,
    controllerCount:876, controllers:884, controlledRecord:96, owner:148,
    metadata:5280080, metadataStride:1384, rarityTable:4473148, petalMetadata:5769008, petalStride:40,
    loadoutCount:4703220, loadoutSlots:4703340,
    // Talents: owned-talent bitset (bit = talent id), 'talents received' flag, player level, talent table (stride 56, name ptr at +0, TP cost at +16).
    talentBits:5138872, talentLoaded:5145992, level:5145836, talentMeta:5700160, talentStride:56, talentCount:112};
  // The game's talent names (prefix + tier number) mapped to the calculator's talent keys. Others (crafting, salvaging, rigid_body) don't affect DPS.
  const TA = {inventory:'load', health:'hp', luck:'luck', medic:'med', summoner:'sum', reload:'rl', body_damage:'se', petal_rotation:'rot', reach:'reach',
    second_chance:'sc', magnetism:'mag', body_toxicity:'tox', poison:'pois', concentrated_poison:'cp', duplicator:'dup', antennae:'ant', petal_health:'ph'};
  const RAR = ['Common','Unusual','Rare','Epic','Legendary','Mythic','Ultra','Super','Eternal','Unique'];
  const HP = window.__FLL_HP || {};
  const norm = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
  const HPN = Object.fromEntries(Object.entries(HP).map(([k, v]) => [norm(k), {name:k, hp:v}]));
  // The game's internal mob names (e.g. beetle_hel, fire_ant_soldier) mapped to the calculator's names.
  const MA = {centipede:'Centipede (segment)', centipede_body:'Centipede (segment)', centipede_evil:'Jungle Centipede (segment)', centipede_evil_body:'Jungle Centipede (segment)',
    centipede_desert:'Desert Centipede (segment)', centipede_desert_body:'Desert Centipede (segment)', centipede_hel:'Hel Centipede (segment)', centipede_hel_body:'Hel Centipede (segment)',
    ladybug_dark:'Jungle Ladybug', leafbug_shiny:'Golden Leafbug', leech_body:'Leech', worm_guts:'Worm', dummy:'Target Dummy'};
  function mobInfo(type){
    if (!type) return null;
    if (MA[type]) return HP[MA[type]] ? {name: MA[type], hp: HP[MA[type]]} : {name: MA[type], hp: null};
    const p = type.split('_');
    for (let k = 0; k < p.length; k++){ const c = HPN[norm(p.slice(p.length - k).concat(p.slice(0, p.length - k)).join(''))]; if (c) return c; }
    return null;
  }
  // Loot rule: deal at least 15% of the mob's health AND be in the top 4 contributors (Common–Ultra),
  // or at least 1% and top 25 for Super and up. If 25 or fewer flowers contribute to a Super+ boss, all of them qualify.
  // You must be within ~2000 units when it dies; your contribution resets if you respawn or go 60s without hitting it.
  const lootPct = r => r >= 7 ? 1 : 15, topN = r => r >= 7 ? 25 : 4, LOOT_RANGE = 2000, RESET_MS = 60000;

  // ---- Reader: read-only views over WebAssembly memory ----
  class Reader {
    constructor(mem){ this.mem = mem; this.refresh(); }
    refresh(){ const b = this.mem.buffer; this.buf = b; this.n = b.byteLength; this.d = new DataView(b); this.u = new Uint32Array(b); }
    ok(p, n=4){ return Number.isInteger(p) && p >= 4 && p <= this.n - n && (p & 3) === 0; }
    w(p){ return this.ok(p) ? this.u[p >>> 2] : 0; }
    str(p, lim=48){ if (!p || p + lim > this.n) return null; let s = '';
      for (let i = 0; i < lim; i++){ const c = this.d.getUint8(p + i); if (!c) return s || null; if (c < 32 || c > 126) return null; s += String.fromCharCode(c); } return null; }
    valid(){ return this.str(383365,16) === 'common' && this.str(395988,16) === 'none' && this.w(L.rarityTable) === 383365; }
    comp(e, off, size){ const p = this.w(e + off); return p && this.ok(p, size) && this.w(p) === e ? p : 0; }
    pos(p){ if (!p || this.d.getUint8(p + 352) !== 1) return null;
      const x = this.d.getFloat64(p + 360, true), y = this.d.getFloat64(p + 368, true);
      return Number.isFinite(x) && Number.isFinite(y) ? {x, y} : null; }
    radius(sz){ if (!sz) return null; const r = this.d.getFloat32(sz + 16, true); return Number.isFinite(r) && r > 0 && r < 10000 ? r : null; }
    // Your equipped petals (top row): {type, rarity} byte pairs; names come from the client's petal table.
    loadout(){
      if (this.mem.buffer !== this.buf) this.refresh();
      const n = this.w(L.loadoutCount); if (n < 1 || n > 10 || this.w(L.petalMetadata) !== 395988) return null;
      const out = [];
      for (let i = 0; i < n; i++){
        const id = this.d.getUint8(L.loadoutSlots + i * 2), r = this.d.getUint8(L.loadoutSlots + i * 2 + 1);
        if (!id){ out.push(null); continue; } if (id > 119 || r > 9) return null;
        const name = this.str(this.w(L.petalMetadata + id * L.petalStride)); if (!name) return null;
        out.push([name, r]);
      }
      return out;
    }
    // Your level and talents, read from the game. Returns null until the game has received them.
    talents(){
      if (this.mem.buffer !== this.buf) this.refresh();
      if (this.d.getUint8(L.talentLoaded) !== 1 || this.str(this.w(L.talentMeta)) !== 'none') return null;
      const lvl = this.w(L.level); if (lvl < 1 || lvl > 1000) return null;
      const tal = {}, owned = [];
      for (let i = 1; i < L.talentCount; i++){
        if (!((this.d.getUint8(L.talentBits + (i >> 3)) >> (i & 7)) & 1)) continue;
        const n = this.str(this.w(L.talentMeta + i * L.talentStride)); if (!n) return null;
        owned.push(n); const k = TA[n.replace(/\d+$/, '')]; if (k) tal[k] = (tal[k] || 0) + 1;
      }
      return {lvl, tal, owned};
    }
    sample(){
      if (this.mem.buffer !== this.buf) this.refresh();
      const world = this.w(L.worldPointer); if (!world || !this.ok(world, L.table + L.segments * 4)) return null;
      let me = 0; const cc = this.w(world + L.controllerCount);
      if (cc > 0 && cc <= 32){ const list = this.w(world + L.controllers), c = list && this.w(list); if (c && this.ok(c, 108)) me = this.w(c + L.controlledRecord); }
      const mobs = [], petals = [], players = []; let player = null;
      for (let s = 0; s < L.segments; s++){
        const base = this.w(world + L.table + s * 4); if (!base || !this.ok(base, L.slots * L.stride)) continue;
        for (let k = 0; k < L.slots; k++){
          const e = base + k * L.stride, id = this.w(e + L.handle);
          if (id < 32768 || (id & 32767) !== s * 512 + k || this.w(e) !== world) continue;
          const h = this.comp(e, L.health, 15), p = this.comp(e, L.position, 376); if (!p) continue;
          const mob = this.comp(e, L.mob, 16), pet = this.comp(e, L.petal, 33), pl = this.comp(e, L.player, 24);
          const at = this.pos(p); if (!at) continue;
          if (pl){ const f = {...at, id, addr: e, me: e === me, r: this.radius(this.comp(e, L.size, 68)) || 25}; players.push(f); if (f.me) player = f; continue; }
          if (pet){ const o = this.w(e + L.owner); if (o) petals.push({...at, owner: o}); continue; }
          if (mob && h){
            const typeId = this.d.getUint8(mob + 13), rar = this.d.getUint8(mob + 14);
            let type = null; if (typeId >= 1 && typeId <= 84){ const m = L.metadata + typeId * L.metadataStride; if (this.d.getUint8(m + 4) === typeId) type = this.str(this.w(m)); }
            mobs.push({id, addr: e, type, rar: rar <= 9 ? rar : null, x: at.x, y: at.y,
              r: this.radius(this.comp(e, L.size, 68)) || 30, hp: this.d.getUint8(h + 12) / 255});
          }
        }
      }
      return {player, players, mobs, petals, me};
    }
  }

  // ---- Damage tracking per mob, split between the players hitting it ----
  // The client only knows each mob's health as a fraction (1/255 steps), not who dealt it. So each drop is
  // credited to the flowers whose petals (or bodies) are touching the mob at that moment, split evenly.
  // Drops with nobody touching (poison, lightning) go to whoever touched it in the last 3 seconds.
  const WINDOW = 3000, track = new Map(), kills = []; window.__FLL_KILLS = kills;   // kills: for testing
  function markDead(s, t){ if (s.deadAt) return; s.deadAt = t;
    if (s.firstMine && s.maxHp) kills.push({mob: s.info && s.info.name, rar: s.m.rar, fightS: +((t - s.firstMine) / 1000).toFixed(2), share: +s.mine.toFixed(3),
      players: [...s.by.keys()].filter(o => o !== '?').length, avg: Math.round(s.mine * s.maxHp / Math.max(.25, (t - s.firstMine) / 1000)), calc: calc && Math.round(calc.dps), solo: s.by.size === 1}); }
  function update(snap, t){
    const seen = new Set(), meAddr = snap.me;
    for (const m of snap.mobs){
      const key = m.id + ':' + m.addr; seen.add(key);
      let s = track.get(key);
      const info = mobInfo(m.type);
      if (!s){ s = {first: t, startHp: m.hp, last: m.hp, by: new Map(), hits: [], lastHit: 0, recent: [], recentAt: 0, info,
        maxHp: info && info.hp && m.rar !== null ? info.hp[m.rar] : null}; track.set(key, s); }
      s.m = m; s.t = t; if (m.hp <= 0) markDead(s, t); else s.deadAt = 0;
      // who is touching it now
      const reach = m.r + 45, touching = new Set();
      for (const p of snap.petals) if (Math.hypot(p.x - m.x, p.y - m.y) <= reach) touching.add(p.owner);
      for (const f of snap.players) if (Math.hypot(f.x - m.x, f.y - m.y) <= m.r + f.r + 10) touching.add(f.addr);
      if (touching.size){ s.recent = [...touching]; s.recentAt = t; }
      const drop = s.last - m.hp;
      if (drop > 0.0001){
        const who = touching.size ? [...touching] : t - s.recentAt <= 3000 ? s.recent : ['?'];
        for (const o of who){
          const c = s.by.get(o) || {dmg: 0, last: 0};
          c.dmg += drop / who.length; c.last = t; s.by.set(o, c);
          if (o === meAddr){ s.hits.push([t, drop / who.length]); s.lastHit = t; if (!s.firstMine) s.firstMine = t; s.mine = (s.mine || 0) + drop / who.length; }
        }
      }
      // 60 s without damage resets a contribution
      for (const [o, c] of s.by) if (t - c.last > RESET_MS) s.by.delete(o);
      s.last = m.hp;
      s.hits = s.hits.filter(h => t - h[0] <= WINDOW);
    }
    // A killing hit often removes the mob before its health reads 0: if a mob you were hitting vanishes up close, count it as killed
    // and credit its last health to whoever touched it last.
    for (const [k, s] of track){ if (seen.has(k)) continue;
      if (!s.deadAt && s.last > 0 && t - s.recentAt < 1000 && snap.player && Math.hypot(snap.player.x - s.m.x, snap.player.y - s.m.y) < 1200){
        const who = s.recent.length ? s.recent : ['?'];
        for (const o of who){ const c = s.by.get(o) || {dmg: 0, last: 0}; c.dmg += s.last / who.length; c.last = t; s.by.set(o, c);
          if (o === meAddr){ s.hits.push([t, s.last / who.length]); s.lastHit = t; s.mine = (s.mine || 0) + s.last / who.length; } }
        s.last = 0; s.m = {...s.m, hp: 0}; markDead(s, t);
      }
      if (t - s.t > 5000) track.delete(k); }
  }
  function stats(s, t, snap){
    // Rate over your recent hits; once the mob is dead, measure up to the kill instead of 'now'.
    const end = s.deadAt || t, span = Math.max(500, Math.min(WINDOW, end - (s.hits[0] ? s.hits[0][0] : end)));
    const rate = s.hits.reduce((a, h) => a + h[1], 0) / (span / 1000);      // your health fraction per second
    const dps = s.maxHp ? rate * s.maxHp : null;
    // Whole-fight average: everything you dealt / time from your first hit to the kill (or now).
    const fightS = s.firstMine ? Math.max(.25, ((s.deadAt || t) - s.firstMine) / 1000) : 0, avg = s.maxHp && fightS ? (s.mine || 0) * s.maxHp / fightS : null;
    const r = s.m.rar !== null ? s.m.rar : 0, lp = lootPct(r) / 100, n = topN(r);
    const list = [...s.by].filter(([o]) => o !== '?').sort((a, b) => b[1].dmg - a[1].dmg);
    const mine = s.by.get(snap.me), share = mine ? mine.dmg : 0, rank = mine ? list.findIndex(([o]) => o === snap.me) + 1 : 0;
    const freeloot = r >= 7 && list.length <= 25;
    const inTop = rank > 0 && (rank <= n || freeloot);
    const enough = share >= lp - 1e-6;
    const dist = snap.player ? Math.hypot(snap.player.x - s.m.x, snap.player.y - s.m.y) : Infinity;
    const toLoot = enough ? 0 : rate > 0 ? (lp - share) / rate : Infinity;
    // total damage from everyone, to estimate kill time
    const kill = (s.allRate || rate) > 0 ? s.m.hp / Math.max(rate, s.allRate || 0) : Infinity;
    return {rate, dps, avg, fightS, lp, n, share, rank, players: list.length, freeloot, inTop, enough, lootable: enough && inTop && dist <= LOOT_RANGE,
      dist, toLoot, kill, list, sure: s.startHp >= 0.999};
  }
  // everyone's damage rate on a mob (for kill time)
  function allRates(t){ for (const s of track.values()){ if (!s.prev){ s.prev = [[t, s.m.hp]]; continue; }
    s.prev.push([t, s.m.hp]); s.prev = s.prev.filter(p => t - p[0] <= WINDOW);
    const a = s.prev[0], span = (t - a[0]) / 1000; s.allRate = span > .4 ? Math.max(0, (a[1] - s.m.hp) / span) : 0; } }

  // ---- Calculator engine: the real FlorrDpsCal running in a hidden sandboxed frame ----
  let engine = null, talents = null, engineReady = false, reqId = 0, calcKey = '', calc = null, pending = false, reqMeta = null, sentAt = 0;
  function startEngine(){
    const base = document.documentElement.dataset.fllBase; if (!base || engine) return;
    engine = document.createElement('iframe'); engine.src = base + 'engine.html?debug';
    engine.style.cssText = 'position:fixed;width:1px;height:1px;left:-10px;top:-10px;border:0;opacity:0;pointer-events:none';
    document.body.append(engine);
    addEventListener('message', e => {
      const d = e.data; if (!d || d.fll !== 1 || e.source !== engine.contentWindow) return;
      if (d.ready){ engineReady = true; calcKey = ''; return; }
      if (d.id === reqId){ calc = Object.assign(d, reqMeta); pending = false; }
    });
  }
  function askEngine(slots, mob, rar){
    if (!engineReady || !slots) return;
    if (pending && performance.now() - sentAt > 3000) pending = false;   // engine didn't answer: ask again
    const key = JSON.stringify([slots, mob, rar, cfg.code || '', talents]); if (key === calcKey || pending) return;
    calcKey = key; pending = true; sentAt = performance.now(); reqId++; reqMeta = {reqMob: mob, reqRar: rar};
    engine.contentWindow.postMessage({fll: 1, id: reqId, slots, mob, rar, code: cfg.code || '', ...(talents ? {lvl: talents.lvl, tal: talents.tal} : {})}, '*');
  }

  // ---- Overlay ----
  const cv = document.createElement('canvas');
  cv.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483646';
  const hud = document.createElement('div');
  hud.style.cssText = 'position:fixed;left:10px;bottom:10px;z-index:2147483647;font:12px/1.4 system-ui,sans-serif;color:#fff;background:rgba(0,0,0,.55);padding:6px 9px;border-radius:8px;user-select:none';
  const cfg = (() => { try { return JSON.parse(localStorage.getItem('fll-cfg')) || {}; } catch { return {}; } })();
  cfg.scale = cfg.scale || 1; cfg.on = cfg.on !== false;
  const save = () => { try { localStorage.setItem('fll-cfg', JSON.stringify(cfg)); } catch {} };
  hud.innerHTML = '<b>FlorrDpsCal Live</b> <span data-fll="s"></span><div style="margin-top:4px;display:flex;gap:4px">' +
    ['on','−','+','build'].map(b => `<button data-b="${b}" style="font:inherit;padding:0 7px;border-radius:5px;border:0;cursor:pointer">${b === 'on' ? 'hide' : b === 'build' ? 'talents' : b}</button>`).join('') +
    '</div><div data-fll="c" style="margin-top:4px;opacity:.9"></div>';
  hud.addEventListener('click', e => { const b = e.target.dataset && e.target.dataset.b; if (!b) return;
    if (b === 'build'){
      const v = prompt('Paste your FlorrDpsCal share link (it carries your talents and level). Leave empty to clear.', cfg.code || '');
      if (v !== null){ cfg.code = v.trim(); calcKey = ''; } save(); return; }
    if (b === 'on'){ cfg.on = !cfg.on; e.target.textContent = cfg.on ? 'hide' : 'show'; }
    else cfg.scale = Math.max(.3, Math.min(3, cfg.scale * (b === '+' ? 1.1 : 1 / 1.1)));
    save(); });
  const ctx = cv.getContext('2d');
  const fmt = n => n >= 1e9 ? (n / 1e9).toFixed(2) + 'b' : n >= 1e6 ? (n / 1e6).toFixed(2) + 'm' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : Math.round(n) + '';
  const ft = s => !isFinite(s) ? '—' : s < 60 ? s.toFixed(1) + 's' : Math.floor(s / 60) + 'm ' + Math.round(s % 60) + 's';
  function pill(x, y, lines){
    ctx.font = '600 13px system-ui,sans-serif';
    const w = Math.max(...lines.map(l => ctx.measureText(l[0]).width)) + 16, h = lines.length * 17 + 8;
    ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.beginPath(); ctx.roundRect(x - w / 2, y, w, h, 7); ctx.fill();
    lines.forEach((l, i) => { ctx.fillStyle = l[1] || '#fff'; ctx.textAlign = 'center'; ctx.fillText(l[0], x, y + 17 + i * 17); });
  }
  function draw(snap, t){
    const W = innerWidth, H = innerHeight, dpr = devicePixelRatio || 1;
    if (cv.width !== W * dpr || cv.height !== H * dpr){ cv.width = W * dpr; cv.height = H * dpr; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    if (!cfg.on || !snap || !snap.player) return;
    // Camera: your flower sits at the centre of the screen. Scale is an estimate you can tune with −/+.
    const k = Math.max(W / 1920, H / 1080) * cfg.scale;
    for (const s of track.values()){
      if (!s.lastHit || t - s.lastHit > 6000 || (t - s.t > 300 && !s.deadAt) || (s.deadAt && t - s.deadAt > 2000)) continue;
      const m = s.m, st = stats(s, t, snap), x = W / 2 + (m.x - snap.player.x) * k, y = H / 2 + (m.y - snap.player.y) * k + m.r * k + 8;
      if (x < -100 || x > W + 100 || y < -100 || y > H + 100) continue;
      const name = (s.info ? s.info.name : m.type || 'Mob') + (m.rar !== null ? ' · ' + RAR[m.rar] : '');
      const pct = v => (v * 100).toFixed(v < .1 ? 1 : 0) + '%';
      const lines = [[name, '#ddd'],
        s.deadAt && st.avg !== null ? ['Your DPS ' + fmt(st.avg) + ' (avg over ' + st.fightS.toFixed(1) + 's)'] :
        [st.dps !== null ? 'Your DPS ' + fmt(st.dps) : 'Your DPS ' + (st.rate * 100).toFixed(1) + '%/s'],
        ...(calc && calc.dps && s.info && calc.reqMob === s.info.name && calc.reqRar === m.rar ? [['Calculated ' + fmt(calc.dps) + ((s.deadAt ? st.avg : st.dps) ? ' · live ' + Math.round((s.deadAt ? st.avg : st.dps) / calc.dps * 100) + '%' : ''), '#c9b8ff']] : []),
        ['You dealt ' + pct(st.share) + (st.rank ? ' · #' + st.rank + ' of ' + st.players : '')]];
      if (st.lootable) lines.push(['✓ Lootable', '#7dff9a']);
      else {
        const why = !st.enough ? 'Loot in ' + ft(st.toLoot) + ' (need ' + pct(st.lp) + ')' :
          !st.inTop ? 'Not top ' + st.n + ' yet' : 'Too far: ' + Math.round(st.dist) + ' / ' + LOOT_RANGE;
        lines.push([why, '#ffd27a']);
      }
      lines.push(s.deadAt ? ['Killed', '#ff9a9a'] : ['Dies in ' + ft(st.kill)]);
      if (st.players > 1){
        for (const [o, c] of st.list.slice(0, Math.min(5, st.n))){ lines.push([(o === snap.me ? 'You' : 'Player') + ' ' + pct(c.dmg), o === snap.me ? '#9fd8ff' : '#bbb']); }
        if (st.freeloot) lines.push(['Freeloot: ≤25 flowers', '#7dff9a']);
      }
      if (!st.sure) lines.push(['started below full health: estimate', '#aaa']);
      pill(x, y, lines);
    }
  }

  // ---- Main loop ----
  let reader = null, status = 'waiting for the game…';
  function connect(){
    if (window.versionHash && window.versionHash !== BUILD){ status = 'game updated — needs new offsets'; return false; }
    const asm = window.Module && window.Module.asm; if (!asm) return false;
    const mem = Object.values(asm).find(v => v instanceof WebAssembly.Memory); if (!mem) return false;
    const r = new Reader(mem); if (!r.valid()){ status = 'memory layout not recognised'; return false; }
    reader = r; return true;
  }
  function loop(){
    if (stopped) return;
    const t = performance.now(); let snap = null;
    try {
      if (!reader && !connect()){ hud.querySelector('[data-fll=s]').textContent = status; return requestAnimationFrame(loop); }
      snap = reader.sample(); talents = reader.talents() || talents;
      if (snap){ update(snap, t); allRates(t);
        let tgt = null; for (const s of track.values()) if (s.lastHit && (!tgt || s.lastHit > tgt.lastHit)) tgt = s;
        // Dummies never lose health, so they never become the target: when one is close, use its rarity.
        let dum = null; if (!tgt && snap.player) for (const m of snap.mobs) if (m.type === 'dummy' && m.rar !== null){ const d = Math.hypot(m.x - snap.player.x, m.y - snap.player.y); if (d < 1000 && (!dum || d < dum.d)) dum = {d, rar: m.rar}; }
        const lo = reader.loadout(), mobName = tgt && tgt.info ? tgt.info.name : 'Target Dummy', rar = tgt && tgt.m.rar !== null ? tgt.m.rar : dum ? dum.rar : 7;
        askEngine(lo, mobName, rar);
        const c = hud.querySelector('[data-fll=c]');
        if (c) c.textContent = !engineReady ? 'calculator loading…' : !lo ? 'loadout not readable' :
          calc && calc.err ? 'calculator error: ' + calc.err :
          calc ? `Your build: ${fmt(calc.dps)} DPS vs ${calc.mob || 'Target Dummy'}${calc.unknown && calc.unknown.length ? ' · unknown: ' + calc.unknown.join(', ') : ''}${talents ? ' · Lvl ' + talents.lvl + ', talents from game' : cfg.code ? ' · talents from link' : ' · talents not read yet'}` : '';
      }
      hud.querySelector('[data-fll=s]').textContent = snap && snap.player ? `· ${snap.mobs.length} mobs · ${snap.players.length} flowers` : '· not in a game';
    } catch (e){ status = 'error: ' + e.message; reader = null; }
    draw(snap, t); requestAnimationFrame(loop);
  }
  const start = () => { document.body.append(cv, hud); startEngine(); requestAnimationFrame(loop); };
  document.body ? start() : addEventListener('DOMContentLoaded', start);
  window.__FLL_DEBUG = () => reader && reader.sample();   // for testing: returns what the overlay sees
  // for testing: the numbers behind each label (read-only summary)
  window.__FLL_STATE = () => { const t = performance.now(), snap = reader && reader.sample();
    return {build: window.versionHash, status, connected: !!reader, scale: cfg.scale, view: [innerWidth, innerHeight, devicePixelRatio],
      player: snap && snap.player && {x: snap.player.x, y: snap.player.y, r: snap.player.r},
      loadout: reader && reader.loadout(), talents, calc: calc && {dps: calc.dps, mob: calc.mob, unknown: calc.unknown, err: calc.err},
      mobs: snap ? [...track.values()].filter(s => s.lastHit && t - s.lastHit < 15000).map(s => { const st = stats(s, t, snap);
        return {type: s.m.type, name: s.info && s.info.name, rar: s.m.rar, x: s.m.x, y: s.m.y, r: s.m.r, hp: s.m.hp, startHp: s.startHp, maxHp: s.maxHp,
          dps: st.dps, avg: st.avg, fightS: st.fightS, dead: !!s.deadAt, share: st.share, rank: st.rank, players: st.players, lootable: st.lootable, kill: st.kill, dist: st.dist}; }) : []}; };
})();
