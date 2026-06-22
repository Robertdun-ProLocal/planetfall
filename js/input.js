// ============================================================================
//  Input — mouse (select/move/pan/zoom), minimap, keyboard shortcuts.
// ============================================================================
(function (global) {
  const D = global.DATA;
  let dragging = false, dragMoved = false, lastX = 0, lastY = 0, dpr = 1;
  let initDone = false;

  function init() {
    if (initDone) return; initDone = true;
    const cv = global.Render.canvasEl();
    dpr = Math.min(window.devicePixelRatio || 1, 2);

    cv.addEventListener('mousedown', e => {
      if (e.button === 2 || e.button === 1) { dragging = true; dragMoved = false; lastX = e.clientX; lastY = e.clientY; }
    });
    window.addEventListener('mouseup', e => {
      if (dragging) { dragging = false; }
    });
    cv.addEventListener('mousemove', e => {
      const px = e.offsetX * dpr, py = e.offsetY * dpr;
      const g = global.Render.screenToGrid(px, py);
      global.Render.setHover({ x: g[0], y: g[1] });
      if (dragging) { dragMoved = true; global.Render.pan((e.clientX - lastX) * dpr, (e.clientY - lastY) * dpr); lastX = e.clientX; lastY = e.clientY; }
    });
    cv.addEventListener('contextmenu', e => e.preventDefault());

    cv.addEventListener('click', e => {
      if (global.UI.anyOverlayOpen()) return;
      const px = e.offsetX * dpr, py = e.offsetY * dpr;
      const [x, y] = global.Render.screenToGrid(px, py);
      handleClick(x, y);
    });

    cv.addEventListener('wheel', e => {
      e.preventDefault();
      const px = e.offsetX * dpr, py = e.offsetY * dpr;
      global.Render.zoomAt(px, py, e.deltaY < 0 ? 1.12 : 0.89);
    }, { passive: false });

    // minimap
    const mini = document.getElementById('minimap');
    mini.addEventListener('click', e => {
      const r = mini.getBoundingClientRect();
      const g = global.Render.minimapToGrid((e.clientX - r.left) / r.width * 180, (e.clientY - r.top) / r.height * (180 * global.G.height / global.G.width));
      global.Render.centerOn(g[0], g[1]);
    });

    window.addEventListener('keydown', onKey);
  }

  function handleClick(x, y) {
    const G = global.G, Game = global.Game;
    if (!Game.inB(x, y)) return;
    const sel = global.UI.selectedUnit();
    // if a unit is selected and we click elsewhere -> move/attack toward it
    if (sel && !(x === sel.x && y === sel.y)) {
      const enemyAdj = Game.dist(sel.x, sel.y, x, y) === 1 && G.units.find(u => u.x===x&&u.y===y&&u.faction!==sel.faction);
      clickMove(sel, x, y);
      global.UI.renderInfo(); global.UI.refreshHUD();
      if (sel.movesLeft <= 0 && G.units.includes(sel)) { if (!global.UI.nextActiveUnit()) global.UI.clearSel(); }
      return;
    }
    // otherwise: select a unit here (cycle stack), or inspect/open base
    const here = Game.unitsAt(x, y);
    const mine = here.filter(u => u.faction === G.pIndex);
    if (mine.length) {
      let i = sel ? mine.indexOf(sel) : -1;
      global.UI.selectUnit(mine[(i + 1) % mine.length]);
    } else {
      const t = Game.tile(x, y);
      if (t.baseId >= 0 && G.bases.find(b => b.id === t.baseId).faction === G.pIndex) global.UI.openBase(G.bases.filter(b=>b.faction===G.pIndex).indexOf(G.bases.find(b=>b.id===t.baseId)));
      else global.UI.inspectTile(x, y);
    }
  }

  // greedy multi-step move toward (tx,ty) spending available moves
  function clickMove(u, tx, ty) {
    const G = global.G, Game = global.Game;
    let guard = 0;
    while (u.movesLeft > 0 && guard++ < 30 && G.units.includes(u)) {
      if (u.x === tx && u.y === ty) break;
      // pick neighbour minimizing distance to target
      let best = null, bestD = 1e9, bestCost = 9;
      for (const [nx, ny] of Game.neighbors(u.x, u.y)) {
        const d = Math.max(Math.abs(nx - tx), Math.abs(ny - ty));
        const enemy = G.units.find(w => w.x===nx&&w.y===ny&&w.faction!==u.faction);
        const t = Game.tile(nx, ny);
        const enemyBase = t.baseId>=0 && G.bases.find(b=>b.id===t.baseId).faction!==u.faction;
        // only step onto enemy if it's the destination
        if ((enemy || enemyBase) && !(nx===tx&&ny===ty)) continue;
        if (!enemy && !enemyBase && !Game.canEnter(u, nx, ny)) continue;
        if (d < bestD) { bestD = d; best = [nx, ny]; }
      }
      if (!best) break;
      const r = Game.tryMove(u, best[0], best[1]);
      if (r === 'attack') break;          // combat ends this move
      if (r !== 'move') break;
    }
  }

  function onKey(e) {
    const G = global.G; if (!G) return;
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
    const UI = global.UI, R = global.Render;
    switch (e.key) {
      case ' ': e.preventDefault(); if (!UI.nextActiveUnit()) UI.toast('No units need orders — press Enter to end turn',''); break;
      case 'Enter': global.Main.endTurn(); break;
      case 't': case 'T': UI.anyOverlayOpen()?UI.closeOverlays():UI.openTech(); break;
      case 'b': case 'B': UI.anyOverlayOpen()?UI.closeOverlays():UI.openBasesList(); break;
      case 'Escape': UI.anyOverlayOpen() ? UI.closeOverlays() : UI.openMenu(); break;
      case '?': UI.openHelp(); break;
      case '+': case '=': R.zoomAt(R.canvasEl().width/2, R.canvasEl().height/2, 1.15); break;
      case '-': case '_': R.zoomAt(R.canvasEl().width/2, R.canvasEl().height/2, 0.87); break;
      case 'ArrowLeft': R.pan(60,0); break;
      case 'ArrowRight': R.pan(-60,0); break;
      case 'ArrowUp': R.pan(0,60); break;
      case 'ArrowDown': R.pan(0,-60); break;
      case 'f': case 'F': { const u=UI.selectedUnit(); if(u && D.UNIT[u.type].def>=2){ u.fortified=true; u.order='fortify'; u.movesLeft=0; UI.nextActiveUnit()||UI.clearSel(); } break; }
      case 's': case 'S': { const u=UI.selectedUnit(); if(u){ u.order='sentry'; UI.nextActiveUnit()||UI.clearSel(); } break; }
    }
  }

  global.Input = { init };
})(window);
