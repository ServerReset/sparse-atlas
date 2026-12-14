/* Sparse Atlas engine tests.
 *
 * Runs in node:   node test/engine.test.js
 * Or in a browser: open test/engine.test.html (results are appended to the page).
 */
(function () {
  'use strict';

  const E = (typeof module === 'object' && module.exports)
    ? require('../js/engine.js')
    : window.SparseEngine;

  const results = [];

  function test(name, fn) {
    try {
      fn();
      results.push('PASS ' + name);
    } catch (err) {
      results.push('FAIL ' + name + ' - ' + ((err && err.message) || err));
    }
  }

  function eq(a, b, what) {
    if (a !== b) throw new Error((what || 'value') + ': expected ' + b + ', got ' + a);
  }
  function ok(cond, what) { if (!cond) throw new Error(what || 'expected truthy'); }

  function rowCount(mask, i) {
    let c = 0;
    for (let w = 0; w < mask[i].length; w++) c += E.popcount32(mask[i][w]);
    return c;
  }
  function reachCount(R, i) {
    let c = 0;
    for (let w = 0; w < R[i].length; w++) c += E.popcount32(R[i][w]);
    return c;
  }

  test('popcount32 counts bits', () => {
    eq(E.popcount32(0), 0);
    eq(E.popcount32(0b1011), 3);
    eq(E.popcount32(0xFFFFFFFF), 32);
  });

  test('dense mask matches the dense baseline', () => {
    const N = 96;
    eq(E.maskEdges(E.buildMask(N, { all: true }, {}), N), E.denseEdges(N, false), 'bidirectional');
    eq(E.maskEdges(E.buildMask(N, { all: true }, { causal: true }), N), E.denseEdges(N, true), 'causal');
  });

  test('causal masks never point right', () => {
    const N = 64;
    const mask = E.buildMask(N, { local: 3, stride: 5, globals: 2, random: 3 }, { causal: true });
    for (let i = 0; i < N; i++) {
      for (let j = i + 1; j < N; j++) ok(!E.getBit(mask, i, j), `bit ${i}->${j} should be off`);
    }
  });

  test('causal window grows linearly: L*(w-1)+1', () => {
    const N = 128, w = 4, L = 6;
    const { layers } = E.computeReach(N, E.layerMasks(N, { local: w }, L, { causal: true }), { causal: true });
    eq(reachCount(layers[L], 63), L * (w - 1) + 1);
    eq(reachCount(layers[L], 3), 4);
    eq(reachCount(layers[L], 0), 1);
  });

  test('binary dilation reaches everything in log2(N) layers', () => {
    const N = 128, L = 7;
    const { layers } = E.computeReach(N, E.layerMasks(N, { dilation: true }, L, { causal: true }), { causal: true });
    eq(reachCount(layers[L], 127), 128);
    eq(reachCount(layers[L], 64), 65);
    eq(reachCount(layers[L], 0), 1);
  });

  test('binary dilation is cheap', () => {
    const N = 128;
    const mask = E.buildMask(N, { dilation: true }, { causal: true });
    const avg = E.maskEdges(mask, N) / N;
    ok(avg < 2 && avg > 1.9, 'avg edges ' + avg);
  });

  test('two global tokens collapse the graph in two hops', () => {
    const N = 128;
    const { layers, stats } = E.computeReach(N, E.layerMasks(N, { globals: 2 }, 2, {}), { causal: false });
    eq(reachCount(layers[2], 127), 128);
    eq(stats[2].coverage, 1);
  });

  test('random edges are deterministic and exact', () => {
    const N = 32;
    const a = E.buildMask(N, { random: 3 }, { causal: true });
    const b = E.buildMask(N, { random: 3 }, { causal: true });
    eq(E.maskEdges(a, N), E.maskEdges(b, N), 'same edges');
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) eq(E.getBit(a, i, j), E.getBit(b, i, j), `bit ${i}->${j}`);
    }
    eq(rowCount(a, 10), 4, 'self + 3 random');
  });

  test('block-local stays inside its block', () => {
    const N = 32;
    eq(rowCount(E.buildMask(N, { block: 8 }, {}), 9), 8);
    eq(rowCount(E.buildMask(N, { block: 8 }, { causal: true }), 9), 2);
  });

  test('ring wraps around and never looks forward when causal', () => {
    const N = 32;
    const bi = E.buildMask(N, { ring: true }, {});
    eq(rowCount(bi, 0), 3, 'self + both neighbours');
    eq(rowCount(bi, 5), 3);
    ok(E.getBit(bi, 0, 31) && E.getBit(bi, 31, 0), 'wrap edges exist');
    const ca = E.buildMask(N, { ring: true }, { causal: true });
    eq(rowCount(ca, 0), 1, 'only self at the start');
    eq(rowCount(ca, 5), 2, 'self + left neighbour');
    eq(rowCount(ca, 31), 3, 'the wrap edge is allowed at the end');
  });

  test('block summaries give two-hop full reach', () => {
    const N = 128;
    const spec = { block: 8, summary: 8 };
    eq(rowCount(E.buildMask(N, spec, {}), 10), 8 + 16 - 1, 'block + summaries, self counted once');
    const { stats } = E.computeReach(N, E.layerMasks(N, spec, 2, {}), {});
    eq(stats[2].coverage, 1);
    ok(stats[1].coverage < 0.5, 'one layer is not enough');
  });

  test('non-causal window is centred', () => {
    const N = 32;
    eq(rowCount(E.buildMask(N, { local: 5 }, {}), 16), 5);
  });

  test('per-layer masks differ only for dilation', () => {
    const N = 16;
    const dil = E.layerMasks(N, { dilation: true }, 3, { causal: true });
    ok(E.getBit(dil[0], 8, 7), 'layer 0 has distance 1');
    ok(!E.getBit(dil[1], 8, 7), 'layer 1 has no distance 1');
    ok(E.getBit(dil[1], 8, 6), 'layer 1 has distance 2');
    const plain = E.layerMasks(N, { local: 2 }, 3, { causal: true });
    ok(plain[0] === plain[1] && plain[1] === plain[2], 'shared mask when static');
  });

  test('reachability is monotone across layers', () => {
    const N = 128;
    const { stats } = E.computeReach(N, E.layerMasks(N, { dilation: true }, 7, { causal: true }), { causal: true });
    for (let l = 1; l < stats.length; l++) {
      ok(stats[l].coverage >= stats[l - 1].coverage, 'coverage dropped at layer ' + l);
      ok(stats[l].avg >= stats[l - 1].avg, 'avg dropped at layer ' + l);
    }
    eq(stats.length, 8);
  });

  test('content selection is exact, deterministic and causal', () => {
    const N = 32;
    const a = E.buildMask(N, { select: 4 }, { causal: true });
    const b = E.buildMask(N, { select: 4 }, { causal: true });
    eq(rowCount(a, 10), 5, 'self + 4 selected');
    eq(rowCount(a, 2), 3, 'self + 2 (only 2 keys available)');
    for (let i = 0; i < N; i++) {
      eq(rowCount(b, i), rowCount(a, i), 'row ' + i + ' deterministic');
      for (let j = 0; j < N; j++) eq(E.getBit(b, i, j), E.getBit(a, i, j), 'bit ' + i + '->' + j);
    }
    for (let i = 0; i < N; i++) {
      for (let j = i + 1; j < N; j++) ok(!E.getBit(a, i, j), 'causal leak ' + i + '->' + j);
    }
  });

  test('content selection ignores geometry', () => {
    const N = 64;
    const m = E.buildMask(N, { select: 3 }, {});
    let far = 0;
    let total = 0;
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        if (i === j || !E.getBit(m, i, j)) continue;
        total++;
        if (Math.abs(i - j) > 1) far++;
      }
    }
    ok(total > 0 && far / total > 0.9, 'expected mostly non-adjacent, got ' + far + '/' + total);
  });

  test('cost fraction of a dense mask is 1', () => {
    const N = 64;
    eq(E.costFraction(E.buildMask(N, { all: true }, {}), N, false), 1);
  });

  /* ---- report ---- */

  const text = results.join('\n');
  const failed = results.some((r) => r.indexOf('FAIL') === 0);

  if (typeof document !== 'undefined') {
    const pre = document.createElement('pre');
    pre.id = 'test-results';
    pre.style.color = failed ? '#ffb86b' : '#7ee7c7';
    pre.textContent = text;
    document.body.appendChild(pre);
  } else {
    console.log(text);
    if (failed) process.exitCode = 1;
  }
})();
