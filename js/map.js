// ============================================================================
//  Procedural world generation for Planet. Seeded -> reproducible & shareable.
// ============================================================================
(function (global) {

  // value-noise lattice with bilinear interpolation
  function lattice(rng, gw, gh) {
    const g = new Float32Array(gw * gh);
    for (let i = 0; i < g.length; i++) g[i] = rng.next();
    return { g, gw, gh };
  }
  function sample(lat, x, y) {
    const { g, gw, gh } = lat;
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const x1 = Math.min(x0 + 1, gw - 1), y1 = Math.min(y0 + 1, gh - 1);
    const xa = Math.max(0, Math.min(x0, gw - 1)), ya = Math.max(0, Math.min(y0, gh - 1));
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy); // smoothstep
    const a = g[ya * gw + xa], b = g[ya * gw + x1], c = g[y1 * gw + xa], d = g[y1 * gw + x1];
    return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
  }
  // fractal brownian motion over several octaves
  function fbm(rng, w, h, baseFreq, octaves) {
    const out = new Float32Array(w * h);
    let amp = 1, freq = baseFreq, totAmp = 0;
    const lats = [];
    for (let o = 0; o < octaves; o++) {
      const gw = Math.max(2, Math.ceil(w * freq)), gh = Math.max(2, Math.ceil(h * freq));
      lats.push({ lat: lattice(rng, gw, gh), freq, amp, gw, gh });
      totAmp += amp; amp *= 0.5; freq *= 2;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = 0;
      for (const L of lats) v += sample(L.lat, (x / w) * (L.gw - 1), (y / h) * (L.gh - 1)) * L.amp;
      out[y * w + x] = v / totAmp;
    }
    return out;
  }

  function generateMap(rng, w, h, oceanLevel) {
    const elevN = fbm(rng, w, h, 0.06, 5);
    const moistN = fbm(rng, w, h, 0.09, 4);
    const rockN = fbm(rng, w, h, 0.14, 3);
    const fungN = fbm(rng, w, h, 0.12, 4);

    // radial falloff so the map is islands/continents ringed by ocean (no wrap)
    const tiles = new Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const nx = (x / (w - 1)) * 2 - 1, ny = (y / (h - 1)) * 2 - 1;
      const edge = Math.max(Math.abs(nx), Math.abs(ny));
      const falloff = Math.pow(Math.max(0, edge - 0.55) / 0.45, 1.7); // 0 center -> 1 edge
      let elev = elevN[i] - falloff * 0.55;
      elev = Math.max(0, Math.min(1, elev));

      let type, rocky = 0, moist = 1, fungus = false;
      if (elev < oceanLevel - 0.08) type = 'deep';
      else if (elev < oceanLevel) type = 'sea';
      else {
        type = 'land';
        const r = rockN[i];
        rocky = r > 0.66 ? 2 : (r > 0.42 ? 1 : 0);
        const m = moistN[i];
        moist = m > 0.62 ? 2 : (m > 0.36 ? 1 : 0);
        // fungus blooms in moist lowlands
        fungus = fungN[i] > 0.58 && elev < oceanLevel + 0.32;
      }
      tiles[i] = {
        type, elev, rocky, moist, fungus, river: false, bonus: null,
        road: false, farm: false, mine: false, solar: false, forest: false,
        sensor: false, bore: false, cond: false, owner: -1, baseId: -1,
      };
    }

    // rivers: trace downhill from some high inland tiles to the sea
    const idx = (x, y) => y * w + x;
    const inb = (x, y) => x >= 0 && y >= 0 && x < w && y < h;
    let rivers = 0, attempts = 0;
    while (rivers < Math.floor((w * h) / 220) && attempts < w * h) {
      attempts++;
      const x = rng.int(w), y = rng.int(h), t = tiles[idx(x, y)];
      if (t.type !== 'land' || t.elev < oceanLevel + 0.22) continue;
      let cx = x, cy = y, steps = 0;
      while (steps++ < 200) {
        tiles[idx(cx, cy)].river = true;
        if (tiles[idx(cx, cy)].type !== 'land') break;
        // step to lowest neighbour
        let best = null, bestE = tiles[idx(cx, cy)].elev;
        for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
          const nx = cx + dx, ny = cy + dy;
          if (inb(nx, ny) && tiles[idx(nx, ny)].elev < bestE) { bestE = tiles[idx(nx, ny)].elev; best = [nx, ny]; }
        }
        if (!best) break;
        cx = best[0]; cy = best[1];
      }
      rivers++;
    }

    // resource specials, sparse, mostly on land but some sea
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      if (t.type === 'deep') continue;
      if (rng.chance(0.02)) {
        if (t.type === 'sea') t.bonus = 'n';
        else t.bonus = rng.pick(t.rocky >= 1 ? ['m', 'm', 'e'] : ['n', 'e', 'n']);
      }
    }

    return { width: w, height: h, tiles };
  }

  global.MapGen = { generateMap };
})(window);
