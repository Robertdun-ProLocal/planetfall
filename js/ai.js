// ============================================================================
//  Simple but functional AI: expand, terraform, defend, attack. Greedy per-unit.
// ============================================================================
(function (global) {
  const D = global.DATA;

  function takeTurn(fi) {
    const G = global.G, Game = global.Game;
    const fac = G.factions[fi];
    // research preference
    if (!fac.researching) Game.autoPickResearch(fac);

    // act on each unit (copy list; combat mutates it)
    const units = G.units.filter(u => u.faction === fi);
    for (const u of units) {
      if (!G.units.includes(u)) continue;
      const role = D.UNIT[u.type].role;
      let guard = 0;
      while (u.movesLeft > 0 && guard++ < 8) {
        let acted = false;
        if (role === 'colony') acted = colonyAct(u);
        else if (role === 'former') acted = formerAct(u);
        else acted = militaryAct(u);
        if (!acted) break;
      }
    }
  }

  function nearestBaseDist(x, y, faction) {
    const G = global.G; let d = 1e9;
    for (const b of G.bases) if (faction == null || b.faction === faction) d = Math.min(d, G.Game ? 0 : 0, Math.max(Math.abs(b.x-x),Math.abs(b.y-y)));
    // recompute correctly
    d = 1e9; for (const b of G.bases) { if (faction != null && b.faction !== faction) continue; d = Math.min(d, Math.max(Math.abs(b.x-x),Math.abs(b.y-y))); }
    return d;
  }
  function anyBaseDist(x, y) { const G = global.G; let d=1e9; for (const b of G.bases) d=Math.min(d, Math.max(Math.abs(b.x-x),Math.abs(b.y-y))); return d; }

  function stepToward(u, tx, ty) {
    const G = global.G, Game = global.Game;
    let best = null, bestD = Math.max(Math.abs(u.x-tx), Math.abs(u.y-ty));
    for (const [nx, ny] of Game.neighbors(u.x, u.y)) {
      if (!Game.canEnter(u, nx, ny)) continue;
      const occ = G.units.find(w => w.x===nx&&w.y===ny&&w.faction!==u.faction);
      const d = Math.max(Math.abs(nx-tx), Math.abs(ny-ty));
      if (d < bestD && !occ) { bestD = d; best = [nx, ny]; }
    }
    if (best) { const r = Game.tryMove(u, best[0], best[1]); return r === 'move' || r === 'attack'; }
    return false;
  }
  function wander(u) {
    const G = global.G, Game = global.Game;
    const opts = Game.neighbors(u.x, u.y).filter(([nx,ny]) => Game.canEnter(u, nx, ny) && !G.units.find(w=>w.x===nx&&w.y===ny&&w.faction!==u.faction));
    if (!opts.length) return false;
    const c = opts[G.rng.int(opts.length)]; const r = Game.tryMove(u, c[0], c[1]); return r==='move';
  }

  function colonyAct(u) {
    const G = global.G, Game = global.Game;
    const t = Game.tile(u.x, u.y);
    if (t.type === 'land' && t.baseId < 0 && anyBaseDist(u.x, u.y) >= 3) { Game.foundBase(u); return false; }
    // move toward open land away from bases
    // find a nearby decent spot
    let target = null, bestScore = -1;
    for (const [x,y] of Game.ring(u.x, u.y, 4)) {
      const tt = Game.tile(x,y); if (tt.type !== 'land' || tt.baseId>=0) continue;
      const sep = anyBaseDist(x,y); if (sep < 3) continue;
      const score = sep + (tt.moist) + (tt.river?1:0) - Math.max(Math.abs(x-u.x),Math.abs(y-u.y))*0.3;
      if (score > bestScore) { bestScore = score; target = [x,y]; }
    }
    if (target) return stepToward(u, target[0], target[1]);
    return wander(u);
  }

  function formerAct(u) {
    const G = global.G, Game = global.Game;
    const t = Game.tile(u.x, u.y);
    const ownHere = t.owner === u.faction && t.type === 'land' && t.baseId < 0;
    const improved = t.road && (t.farm||t.mine||t.solar||t.forest);
    if (ownHere && !improved) {
      let kind = 'solar';
      if (t.fungus) kind = 'clear';
      else if (t.rocky >= 1 && !t.mine) kind = 'mine';
      else if (t.moist >= 1 && !t.farm) kind = 'farm';
      else if (!t.solar) kind = 'solar';
      else kind = 'road';
      u.formerJob = { kind, left: D.TERRAFORM[kind].work }; u.order = 'work'; u.movesLeft = 0; return false;
    }
    // move to nearest owned unimproved land
    let target = null, bd = 1e9;
    for (const b of G.bases) { if (b.faction !== u.faction) continue;
      for (const [x,y] of Game.ring(b.x, b.y, 2)) { const tt=Game.tile(x,y); if (tt.type==='land'&&tt.baseId<0&&!(tt.farm||tt.mine||tt.solar||tt.forest)) { const d=Math.max(Math.abs(x-u.x),Math.abs(y-u.y)); if(d<bd){bd=d;target=[x,y];} } } }
    if (target) return stepToward(u, target[0], target[1]);
    return wander(u);
  }

  function militaryAct(u) {
    const G = global.G, Game = global.Game;
    // attack adjacent enemy
    for (const [nx,ny] of Game.neighbors(u.x, u.y)) {
      const enemy = G.units.find(w => w.x===nx&&w.y===ny&&w.faction!==u.faction);
      const et = Game.tile(nx,ny);
      if ((enemy || et.baseId>=0 && G.bases.find(b=>b.id===et.baseId).faction!==u.faction) && D.UNIT[u.type].atk>0) {
        const r = Game.tryMove(u, nx, ny); return r==='attack'||r==='move';
      }
    }
    // defender: stay in undefended base
    const here = Game.tile(u.x, u.y);
    if (here.baseId >= 0 && D.UNIT[u.type].def >= D.UNIT[u.type].atk) { u.fortified = true; u.movesLeft = 0; return false; }
    // hunt nearest enemy base, else explore
    let target = null, bd = 1e9;
    for (const b of G.bases) { if (b.faction === u.faction) continue; const d=Math.max(Math.abs(b.x-u.x),Math.abs(b.y-u.y)); if (d<bd){bd=d;target=[b.x,b.y];} }
    if (target && bd < 14 && D.UNIT[u.type].atk > 1) return stepToward(u, target[0], target[1]);
    // explore toward unseen
    return exploreStep(u) || wander(u);
  }
  function exploreStep(u) {
    const G = global.G, Game = global.Game, f = G.factions[u.faction];
    let best=null, bestScore=-1;
    for (const [nx,ny] of Game.neighbors(u.x,u.y)) {
      if (!Game.canEnter(u,nx,ny)) continue;
      if (G.units.find(w=>w.x===nx&&w.y===ny&&w.faction!==u.faction)) continue;
      let unseen=0; for (const [ax,ay] of Game.ring(nx,ny,2)) if (!f.seen[ay*G.width+ax]) unseen++;
      if (unseen>bestScore){bestScore=unseen;best=[nx,ny];}
    }
    if (best && bestScore>0){ const r=Game.tryMove(u,best[0],best[1]); return r==='move'; }
    return false;
  }

  global.AI = { takeTurn };
})(window);
