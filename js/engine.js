/* Sparse Atlas engine - bitset attention masks and multi-hop reachability.
 *
 * A mask is one Uint32Array row per query: bit j of row i means query i may
 * attend to key j. Reachability after L layers is boolean powering of
 * (I | A) over those bitsets, so a whole layer costs a handful of 32-bit ORs
 * per edge.
 *
 * Works as a browser global (SparseEngine) and as a CommonJS module.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SparseEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function wordsFor(N) { return Math.ceil(N / 32); }

  function popcount32(x) {
    x = x - ((x >> 1) & 0x55555555);
    x = (x & 0x33333333) + ((x >> 2) & 0x33333333);
    return (((x + (x >> 4)) & 0x0F0F0F0F) * 0x01010101) >> 24;
  }

  /* deterministic pseudo-randomness: the same spec always draws the same mask */
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* a token's "content": a deterministic unit vector. Real models learn
   * these; the toy draws them - the wiring shape is the point. */
  function contentVector(i, dim, seed) {
    const rng = mulberry32((seed ^ (i * 2654435761)) >>> 0);
    const v = new Float32Array(dim);
    let norm = 0;
    for (let d = 0; d < dim; d++) {
      v[d] = rng() * 2 - 1;
      norm += v[d] * v[d];
    }
    norm = Math.sqrt(norm) || 1;
    for (let d = 0; d < dim; d++) v[d] /= norm;
    return v;
  }

  function createMask(N) {
    return Array.from({ length: N }, () => new Uint32Array(wordsFor(N)));
  }

  function setBit(mask, i, j) { mask[i][j >> 5] |= 1 << (j & 31); }
  function getBit(mask, i, j) { return ((mask[i][j >> 5] >>> (j & 31)) & 1) === 1; }
  function cloneMask(mask) { return mask.map((row) => new Uint32Array(row)); }

  function maskEdges(mask, N) {
    let total = 0;
    for (let i = 0; i < N; i++) {
      for (let w = 0; w < mask[i].length; w++) total += popcount32(mask[i][w]);
    }
    return total;
  }

  function denseEdges(N, causal) {
    return causal ? (N * (N + 1)) / 2 : N * N;
  }

  /* One layer's mask.
   *
   * spec components compose additively:
   *   all      - dense
   *   local    - sliding window of w (left of i when causal, centred otherwise)
   *   stride   - every s-th key, anchored at i % s
   *   globals  - first g tokens: they see everything, everything sees them
   *   random   - k random keys per query (deterministic per row)
   *   block    - keys inside the same block of size b
   *   summary  - the first token of every block of size b (hierarchical)
   *   ring     - neighbours with wraparound
   *   select   - top-k keys by content similarity (a toy of learned selection)
   *   dilation - keys i +/- 2^layer (the binary-doubling schedule)
   */
  function buildMask(N, spec, opts) {
    opts = opts || {};
    const causal = !!opts.causal;
    const layer = opts.layer || 0;
    const seed = (opts.seed == null ? 0x5EED : opts.seed) + layer * 101;
    const mask = createMask(N);

    for (let i = 0; i < N; i++) {
      setBit(mask, i, i);
      const hi = causal ? i : N - 1;
      const add = (j) => { if (j >= 0 && j <= hi) setBit(mask, i, j); };
      const range = (a, b) => {
        for (let j = Math.max(0, a); j <= Math.min(hi, b); j++) setBit(mask, i, j);
      };

      if (spec.all) { range(0, hi); continue; }

      if (spec.local) {
        if (causal) {
          range(i - spec.local + 1, i);
        } else {
          const half = Math.floor((spec.local - 1) / 2);
          range(i - half, i + (spec.local - 1 - half));
        }
      }
      if (spec.stride > 0) {
        for (let j = i % spec.stride; j <= hi; j += spec.stride) add(j);
      }
      if (spec.block) {
        const start = Math.floor(i / spec.block) * spec.block;
        range(start, start + spec.block - 1);
      }
      if (spec.summary) {
        /* hierarchical: every block's first token acts as its summary */
        for (let j = 0; j <= hi; j += spec.summary) add(j);
      }
      if (spec.ring) {
        /* a ring: neighbours that wrap around the sequence */
        add((i + 1) % N);
        add((i - 1 + N) % N);
      }
      if (spec.globals) {
        const g = Math.min(spec.globals, N);
        if (i < g) range(0, hi);
        for (let t = 0; t < g; t++) add(t);
      }
      if (spec.dilation) {
        const d = 1 << layer;
        add(i - d);
        add(i + d);
      }
      if (spec.random) {
        const rng = mulberry32(seed ^ (i * 2654435761));
        const excl = new Set([i]);
        if (spec.globals) for (let t = 0; t < Math.min(spec.globals, N); t++) excl.add(t);
        const pool = [];
        for (let j = 0; j <= hi; j++) if (!excl.has(j)) pool.push(j);
        for (let t = 0; t < spec.random && pool.length; t++) {
          const idx = Math.floor(rng() * pool.length);
          add(pool[idx]);
          pool[idx] = pool[pool.length - 1];
          pool.pop();
        }
      }
      if (spec.select) {
        /* content-based top-k: no geometry, just similarity */
        const dim = 8;
        const vecs = [];
        for (let t = 0; t < N; t++) vecs.push(contentVector(t, dim, seed));
        const q = vecs[i];
        const scored = [];
        for (let j = 0; j <= hi; j++) {
          if (j === i) continue;
          let dot = 0;
          for (let d = 0; d < dim; d++) dot += q[d] * vecs[j][d];
          scored.push([dot, j]);
        }
        scored.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
        for (let t = 0; t < spec.select && t < scored.length; t++) add(scored[t][1]);
      }
    }
    return mask;
  }

  /* The L masks a stack of layers uses. Only dilation changes per layer. */
  function layerMasks(N, spec, L, opts) {
    opts = opts || {};
    if (!spec.dilation) {
      const m = buildMask(N, spec, opts);
      return Array.from({ length: L }, () => m);
    }
    return Array.from({ length: L }, (_, l) =>
      buildMask(N, spec, { causal: opts.causal, layer: l, seed: opts.seed })
    );
  }

  function reachStats(R, N, causal) {
    let sum = 0, min = Infinity, max = 0, total = 0;
    for (let i = 0; i < N; i++) {
      let c = 0;
      for (let w = 0; w < R[i].length; w++) c += popcount32(R[i][w]);
      sum += c;
      total += c;
      if (c < min) min = c;
      if (c > max) max = c;
    }
    const possible = causal ? (N * (N + 1)) / 2 : N * N;
    return { avg: sum / N, min, max, coverage: total / possible };
  }

  /* R0 = I;  R(l+1)[i] = R(l)[i] union over j in mask_l[i] of R(l)[j] */
  function computeReach(N, masks, opts) {
    opts = opts || {};
    const words = wordsFor(N);
    let R = Array.from({ length: N }, (_, i) => {
      const row = new Uint32Array(words);
      row[i >> 5] |= 1 << (i & 31);
      return row;
    });
    const layers = [R];
    const stats = [reachStats(R, N, opts.causal)];

    for (const mask of masks) {
      const next = new Array(N);
      for (let i = 0; i < N; i++) {
        const row = new Uint32Array(R[i]);
        const m = mask[i];
        for (let wi = 0; wi < words; wi++) {
          let bits = m[wi];
          while (bits) {
            const low = bits & -bits;
            const j = wi * 32 + (31 - Math.clz32(low));
            const rj = R[j];
            for (let t = 0; t < words; t++) row[t] |= rj[t];
            bits ^= low;
          }
        }
        next[i] = row;
      }
      R = next;
      layers.push(R);
      stats.push(reachStats(R, N, opts.causal));
    }
    return { layers, stats };
  }

  function costFraction(mask, N, causal) {
    return maskEdges(mask, N) / denseEdges(N, causal);
  }

  return {
    wordsFor,
    popcount32,
    mulberry32,
    createMask,
    setBit,
    getBit,
    cloneMask,
    maskEdges,
    denseEdges,
    buildMask,
    layerMasks,
    reachStats,
    computeReach,
    costFraction,
  };
});
