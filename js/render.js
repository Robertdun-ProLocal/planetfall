// ============================================================================
//  Isometric canvas renderer for Planetfall. 2:1 iso with elevation side-faces.
// ============================================================================
(function (global) {
  const D = global.DATA;
  let cv, ctx, mini, mctx;
  const cam = { x: 0, y: 0, zoom: 1 };
  let W = 64, H = 32, LIFT = 26;        // tile metrics at zoom 1 (recomputed per draw)
  let hover = null;                     // {x,y}
  let dpr = 1;

  function init(canvas, minimap) {
    cv = canvas; ctx = cv.getContext('2d');
    mini = minimap; mctx = mini.getContext('2d');
    resize();
    window.addEventListener('resize', resize);
  }
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.floor(cv.clientWidth * dpr);
    cv.height = Math.floor(cv.clientHeight * dpr);
  }

  // ---- coordinate transforms (cam in device px; metrics already * zoom) ----
  function metrics() { const z = cam.zoom; W = 64 * z; H = 32 * z; LIFT = 30 * z; }
  function liftOf(t) { return t.type === 'land' ? t.elev * LIFT : 0; }
  function gridToScreen(gx, gy, t) {
    const sx = cam.x + (gx - gy) * (W / 2);
    const sy = cam.y + (gx + gy) * (H / 2) - (t ? liftOf(t) : 0);
    return [sx, sy];
  }
  function screenToGrid(px, py) {                 // px,py in device px; flat-plane pick
    const sx = (px - cam.x), sy = (py - cam.y);
    const a = sx / (W / 2), b = sy / (H / 2);
    return [Math.floor((a + b) / 2 + 0.5), Math.floor((b - a) / 2 + 0.5)];
  }
  function centerOn(gx, gy) { metrics(); cam.x = cv.width / 2 - (gx - gy) * (W / 2); cam.y = cv.height / 2 - (gx + gy) * (H / 2); }

  // ---- colour helpers ----
  function shade(hex, f) {
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r = Math.max(0, Math.min(255, r * f)); g = Math.max(0, Math.min(255, g * f)); b = Math.max(0, Math.min(255, b * f));
    return `rgb(${r|0},${g|0},${b|0})`;
  }
  function landBase(t) {
    if (t.forest) return '#2f5d34';
    if (t.rocky >= 2) return '#8a7d63';
    if (t.rocky === 1) return t.moist === 2 ? '#5d7748' : '#74764f';
    return t.moist === 2 ? '#3f7a44' : (t.moist === 1 ? '#557a42' : '#7e8050');
  }

  // ---- main draw ----
  function draw(time) {
    const G = global.G; if (!G) return;
    metrics();
    ctx.clearRect(0, 0, cv.width, cv.height);
    // backdrop
    const bg = ctx.createLinearGradient(0, 0, 0, cv.height);
    bg.addColorStop(0, '#02060a'); bg.addColorStop(1, '#03101a'); ctx.fillStyle = bg; ctx.fillRect(0, 0, cv.width, cv.height);

    const f = G.factions[G.pIndex];
    // viewport cull range in grid coords
    const pad = 3;
    const corners = [screenToGrid(0, 0), screenToGrid(cv.width, 0), screenToGrid(0, cv.height), screenToGrid(cv.width, cv.height)];
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    corners.forEach(c => { minX = Math.min(minX, c[0]); maxX = Math.max(maxX, c[0]); minY = Math.min(minY, c[1]); maxY = Math.max(maxY, c[1]); });
    minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
    maxX = Math.min(G.width - 1, maxX + pad); maxY = Math.min(G.height - 1, maxY + pad);

    // painter's order: by gx+gy ascending
    for (let s = minX + minY; s <= maxX + maxY; s++) {
      for (let gx = minX; gx <= maxX; gx++) {
        const gy = s - gx;
        if (gy < minY || gy > maxY) continue;
        const i = gy * G.width + gx; const t = G.tiles[i];
        if (!f.seen[i]) continue;
        drawTile(gx, gy, t, f.vis[i], time, f);
      }
    }
    // territory borders (over tiles)
    drawTerritory(minX, minY, maxX, maxY, f);
    // bases then units (front to back already by scanline; redo for crisp labels)
    for (let s = minX + minY; s <= maxX + maxY; s++)
      for (let gx = minX; gx <= maxX; gx++) {
        const gy = s - gx; if (gy < minY || gy > maxY) continue;
        const i = gy * G.width + gx; if (!f.seen[i]) continue;
        const t = G.tiles[i];
        if (t.baseId >= 0) { const b = G.bases.find(bb => bb.id === t.baseId); if (b) drawBase(gx, gy, t, b, f.vis[i]); }
        if (f.vis[i]) { const us = global.Game.unitsAt(gx, gy); if (us.length) drawUnit(gx, gy, t, us, time); }
      }
    // hover + selection
    if (hover && global.Game.inB(hover.x, hover.y) && f.seen[hover.y*G.width+hover.x]) outlineTile(hover.x, hover.y, G.tiles[hover.y*G.width+hover.x], 'rgba(207,233,238,.5)', 1.5);
    const sel = global.UI && global.UI.selectedUnit && global.UI.selectedUnit();
    if (sel) {
      const t = G.tiles[sel.y*G.width+sel.x];
      const pulse = 0.5 + 0.5*Math.sin(time/240);
      outlineTile(sel.x, sel.y, t, `rgba(57,214,196,${0.5+0.5*pulse})`, 2.5);
    }
    drawMinimap(f);
  }

  function diamondPath(cx, cy) {
    ctx.beginPath();
    ctx.moveTo(cx, cy - H / 2); ctx.lineTo(cx + W / 2, cy); ctx.lineTo(cx, cy + H / 2); ctx.lineTo(cx - W / 2, cy); ctx.closePath();
  }

  function drawTile(gx, gy, t, visible, time, f) {
    const [cx, cy] = gridToScreen(gx, gy, t);
    const lift = liftOf(t);
    // side faces for elevation
    if (lift > 1 && t.type === 'land') {
      const base = landBase(t);
      ctx.fillStyle = shade(base, 0.5);
      ctx.beginPath(); ctx.moveTo(cx - W/2, cy); ctx.lineTo(cx, cy + H/2); ctx.lineTo(cx, cy + H/2 + lift); ctx.lineTo(cx - W/2, cy + lift); ctx.closePath(); ctx.fill();
      ctx.fillStyle = shade(base, 0.34);
      ctx.beginPath(); ctx.moveTo(cx + W/2, cy); ctx.lineTo(cx, cy + H/2); ctx.lineTo(cx, cy + H/2 + lift); ctx.lineTo(cx + W/2, cy + lift); ctx.closePath(); ctx.fill();
    }
    // top face
    let col;
    if (t.type === 'deep') col = '#0a2433';
    else if (t.type === 'sea') col = '#16606e';
    else col = landBase(t);
    const bright = t.type === 'land' ? (0.78 + t.elev * 0.5) : 1;
    ctx.fillStyle = shade(col, bright);
    diamondPath(cx, cy); ctx.fill();

    // water shimmer
    if (t.type !== 'land') {
      const sh = 0.5 + 0.5 * Math.sin((gx*1.3 + gy*0.7) + time / 600);
      ctx.fillStyle = `rgba(120,220,230,${0.05 + sh*0.05})`; diamondPath(cx, cy); ctx.fill();
    }
    // faint top edge highlight
    ctx.strokeStyle = 'rgba(255,255,255,0.05)'; ctx.lineWidth = 1; diamondPath(cx, cy); ctx.stroke();

    // river
    if (t.river && t.type === 'land') { ctx.strokeStyle = 'rgba(90,180,235,.8)'; ctx.lineWidth = Math.max(1.5, 3*cam.zoom);
      ctx.beginPath(); ctx.moveTo(cx - W/4, cy - H/8); ctx.lineTo(cx + W/5, cy + H/6); ctx.stroke(); }
    // fungus overlay (xenofungus)
    if (t.fungus) {
      const pulse = 0.5 + 0.5*Math.sin(time/500 + gx + gy);
      ctx.fillStyle = `rgba(150,70,170,${0.32 + pulse*0.12})`; diamondPath(cx, cy); ctx.fill();
      ctx.fillStyle = `rgba(200,120,220,${0.5})`;
      for (let k=0;k<3;k++){ const a=(gx*7+gy*13+k*120); const rx=cx+Math.cos(a)*W*0.2, ry=cy+Math.sin(a*1.7)*H*0.2;
        ctx.beginPath(); ctx.arc(rx, ry, Math.max(1,1.6*cam.zoom), 0, 7); ctx.fill(); }
    }
    // improvements (glyph)
    const g = improvementGlyph(t);
    if (g && cam.zoom > 0.6) { ctx.fillStyle = 'rgba(20,30,30,.85)'; ctx.font = `${Math.round(13*cam.zoom)}px ui-monospace`; ctx.textAlign='center'; ctx.textBaseline='middle'; ctx.fillText(g, cx, cy); }
    // resource special
    if (t.bonus) { ctx.fillStyle = t.bonus==='n'?'#5dff9b':(t.bonus==='m'?'#ffb648':'#39d6c4');
      ctx.beginPath(); ctx.arc(cx + W*0.18, cy - H*0.18, Math.max(1.5,2.4*cam.zoom), 0, 7); ctx.fill();
      ctx.strokeStyle='rgba(0,0,0,.5)'; ctx.lineWidth=1; ctx.stroke(); }

    // fog: seen-but-not-visible -> darken
    if (!visible) { ctx.fillStyle = 'rgba(2,8,14,.55)'; diamondPath(cx, cy); ctx.fill(); }
  }
  function improvementGlyph(t) {
    if (t.bore) return '⊙'; if (t.cond) return '☂'; if (t.forest) return '♣';
    if (t.mine) return '▲'; if (t.farm) return '≡'; if (t.solar) return '☼'; if (t.sensor) return '◉'; return '';
  }

  function outlineTile(gx, gy, t, color, w) {
    const [cx, cy] = gridToScreen(gx, gy, t);
    ctx.strokeStyle = color; ctx.lineWidth = w; diamondPath(cx, cy); ctx.stroke();
  }

  function drawTerritory(minX, minY, maxX, maxY, f) {
    const G = global.G;
    for (let gy = minY; gy <= maxY; gy++) for (let gx = minX; gx <= maxX; gx++) {
      const i = gy*G.width+gx; if (!f.seen[i]) continue; const t = G.tiles[i];
      if (t.owner < 0) continue;
      const col = G.factions[t.owner].color;
      const [cx, cy] = gridToScreen(gx, gy, t);
      // draw border edges where neighbour differs
      const edges = [[[1,0],[[W/2,0],[0,H/2]]],[[0,1],[[0,H/2],[-W/2,0]]],[[-1,0],[[-W/2,0],[0,-H/2]]],[[0,-1],[[0,-H/2],[W/2,0]]]];
      for (const [[dx,dy],seg] of edges) {
        const nx=gx+dx, ny=gy+dy; const no = (global.Game.inB(nx,ny)) ? G.tiles[ny*G.width+nx].owner : -2;
        if (no !== t.owner) { ctx.strokeStyle = col; ctx.globalAlpha=0.5; ctx.lineWidth = Math.max(1.5,2.2*cam.zoom);
          ctx.beginPath(); ctx.moveTo(cx+seg[0][0], cy+seg[0][1]); ctx.lineTo(cx+seg[1][0], cy+seg[1][1]); ctx.stroke(); ctx.globalAlpha=1; }
      }
    }
  }

  function drawBase(gx, gy, t, b, visible) {
    const G = global.G; const [cx, cy] = gridToScreen(gx, gy, t);
    const col = G.factions[b.faction].color;
    const r = Math.max(8, 13 * cam.zoom);
    // platform
    ctx.fillStyle = shade(col, 0.4); ctx.strokeStyle = col; ctx.lineWidth = Math.max(1.5,2*cam.zoom);
    ctx.beginPath(); ctx.moveTo(cx, cy - r*0.9); ctx.lineTo(cx + r, cy); ctx.lineTo(cx, cy + r*0.9); ctx.lineTo(cx - r, cy); ctx.closePath(); ctx.fill(); ctx.stroke();
    // core
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(cx, cy - r*0.25, r*0.42, 0, 7); ctx.fill();
    ctx.fillStyle = '#021018'; ctx.font = `bold ${Math.round(12*cam.zoom)}px ui-monospace`; ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillText(b.pop, cx, cy - r*0.25);
    // label
    if (cam.zoom > 0.55) {
      const label = b.name; ctx.font = `${Math.round(11*cam.zoom)}px ui-monospace`;
      const wpx = ctx.measureText(label).width + 8;
      ctx.fillStyle = 'rgba(2,10,16,.8)'; ctx.fillRect(cx - wpx/2, cy + r*0.9 + 2, wpx, 15*cam.zoom);
      ctx.fillStyle = visible ? '#cfe9ee' : '#6f9aa6'; ctx.textBaseline='top';
      ctx.fillText(label, cx, cy + r*0.9 + 3);
    }
  }

  function drawUnit(gx, gy, t, us, time) {
    const G = global.G; const u = us[0];               // top unit
    const [cx, cy] = gridToScreen(gx, gy, t);
    const col = G.factions[u.faction].color;
    const r = Math.max(7, 11 * cam.zoom), uy = cy - (8*cam.zoom);
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(cx, cy + 2, r*0.8, r*0.4, 0, 0, 7); ctx.fill();
    // token
    ctx.fillStyle = shade(col, 0.35); ctx.strokeStyle = col; ctx.lineWidth = Math.max(1.5, 2*cam.zoom);
    roundRect(cx - r, uy - r, r*2, r*2, r*0.5); ctx.fill(); ctx.stroke();
    // stack indicator
    if (us.length > 1) { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(cx + r*0.8, uy - r*0.8, r*0.4, 0, 7); ctx.fill();
      ctx.fillStyle='#021018'; ctx.font=`bold ${Math.round(9*cam.zoom)}px ui-monospace`; ctx.textAlign='center'; ctx.textBaseline='middle'; ctx.fillText(us.length, cx + r*0.8, uy - r*0.8); }
    // glyph
    ctx.fillStyle = col; ctx.font = `${Math.round(15*cam.zoom)}px ui-monospace`; ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillText(D.UNIT[u.type].glyph, cx, uy);
    // fortify ring
    if (u.fortified) { ctx.strokeStyle = 'rgba(207,233,238,.5)'; ctx.lineWidth=1; ctx.beginPath(); ctx.arc(cx, uy, r*1.35, 0, 7); ctx.stroke(); }
    // hp bar
    if (u.hp < u.maxhp) { const bw = r*1.8; ctx.fillStyle='#400'; ctx.fillRect(cx-bw/2, uy - r - 5, bw, 3);
      ctx.fillStyle = u.hp> u.maxhp*0.5?'#5dff9b':(u.hp>u.maxhp*0.25?'#ffb648':'#ff5a4d'); ctx.fillRect(cx-bw/2, uy - r - 5, bw*(u.hp/u.maxhp), 3); }
    // out-of-moves dim
    if (u.faction === G.pIndex && u.movesLeft <= 0 && !u.formerJob) { ctx.fillStyle='rgba(2,8,14,.4)'; roundRect(cx-r, uy-r, r*2, r*2, r*0.5); ctx.fill(); }
  }
  function roundRect(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x+r,y); ctx.arcTo(x+w,y,x+w,y+h,r); ctx.arcTo(x+w,y+h,x,y+h,r); ctx.arcTo(x,y+h,x,y,r); ctx.arcTo(x,y,x+w,y,r); ctx.closePath(); }

  // ---- minimap ----
  function drawMinimap(f) {
    const G = global.G; const mw = mini.width = 180, mh = mini.height = Math.round(180 * G.height / G.width);
    mctx.clearRect(0,0,mw,mh); const sx = mw/G.width, sy = mh/G.height;
    for (let gy=0; gy<G.height; gy++) for (let gx=0; gx<G.width; gx++) {
      const i=gy*G.width+gx; if (!f.seen[i]) continue; const t=G.tiles[i];
      let c = t.type==='deep'?'#0a2433':(t.type==='sea'?'#16606e':(t.fungus?'#7a3a8a':landBase(t)));
      if (t.owner>=0) c = G.factions[t.owner].color;
      mctx.fillStyle = f.vis[i]? c : shade(c,0.55); mctx.fillRect(gx*sx, gy*sy, Math.ceil(sx), Math.ceil(sy));
    }
    // bases as dots
    for (const b of G.bases) { if(!f.seen[b.y*G.width+b.x])continue; mctx.fillStyle=G.factions[b.faction].color; mctx.fillRect(b.x*sx-1, b.y*sy-1, 3,3); }
    // viewport rect
    const tl = screenToGrid(0,0), br = screenToGrid(cv.width, cv.height);
    mctx.strokeStyle='rgba(207,233,238,.7)'; mctx.lineWidth=1;
    mctx.strokeRect(tl[0]*sx, tl[1]*sy, (br[0]-tl[0])*sx, (br[1]-tl[1])*sy);
  }

  global.Render = {
    init, draw, screenToGrid, gridToScreen, centerOn, resize,
    cam, setHover: (h)=>hover=h, get hover(){return hover;},
    zoomAt(px, py, factor) {
      const before = screenToGrid(px, py); const old = cam.zoom;
      cam.zoom = Math.max(0.35, Math.min(2.2, cam.zoom * factor));
      metrics(); const after = screenToGrid(px, py);
      // keep cursor anchored
      cam.x += (after[0]-before[0]) * (W/2) - (after[1]-before[1])*(W/2);
      cam.y += (after[0]-before[0]) * (H/2) + (after[1]-before[1])*(H/2);
    },
    pan(dx, dy) { cam.x += dx; cam.y += dy; },
    metrics, minimapToGrid(mx, my) { const G=global.G; return [Math.floor(mx/180*G.width), Math.floor(my/(180*G.height/G.width)*G.height)]; },
    canvasEl: ()=>cv,
  };
})(window);
