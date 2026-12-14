// FlorrDpsCal Live: a read-only overlay for florr.io.
// It only READS the game's memory to see mob health, positions and your petals, then draws labels.
// It never writes memory, never sends keys or clicks, and never touches network traffic.
(() => {
  'use strict';
  if (window.__FLL && window.__FLL.stop) window.__FLL.stop(); else if (window.__FLL) return;
  let stopped = false; window.__FLL = {stop(){ stopped = true; cv.remove(); hud.remove(); if (engine) engine.remove(); }};

  // ---- Memory layout for game build cf6185d2 (found by reading the client) ----
  // Where the tables live changes with every game update; findLayout() below looks for them again by their contents.
  const BUILD = 'cf6185d2dc13ee53eb001bc77cf608c2106c6e61';
  const KNOWN = {worldPointer:6373888, table:1504, segments:64, slots:512, stride:408, handle:28,
    basic:64, position:68, petal:72, player:76, size:80, health:84, mob:100,
    // mob component: +12 bit0 = summoned (owner at entity +148, like petals), +13 type, +14 rarity. petal component: +12 type, +13 rarity.
    controllerCount:876, controllers:884, controlledRecord:96, owner:148,
    metadata:5280080, metadataStride:1384, mobCount:85, rarityTable:4473148, petalMetadata:5769008, petalStride:40, petalCount:120,
    loadoutCount:4703220, loadoutSlots:4703340,
    // Talents: owned-talent bitset (bit = talent id), 'talents received' flag, player level, talent table (stride 56, name ptr at +0, id at +4, TP cost at +16).
    talentBits:5138872, talentLoaded:5145992, level:5145836, talentMeta:5700160, talentStride:56, talentCount:112};
  // Entity layouts seen so far: where each game object keeps its parts. Picked by build, else whichever finds your flower, else mapped by Find.layout().
  const LAYOUTS = {
    cf6185d2: {position:68, petal:72, player:76, size:80, health:84, mob:100, owner:148, posF64:1, posFlag:352, posX:360, posY:368, radiusIn:'size', radiusOff:16,
      hpByte:12, mobSummon:12, mobType:13, mobRar:14, petType:12, petRar:13, ctlCount:876, ctlList:884, ctlRec:96},
    // build ecbdece7 (12 Dec 2026): positions are 32-bit, in a 3-slot history (slot 0 is now); radius sits in the position part; summon marker unverified
    ecbdece7: {position:68, petal:80, player:76, size:0, health:84, mob:100, owner:136, posF64:0, posFlag:-1, posX:56, posY:60, radiusIn:'pos', radiusOff:16,
      hpByte:13, mobSummon:14, mobType:12, mobRar:13, petType:13, petRar:14, ctlCount:344, ctlList:352, ctlRec:140},
    // build f7110071 (13 Dec 2026): mapped by Find.layout and Find.entities (object table 1440, stride 400); summon marker not known
    f7110071: {table:1440, stride:400, position:72, petal:76, player:64, size:0, health:80, mob:88, owner:136, posF64:0, posFlag:-1, posX:52, posY:56, radiusIn:'pos', radiusOff:16, posAddR:1,
      hpByte:13, mobSummon:-1, mobType:12, mobRar:13, petType:12, petRar:13, ctlCount:560, ctlList:568, ctlRec:92}};
  // Damage numbers: the game keeps the numbers floating on screen in a list (count, capacity, entries) at u32[world + popPtr] + popOff
  // (popPtr -1: in the world record itself). Each 96-byte entry: +0 handle of the object hit, +4 kind (0 red = hit, 1 purple = poison),
  // +16 f64 exact damage (hits close together on one object add into one number), +24 f64 time it appeared. Read from the client's code;
  // checked on 13 Dec 2026: over 10 s the numbers added up to exactly what the Target Dummy's own Total grew by. Other builds: Find.popups().
  const POPUPS = {f7110071: {popPtr: 1320, popOff: 25348}};
  const layoutFor = h => LAYOUTS[String(h || '').slice(0, 8)] || LAYOUTS[Object.keys(LAYOUTS).pop()];   // unknown build: start from the newest
  // posAddR: the position read is the object's top-left corner, so its radius is added to get the centre (f7110071; seen against the screen)
  Object.assign(KNOWN, LAYOUTS.cf6185d2, {popPtr: 0, popOff: 0, posAddR: 0});
  let L = KNOWN, adapted = false, layoutName = 'cf6185d2';

  // ---- Language: follows the game's language setting ----
  const LANG = (() => { let s = ''; try { s = localStorage.getItem('florrio_lang') || ''; } catch (e) {} s = (s || navigator.language || 'en').slice(0, 2).toLowerCase();
    return ['zh', 'es', 'ru'].includes(s) ? s : 'en'; })();
  const LI = {zh: 0, es: 1, ru: 2}[LANG];
  const TX = {
    calc:['calc','计算','calc','расч.'], you:['You','你','Tú','Вы'], rank:['#{0} of {1}','第 {0}/{1}','#{0} de {1}','#{0} из {1}'],
    lootable:['✓ Lootable','✓ 可掉落','✓ Botín asegurado','✓ Лут ваш'], freeloot:['✓ Lootable (freeloot)','✓ 可掉落（全员）','✓ Botín (para todos)','✓ Лут ваш (для всех)'],
    lootIn:['Loot in {0}','{0} 后可掉落','Botín en {0}','Лут через {0}'], notTop:['Not top {0}','未进前 {0}','Fuera del top {0}','Не в топ-{0}'],
    tooFar:['Too far to loot','太远，无法掉落','Demasiado lejos','Слишком далеко'], others:['Others','其他','Otros','Другие'],
    killed:['Killed','已击杀','Muerto','Убит'], killedIn:['Killed in {0}','{0} 击杀','Muerto en {0}','Убит за {0}'],
    diesIn:['Dies in {0}','{0} 后死亡','Muere en {0}','Умрёт через {0}'], estimate:['estimate','估计','estimado','оценка'],
    vs:['vs {0}','对 {0}','vs {0}','цель: {0}'], lvl:['Lvl {0}','{0} 级','Nv. {0}','Ур. {0}'],
    lastKill:['Last kill','上次击杀','Última muerte','Последнее убийство'], ofCalc:['{0} of calc','计算值的 {0}','{0} del cálculo','{0} от расчёта'],
    noGame:['not in a game','未在游戏中','no estás en partida','не в игре'], loading:['calculator loading','计算器加载中','cargando calculadora','калькулятор загружается'],
    noLoadout:['loadout not readable','无法读取装备','no se pudo leer el equipo','не удалось прочитать лепестки'],
    calcErr:['calculator error','计算器出错','error de la calculadora','ошибка калькулятора'], waiting:['waiting for the game…','等待游戏…','esperando al juego…','ожидание игры…'],
    adapting:['adapting to the game update…','正在适配游戏更新…','adaptándose a la actualización…','подстраиваемся под обновление…'],
    needsUpdate:['game updated: needs a new version','游戏已更新：需要新版本','el juego cambió: hace falta una versión nueva','игра обновилась: нужна новая версия'],
    need:['{0} more damage to loot','还需 {0} 伤害才能掉落','Faltan {0} de daño para el botín','Ещё {0} урона до лута'],
    dealt:['You dealt {0}','你造成 {0}','Hiciste {0}','Вы нанесли {0}'],
    error:['error: {0}','错误：{0}','error: {0}','ошибка: {0}'], mob:['Mob','生物','Mob','Моб']};
  const tr = (k, ...a) => (TX[k][LI === undefined ? 0 : LI + 1] || TX[k][0]).replace(/\{(\d)\}/g, (_, i) => a[i]);
  const NAMES = window.__FLL_NAMES || {};
  const mobName = n => (LI !== undefined && NAMES.mob && NAMES.mob[n] && NAMES.mob[n][LI]) || n;
  // The game's talent names (prefix + tier number) mapped to the calculator's talent keys. Others (crafting, salvaging, rigid_body) don't affect DPS.
  const TA = {inventory:'load', health:'hp', luck:'luck', medic:'med', summoner:'sum', reload:'rl', body_damage:'se', petal_rotation:'rot', reach:'reach',
    second_chance:'sc', magnetism:'mag', body_toxicity:'tox', poison:'pois', concentrated_poison:'cp', duplicator:'dup', antennae:'ant', petal_health:'ph'};
  const RAR = ['Common','Unusual','Rare','Epic','Legendary','Mythic','Ultra','Super','Eternal','Unique'];
  const rarName = r => (LI !== undefined && NAMES.rar && NAMES.rar[LANG] && NAMES.rar[LANG][r]) || RAR[r];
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

  // ---- Auto-finder: after a game update the tables move, so look for them again by what they contain ----
  // Only where things live is searched for; the entity and component layouts are assumed unchanged. Read-only, like everything else.
  const Find = {
    view(buf){ const n = buf.byteLength, u8 = new Uint8Array(buf), u32 = new Uint32Array(buf), LIM = Math.min(n, 16 << 20);
      const at = a => a >= 0 && a + 4 <= n && !(a & 3) ? u32[a >>> 2] : 0;
      const str = p => { if (!p || p + 48 > n) return null; let s = ''; for (let i = 0; i < 48; i++){ const c = u8[p + i]; if (!c) return s; if (c < 32 || c > 126) return null; s += String.fromCharCode(c); } return null; };
      const id = p => { const s = str(p); return s && /^[a-z][a-z0-9_]*$/.test(s) ? s : null; };
      return {n, u8, u32, LIM, at, str, id}; },
    // Entity layout: where each game object keeps its position, health, type and owner. Game updates can move these too, so it is mapped from
    // what can be checked: your flower is named by a short list in the world record, your petals point back at you, petals orbit within a few
    // hundred units of you, mob and petal ids name real entries in the tables, and full health reads 255. Needs you in a game with petals out.
    layout(r, world){
      const ents = [];
      for (let s = 0; s < L.segments; s++){ const base = r.w(world + L.table + s * 4); if (!base || !r.ok(base, L.slots * L.stride)) continue;
        for (let k = 0; k < L.slots; k++){ const e = base + k * L.stride, h = r.w(e + L.handle); if (h >= 32768 && (h & 32767) === s * 512 + k && r.w(e) === world) ents.push(e); } }
      if (ents.length < 3) return (Find.why = 'step 1', null);
      const C = new Map(); for (const e of ents){ const o = {}; for (let k = 4; k < L.stride; k += 4){ const p = r.w(e + k); if (p > 65536 && r.ok(p, 720) && r.w(p) === e) o[k] = p; } C.set(e, o); }
      const u8 = (p) => r.d.getUint8(p), f32 = p => r.d.getFloat32(p, true), f64 = p => r.d.getFloat64(p, true);
      const out = {};
      // 1. you: the entity a short list in the world record names, and that at least two other objects (your petals) point back at
      const pointedAt = t => { let n = 0; for (const e of ents) if (e !== t) for (let k = 4; k < L.stride; k += 4) if (r.w(e + k) === t){ n++; break; } return n; };
      const cands = [];
      for (let o = 8; o < 4096 && cands.length < 24; o += 4){ const cnt = r.w(world + o - 8); if (cnt < 1 || cnt > 32) continue; const list = r.w(world + o); if (!r.ok(list, 8)) continue; const rec = r.w(list); if (!r.ok(rec, 256)) continue;
        for (let k = 4; k < 256; k += 4){ const t = r.w(rec + k); if (C.has(t) && Object.keys(C.get(t)).length >= 5 && pointedAt(t) >= 2) cands.push({ctlCount: o - 8, ctlList: o, ctlRec: k, me: t}); } }
      // the flower the camera is centred on (a number pair in one of its parts within 100 of the view centre) is tried first
      const cam = r.camera();
      if (cam) for (const [t, o] of C){ if (Object.keys(o).length < 5 || pointedAt(t) < 2) continue; let hit = false;
        for (const q of Object.values(o)) for (let k = 4; k < 700 && !hit; k += 4){ const x = f32(q + k), y = f32(q + k + 4), X = f64(q + k), Y = f64(q + k + 8);
          if ((Math.abs(x - cam.x) < 100 && Math.abs(y - cam.y) < 100) || (Math.abs(X - cam.x) < 100 && Math.abs(Y - cam.y) < 100)) hit = true; }
        if (hit) cands.unshift({ctlCount: 0, ctlList: 0, ctlRec: 0, me: t}); }
      if (!cands.length) return (Find.why = 'step 2', null);
      // the rest only works out for your real flower, so try each candidate in turn
      const why = [];
      for (const c of cands){ const o = this.mapFrom(r, ents, C, c); if (o) return o; why.push(c.ctlList + '+' + c.ctlRec + ': ' + Find.why); }
      return (Find.why = why.join('; '), null);
    },
    mapFrom(r, ents, C, cand){
      const u8 = (p) => r.d.getUint8(p), f32 = p => r.d.getFloat32(p, true), f64 = p => r.d.getFloat64(p, true);
      const out = {ctlCount: cand.ctlCount, ctlList: cand.ctlList, ctlRec: cand.ctlRec}, me = cand.me;
      const meC = C.get(me);
      // 2. your petals point back at you
      let best = 0; for (let k = 4; k < L.stride; k += 4){ let n = 0; for (const e of ents) if (e !== me && r.w(e + k) === me) n++; if (n > best){ best = n; out.owner = k; } }
      if (best < 2) return (Find.why = 'step 3', null);
      const mine = ents.filter(e => e !== me && r.w(e + out.owner) === me);
      const name = (tbl, S, id) => r.str(r.w(tbl + id * S));
      // 3. petal part: a part your petals have and you don't, holding (petal id, rarity)
      for (const c of Object.keys(C.get(mine[0])).map(Number)){ if (out.petal || meC[c] || !mine.every(e => C.get(e)[c])) continue;
        for (let b = 12; b < 40; b++) if (mine.every(e => { const p = C.get(e)[c], id = u8(p + b); return id > 0 && id < L.petalCount && u8(p + b + 1) <= 9 && name(L.petalMetadata, L.petalStride, id); })){ Object.assign(out, {petal: c, petType: b, petRar: b + 1}); break; } }
      if (!out.petal) return (Find.why = 'step 4', null);
      // 4. mob part: holds (mob type, rarity); never on you or your petals, and only on objects that have every part you and your petals share (position, health…)
      const shared = Object.keys(meC).map(Number).filter(c => mine.every(e => C.get(e)[c])).sort((a, b) => a - b);
      const has = c => ents.filter(e => C.get(e)[c] && shared.every(x => C.get(e)[x]));
      // (every part starts with a 12-byte header: owner pointer, then ids shared by all of an object's parts, so fields are searched after it)
      for (const c of [...new Set(ents.flatMap(e => Object.keys(C.get(e)).map(Number)))].sort((a, b) => has(b).length - has(a).length)){ if (out.mob || meC[c] || c === out.petal) continue;
        const list = has(c); if (!list.length) continue;
        for (let b = 12; b < 40; b++) if (list.every(e => { const p = C.get(e)[c], id = u8(p + b); return id > 0 && id < L.mobCount && u8(L.metadata + id * L.metadataStride + 4) === id && u8(p + b + 1) <= 9 && name(L.metadata, L.metadataStride, id); })){ Object.assign(out, {mob: c, mobType: b, mobRar: b + 1}); break; } }
      // (with no mob in view the mob part stays unknown for now: your DPS doesn't need it, and adaptMore() maps it once a mob shows up)
      if (!out.mob) out.mob = 0;
      // 5. player part: on you and on no mob or petal
      const mobsE = out.mob ? has(out.mob) : [];
      out.player = Object.keys(meC).map(Number).filter(c => !mine.some(e => C.get(e)[c]) && !mobsE.some(e => C.get(e)[c])).sort((a, b) => has(a).length - has(b).length)[0];
      if (!out.player) return (Find.why = 'step 5', null);
      // 6. position: the first number pair (32- or 64-bit) that looks like a map coordinate and puts every petal of yours 15–400 units from you
      const xy = (e, c, o, wide) => { const p = C.get(e)[c]; const x = wide ? f64(p + o) : f32(p + o), y = wide ? f64(p + o + 8) : f32(p + o + 4); return Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) < 1e6 && Math.abs(y) < 1e6 && (x || y) ? [x, y] : null; };
      for (const c of shared){ if (out.position) break;
        for (let o = 4; o < 700 && !out.position; o += 4) for (const wide of [false, true]){ const m = xy(me, c, o, wide); if (!m || !m[0] || !m[1] || Math.abs(m[0]) + Math.abs(m[1]) < 500) continue;   // map coordinates, not small offsets
          if (mine.every(e => { const q = xy(e, c, o, wide); return q && Math.hypot(q[0] - m[0], q[1] - m[1]) >= 15 && Math.hypot(q[0] - m[0], q[1] - m[1]) <= 400; }) &&
              mobsE.every(e => !C.get(e)[c] || xy(e, c, o, wide))){ Object.assign(out, {position: c, posF64: wide ? 1 : 0, posFlag: -1, posX: o, posY: o + (wide ? 8 : 4)}); break; } } }
      if (!out.position) return (Find.why = 'step 6', null);
      // 7. radius: a 32-bit number in the position part that reads 15–80 for you and 3–5000 for every mob (else a default is used)
      for (let o = 4; o < out.posX; o += 4){ const v = f32(C.get(me)[out.position] + o); if (!(v >= 15 && v <= 80)) continue;
        if (mobsE.every(e => { const p = C.get(e)[out.position]; const w = p && f32(p + o); return !p || (w >= 3 && w <= 5000); })){ Object.assign(out, {radiusIn: 'pos', radiusOff: o}); break; } }
      if (!out.radiusIn) Object.assign(out, {radiusIn: 'none', radiusOff: 0});
      // corner or centre: if one of your parts also holds the position plus your radius (the centre, as the game draws it), the position is a corner
      out.posAddR = 0;
      if (out.radiusIn === 'pos'){ const pp = C.get(me)[out.position], r0 = f32(pp + out.radiusOff), m0 = xy(me, out.position, out.posX, !!out.posF64);
        for (const q of Object.values(meC)) for (let o = 4; o < 700 && !out.posAddR; o += 4) for (const wide of [false, true]){
          const x = wide ? f64(q + o) : f32(q + o), y = wide ? f64(q + o + 8) : f32(q + o + 4);
          if (Math.abs(x - m0[0] - r0) < .01 && Math.abs(y - m0[1] - r0) < .01){ out.posAddR = 1; break; } } }
      // 8. health: a part on you, your petals and mobs with a byte that reads 255 (full) for many of them and isn't 0 for you or any mob
      // (petals broken in a fight read 0, so they may)
      let hb = 0;
      for (const c of shared){ if (!mobsE.every(e => C.get(e)[c])) continue; const list = [me, ...mine, ...mobsE], alive = [me, ...mobsE];
        for (let b = 12; b < 40; b++){ let full = 0; for (const e of list) if (u8(C.get(e)[c] + b) === 255) full++;
          if (alive.every(e => u8(C.get(e)[c] + b) > 0) && full > hb && full >= list.length * .4){ hb = full; Object.assign(out, {health: c, hpByte: b}); } } }
      if (!out.health) return (Find.why = 'step 7', null);
      // 9. summon marker: only known for layouts seen before (it is checked against a real summon); otherwise summons aren't told apart
      out.mobSummon = -1;
      for (const k in LAYOUTS){ const K = LAYOUTS[k]; if (K.mob === out.mob && K.mobType === out.mobType) out.mobSummon = K.mobSummon; }
      out.size = 0;
      return out;
    },
    // Object table, found with nothing known: every part of a game object starts with a pointer to its object, the object points back at the part,
    // and every object starts with a pointer to the world. The world most objects name is the one; the table geometry follows from the objects.
    entities(buf){
      const n = buf.byteLength, u32 = new Uint32Array(buf), LIM = Math.min(n, 16 << 20), t0 = performance.now();
      const P = v => v >= 65536 && v < n - 64 && !(v & 3);
      const votes = new Map(), objs = new Map();
      for (let i = 16384; i < (n >>> 2) - 4; i++){ const e = u32[i]; if (!P(e)) continue; const w = u32[e >>> 2]; if (!P(w) || w === e) continue;
        const q = i * 4, eb = e >>> 2; let hit = false; for (let k = 1; k < 128; k++) if (u32[eb + k] === q){ hit = true; break; } if (!hit) continue;
        let s = objs.get(w); if (!s) objs.set(w, s = new Set()); s.add(e); }
      const ranked = [...objs].filter(([, s]) => s.size >= 3).sort((a, b) => b[1].size - a[1].size).slice(0, 8);
      for (const [w, set] of ranked){
        const es = [...set].sort((a, b) => a - b);
        // stride: the most common gap between neighbouring objects
        const gaps = new Map(); for (let i = 1; i < es.length; i++){ const d = es[i] - es[i - 1]; if (d > 0 && d <= 4096) gaps.set(d, (gaps.get(d) || 0) + 1); }
        let stride = 0, gc = 0; for (const [d, c] of gaps) if (c > gc || (c === gc && d < stride)){ stride = d; gc = c; }
        if (!stride || stride < 16) continue;
        // table: a run of segment pointers in the world record; each object sits a whole number of strides into one segment
        for (let T = 4; T < 8192; T += 4){
          const segs = []; for (let s = 0; s < 256; s++){ const b = u32[(w + T + s * 4) >>> 2]; if (b && !P(b)) break; segs.push(b); }
          if (segs.filter(Boolean).length < 2) continue;
          // each object belongs to the nearest segment start below it (binary search over the sorted starts)
          const starts = segs.map((b, s) => [b, s]).filter(x => x[0]).sort((a, b) => a[0] - b[0]);
          const where = es.map(e => { let lo = 0, hi = starts.length - 1, k = -1; while (lo <= hi){ const m = (lo + hi) >> 1; if (starts[m][0] <= e){ k = m; lo = m + 1; } else hi = m - 1; }
            if (k < 0) return null; const d = e - starts[k][0]; return d % stride === 0 && d / stride < 32768 ? [starts[k][1], d / stride] : null; });
          // (old blocks the game freed, e.g. after changing zones, still hold objects naming this world, so only part of them fit)
          if (where.filter(Boolean).length < 3) continue;
          // handle: a number in the object whose low 15 bits are segment*slots + slot, with the high bit set
          for (let H = 4; H < stride; H += 4) for (const slots of [512, 256, 1024, 128, 2048, 64, 4096]){
            // (empty slots keep their old pointers, so only objects whose handle has the 'live' bit count)
            let ok = 0, live = 0; for (let i = 0; i < es.length; i++){ const at = where[i]; if (!at) continue; const h = u32[(es[i] + H) >>> 2]; if (h < 32768 || h > 0x7fffffff) continue; live++; if ((h & 32767) === at[0] * slots + at[1]) ok++; }
            if (ok >= 3 && ok >= live * .95){
              let a = 0; for (let p = 256; p < LIM >>> 2; p++) if (u32[p] === w){ a = p * 4; break; }
              // handles hold 15 bits of slot number, so there are at most 32768 / slots segments
              if (a) return {worldPointer: a, table: T, segments: Math.min(segs.length, 32768 / slots), slots, stride, handle: H, ms: Math.round(performance.now() - t0)};
            } }
        }
      }
      return 0;
    },
    // damage-number list, found while numbers are on screen: a (count, capacity, entries) header whose 96-byte entries each name an object in view
    // (handles), hold a positive f64 at +16 and a time from the last 30 s at +24. Then the shortest way to it from the world record.
    popups(buf, world, handles){
      const n = buf.byteLength, u32 = new Uint32Array(buf), dv = new DataView(buf), nowD = Date.now(), nowP = performance.now();
      const P = v => v >= 65536 && v < n - 64 && !(v & 3), near = t => Math.abs(t - nowD) < 30000 || Math.abs(t - nowP) < 30000;
      const heads = [];
      for (let i = 16384; i < (n >>> 2) - 3; i++){ const c = u32[i]; if (c < 1 || c > 256) continue; const cap = u32[i + 1]; if (cap < c || cap > 4096) continue;
        const d = u32[i + 2]; if (!P(d) || d + cap * 96 > n) continue;
        let ok = true; for (let j = 0; j < c && ok; j++){ const e = d + j * 96, tot = dv.getFloat64(e + 16, true);
          ok = handles.has(u32[e >>> 2]) && u32[(e + 4) >>> 2] < 16 && tot > 0 && tot < 1e13 && near(dv.getFloat64(e + 24, true)); }
        if (ok) heads.push(i * 4); }
      let best = null;
      for (const h of heads){ if (h >= world && h - world < (1 << 20) && (!best || h - world < best.popOff)) best = {popPtr: -1, popOff: h - world};
        for (let k = 4; k < 8192; k += 4){ const p = u32[(world + k) >>> 2]; if (!P(p) || p > h || h - p >= (1 << 20)) continue; if (!best || h - p < best.popOff) best = {popPtr: k, popOff: h - p}; } }
      return heads.length === 1 ? best : null; },
    // camera: the game's view record holds the canvas size (i32 at +20, +24), the view centre (f32 at +4, +8) and the view size in world units
    // (f32 at +40, +44, same shape as the canvas). It sits in the heap, so it is looked for each time the overlay connects.
    camera(buf, cw, ch, near){
      const u32 = new Uint32Array(buf), dv = new DataView(buf), f = a => dv.getFloat32(a, true); let best = 0, bd = Infinity;
      for (let i = 16; i < u32.length - 16; i++){ if (u32[i] !== cw || u32[i + 1] !== ch) continue; const b = i * 4 - 20, vw = f(b + 40), vh = f(b + 44);
        if (!(vw > 100 && vw < 50000 && vh > 50) || Math.abs(vw / vh - cw / ch) > .02) continue;
        const d = Math.hypot(f(b + 4) - near.x, f(b + 8) - near.y); if (d < vw && d < bd){ bd = d; best = b; } }
      return best; },
    // name tables: rarity names, petal table (none, basic, light…), talent table (id at +4), mob table (type in byte +4, 1 = rock)
    tables(buf){
      const {u8, u32, LIM, at, str, id} = this.view(buf), words = ['common', 'none', 'rock'];
      const hits = Object.fromEntries(words.map(w => [w, new Set()])), ptr = Object.fromEntries(words.map(w => [w, []]));
      for (let i = 1; i < LIM - 8; i++){ if (u8[i - 1] !== 0) continue; const c = u8[i]; if (c !== 99 && c !== 110 && c !== 114) continue;
        for (const w of words) if (w.charCodeAt(0) === c){ let j = 1; for (; j < w.length; j++) if (u8[i + j] !== w.charCodeAt(j)) break; if (j === w.length && u8[i + j] === 0) hits[w].add(i); } }
      for (let a = 1; a < LIM >>> 2; a++){ const v = u32[a]; if (v < 1024 || v >= LIM) continue; for (const w of words) if (hits[w].has(v)) ptr[w].push(a * 4); }
      const o = {}, RN = ['common', 'unusual', 'rare', 'epic', 'legendary', 'mythic', 'ultra', 'super'];
      o.rarityTable = ptr.common.find(a => RN.every((r, i) => str(at(a + i * 4)) === r));
      for (const a of ptr.none) for (let S = 8; S <= 512 && !o.petalMetadata; S += 4) if (str(at(a + S)) === 'basic' && str(at(a + 2 * S)) === 'light'){ o.petalMetadata = a; o.petalStride = S; }
      for (const a of ptr.none){ if (o.talentMeta || at(a + 4) !== 0) continue;
        for (let S = 8; S <= 512 && !o.talentMeta; S += 4){ let ok = true; for (let i = 1; i <= 8 && ok; i++) ok = at(a + i * S + 4) === i && !!id(at(a + i * S)); if (ok){ o.talentMeta = a; o.talentStride = S; } } }
      for (const a of ptr.rock){ if (o.metadata || u8[a + 4] !== 1) continue;
        for (let S = 8; S <= 4096 && !o.metadata; S += 4){ let ok = true; for (let t = 2; t <= 8 && ok; t++) ok = u8[a + (t - 1) * S + 4] === t && !!id(at(a + (t - 1) * S)); if (ok){ o.metadata = a - S; o.metadataStride = S; } } }
      const count = (b, S, f) => { let i = 1; while (i < 4096 && f(b + i * S, i)) i++; return i; };
      if (o.petalMetadata) o.petalCount = count(o.petalMetadata, o.petalStride, p => !!id(at(p)));
      if (o.talentMeta) o.talentCount = count(o.talentMeta, o.talentStride, (p, i) => at(p + 4) === i && !!id(at(p)));
      if (o.metadata) o.mobCount = count(o.metadata, o.metadataStride, (p, i) => u8[p + 4] === (i & 255) && !!id(at(p)));
      return o; },
    // world: the lowest static pointer to an object whose entity table holds live entities pointing back at it
    world(buf){
      const {n, u32, LIM} = this.view(buf);
      for (let a = 256; a < LIM >>> 2; a++){ const w = u32[a]; if (w < 65536 || (w & 3) || w > n - L.table - 256) continue;
        const base = u32[(w + L.table) >>> 2]; if (base < 65536 || (base & 3) || base > n - L.slots * L.stride) continue;
        for (let k = 0; k < L.slots; k++){ const e = base + k * L.stride, h = u32[(e + L.handle) >>> 2]; if (u32[e >>> 2] === w && h >= 32768 && (h & 32767) === k) return a * 4; } }
      return 0; },
    // loadout: a count (1-10), then 120 bytes later that many (petal, rarity) byte pairs including every kind of petal you have out
    loadout(buf, kinds){
      const {u8, u32, LIM} = this.view(buf); if (!kinds || !kinds.length) return 0;
      const need = [...new Set(kinds)], cand = [];
      for (let a = 1; a < (LIM >>> 2) - 64; a++){ const c = u32[a]; if (c < 1 || c > 10) continue; const s = a * 4 + 120, have = {}; let ok = true;
        for (let i = 0; i < c && ok; i++){ const t = u8[s + i * 2], r = u8[s + i * 2 + 1]; if (t >= L.petalCount || r > 9) ok = false; else if (t) have[t + '/' + r] = (have[t + '/' + r] || 0) + 1; }
        if (ok) for (const k of need) if (!have[k]){ ok = false; break; }
        if (ok) cand.push(a * 4); }
      return cand.length === 1 ? cand[0] : 0; },
    // talents: a 'received' flag (1), the level 156 bytes before it and the owned-talent bits 7120 bytes before it. Owned tiers of a talent are
    // consecutive, cost no more than the level's points and leave at most a tenth of them unspent; of those, the one with the most points spent is yours
    // (stray matches own one or two cheap talents). Talents aren't found for someone keeping lots of points unspent; the calculator then uses none.
    // levelOk(lvl), when given, must accept the level: your flower carries your level, so a leftover copy of someone else's talents is skipped.
    talents(buf, levelOk){
      const {u8, u32, LIM, at, str} = this.view(buf); if (!L.talentMeta) return 0;
      const names = [], cost = []; for (let i = 0; i < L.talentCount; i++){ names.push(str(at(L.talentMeta + i * L.talentStride)) || ''); cost.push(at(L.talentMeta + i * L.talentStride + 16)); }
      const tp = l => l + 9 * Math.floor(l / 10) + Math.floor((l + 5) / 10) - 1; let best = 0, most = 0, tie = false;
      for (let a = 7200; a < LIM; a += 4){ if (u32[a >>> 2] !== 1) continue; const lvl = u32[(a - 156) >>> 2]; if (lvl < 1 || lvl > 1000 || (levelOk && !levelOk(lvl))) continue;
        const b = a - 7120; if (u8[b] & 1 || u8[b + 14] || u8[b + 15]) continue; let spent = 0, ok = true; const fam = {};
        for (let i = 1; i < 112 && ok; i++) if ((u8[b + (i >> 3)] >> (i & 7)) & 1){ if (i >= L.talentCount) ok = false; else { spent += cost[i]; const m = /^(.*?)(\d+)$/.exec(names[i]); if (m) (fam[m[1]] = fam[m[1]] || []).push(+m[2]); } }
        if (!ok || !spent || spent > tp(lvl) || tp(lvl) - spent > Math.max(5, tp(lvl) / 10) || !Object.values(fam).every(v => Math.max(...v) - Math.min(...v) === v.length - 1)) continue;
        if (spent > most){ best = a; most = spent; tie = false; } else if (spent === most && u32[(best - 156) >>> 2] !== lvl) tie = true; }
      return tie ? 0 : best; }
  };

  // ---- Reader: read-only views over WebAssembly memory ----
  class Reader {
    constructor(mem){ this.mem = mem; this.refresh(); }
    refresh(){ const b = this.mem.buffer; this.buf = b; this.n = b.byteLength; this.d = new DataView(b); this.u = new Uint32Array(b); }
    ok(p, n=4){ return Number.isInteger(p) && p >= 4 && p <= this.n - n && (p & 3) === 0; }
    w(p){ return this.ok(p) ? this.u[p >>> 2] : 0; }
    str(p, lim=48){ if (!p || p + lim > this.n) return null; let s = '';
      for (let i = 0; i < lim; i++){ const c = this.d.getUint8(p + i); if (!c) return s || null; if (c < 32 || c > 126) return null; s += String.fromCharCode(c); } return null; }
    // the name tables are where the layout says they are
    tablesOk(){ return this.str(this.w(L.rarityTable)) === 'common' && this.str(this.w(L.petalMetadata)) === 'none' && this.str(this.w(L.petalMetadata + L.petalStride)) === 'basic' &&
      this.d.getUint8(L.metadata + L.metadataStride + 4) === 1 && this.str(this.w(L.metadata + L.metadataStride)) === 'rock'; }
    comp(e, off, size){ const p = this.w(e + off); return p && this.ok(p, size) && this.w(p) === e ? p : 0; }
    pos(p){ if (!p || (L.posFlag >= 0 && this.d.getUint8(p + L.posFlag) !== 1)) return null;
      const x = L.posF64 ? this.d.getFloat64(p + L.posX, true) : this.d.getFloat32(p + L.posX, true), y = L.posF64 ? this.d.getFloat64(p + L.posY, true) : this.d.getFloat32(p + L.posY, true);
      return Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) < 1e7 && Math.abs(y) < 1e7 ? {x, y} : null; }
    radius(e, p){ const q = L.radiusIn === 'size' ? this.comp(e, L.size, 64) : L.radiusIn === 'pos' ? p : 0; if (!q) return null;
      const r = this.d.getFloat32(q + L.radiusOff, true); return Number.isFinite(r) && r > 0 && r < 10000 ? r : null; }
    // Your equipped petals (top row): {type, rarity} byte pairs; names come from the client's petal table.
    loadout(){
      if (this.mem.buffer !== this.buf) this.refresh();
      if (!L.loadoutCount) return null;
      const n = this.w(L.loadoutCount); if (n < 1 || n > 10) return null;
      const out = [];
      for (let i = 0; i < n; i++){
        const id = this.d.getUint8(L.loadoutSlots + i * 2), r = this.d.getUint8(L.loadoutSlots + i * 2 + 1);
        if (!id){ out.push(null); continue; } if (id >= L.petalCount || r > 9) return null;
        const name = this.str(this.w(L.petalMetadata + id * L.petalStride)); if (!name) return null;
        out.push([name, r]);
      }
      return out;
    }
    // Your level and talents, read from the game. Returns null until the game has received them.
    talents(){
      if (this.mem.buffer !== this.buf) this.refresh();
      if (!L.talentLoaded || this.d.getUint8(L.talentLoaded) !== 1 || this.str(this.w(L.talentMeta)) !== 'none') return null;
      const lvl = this.w(L.level); if (lvl < 1 || lvl > 1000) return null;
      const tal = {}, owned = [];
      for (let i = 1; i < L.talentCount; i++){
        if (!((this.d.getUint8(L.talentBits + (i >> 3)) >> (i & 7)) & 1)) continue;
        const n = this.str(this.w(L.talentMeta + i * L.talentStride)); if (!n) return null;
        owned.push(n); const k = TA[n.replace(/\d+$/, '')]; if (k) tal[k] = (tal[k] || 0) + 1;
      }
      return {lvl, tal, owned};
    }
    // the game's view: centre and width in world units, or null
    camera(){ const b = camAddr, cvs = document.getElementById('canvas'); if (!b || !cvs || !this.ok(b, 48) || this.w(b + 20) !== cvs.width || this.w(b + 24) !== cvs.height) return null;
      const x = this.d.getFloat32(b + 4, true), y = this.d.getFloat32(b + 8, true), vw = this.d.getFloat32(b + 40, true);
      return Number.isFinite(x) && Number.isFinite(y) && vw > 100 && vw < 50000 ? {x, y, vw} : null; }
    // the damage numbers on screen now: [{h: handle of the object hit, kind, total: exact damage, t: when it appeared}]; null if the list doesn't read
    popups(){
      if (this.mem.buffer !== this.buf) this.refresh();
      if (!L.popOff) return null;
      const world = this.w(L.worldPointer), rec = L.popPtr < 0 ? world : this.w(world + L.popPtr), h = rec && rec + L.popOff; if (!h || !this.ok(h, 12)) return null;
      const c = this.w(h), cap = this.w(h + 4), d = this.w(h + 8); if (c > 512 || c > cap || cap > 65536 || (c && !this.ok(d, c * 96))) return null;
      const out = [];
      for (let i = 0; i < c; i++){ const e = d + i * 96, total = this.d.getFloat64(e + 16, true), kind = this.w(e + 4);
        if (!(total >= 0 && total < 1e13) || kind > 15) return null;
        out.push({h: this.w(e), kind, total, t: this.d.getFloat64(e + 24, true)}); }
      return out;
    }
    sample(){
      if (this.mem.buffer !== this.buf) this.refresh();
      const world = this.w(L.worldPointer); if (!world || !this.ok(world, L.table + L.segments * 4)) return null;
      let me = 0, ents = 0, unread = 0; const cc = this.w(world + L.ctlCount);
      if (cc > 0 && cc <= 32){ const list = this.w(world + L.ctlList), c = list && this.w(list); if (c && this.ok(c, L.ctlRec + 4)) me = this.w(c + L.ctlRec); }
      const mobs = [], petals = [], players = [], summons = []; let player = null;
      for (let s = 0; s < L.segments; s++){
        const base = this.w(world + L.table + s * 4); if (!base || !this.ok(base, L.slots * L.stride)) continue;
        for (let k = 0; k < L.slots; k++){
          const e = base + k * L.stride, id = this.w(e + L.handle);
          if (id < 32768 || (id & 32767) !== s * 512 + k || this.w(e) !== world) continue;
          ents++;
          const h = this.comp(e, L.health, 64), p = this.comp(e, L.position, L.posY + 8); if (!p) continue;
          const mob = this.comp(e, L.mob, 64), pet = this.comp(e, L.petal, 64), pl = this.comp(e, L.player, 24);
          const at = this.pos(p); if (!at) continue;
          if (L.posAddR){ const rr = this.radius(e, p); if (rr){ at.x += rr; at.y += rr; } }
          if (pl){ const f = {...at, id, addr: e, me: e === me, r: this.radius(e, p) || 25}; players.push(f); if (f.me) player = f; continue; }
          if (pet){ const o = this.w(e + L.owner); if (o) petals.push({...at, owner: o, kind: this.d.getUint8(pet + L.petType) + '/' + this.d.getUint8(pet + L.petRar)}); continue; }
          if (!mob && h) unread++;   // has health but reads as no mob: if there are such objects and no mobs, the mob part is wrong
          if (mob && h){
            // summoned mob (the game's Summon marker): no label; its hits count for the player who summoned it
            if (L.mobSummon >= 0 && this.d.getUint8(mob + L.mobSummon) & 1){ summons.push({...at, owner: this.w(e + L.owner), r: this.radius(e, p) || 30}); continue; }
            const typeId = this.d.getUint8(mob + L.mobType), rar = this.d.getUint8(mob + L.mobRar);
            let type = null; if (typeId >= 1 && typeId < L.mobCount){ const m = L.metadata + typeId * L.metadataStride; if (this.d.getUint8(m + 4) === typeId) type = this.str(this.w(m)); }
            mobs.push({id, addr: e, type, rar: rar <= 9 ? rar : null, x: at.x, y: at.y,
              r: this.radius(e, p) || 30, hp: this.d.getUint8(h + L.hpByte) / 255});
          }
        }
      }
      // a summon's owner is stored like a petal's (the owner's address); keep it only if it is a flower in view
      const flowers = new Set(players.map(f => f.addr));
      for (const m of summons) if (!flowers.has(m.owner)) m.owner = 0;
      // you are the flower the game's camera is centred on (the controller list can name another flower)
      const cam = this.camera();
      if (cam && players.length){ let best = null, bd = 400; for (const f of players){ const d = Math.hypot(f.x - cam.x, f.y - cam.y); if (d < bd){ bd = d; best = f; } }
        if (best && best !== player){ for (const f of players) f.me = f === best; player = best; me = best.addr; } }
      return {player, players, mobs, petals, summons, me, ents, unread};
    }
  }

  // ---- Damage tracking per mob, split between the players hitting it ----
  // The client only knows each mob's health as a fraction (1/255 steps), not who dealt it. So each drop is
  // credited to the flowers whose petals (or bodies) are touching the mob at that moment, split evenly.
  // Drops with nobody touching (poison, lightning) go to whoever touched it in the last 3 seconds.
  // Where the game's damage numbers can be read (Reader.popups), your damage is exact instead: each number is the damage the server reported,
  // on the object it names. Hits close together add into one number, so the growth of each number since the last frame is counted.
  const WINDOW = 3000, track = new Map(), kills = []; window.__FLL_KILLS = kills;   // kills: for testing
  function markDead(s, t){ if (s.deadAt) return; s.deadAt = t;
    if (popLive && (s.ex || s.firstMine)){ s.kill = {mob: s.info && s.info.name, rar: s.m.rar, at: t, exact: true, players: [...s.by.keys()].filter(o => o !== '?').length, solo: s.by.size <= 1,
      calc: calc && calc.dps && s.info && calc.reqMob === s.info.name && calc.reqRar === s.m.rar ? Math.round(calc.dps) : null}; exKill(s); kills.push(s.kill); return; }
    if (s.firstMine && s.maxHp) kills.push({mob: s.info && s.info.name, rar: s.m.rar, fightS: +((t - s.firstMine) / 1000).toFixed(2), share: +s.mine.toFixed(3),
      players: [...s.by.keys()].filter(o => o !== '?').length, avg: Math.round(s.mine * s.maxHp / Math.max(.25, (t - s.firstMine) / 1000)), at: t,
      calc: calc && calc.dps && s.info && calc.reqMob === s.info.name && calc.reqRar === s.m.rar ? Math.round(calc.dps) : null, solo: s.by.size === 1}); }
  // exact kill numbers: damage numbers can arrive a frame after the mob is gone, so the kill is updated as they come
  function exKill(s){ const k = s.kill; if (!k) return; if (!s.ex){ k.avg = 0; k.fightS = 0; return; } k.fightS = +Math.max(.25, (s.deadAt - s.firstEx) / 1000).toFixed(2); k.avg = Math.round(s.ex / k.fightS);
    k.dealt = Math.round(s.ex); k.share = s.maxHp ? +Math.min(1, s.ex / s.maxHp).toFixed(3) : null; }
  let popSeen = new Map(), popLive = false;
  function exact(t){
    const pops = reader.popups(); if (!pops){ popLive = false; return; }
    const byId = new Map(); for (const s of track.values()) byId.set(s.m.id, s);
    const now = new Map();
    for (const p of pops){ const k = p.h + ':' + p.kind + ':' + p.t, prev = popSeen.get(k); now.set(k, Math.max(p.total, prev || 0));
      // (numbers already up when reading starts are skipped: they may have been counted before)
      if (!popLive && prev === undefined) continue;
      const d = p.total - (prev || 0), s = byId.get(p.h); if (!(d > 0) || !s) continue;
      s.ex = (s.ex || 0) + d; s.exHits.push([t, d]); if (!s.firstEx) s.firstEx = t; s.lastHit = t; if (s.deadAt) exKill(s); }
    popSeen = now; popLive = true;
  }
  function update(snap, t){
    const seen = new Set(), meAddr = snap.me;
    for (const m of snap.mobs){
      const key = m.id + ':' + m.addr; seen.add(key);
      let s = track.get(key);
      const info = mobInfo(m.type);
      if (!s){ s = {first: t, startHp: m.hp, last: m.hp, by: new Map(), hits: [], exHits: [], ex: 0, firstEx: 0, lastHit: 0, recent: [], recentAt: 0, info,
        maxHp: info && info.hp && m.rar !== null ? info.hp[m.rar] : null}; track.set(key, s); }
      s.m = m; s.t = t; if (m.hp <= 0) markDead(s, t); else s.deadAt = 0;
      // who is touching it now
      const reach = m.r + 45, touching = new Set();
      for (const p of snap.petals) if (Math.hypot(p.x - m.x, p.y - m.y) <= reach) touching.add(p.owner);
      for (const f of snap.players) if (Math.hypot(f.x - m.x, f.y - m.y) <= m.r + f.r + 10) touching.add(f.addr);
      for (const u of snap.summons) if (u.owner && Math.hypot(u.x - m.x, u.y - m.y) <= m.r + u.r + 10) touching.add(u.owner);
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
      s.hits = s.hits.filter(h => t - h[0] <= WINDOW); s.exHits = s.exHits.filter(h => t - h[0] <= WINDOW);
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
    const ex = s.ex > 0, H = ex ? s.exHits : s.hits, end = s.deadAt || t, span = Math.max(500, Math.min(WINDOW, end - (H[0] ? H[0][0] : end)));
    const got = H.reduce((a, h) => a + h[1], 0) / (span / 1000);   // exact: damage per second; else your health fraction per second
    const dps = ex ? got : s.maxHp ? got * s.maxHp : null, rate = ex ? (s.maxHp ? got / s.maxHp : 0) : got;
    // Whole-fight average: everything you dealt / time from your first hit to the kill (or now).
    const first = ex ? s.firstEx : s.firstMine, fightS = first ? Math.max(.25, ((s.deadAt || t) - first) / 1000) : 0;
    const avg = ex && fightS ? s.ex / fightS : s.maxHp && fightS ? (s.mine || 0) * s.maxHp / fightS : null;
    const r = s.m.rar !== null ? s.m.rar : 0, lp = lootPct(r) / 100, n = topN(r);
    const list = [...s.by].filter(([o]) => o !== '?').sort((a, b) => b[1].dmg - a[1].dmg);
    const mine = s.by.get(snap.me), share = ex && s.maxHp ? Math.min(1, s.ex / s.maxHp) : mine ? mine.dmg : 0, rank = mine ? list.findIndex(([o]) => o === snap.me) + 1 : 0;
    const freeloot = r >= 7 && list.length <= 25;
    const inTop = rank > 0 && (rank <= n || freeloot);
    const enough = share >= lp - 1e-6;
    const dist = snap.player ? Math.hypot(snap.player.x - s.m.x, snap.player.y - s.m.y) : Infinity;
    const toLoot = enough ? 0 : rate > 0 ? (lp - share) / rate : Infinity;
    // total damage from everyone, to estimate kill time
    const kill = (s.allRate || rate) > 0 ? s.m.hp / Math.max(rate, s.allRate || 0) : Infinity;
    return {rate, dps, avg, fightS, lp, n, share, rank, players: list.length, freeloot, inTop, enough, lootable: enough && inTop && dist <= LOOT_RANGE,
      dist, toLoot, kill, list, sure: s.startHp >= 0.999, ex, dealt: s.ex};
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
  hud.style.cssText = 'position:fixed;right:14px;bottom:14px;z-index:2147483647;min-width:170px;max-width:320px;padding:10px 14px 11px;border-radius:12px;' +
    'background:rgba(16,18,24,.78);border:1px solid rgba(255,255,255,.08);box-shadow:0 4px 18px rgba(0,0,0,.35);color:#fff;' +
    'font:12px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif;user-select:none;pointer-events:none';
  hud.innerHTML = '<div style="display:flex;align-items:center;gap:6px;font-size:11px;letter-spacing:.04em;text-transform:uppercase;opacity:.6">' +
    '<span data-fll="dot" style="width:7px;height:7px;border-radius:50%;background:#888"></span>FlorrDpsCal Live</div>' +
    '<div data-fll="big" style="font-size:24px;font-weight:700;margin-top:3px;letter-spacing:-.01em">—</div>' +
    '<div data-fll="sub" style="opacity:.72"></div>' +
    '<div data-fll="kill" style="display:none;margin-top:7px;padding-top:6px;border-top:1px solid rgba(255,255,255,.1)">' +
    '<div data-fll="kt" style="font-size:11px;opacity:.6"></div><div data-fll="kv" style="font-weight:600"></div></div>';
  const $ = n => hud.querySelector('[data-fll=' + n + ']');
  function setHud(dot, big, sub){ $('dot').style.background = dot; $('big').textContent = big; $('sub').textContent = sub; }
  const ctx = cv.getContext('2d');
  const fmt = n => n >= 1e9 ? (n / 1e9).toFixed(2) + 'b' : n >= 1e6 ? (n / 1e6).toFixed(2) + 'm' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : Math.round(n) + '';
  const ft = s => !isFinite(s) ? '—' : s < 60 ? s.toFixed(1) + 's' : Math.floor(s / 60) + 'm ' + Math.round(s % 60) + 's';
  const RC = ['#7eef6d','#ffe65d','#7d82ff','#b067ff','#ff5a5a','#1fdbde','#ff2b75','#2bffa3','#c9a4ff','#ffffff'];
  const FONT = (w, px) => w + ' ' + px + 'px system-ui,-apple-system,"Segoe UI",sans-serif';
  const PAD = 10, GAP = 3;
  // A label card: rows of [text, color, size, weight]. measure() gives its size, card() draws it centred on x.
  const BAR = 6, BAR_W = 130;
  function measure(rows){ let w = 0, h = PAD * 2 - GAP;
    for (const r of rows){ if (r.bar !== undefined){ w = Math.max(w, BAR_W); h += BAR + GAP + 2; continue; } ctx.font = FONT(r[3] || 500, r[2] || 12); w = Math.max(w, ctx.measureText(r[0]).width); h += (r[2] || 12) + 4 + GAP; }
    return {w: w + PAD * 2, h}; }
  function card(x, y, rows, w, h){
    ctx.fillStyle = 'rgba(16,18,24,.5)'; ctx.strokeStyle = 'rgba(255,255,255,.08)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(x - w / 2, y, w, h, 10); ctx.fill(); ctx.stroke();
    let yy = y + PAD; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (const r of rows){
      if (r.bar !== undefined){ const bw = w - PAD * 2, f = Math.max(0, Math.min(1, r.bar)) || 0; yy += 1;
        ctx.fillStyle = 'rgba(255,255,255,.15)'; ctx.beginPath(); ctx.roundRect(x - bw / 2, yy, bw, BAR, BAR / 2); ctx.fill();
        if (f > 0){ ctx.fillStyle = r.color; ctx.beginPath(); ctx.roundRect(x - bw / 2, yy, Math.max(BAR, bw * f), BAR, BAR / 2); ctx.fill(); }
        yy += BAR + GAP + 1; continue; }
      ctx.font = FONT(r[3] || 500, r[2] || 12); ctx.fillStyle = r[1] || '#fff'; ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 3;
      ctx.fillText(r[0], x, yy); ctx.shadowBlur = 0; yy += (r[2] || 12) + 4 + GAP; }
  }
  // 'Mythic Soldier Ant', '神话兵蚁'; Spanish and Russian put the rarity in brackets so it needn't agree with the name's gender
  const mobLabel = (rar, info, type) => { const n = info ? mobName(info.name) : type || tr('mob'); if (rar === null || rar === undefined) return n;
    return LANG === 'zh' ? rarName(rar) + n : LANG === 'en' ? rarName(rar) + ' ' + n : n + ' (' + rarName(rar) + ')'; };
  function draw(snap, t){
    const W = innerWidth, H = innerHeight, dpr = devicePixelRatio || 1;
    if (cv.width !== W * dpr || cv.height !== H * dpr){ cv.width = W * dpr; cv.height = H * dpr; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    if (!snap || !snap.player) return;
    // Camera: the game's own view centre and width in world units when it can be read (the zoom changes as you play);
    // else your flower at the centre with the scale checked against the game on 11 Dec 2026.
    const cam = reader && reader.camera(), k = cam ? W / cam.vw : Math.max(W / 1920, H / 1080), cx = cam ? cam.x : snap.player.x, cy = cam ? cam.y : snap.player.y;
    const pct = v => (v * 100).toFixed(v < .1 ? 1 : 0) + '%';
    const cards = [];
    for (const s of track.values()){
      // a mob you hit keeps its card until it dies (a dummy never dies: 6 s after your last hit)
      if (!s.lastHit || (t - s.t > 300 && !s.deadAt) || (s.deadAt && t - s.deadAt > 2000) || (s.m.type === 'dummy' && t - s.lastHit > 6000)) continue;
      const m = s.m, st = stats(s, t, snap), x = W / 2 + (m.x - cx) * k,
        // below the game's own label under the mob (name, health bar, rarity: about a third of the radius, at least 45 units; a dummy adds 3 lines of stats)
        y = H / 2 + (m.y - cy + m.r + Math.max(45, m.r * .33) + (m.type === 'dummy' ? 60 : 0)) * k + 4;
      if (x < -150 || x > W + 150 || y < -150 || y > H + 150) continue;
      const live = s.deadAt ? st.avg : st.dps;
      const calcOk = calc && calc.dps && s.info && calc.reqMob === s.info.name && calc.reqRar === m.rar;
      const rows = [[mobLabel(m.rar, s.info, m.type), m.rar !== null ? RC[m.rar] : '#ccc', 12, 600],
        [live !== null ? (st.ex ? '' : '~') + fmt(live) + ' DPS' : (st.rate * 100).toFixed(1) + '%/s', '#fff', 20, 700]];
      if (calcOk) rows.push([tr('calc') + ' ' + fmt(calc.dps) + (live ? ' · ' + Math.round(live / calc.dps * 100) + '%' : ''), '#b9b2ff', 11, 500]);
      if (m.type === 'dummy'){ if (st.ex) rows.push([tr('dealt', fmt(st.dealt)), '#e6e6e6', 12, 500]); cards.push({x, y, rows, ...measure(rows)}); continue; }
      rows.push([tr('you') + ' ' + pct(st.share) + (st.players > 1 ? ' · ' + tr('rank', st.rank, st.players) : ''), '#e6e6e6', 12, 500]);
      // damage still needed for loot, with a bar (exact when the damage numbers are read)
      if (s.maxHp && !st.enough){ const need = Math.max(0, st.lp * s.maxHp - st.share * s.maxHp);
        rows.push([tr('need', fmt(need)) + (isFinite(st.toLoot) ? ' · ' + ft(st.toLoot) : ''), '#ffc861', 12, 600]); rows.push({bar: st.share / st.lp, color: '#ffc861'}); }
      else if (s.maxHp) rows.push({bar: 1, color: st.lootable ? '#6ff08c' : '#ffc861'});
      if (st.lootable) rows.push([tr(st.freeloot && st.players > 1 ? 'freeloot' : 'lootable'), '#6ff08c', 12, 600]);
      else if (st.enough || !s.maxHp) rows.push([!st.enough ? tr('lootIn', ft(st.toLoot)) : !st.inTop ? tr('notTop', st.n) : tr('tooFar'), '#ffc861', 12, 600]);
      if (st.players > 1){
        const others = st.list.filter(([o]) => o !== snap.me).slice(0, 3).map(([, c]) => pct(c.dmg));
        if (others.length) rows.push([tr('others') + ' ' + others.join(' · '), '#9a9a9a', 11, 500]);
      }
      rows.push([s.deadAt ? (st.fightS ? tr('killedIn', st.fightS.toFixed(1) + 's') : tr('killed')) : tr('diesIn', ft(st.kill)) + (st.sure ? '' : ' · ' + tr('estimate')), s.deadAt ? '#ff8f8f' : '#9a9a9a', 11, 500]);
      cards.push({x, y, rows, ...measure(rows)});
    }
    // Mobs close together: push lower cards down until none overlap.
    cards.sort((a, b) => a.y - b.y);
    const placed = [];
    for (const c of cards){
      for (let moved = true, n = 0; moved && n < 20; n++){ moved = false;
        for (const p of placed) if (Math.abs(c.x - p.x) < (c.w + p.w) / 2 + 4 && c.y < p.y + p.h + 4 && c.y + c.h > p.y - 4){ c.y = p.y + p.h + 6; moved = true; } }
      placed.push(c); card(c.x, c.y, c.rows, c.w, c.h);
    }
  }
  // Last kill: your average DPS over the whole fight, and how close it came to the calculated DPS for that mob.
  function showKill(t){
    let kl = null; for (let i = kills.length - 1; i >= 0 && !kl; i--) if (kills[i].fightS >= 1 && kills[i].avg) kl = kills[i];
    const box = $('kill');
    if (!kl || t - kl.at > 10000 || !kl.avg){ box.style.display = 'none'; return; }
    box.style.display = '';
    $('kt').textContent = tr('lastKill') + ' · ' + mobLabel(kl.rar, kl.mob ? {name: kl.mob} : null);
    $('kv').textContent = fmt(kl.avg) + ' DPS' + (kl.calc ? ' · ' + tr('ofCalc', Math.round(kl.avg / kl.calc * 100) + '%') : '') + ' · ' + kl.fightS.toFixed(1) + 's';
  }

  // ---- Main loop ----
  let reader = null, status = 'waiting', errMsg = '', lastFind = -1e9, lastEnt = -1e9;
  const hasAll = () => L.loadoutCount && L.talentLoaded;
  let camAddr = 0, lastCam = -1e9;
  let noPlayer = 0, lastLayout = -1e9, badLo = 0, badTal = 0, lastPop = -1e9, badPop = 0, badMob = 0;
  const LAYOUT_KEYS = ['position','petal','player','size','health','mob','owner','posF64','posFlag','posX','posY','radiusIn','radiusOff','posAddR','hpByte','mobSummon','mobType','mobRar','petType','petRar','ctlCount','ctlList','ctlRec','popPtr','popOff'];
  function fixLayout(){
    const keep = L, world = reader.w(L.worldPointer);
    for (const k in LAYOUTS){ L = {...keep, ...LAYOUTS[k]}; const s = reader.sample(); if (s && s.player){ layoutName = k; saved = false; return true; } }
    L = keep; const o = world && Find.layout(reader, world);
    if (o){ L = {...keep, ...o}; const s = reader.sample(); if (s && s.player){ layoutName = 'mapped'; saved = false; return true; } }
    L = keep; return false;
  }
  // What was found after an update is saved in this browser (florr.io's local storage, nothing leaves your computer) with the game's version,
  // so the search runs once per florr update instead of on every visit.
  const STORE = 'FlorrDpsCalLive.layout';
  let saved = false;
  function loadSaved(){ try { const s = JSON.parse(localStorage.getItem(STORE) || 'null'); return s && s.v === 2 && s.build === window.versionHash && s.L ? s.L : null; } catch (e){ return null; } }
  function saveLayout(){ try { localStorage.setItem(STORE, JSON.stringify({v: 2, build: window.versionHash, at: new Date().toISOString(), L})); saved = true; } catch (e){} }
  function connect(t){ const ok = connect0(t);
    if (ok && !L.popOff){ const k = POPUPS[String(window.versionHash || '').slice(0, 8)]; if (k) L = {...L, ...k}; }
    return ok; }
  function connect0(t){
    const asm = window.Module && window.Module.asm; if (!asm) return false;
    const mem = Object.values(asm).find(v => v instanceof WebAssembly.Memory); if (!mem) return false;
    const r = new Reader(mem);
    if (window.versionHash === BUILD && (L = KNOWN, r.tablesOk())){ reader = r; adapted = false; return true; }
    // found before for this game version: use it (still checked as it runs, and searched again if it stops fitting)
    const keep = loadSaved(); if (keep && (L = {...KNOWN, ...keep}, r.tablesOk())){ reader = r; adapted = true; saved = true; layoutName = 'saved'; return true; }
    // The game was updated (or the layout differs): look for the tables again, at most every 2 seconds.
    if (t - lastFind < 2000) return false; lastFind = t;
    const o = Find.tables(mem.buffer);
    if (!o.rarityTable || !o.petalMetadata || !o.metadata){ status = 'needsUpdate'; return false; }
    L = {...KNOWN, ...layoutFor(window.versionHash), ...o, worldPointer: 0, loadoutCount: 0, loadoutSlots: 0, talentBits: 0, talentLoaded: 0, level: 0};
    layoutName = LAYOUTS[String(window.versionHash || '').slice(0, 8)] ? String(window.versionHash).slice(0, 8) : 'ecbdece7?';
    if (!o.talentMeta) L.talentMeta = 0;
    if (!r.tablesOk()){ status = 'needsUpdate'; return false; }
    L.worldPointer = Find.world(mem.buffer);
    // the object table itself changed shape: find it from scratch
    if (!L.worldPointer && t - lastEnt > 5000){ lastEnt = t; const e = Find.entities(mem.buffer); if (e) L = {...L, ...e}; }
    if (!L.worldPointer){ status = 'adapting'; return false; }   // not in a game yet: try again
    reader = r; adapted = true; return true;
  }
  // After an update, the loadout needs your petals out and the talents need the game to have sent them: keep looking until both are found.
  function adaptMore(snap, t){
    // damage numbers: looked for while you are hitting something (the list only shows up while numbers are on screen), and dropped if it stops reading
    if (snap && snap.player && !L.popOff && t - lastPop > 5000){ let fighting = false; for (const s of track.values()) if (t - s.recentAt < 1000 && s.recent.includes(snap.me)) fighting = true;
      if (fighting){ lastPop = t; const o = Find.popups(reader.mem.buffer, reader.w(L.worldPointer), new Set(snap.mobs.map(m => m.id))); if (o){ L = {...L, ...o}; saved = false; } } }
    if (snap && snap.player && L.popOff && !reader.popups()){ badPop = badPop || t; if (t - badPop > 5000){ L = {...L, popPtr: 0, popOff: 0}; saved = false; badPop = 0; } } else badPop = 0;
    if (!adapted) return;
    if (snap && snap.ents > 3 && !snap.player){ noPlayer = noPlayer || t; if (t - noPlayer > 1500 && t - lastLayout > 3000){ lastLayout = t; fixLayout(); } } else noPlayer = 0;
    // objects with health that read as no mob while no mob reads at all (a wrong saved mob part): map again, keep it if mobs then read
    if (snap && snap.player && !snap.mobs.length && snap.unread > 0){ badMob = badMob || t; if (t - badMob > 3000 && t - lastLayout > 3000){ lastLayout = t;
      const keep = L, o = Find.layout(reader, reader.w(L.worldPointer)); if (o){ L = {...L, ...o}; const s = reader.sample(); if (s && s.player && s.mobs.length){ layoutName = 'mapped'; saved = false; badMob = 0; } else L = keep; } } } else badMob = 0;
    // mapped with no mob in view: map again until the mob part is known
    if (snap && snap.player && !L.mob && t - lastLayout > 3000){ lastLayout = t; const o = Find.layout(reader, reader.w(L.worldPointer)); if (o && o.mob){ L = {...L, ...o}; saved = false; } }
    // a saved loadout or talent address that stops reading sensibly while you play is searched for again
    if (snap && snap.player && L.loadoutCount && !reader.loadout()){ badLo = badLo || t; if (t - badLo > 5000){ L = {...L, loadoutCount: 0, loadoutSlots: 0}; saved = false; badLo = 0; } } else badLo = 0;
    if (snap && snap.player && L.talentLoaded && !reader.talents()){ badTal = badTal || t; if (t - badTal > 15000){ L = {...L, talentLoaded: 0, level: 0, talentBits: 0}; saved = false; badTal = 0; } } else badTal = 0;
    if (!saved && hasAll() && L.mob && snap && snap.player && reader.talents()) saveLayout();
    if (hasAll() || t - lastFind < 3000) return; lastFind = t;
    const buf = reader.mem.buffer;
    if (!L.loadoutCount && snap && snap.player){ const kinds = snap.petals.filter(p => p.owner === snap.me).map(p => p.kind), a = Find.loadout(buf, kinds); if (a) L = {...L, loadoutCount: a, loadoutSlots: a + 120}; }
    // some builds fill in the talent table only once you're logged in and in a game, so keep looking for it too
    if (!L.talentMeta){ const o = Find.tables(buf); if (o.talentMeta) L = {...L, talentMeta: o.talentMeta, talentStride: o.talentStride, talentCount: o.talentCount}; }
    // your level is on your flower's player part (a 16-bit number near its start): only talents for that level can be yours
    if (!L.talentLoaded && L.talentMeta && snap && snap.player){ const pp = reader.comp(snap.player.addr, L.player, 64);
      const levelOk = pp ? lvl => { for (let k = 12; k < 64; k += 2) if (reader.d.getUint16(pp + k, true) === lvl) return true; return false; } : null;
      const a = levelOk && Find.talents(buf, levelOk); if (a) L = {...L, talentLoaded: a, level: a - 156, talentBits: a - 7120}; }
  }
  function loop(){
    if (stopped) return;
    const t = performance.now(); let snap = null;
    try {
      if (!reader && !connect(t)){ setHud(status === 'waiting' ? '#888' : status === 'adapting' ? '#6fb6ff' : '#ff6b6b', '—', tr(status, errMsg)); draw(null, t); return requestAnimationFrame(loop); }
      snap = reader.sample(); talents = reader.talents() || talents;
      adaptMore(snap, t);
      if (snap && snap.players.length && !reader.camera() && t - lastCam > 2000){ lastCam = t; const cvs = document.getElementById('canvas'); if (cvs) camAddr = Find.camera(reader.mem.buffer, cvs.width, cvs.height, snap.player || snap.players[0]); }
      if (snap){ update(snap, t); exact(t); allRates(t);
        let tgt = null; for (const s of track.values()) if (s.lastHit && (!tgt || s.lastHit > tgt.lastHit)) tgt = s;
        // Dummies never lose health, so they never become the target: when one is close, use its rarity.
        let dum = null; if (!tgt && snap.player) for (const m of snap.mobs) if (m.type === 'dummy' && m.rar !== null){ const d = Math.hypot(m.x - snap.player.x, m.y - snap.player.y); if (d < 1000 && (!dum || d < dum.d)) dum = {d, rar: m.rar}; }
        const lo = reader.loadout(), mob = tgt && tgt.info ? tgt.info.name : 'Target Dummy', rar = tgt && tgt.m.rar !== null ? tgt.m.rar : dum ? dum.rar : 7;
        askEngine(lo, mob, rar);
        if (!snap.player) setHud('#888', '—', tr('noGame'));
        else if (!engineReady) setHud('#6fb6ff', '…', tr('loading'));
        else if (!lo) setHud('#ffc861', '—', adapted && !L.loadoutCount ? tr('adapting') : tr('noLoadout'));
        else if (calc && calc.err) setHud('#ff6b6b', '—', tr('calcErr'));
        else if (calc) setHud('#6ff08c', fmt(calc.dps) + ' DPS', tr('vs', mobLabel(calc.reqRar, {name: calc.mob || 'Target Dummy'})) + (talents ? ' · ' + tr('lvl', talents.lvl) : '') +
          (calc.unknown && calc.unknown.length ? ' · ? ' + calc.unknown.join(', ') : ''));
      } else setHud('#888', '—', tr('noGame'));
      showKill(t);
    } catch (e){ status = 'error'; errMsg = e.message; reader = null; console.warn('FlorrDpsCal Live:', e); }
    draw(snap, t); requestAnimationFrame(loop);
  }
  const start = () => { document.body.append(cv, hud); startEngine(); requestAnimationFrame(loop); };
  document.body ? start() : addEventListener('DOMContentLoaded', start);
  window.__FLL_DEBUG = () => reader && reader.sample();   // for testing: returns what the overlay sees
  // for testing: run the address finder on the current game and compare with the known layout
  window.__FLL_FIND = () => { const mem = Object.values(window.Module.asm).find(v => v instanceof WebAssembly.Memory), buf = mem.buffer, t0 = performance.now();
    const o = Find.tables(buf), keep = L; L = {...L, ...o}; const s = reader && reader.sample();
    const res = {...o, worldPointer: Find.world(buf), loadoutCount: Find.loadout(buf, s ? s.petals.filter(p => p.owner === s.me).map(p => p.kind) : []), talentLoaded: Find.talents(buf, s && s.player ? (pp => lvl => { for (let k = 12; k < 64; k += 2) if (reader.d.getUint16(pp + k, true) === lvl) return true; return false; })(reader.comp(s.player.addr, L.player, 64)) : null)};
    L = keep; res.ms = Math.round(performance.now() - t0); res.matches = Object.fromEntries(Object.keys(res).filter(k => k in KNOWN).map(k => [k, res[k] === KNOWN[k]])); return res; };
  // for testing: map the entity layout from scratch and compare with the one in use
  window.__FLL_MAP = () => { const o = reader && Find.layout(reader, reader.w(L.worldPointer)); return !o ? {failed: Find.why} : {found: o, same: Object.fromEntries(LAYOUT_KEYS.filter(k => k in o).map(k => [k, o[k] === L[k]]))}; };
  // for testing: the numbers behind each label (read-only summary)
  window.__FLL_STATE = () => { const t = performance.now(), snap = reader && reader.sample();
    return {build: window.versionHash, status, adapted, camera: reader && reader.camera(), damageNumbers: !!L.popOff && popLive, layout: layoutName, saved, entity: Object.fromEntries(LAYOUT_KEYS.map(k => [k, L[k]])), lang: LANG, connected: !!reader, view: [innerWidth, innerHeight, devicePixelRatio],
      player: snap && snap.player && {x: snap.player.x, y: snap.player.y, r: snap.player.r}, summons: snap && snap.summons,
      loadout: reader && reader.loadout(), talents, calc: calc && {dps: calc.dps, mob: calc.mob, unknown: calc.unknown, err: calc.err},
      mobs: snap ? [...track.values()].filter(s => s.lastHit && t - s.lastHit < 15000).map(s => { const st = stats(s, t, snap);
        return {type: s.m.type, name: s.info && s.info.name, rar: s.m.rar, x: s.m.x, y: s.m.y, r: s.m.r, hp: s.m.hp, startHp: s.startHp, maxHp: s.maxHp,
          dps: st.dps, avg: st.avg, exact: st.ex, dealt: st.dealt, fightS: st.fightS, dead: !!s.deadAt, share: st.share, rank: st.rank, players: st.players, lootable: st.lootable, kill: st.kill, dist: st.dist}; }) : []}; };
})();
