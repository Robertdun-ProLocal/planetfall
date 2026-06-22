// ============================================================================
//  Main — title/setup, bootstrap, render loop, end-turn, save/load.
// ============================================================================
(function (global) {
  const D = global.DATA;
  const $ = (id) => document.getElementById(id);
  let selectedFaction = null, looping = false, renderReady = false, goShown = false;

  // ---------- setup screen ----------
  function buildSetup() {
    const grid = $('faction-grid');
    grid.innerHTML = '';
    D.FACTIONS.forEach(f => {
      const card = document.createElement('div'); card.className = 'fcard'; card.dataset.id = f.id;
      const traits = factionTraitText(f);
      card.innerHTML = `<div class="fbar" style="background:${f.color}"></div>
        <div class="fname" style="color:${f.color}">${f.name}</div>
        <div class="fleader">${f.leader}</div>
        <div class="ftrait">${traits}</div>
        <div class="fdesc">${f.blurb}</div>`;
      card.onclick = () => {
        document.querySelectorAll('.fcard').forEach(c => c.classList.remove('sel'));
        card.classList.add('sel'); selectedFaction = f.id;
        const b = $('btn-start'); b.disabled = false; b.textContent = 'BEGIN AS ' + f.name.toUpperCase();
      };
      grid.appendChild(card);
    });
    $('btn-start').onclick = startFromSetup;
    $('btn-load').onclick = () => $('file-load').click();
    $('file-load').onchange = onFileChosen;

    // offer continue if a quick save exists
    try {
      if (localStorage.getItem('planetfall_save')) {
        const cont = document.createElement('button'); cont.id = 'btn-continue'; cont.textContent = 'CONTINUE';
        cont.className = ''; cont.style.cssText = 'background:rgba(93,255,155,.12);border:1px solid var(--green);border-radius:8px;padding:13px 30px;letter-spacing:.16em;color:var(--green);font-weight:700';
        cont.onclick = () => { try { loadState(JSON.parse(localStorage.getItem('planetfall_save'))); } catch (e) { alert('Quick save is corrupt.'); } };
        $('btn-start').parentElement.insertBefore(cont, $('btn-load'));
      }
    } catch (e) {}
  }
  function factionTraitText(f) {
    const m = f.mods, out = [];
    if (m.researchMod && m.researchMod !== 1) out.push((m.researchMod > 1 ? '+' : '') + Math.round((m.researchMod - 1) * 100) + '% research');
    if (m.econMod && m.econMod !== 1) out.push('+' + Math.round((m.econMod - 1) * 100) + '% credits');
    if (m.growthMod && m.growthMod !== 1) out.push((m.growthMod > 1 ? '+' : '') + Math.round((m.growthMod - 1) * 100) + '% growth');
    if (m.atkMod) out.push('+' + Math.round((m.atkMod - 1) * 100) + '% attack');
    if (m.defMod) out.push('+' + Math.round((m.defMod - 1) * 100) + '% defense');
    if (m.mineralPerBase) out.push('+' + m.mineralPerBase + ' minerals/base');
    if (m.fungusNutrient) out.push('thrives in fungus');
    if (m.habBonus) out.push('+' + m.habBonus + ' base size');
    if (m.startCredits) out.push(m.startCredits + ' start credits');
    return out.join(' · ');
  }

  function startFromSetup() {
    if (!selectedFaction) return;
    startGame({
      factionId: selectedFaction,
      size: $('opt-size').value,
      ocean: $('opt-ocean').value,
      rivals: $('opt-rivals').value,
      seed: $('opt-seed').value,
      nonce: Math.floor((global.performance.now ? performance.now() : 0)),
    });
  }

  // ---------- game bootstrap ----------
  function enterGame() {
    $('setup').style.display = 'none';
    $('game').classList.remove('hidden');
    if (!renderReady) { global.Render.init($('map'), $('minimap')); renderReady = true; }
    else global.Render.resize();
    global.Input.init();
    global.UI.refreshHUD();
    goShown = false;
    if (!looping) { looping = true; requestAnimationFrame(loop); }
  }
  function startGame(opts) {
    global.Game.newGame(opts);
    enterGame();
    const G = global.G;
    const s = G.factions[0].start || (G.units[0] && [G.units[0].x, G.units[0].y]) || [G.width/2, G.height/2];
    global.Render.centerOn(s[0], s[1]);
    const pod = G.units.find(u => u.faction === 0 && D.UNIT[u.type].role === 'colony');
    if (pod) global.UI.selectUnit(pod);
  }

  function loop(time) {
    const G = global.G;
    if (G) {
      global.Render.draw(time);
      global.UI.refreshHUD();
      if (G.gameOver && !goShown) { goShown = true; global.UI.gameOver(G.gameOver); }
    }
    requestAnimationFrame(loop);
  }

  // ---------- end turn ----------
  function endTurn() {
    const G = global.G; if (!G || G.gameOver) return;
    if (global.UI.anyOverlayOpen()) global.UI.closeOverlays();
    global.Game.endTurn();
    global.UI.clearSel();
    global.UI.refreshHUD();
    // auto-jump to first unit needing orders
    setTimeout(() => { if (!global.G.gameOver) global.UI.nextActiveUnit(); }, 30);
  }

  // ---------- save / load ----------
  function serialize() {
    const G = global.G;
    return {
      v: 1, seedStr: G.seedStr, rngState: G.rng.state,
      width: G.width, height: G.height, turn: G.turn, pIndex: G.pIndex,
      researchScale: G.researchScale, nextUnitId: G.nextUnitId, nextBaseId: G.nextBaseId,
      tiles: G.tiles, units: G.units,
      bases: G.bases.map(b => Object.assign({}, b, { facilities: [...b.facilities] })),
      factions: G.factions.map(f => ({
        fid: f.fid, isHuman: f.isHuman, techs: [...f.techs], researching: f.researching,
        rp: f.rp, credits: f.credits, alive: f.alive, lastTech: f.lastTech,
        start: f.start, seen: Array.from(f.seen), vis: Array.from(f.vis),
      })),
    };
  }
  function deserialize(o) {
    const rng = global.RNG(o.seedStr); rng.state = o.rngState;
    const factions = o.factions.map(f => {
      const def = D.FAC[f.fid];
      return {
        fid: f.fid, def, mods: def.mods, name: def.name, color: def.color, isHuman: f.isHuman,
        techs: new Set(f.techs), researching: f.researching, rp: f.rp, credits: f.credits,
        alive: f.alive, lastTech: f.lastTech, start: f.start,
        seen: Uint8Array.from(f.seen), vis: Uint8Array.from(f.vis),
      };
    });
    const bases = o.bases.map(b => Object.assign({}, b, { facilities: new Set(b.facilities) }));
    return {
      seedStr: o.seedStr, rng, width: o.width, height: o.height, tiles: o.tiles,
      turn: o.turn, year: 2101 + o.turn, nextUnitId: o.nextUnitId, nextBaseId: o.nextBaseId,
      units: o.units, bases, factions, pIndex: o.pIndex, researchScale: o.researchScale,
      gameOver: null, logQ: [],
    };
  }
  function loadState(o) {
    const S = deserialize(o);
    global.Game.setState(S);
    enterGame();
    const f = S.factions[S.pIndex];
    const anchor = S.bases.find(b => b.faction === S.pIndex) || S.units.find(u => u.faction === S.pIndex);
    if (anchor) global.Render.centerOn(anchor.x, anchor.y);
    global.UI.toast('Game loaded — Year ' + (2101 + S.turn), 'good');
  }
  function onFileChosen(e) {
    const file = e.target.files[0]; if (!file) return;
    const r = new FileReader();
    r.onload = () => { try { loadState(JSON.parse(r.result)); } catch (err) { alert('Could not load save: ' + err.message); } };
    r.readAsText(file); e.target.value = '';
  }
  function saveToFile() {
    const data = JSON.stringify(serialize());
    const blob = new Blob([data], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `planetfall-${global.G.seedStr}-y${2101 + global.G.turn}.json`;
    a.click(); URL.revokeObjectURL(a.href);
    global.UI.toast('Saved to file', 'good');
  }
  function quickSave() {
    try { localStorage.setItem('planetfall_save', JSON.stringify(serialize())); global.UI.toast('Quick saved', 'good'); }
    catch (e) { global.UI.toast('Quick save failed (storage full?)', 'bad'); }
  }

  // ---------- wire HUD buttons ----------
  function wireHud() {
    $('endturn').onclick = endTurn;
    $('btn-tech').onclick = () => global.UI.anyOverlayOpen() ? global.UI.closeOverlays() : global.UI.openTech();
    $('btn-bases').onclick = () => global.UI.anyOverlayOpen() ? global.UI.closeOverlays() : global.UI.openBasesList();
    $('btn-help').onclick = () => global.UI.openHelp();
    $('btn-menu').onclick = () => global.UI.openMenu();
  }

  function boot() {
    buildSetup(); wireHud();
    // dev hook: ?demo=1&faction=gaia&seed=X&turns=N  -> auto-start (and fast-forward)
    const p = new URLSearchParams(location.search);
    if (p.get('demo')) {
      startGame({ factionId: p.get('faction') || 'gaia', size: p.get('size') || 'standard',
        ocean: p.get('ocean') || '0.42', rivals: p.get('rivals') || '3', seed: p.get('seed') || 'DEMO' });
      if (p.get('found')) { const G = global.G; const pod = G.units.find(u => u.faction === 0 && D.UNIT[u.type].role === 'colony'); if (pod) global.Game.foundBase(pod); }
      const n = parseInt(p.get('turns') || '0', 10);
      for (let i = 0; i < n; i++) { try { global.Game.endTurn(); } catch (e) { console.error('TURN ' + i + ' ERROR', e); break; } }
      if (n) { global.UI.refreshHUD(); }
      if (p.get('dump')) { const G = global.G; const sum = G.factions.map((f, i) => `${f.name}: bases=${G.bases.filter(b=>b.faction===i).length} units=${G.units.filter(u=>u.faction===i).length} techs=${f.techs.size} cr=${f.credits} ${f.alive?'':'(DEAD)'}`); console.log('PFDUMP turn=' + G.turn + ' || ' + sum.join(' || ') + ' || over=' + JSON.stringify(G.gameOver)); const hb = G.bases.find(b=>b.faction===0); if (hb) global.Render.centerOn(hb.x, hb.y); }
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  global.Main = { startGame, endTurn, saveToFile, quickSave, loadState };
})(window);
