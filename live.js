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
    basic:64, position:68, // mob component: +12 bit0 = summoned, +13 type, +14 rarity
     petal:72, player:76, size:80, health:84, mob:100,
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
            if (this.d.getUint8(mob + 12) & 1) continue;   // summoned mob (the game's Summon marker): ignored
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
    const key = JSON.stringify([slots, mob, rar, talents]); if (key === calcKey || pending) return;
    calcKey = key; pending = true; sentAt = performance.now(); reqId++; reqMeta = {reqMob: mob, reqRar: rar};
    engine.contentWindow.postMessage({fll: 1, id: reqId, slots, mob, rar, ...(talents ? {lvl: talents.lvl, tal: talents.tal} : {})}, '*');
  }

  // ---- Overlay ----
  const cv = document.createElement('canvas');
  cv.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483646';
  const hud = document.createElement('div');
  hud.style.cssText = 'position:fixed;right:14px;bottom:14px;z-index:2147483647;min-width:170px;padding:10px 14px 11px;border-radius:12px;' +
    'background:rgba(16,18,24,.78);border:1px solid rgba(255,255,255,.08);box-shadow:0 4px 18px rgba(0,0,0,.35);color:#fff;' +
    'font:12px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif;user-select:none;pointer-events:none';
  hud.innerHTML = '<div style="display:flex;align-items:center;gap:6px;font-size:11px;letter-spacing:.04em;text-transform:uppercase;opacity:.6">' +
    '<span data-fll="dot" style="width:7px;height:7px;border-radius:50%;background:#888"></span>FlorrDpsCal Live</div>' +
    '<div data-fll="big" style="font-size:24px;font-weight:700;margin-top:3px;letter-spacing:-.01em">—</div>' +
    '<div data-fll="sub" style="opacity:.72"></div>';
  const $ = n => hud.querySelector('[data-fll=' + n + ']');
  function setHud(dot, big, sub){ $('dot').style.background = dot; $('big').textContent = big; $('sub').textContent = sub; }
  const ctx = cv.getContext('2d');
  const fmt = n => n >= 1e9 ? (n / 1e9).toFixed(2) + 'b' : n >= 1e6 ? (n / 1e6).toFixed(2) + 'm' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : Math.round(n) + '';
  const ft = s => !isFinite(s) ? '—' : s < 60 ? s.toFixed(1) + 's' : Math.floor(s / 60) + 'm ' + Math.round(s % 60) + 's';
  const RC = ['#7eef6d','#ffe65d','#7d82ff','#b067ff','#ff5a5a','#1fdbde','#ff2b75','#2bffa3','#c9a4ff','#ffffff'];
  const FONT = (w, px) => w + ' ' + px + 'px system-ui,-apple-system,"Segoe UI",sans-serif';
  // A label card: rows of [text, color, size, weight], centred under the mob.
  function card(x, y, rows){
    const pad = 10, gap = 3;
    let w = 0, h = pad * 2 - gap;
    for (const r of rows){ ctx.font = FONT(r[3] || 500, r[2] || 12); w = Math.max(w, ctx.measureText(r[0]).width); h += (r[2] || 12) + 4 + gap; }
    w += pad * 2;
    ctx.fillStyle = 'rgba(16,18,24,.78)'; ctx.strokeStyle = 'rgba(255,255,255,.08)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(x - w / 2, y, w, h, 10); ctx.fill(); ctx.stroke();
    let yy = y + pad; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (const r of rows){ ctx.font = FONT(r[3] || 500, r[2] || 12); ctx.fillStyle = r[1] || '#fff'; ctx.fillText(r[0], x, yy); yy += (r[2] || 12) + 4 + gap; }
  }
  function draw(snap, t){
    const W = innerWidth, H = innerHeight, dpr = devicePixelRatio || 1;
    if (cv.width !== W * dpr || cv.height !== H * dpr){ cv.width = W * dpr; cv.height = H * dpr; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    if (!snap || !snap.player) return;
    // Camera: your flower sits at the centre of the screen (scale checked against the game on 11 Dec 2026).
    const k = Math.max(W / 1920, H / 1080);
    const pct = v => (v * 100).toFixed(v < .1 ? 1 : 0) + '%';
    for (const s of track.values()){
      if (!s.lastHit || t - s.lastHit > 6000 || (t - s.t > 300 && !s.deadAt) || (s.deadAt && t - s.deadAt > 2000)) continue;
      const m = s.m, st = stats(s, t, snap), x = W / 2 + (m.x - snap.player.x) * k, y = H / 2 + (m.y - snap.player.y) * k + m.r * k + 10;
      if (x < -150 || x > W + 150 || y < -150 || y > H + 150) continue;
      const live = s.deadAt ? st.avg : st.dps;
      const calcOk = calc && calc.dps && s.info && calc.reqMob === s.info.name && calc.reqRar === m.rar;
      const rows = [[(m.rar !== null ? RAR[m.rar] + ' ' : '') + (s.info ? s.info.name : m.type || 'Mob'), m.rar !== null ? RC[m.rar] : '#ccc', 12, 600],
        [live !== null ? fmt(live) + ' DPS' : (st.rate * 100).toFixed(1) + '%/s', '#fff', 20, 700]];
      if (calcOk) rows.push(['calc ' + fmt(calc.dps) + (live ? ' · ' + Math.round(live / calc.dps * 100) + '%' : ''), '#b9b2ff', 11, 500]);
      rows.push(['You ' + pct(st.share) + (st.players > 1 ? ' · #' + st.rank + ' of ' + st.players : ''), '#e6e6e6', 12, 500]);
      if (st.lootable) rows.push([st.freeloot && st.players > 1 ? '✓ Lootable (freeloot)' : '✓ Lootable', '#6ff08c', 12, 600]);
      else rows.push([!st.enough ? 'Loot in ' + ft(st.toLoot) : !st.inTop ? 'Not top ' + st.n : 'Too far to loot', '#ffc861', 12, 600]);
      if (st.players > 1){
        const others = st.list.filter(([o]) => o !== snap.me).slice(0, 3).map(([, c]) => pct(c.dmg));
        if (others.length) rows.push(['Others ' + others.join(' · '), '#9a9a9a', 11, 500]);
      }
      rows.push([s.deadAt ? 'Killed' + (st.fightS ? ' in ' + st.fightS.toFixed(1) + 's' : '') : 'Dies in ' + ft(st.kill) + (st.sure ? '' : ' · estimate'), s.deadAt ? '#ff8f8f' : '#9a9a9a', 11, 500]);
      card(x, y, rows);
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
      if (!reader && !connect()){ setHud(status.startsWith('waiting') ? '#888' : '#ff6b6b', '—', status); return requestAnimationFrame(loop); }
      snap = reader.sample(); talents = reader.talents() || talents;
      if (snap){ update(snap, t); allRates(t);
        let tgt = null; for (const s of track.values()) if (s.lastHit && (!tgt || s.lastHit > tgt.lastHit)) tgt = s;
        // Dummies never lose health, so they never become the target: when one is close, use its rarity.
        let dum = null; if (!tgt && snap.player) for (const m of snap.mobs) if (m.type === 'dummy' && m.rar !== null){ const d = Math.hypot(m.x - snap.player.x, m.y - snap.player.y); if (d < 1000 && (!dum || d < dum.d)) dum = {d, rar: m.rar}; }
        const lo = reader.loadout(), mobName = tgt && tgt.info ? tgt.info.name : 'Target Dummy', rar = tgt && tgt.m.rar !== null ? tgt.m.rar : dum ? dum.rar : 7;
        askEngine(lo, mobName, rar);
        const RN = r => r !== null && r !== undefined ? RAR[r] + ' ' : '';
        if (!snap.player) setHud('#888', '—', 'not in a game');
        else if (!engineReady) setHud('#6fb6ff', '…', 'calculator loading');
        else if (!lo) setHud('#ffc861', '—', 'loadout not readable');
        else if (calc && calc.err) setHud('#ff6b6b', '—', 'calculator error');
        else if (calc) setHud('#6ff08c', fmt(calc.dps) + ' DPS', 'vs ' + RN(calc.reqRar) + (calc.mob || 'Target Dummy') + (talents ? ' · Lvl ' + talents.lvl : '') +
          (calc.unknown && calc.unknown.length ? ' · ? ' + calc.unknown.join(', ') : ''));
      } else setHud('#888', '—', 'not in a game');
    } catch (e){ status = 'error: ' + e.message; reader = null; }
    draw(snap, t); requestAnimationFrame(loop);
  }
  const start = () => { document.body.append(cv, hud); startEngine(); requestAnimationFrame(loop); };
  document.body ? start() : addEventListener('DOMContentLoaded', start);
  window.__FLL_DEBUG = () => reader && reader.sample();   // for testing: returns what the overlay sees
  // for testing: the numbers behind each label (read-only summary)
  window.__FLL_STATE = () => { const t = performance.now(), snap = reader && reader.sample();
    return {build: window.versionHash, status, connected: !!reader, view: [innerWidth, innerHeight, devicePixelRatio],
      player: snap && snap.player && {x: snap.player.x, y: snap.player.y, r: snap.player.r},
      loadout: reader && reader.loadout(), talents, calc: calc && {dps: calc.dps, mob: calc.mob, unknown: calc.unknown, err: calc.err},
      mobs: snap ? [...track.values()].filter(s => s.lastHit && t - s.lastHit < 15000).map(s => { const st = stats(s, t, snap);
        return {type: s.m.type, name: s.info && s.info.name, rar: s.m.rar, x: s.m.x, y: s.m.y, r: s.m.r, hp: s.m.hp, startHp: s.startHp, maxHp: s.maxHp,
          dps: st.dps, avg: st.avg, fightS: st.fightS, dead: !!s.deadAt, share: st.share, rank: st.rank, players: st.players, lootable: st.lootable, kill: st.kill, dist: st.dist}; }) : []}; };
})();
