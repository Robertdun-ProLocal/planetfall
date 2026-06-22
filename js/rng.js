// Seeded, reproducible RNG (mulberry32). Same seed -> same world, so maps are shareable.
(function (global) {
  function hashSeed(str) {
    str = String(str);
    let h = 1779033703 ^ str.length;
    for (let i = 0; i < str.length; i++) {
      h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    return (h >>> 0) || 1;
  }
  function RNG(seed) {
    let a = (typeof seed === 'number' ? seed : hashSeed(seed)) >>> 0;
    const next = () => {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return {
      seed: a,
      get state() { return a; },
      set state(v) { a = v >>> 0; },
      next,
      int: (n) => Math.floor(next() * n),               // 0..n-1
      range: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)), // inclusive
      float: (lo, hi) => lo + next() * (hi - lo),
      chance: (p) => next() < p,
      pick: (arr) => arr[Math.floor(next() * arr.length)],
      shuffle: (arr) => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; },
    };
  }
  global.RNG = RNG;
  global.hashSeed = hashSeed;
})(window);
