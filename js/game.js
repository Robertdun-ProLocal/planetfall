// ============================================================================
//  PLANETFALL core engine — rules, economy, units, combat, turn processing.
//  Global mutable game state lives in window.G. UI/Render read it; Game mutates.
// ============================================================================
(function (global) {
  const D = global.DATA;
  let G = null;

  // ---------- geometry helpers ----------
  const idx = (x, y) => y * G.width + x;
  const inB = (x, y) => x >= 0 && y >= 0 && x < G.width && y < G.height;
  const tile = (x, y) => G.tiles[idx(x, y)];
  const DIRS8 = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
  function neighbors(x, y) { const o = []; for (const [dx,dy] of DIRS8){ const nx=x+dx,ny=y+dy; if(inB(nx,ny)) o.push([nx,ny]); } return o; }
  function ring(x, y, r) { const o = []; for (let dy=-r;dy<=r;dy++) for (let dx=-r;dx<=r;dx++){ if(dx===0&&dy===0)continue; if(Math.max(Math.abs(dx),Math.abs(dy))>r)continue; const nx=x+dx,ny=y+dy; if(inB(nx,ny))o.push([nx,ny]); } return o; }
  function dist(ax, ay, bx, by) { return Math.max(Math.abs(ax-bx), Math.abs(ay-by)); }

  // ---------- yields ----------
  // returns {n, m, e} for a worked tile; isCenter = the base square itself.
  function tileYield(t, fac, isCenter) {
    let n = 0, m = 0, e = 0;
    if (t.type === 'deep') return { n: 0, m: 0, e: isCenter ? 1 : 0 };
    if (t.type === 'sea') {
      n = 1; e = 1;
      if (t.bonus === 'n') n += 2;
      if (t.bonus === 'e') e += 2;
    } else {
      // land
      if (t.fungus && !t.farm && !t.mine && !t.solar && !t.forest) {
        n = fac.mods.fungusNutrient ? 1 : 0;
        if (fac.techs.has('ecology')) e += 1;
      } else if (t.forest) {
        n = 1; m = 1;
        if (t.cond) n += 1;
      } else {
        n = t.moist;                                   // arid0 / moist1 / rainy2
        if (t.farm) { n += 1; if (fac.techs.has('genejack')) n += 1; }
        if (t.cond) n += 1;
        m = (t.rocky >= 2 ? 1 : 0);
        if (t.mine) m += (t.rocky >= 1 ? 2 : 1);
        if (t.bore) { m += 4; e += 2; }
        e = 0;
        if (t.solar) e += 1 + Math.floor(t.elev * 3);
        if (t.river) e += 1;
      }
      if (t.river) n += (t.fungus ? 0 : 0); // rivers mainly add energy above
      if (t.bonus === 'n') n += 2;
      if (t.bonus === 'm') m += 2;
      if (t.bonus === 'e') e += 2;
    }
    if (isCenter) { n = Math.max(n, 1); m = Math.max(m, 1); e = Math.max(e, 1); }
    return { n, m, e };
  }

  // ---------- bases ----------
  function tileWorkedByOther(x, y, baseId) {
    for (const b of G.bases) { if (b.id === baseId) continue; if (b.worked.some(w => w[0]===x && w[1]===y)) return true; }
    return false;
  }
  // choose the best `pop` tiles in radius 2 (plus the forced center) for a base.
  function assignWork(b) {
    const fac = G.factions[b.faction];
    const candidates = ring(b.x, b.y, 2).filter(([x,y]) => {
      const t = tile(x,y);
      if (t.baseId >= 0) return false;
      if (t.type === 'deep' && !fac.techs.has('flex')) return false;
      if (tileWorkedByOther(x, y, b.id)) return false;
      return true;
    }).map(([x,y]) => { const y2 = tileYield(tile(x,y), fac, false); return { x, y, v: y2.n*1.6 + y2.m*1.1 + y2.e*0.7 }; });
    candidates.sort((a,c) => c.v - a.v);
    b.worked = [[b.x, b.y]];
    for (let i = 0; i < candidates.length && b.worked.length <= b.pop; i++) b.worked.push([candidates[i].x, candidates[i].y]);
  }
  function recalcBase(b) {
    const fac = G.factions[b.faction];
    assignWork(b);
    let n = 0, m = 0, e = 0;
    b.worked.forEach((w, i) => { const y = tileYield(tile(w[0], w[1]), fac, i === 0); n += y.n; m += y.m; e += y.e; });
    // facility flat/center bonuses
    let researchMul = 1, econMul = 1, growthMul = 1;
    for (const fid of b.facilities) {
      const f = D.FACIL[fid]; if (!f) continue; const ef = f.effect;
      if (ef.baseNut) n += ef.baseNut; if (ef.baseMin) m += ef.baseMin; if (ef.baseEnr) e += ef.baseEnr;
      if (ef.researchMul) researchMul *= ef.researchMul;
      if (ef.econMul) econMul *= ef.econMul;
      if (ef.growthMul) growthMul *= ef.growthMul;
    }
    if (fac.mods.mineralPerBase) m += fac.mods.mineralPerBase;
    b.nut = n; b.min = m; b.enr = e;
    // energy split 50/50 labs/economy, modified
    const labs = e * 0.5 * (fac.mods.researchMod || 1) * researchMul;
    const cred = e * 0.5 * (fac.mods.econMod || 1) * econMul;
    b.research = labs; b.credits = cred;
    b.growthMul = (fac.mods.growthMod || 1) * growthMul;
    b.maint = [...b.facilities].reduce((s, fid) => s + (D.FACIL[fid] ? D.FACIL[fid].maint : 0), 0);
  }
  function habCap(b) {
    const fac = G.factions[b.faction];
    let cap = 7;
    for (const fid of b.facilities) { const f = D.FACIL[fid]; if (f && f.effect.habSoft) cap = Math.max(cap, f.effect.habSoft); }
    return cap + (fac.mods.habBonus || 0);
  }
  function growthBox(b) { return 10 + b.pop * 8; }

  let _baseN = 0;
  function foundBase(u) {
    const t = tile(u.x, u.y);
    if (t.baseId >= 0 || t.type === 'deep') return false;
    const fac = G.factions[u.faction];
    const names = BASE_NAMES[fac.def.id] || BASE_NAMES._;
    const name = names[(G.bases.filter(b => b.faction === u.faction).length) % names.length] || ('Base ' + (++_baseN));
    const b = {
      id: G.nextBaseId++, faction: u.faction, x: u.x, y: u.y, name,
      pop: 1, foodStored: 0, mineralStored: 0,
      facilities: new Set(), producing: null, worked: [],
      nut: 0, min: 0, enr: 0, research: 0, credits: 0, growthMul: 1, maint: 0,
    };
    t.baseId = b.id; t.owner = u.faction; t.road = true;
    // claim surrounding territory
    ring(u.x, u.y, 2).forEach(([x,y]) => { const tt = tile(x,y); if (tt.owner < 0) tt.owner = u.faction; });
    G.bases.push(b);
    b.producing = defaultProduction(b);
    recalcBase(b);
    removeUnit(u);
    revealAround(u.faction, b.x, b.y, 2);
    if (fac.isHuman) Game.log('Base founded: ' + b.name, 'good');
    return true;
  }
  function defaultProduction(b) {
    const fac = G.factions[b.faction];
    // early: a scout/garrison, then colony pods to expand
    const have = G.units.filter(u => u.faction === b.faction).length;
    if (have < 2) return { kind: 'unit', id: 'scout' };
    return { kind: 'unit', id: 'colony' };
  }

  // ---------- units ----------
  function spawnUnit(faction, typeId, x, y) {
    const def = D.UNIT[typeId];
    const u = {
      id: G.nextUnitId++, faction, type: typeId, x, y,
      hp: 10, maxhp: 10, moves: def.moves, movesLeft: def.moves,
      order: null,            // 'sentry'|'hold'|'goto'|null
      formerJob: null,        // {kind, left} when terraforming
      formerProgress: 0,
      fortified: false, cargo: [],
    };
    G.units.push(u);
    revealAround(faction, x, y, reconRange(u));
    return u;
  }
  function removeUnit(u) { const i = G.units.indexOf(u); if (i >= 0) G.units.splice(i, 1); }
  function unitsAt(x, y) { return G.units.filter(u => u.x === x && u.y === y); }
  function unitAt(x, y, faction) { return G.units.find(u => u.x === x && u.y === y && (faction == null || u.faction === faction)); }
  function enemyUnitAt(x, y, faction) { return G.units.find(u => u.x === x && u.y === y && u.faction !== faction); }
  function reconRange(u) { return D.UNIT[u.type].role === 'recon' ? 2 : (D.UNIT[u.type].role === 'air' ? 3 : 1); }

  function moveCost(u, fromT, toT) {
    if (toT.road && fromT.road) return 1 / 3;
    let c = 1;
    if (toT.type === 'land') { if (toT.fungus && !G.factions[u.faction].techs.has('ecology')) c = 2; else if (toT.rocky >= 2) c = 1; }
    return c;
  }
  function isWaterUnit(u) { const r = D.UNIT[u.type].role; return r === 'sea'; }
  function isAirUnit(u) { return D.UNIT[u.type].role === 'air'; }
  function canEnter(u, x, y) {
    if (!inB(x, y)) return false;
    const t = tile(x, y);
    if (isAirUnit(u)) return true;
    if (isWaterUnit(u)) return t.type !== 'land' || t.baseId >= 0;        // naval can dock in coastal base
    // land unit
    if (t.type === 'land' || t.baseId >= 0) return true;
    // can step onto water only if a friendly transport is there (board) — simple: allow if base
    return false;
  }
  // returns 'move'|'attack'|'blocked'
  function tryMove(u, x, y) {
    if (u.movesLeft <= 0) return 'spent';
    if (dist(u.x, u.y, x, y) !== 1) return 'far';
    const enemy = enemyUnitAt(x, y, u.faction);
    const t = tile(x, y);
    if (enemy) {
      if (D.UNIT[u.type].atk <= 0) return 'blocked';
      const won = resolveCombat(u, enemy, x, y);
      u.movesLeft = Math.max(0, u.movesLeft - 1);
      if (won && !enemyUnitAt(x, y, u.faction)) { // tile cleared -> advance/capture
        if (t.baseId >= 0) captureBase(G.bases.find(b => b.id === t.baseId), u.faction);
        placeUnit(u, x, y);
      }
      return 'attack';
    }
    if (!canEnter(u, x, y)) return 'blocked';
    const friendlyBlocker = G.units.find(w => w.x === x && w.y === y && w.faction !== u.faction);
    if (friendlyBlocker) return 'blocked';
    const cost = moveCost(u, tile(u.x, u.y), t);
    placeUnit(u, x, y);
    u.movesLeft = Math.max(0, u.movesLeft - cost);
    u.fortified = false;
    return 'move';
  }
  function placeUnit(u, x, y) { u.x = x; u.y = y; revealAround(u.faction, x, y, reconRange(u)); }

  // ---------- combat ----------
  function terrainDef(t) {
    let mult = 1;
    if (t.type === 'land') { if (t.rocky >= 2) mult += 0.5; else if (t.forest) mult += 0.25; }
    if (t.river) mult += 0.25;
    return mult;
  }
  function resolveCombat(att, def, dx, dy) {
    const aFac = G.factions[att.faction], dFac = G.factions[def.faction];
    const t = tile(dx, dy);
    let aPow = D.UNIT[att.type].atk * (aFac.mods.atkMod || 1);
    let dPow = D.UNIT[def.type].def * (dFac.mods.defMod || 1) * terrainDef(t);
    if (def.fortified) dPow *= 1.25;
    if (t.baseId >= 0) { const b = G.bases.find(bb => bb.id === t.baseId); if (b && b.facilities.has('perimeter')) dPow *= 1.5; }
    aPow = Math.max(0.5, aPow); dPow = Math.max(0.5, dPow);
    let guard = 0;
    while (att.hp > 0 && def.hp > 0 && guard++ < 50) {
      if (G.rng.next() < aPow / (aPow + dPow)) def.hp -= G.rng.range(3, 5);
      else att.hp -= G.rng.range(3, 5);
    }
    const human = G.factions[G.pIndex];
    if (def.hp <= 0) {
      removeUnit(def);
      if (att.faction === G.pIndex) Game.log(`${D.UNIT[att.type].name} destroyed enemy ${D.UNIT[def.type].name}`, 'good');
      else if (def.faction === G.pIndex) Game.log(`Your ${D.UNIT[def.type].name} was destroyed`, 'bad');
      att.hp = Math.max(1, att.hp);
      return true;
    } else {
      removeUnit(att);
      if (att.faction === G.pIndex) Game.log(`Your ${D.UNIT[att.type].name} fell in battle`, 'bad');
      def.hp = Math.max(1, def.hp);
      return false;
    }
  }
  function captureBase(b, faction) {
    if (!b) return;
    const old = b.faction;
    b.faction = faction; b.pop = Math.max(1, b.pop - 1);
    tile(b.x, b.y).owner = faction;
    ring(b.x, b.y, 2).forEach(([x,y]) => { const tt = tile(x,y); if (tt.owner === old) tt.owner = faction; });
    b.producing = { kind: 'unit', id: 'scout' };
    recalcBase(b);
    if (faction === G.pIndex) Game.log('Captured base: ' + b.name, 'good');
    else if (old === G.pIndex) Game.log('Lost base: ' + b.name + '!', 'bad');
  }

  // ---------- visibility ----------
  function revealAround(faction, x, y, r) {
    const f = G.factions[faction]; if (!f) return;
    for (const [nx, ny] of [[x,y], ...ring(x, y, r)]) { const i = idx(nx, ny); f.seen[i] = 1; f.vis[i] = 1; }
  }
  function recomputeVisibility(faction) {
    const f = G.factions[faction]; f.vis.fill(0);
    for (const u of G.units) if (u.faction === faction) revealAround(faction, u.x, u.y, reconRange(u) + (tile(u.x,u.y).sensor?1:0));
    for (const b of G.bases) if (b.faction === faction) revealAround(faction, b.x, b.y, 2 + (tile(b.x,b.y).sensor?1:0));
  }

  // ---------- research ----------
  function techAvailable(fac, techId) {
    if (fac.techs.has(techId)) return false;
    return D.TECH[techId].prereqs.every(p => fac.techs.has(p));
  }
  function setResearch(fac, techId) { if (techAvailable(fac, techId)) fac.researching = techId; }
  function autoPickResearch(fac) {
    const avail = D.TECHS.filter(t => techAvailable(fac, t.id));
    if (!avail.length) { fac.researching = null; return; }
    avail.sort((a, b) => a.tier - b.tier || a.cost - b.cost);
    fac.researching = avail[(fac.isHuman ? 0 : G.rng.int(Math.min(3, avail.length)))].id;
  }
  function grantTech(fac, techId) {
    fac.techs.add(techId);
    if (fac.isHuman) Game.log('Researched: ' + D.TECH[techId].name, 'good');
  }

  // ---------- per-turn economy ----------
  function processFaction(fac, fi) {
    let credIncome = 0, research = 0;
    for (const b of G.bases) {
      if (b.faction !== fi) continue;
      recalcBase(b);
      credIncome += b.credits; research += b.research; credIncome -= b.maint;
      // production
      if (b.producing) {
        b.mineralStored += b.min;
        const cost = prodCost(b.producing);
        if (b.mineralStored >= cost) { completeProduction(b); b.mineralStored -= cost; if (b.mineralStored < 0) b.mineralStored = 0; }
      }
      // growth
      const eat = b.pop * 2;
      b.foodStored += Math.round((b.nut - eat) * (b.growthMul));
      if (b.foodStored < 0) {
        if (b.nut - eat < 0 && b.pop > 1) { b.pop--; b.foodStored = 0; if (fac.isHuman) Game.log(b.name + ' starves (-1 pop)', 'warn'); }
        else b.foodStored = 0;
      } else if (b.foodStored >= growthBox(b)) {
        if (b.pop < habCap(b)) { b.pop++; b.foodStored = 0; recalcBase(b); if (fac.isHuman) Game.log(b.name + ' grew to size ' + b.pop, 'good'); }
        else b.foodStored = growthBox(b);
      }
    }
    fac.credits = Math.max(0, Math.round(fac.credits + credIncome));
    // research
    if (!fac.researching) autoPickResearch(fac);
    if (fac.researching) {
      fac.rp += research;
      const cost = D.TECH[fac.researching].cost * G.researchScale;
      if (fac.rp >= cost) { fac.rp -= cost; grantTech(fac, fac.researching); fac.lastTech = fac.researching; autoPickResearch(fac); }
    }
  }
  function prodCost(p) { return p.kind === 'unit' ? D.UNIT[p.id].cost : D.FACIL[p.id].cost; }
  function completeProduction(b) {
    const p = b.producing, fac = G.factions[b.faction];
    if (p.kind === 'unit') {
      // find an open adjacent or same tile for the new unit
      spawnUnit(b.faction, p.id, b.x, b.y);
      if (fac.isHuman) Game.log(b.name + ' built ' + D.UNIT[p.id].name, 'good');
      b.producing = nextAutoProduction(b);
    } else {
      b.facilities.add(p.id);
      if (fac.isHuman) Game.log(b.name + ' completed ' + D.FACIL[p.id].name, 'good');
      recalcBase(b);
      b.producing = nextAutoProduction(b);
    }
  }
  function nextAutoProduction(b) {
    // simple queue logic for AI + default: alternate growth facility / expansion / defense
    const fac = G.factions[b.faction];
    const ownUnits = G.units.filter(u => u.faction === b.faction);
    const defendersHere = ownUnits.filter(u => u.x === b.x && u.y === b.y && D.UNIT[u.type].def >= 2).length;
    if (defendersHere === 0 && fac.techs.has('physics')) return { kind: 'unit', id: 'guardian' };
    // build available cheap facility not yet present
    const wantFac = ['rectanks','netnode','reccommons','creche','energybank'].find(fid => D.FACIL[fid] && fac.techs.has(D.FACIL[fid].tech) && !b.facilities.has(fid));
    if (wantFac && G.rng.chance(0.5)) return { kind: 'facility', id: wantFac };
    const baseCount = G.bases.filter(bb => bb.faction === b.faction).length;
    if (baseCount < 6 && b.pop >= 2) return { kind: 'unit', id: 'colony' };
    return { kind: 'unit', id: fac.techs.has('mobility') ? 'rover' : (fac.techs.has('physics') ? 'laser' : 'scout') };
  }

  // ---------- former terraforming progress ----------
  function advanceFormers() {
    for (const u of G.units) {
      if (D.UNIT[u.type].role !== 'former' || !u.formerJob) continue;
      u.formerJob.left -= 1;
      if (u.formerJob.left <= 0) { applyTerraform(u); u.formerJob = null; u.order = null; }
    }
  }
  function applyTerraform(u) {
    const t = tile(u.x, u.y), kind = u.formerJob.kind;
    if (kind === 'road') t.road = true;
    else if (kind === 'farm') { t.farm = true; t.fungus = false; }
    else if (kind === 'mine') { t.mine = true; t.fungus = false; t.forest = false; }
    else if (kind === 'solar') { t.solar = true; t.fungus = false; }
    else if (kind === 'forest') { t.forest = true; t.fungus = false; t.farm = t.mine = t.solar = false; }
    else if (kind === 'sensor') t.sensor = true;
    else if (kind === 'clear') t.fungus = false;
    else if (kind === 'bore') { t.bore = true; t.fungus = false; t.forest = false; }
    else if (kind === 'cond') { t.cond = true; t.fungus = false; }
    if (G.factions[u.faction].isHuman) Game.log('Terraform complete: ' + (D.TERRAFORM[kind] ? D.TERRAFORM[kind].name : kind), 'good');
    // rebuild affected bases' tile assignment
    G.bases.forEach(b => { if (b.faction === u.faction && dist(b.x, b.y, u.x, u.y) <= 2) recalcBase(b); });
  }

  // ---------- turn loop ----------
  function endTurn() {
    // 1. economy + production for the human first (so toasts reflect their bases)
    processFaction(G.factions[G.pIndex], G.pIndex);
    // 2. AI factions: economy then actions
    for (let fi = 0; fi < G.factions.length; fi++) {
      if (fi === G.pIndex || !G.factions[fi].alive) continue;
      processFaction(G.factions[fi], fi);
      if (global.AI) global.AI.takeTurn(fi);
    }
    // 3. world tick
    advanceFormers();
    G.turn++;
    // 4. reset moves + fortify regen
    for (const u of G.units) { u.movesLeft = D.UNIT[u.type].moves; if (u.hp < u.maxhp && (tile(u.x,u.y).baseId>=0)) u.hp = Math.min(u.maxhp, u.hp + 2); }
    // 5. recompute everyone's visibility
    G.factions.forEach((f, i) => recomputeVisibility(i));
    // 6. liveness + victory
    G.factions.forEach((f, i) => { f.alive = G.bases.some(b => b.faction === i) || G.units.some(u => u.faction === i); });
    Game.checkVictory();
  }

  // ---------- setup ----------
  const BASE_NAMES = {
    gaia: ['Gaia’s Landing','Songpiece','L/.Sub','Tygre Vale','Deirdre’s Coast','Greenhouse'],
    hive: ['The Hive','Great Conclave','Yang’s Hideout','Fecund Lab','Sustainable Bloom','Pakshi'],
    uni: ['University Base','Academy Park','Otto’s Notch','Bunsen Pyre','Curie Refuge','Datalink'],
    morgan: ['Morgan Industries','Trade Center','Free Market','Profit Margin','Bull Markets','Morgan Bank'],
    spartan: ['Sparta Command','Fort Legion','Iron Plateau','Last Stand','Citadel Gamma','War Bunker'],
    believe: ['New Jerusalem','Holy Reach','Miriam’s Mount','Pilgrim Hope','Sanctity','Revelation'],
    peace: ['U.N. Haven','Lal’s Promise','Unity Wreckage','Charter Hold','Concord','Peace Gardens'],
    _: ['Outpost','Landfall','New Hope','Frontier','Colony','Settlement'],
  };

  function pickStarts(rng, count) {
    const land = [];
    for (let y = 2; y < G.height - 2; y++) for (let x = 2; x < G.width - 2; x++) {
      const t = tile(x, y);
      if (t.type === 'land' && t.elev < 0.9) land.push([x, y]);
    }
    rng.shuffle(land);
    const starts = [], minSep = Math.max(6, Math.floor((G.width + G.height) / (count + 3)));
    for (const c of land) {
      if (starts.every(s => dist(s[0], s[1], c[0], c[1]) >= minSep)) starts.push(c);
      if (starts.length >= count) break;
    }
    // relax separation if not enough room
    let sep = minSep;
    while (starts.length < count && sep > 2) { sep--; for (const c of land) { if (starts.length >= count) break; if (starts.some(s=>s[0]===c[0]&&s[1]===c[1])) continue; if (starts.every(s => dist(s[0],s[1],c[0],c[1]) >= sep)) starts.push(c); } }
    return starts.slice(0, count);
  }

  function newGame(opts) {
    const seedStr = (opts.seed && String(opts.seed).trim()) || ('PF-' + Math.floor(performance.now() * 1000 + (opts.nonce||0)));
    const rng = global.RNG(seedStr);
    const sizes = { small: [48, 30], standard: [64, 40], large: [84, 52] };
    const [w, h] = sizes[opts.size] || sizes.standard;
    const map = global.MapGen.generateMap(rng, w, h, parseFloat(opts.ocean) || 0.42);

    G = {
      seedStr, rng, width: w, height: h, tiles: map.tiles,
      turn: 0, year: 2101,
      nextUnitId: 1, nextBaseId: 1,
      units: [], bases: [], factions: [],
      pIndex: 0, researchScale: 1.0, gameOver: null, logQ: [],
    };
    global.G = G;

    // build faction roster: human + rivals
    const humanId = opts.factionId;
    const pool = D.FACTIONS.map(f => f.id).filter(id => id !== humanId);
    rng.shuffle(pool);
    const rivalIds = pool.slice(0, Math.max(0, Math.min(D.FACTIONS.length - 1, parseInt(opts.rivals, 10) || 3)));
    const roster = [humanId, ...rivalIds];

    roster.forEach((fid, i) => {
      const def = D.FAC[fid];
      const fac = {
        fid, def, mods: def.mods, name: def.name, color: def.color, isHuman: i === 0,
        techs: new Set(), researching: null, rp: 0, credits: def.mods.startCredits || 0,
        seen: new Uint8Array(w * h), vis: new Uint8Array(w * h), alive: true, lastTech: null,
      };
      if (def.mods.startTechFree) fac.techs.add(def.mods.startTechFree);
      G.factions.push(fac);
    });
    G.pIndex = 0;

    // research difficulty scale by map size (bigger = more output, so scale up cost)
    G.researchScale = 1 + (w * h) / 5000;

    // starting positions
    const starts = pickStarts(rng, roster.length);
    roster.forEach((fid, i) => {
      const s = starts[i] || starts[starts.length - 1] || [Math.floor(w/2), Math.floor(h/2)];
      spawnUnit(i, 'colony', s[0], s[1]);
      // scout next to colony
      const near = ring(s[0], s[1], 1).find(([x,y]) => tile(x,y).type === 'land') || s;
      spawnUnit(i, 'scout', near[0], near[1]);
      G.factions[i].start = s;
    });
    G.factions.forEach((f, i) => recomputeVisibility(i));

    Game.log('You are ' + G.factions[0].name + '. Found your first base.', 'good');
    return G;
  }

  // ---------- victory ----------
  function checkVictory() {
    const aliveFactions = G.factions.filter(f => f.alive);
    const human = G.factions[G.pIndex];
    if (!human.alive) { G.gameOver = { win: false, reason: 'Your faction has been eliminated.' }; return; }
    const others = aliveFactions.filter(f => f !== human);
    if (others.length === 0 && G.turn > 0) { G.gameOver = { win: true, reason: 'You are the last faction standing. Planet is yours.' }; return; }
    // tech victory: research everything
    if (human.techs.size >= D.TECHS.length) { G.gameOver = { win: true, reason: 'Transcendence: you mastered all technology.' }; }
  }

  // ---------- public API ----------
  const Game = {
    get G() { return G; },
    setState(s) { G = s; global.G = s; },
    newGame, endTurn, foundBase, spawnUnit, removeUnit, tryMove, recalcBase, recomputeVisibility,
    setResearch, techAvailable, autoPickResearch, habCap, growthBox, prodCost, tileYield,
    idx, inB, tile, neighbors, ring, dist, unitsAt, unitAt, reconRange, canEnter, isWaterUnit, isAirUnit,
    checkVictory,
    log(msg, kind) { G.logQ.push({ msg, kind: kind || '', t: G.turn }); if (global.UI && global.UI.toast) global.UI.toast(msg, kind); },
    unitDef: (u) => D.UNIT[u.type],
    movesLeftFactions: () => G.factions,
  };
  global.Game = Game;
})(window);
