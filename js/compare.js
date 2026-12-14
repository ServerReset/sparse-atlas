/* Sparse Atlas - side-by-side compare */
(function () {
  'use strict';

  const E = window.SparseEngine;
  const U = window.AtlasUI;
  const PATTERNS = window.SparsePatterns;
  const $ = (id) => document.getElementById(id);
  const N = 128;
  const bit = (R, i, j) => ((R[i][j >> 5] >>> (j & 31)) & 1) === 1;

  const state = { a: 1, b: 6, L: 6 };

  function playgroundURL(p) {
    const q = new URLSearchParams();
    q.set('N', N);
    q.set('L', state.L);
    q.set('w', p.spec.local || 0);
    q.set('s', p.spec.stride || 0);
    q.set('b', p.spec.block || 0);
    q.set('g', p.spec.globals || 0);
    q.set('k', p.spec.random || 0);
    if (p.spec.dilation) q.set('dilation', '1');
    if (!p.causal) q.set('causal', '0');
    return 'playground.html#' + q.toString();
  }

  function evaluate(p) {
    const opts = p.causal ? { causal: true } : {};
    const masks = E.layerMasks(N, p.spec, state.L, opts);
    const { layers, stats } = E.computeReach(N, masks, opts);
    const edges = E.maskEdges(masks[0], N) / N;
    return {
      p, masks, layers, stats,
      avgEdges: edges,
      cost: (100 * edges) / N,
      final: stats[stats.length - 1],
    };
  }

  function drawSide(letter, r) {
    $('name' + letter).textContent = r.p.name;
    const tag = $('tag' + letter);
    tag.textContent = r.p.tag;
    tag.className = 'tag ' + r.p.tagClass;

    U.renderMatrix($('mask' + letter).getContext('2d'), N,
      (i, j) => E.getBit(r.masks[0], i, j),
      (i, j) => U.maskColor(i, j, N));

    const R = r.layers[r.layers.length - 1];
    U.renderMatrix($('reach' + letter).getContext('2d'), N,
      (i, j) => bit(R, i, j),
      (i, j) => (i === j ? [126, 231, 199] : [255, 184, 107]));

    $('edges' + letter).textContent = r.avgEdges.toFixed(1);
    $('cost' + letter).textContent = r.cost.toFixed(1) + '%';
    $('reachStat' + letter).textContent = r.final.avg.toFixed(1);
    $('cov' + letter).textContent = (100 * r.final.coverage).toFixed(1) + '%';
    $('blurb' + letter).textContent = r.p.blurb;
    $('open' + letter).href = playgroundURL(r.p);
  }

  function renderVerdict(A, B) {
    const da = A.final.avg - B.final.avg;
    const dc = A.cost - B.cost;
    const reacher = da >= 0 ? A : B;
    const cheaper = dc <= 0 ? A : B;

    $('verdict').innerHTML =
      '<b>' + A.p.name + '</b> reaches ' + A.final.avg.toFixed(1) + ' tokens on average for ' + A.cost.toFixed(1) + '% of dense compute. ' +
      '<b>' + B.p.name + '</b> reaches ' + B.final.avg.toFixed(1) + ' for ' + B.cost.toFixed(1) + '%. ' +
      (reacher === cheaper
        ? '<b>' + reacher.p.name + '</b> wins both: more reach for less compute.'
        : '<b>' + reacher.p.name + '</b> reaches ' + Math.abs(da).toFixed(1) + ' more on average; <b>' + cheaper.p.name + '</b> costs ' + Math.abs(dc).toFixed(1) + ' points of dense compute less.');

    const RA = A.layers[A.layers.length - 1];
    const RB = B.layers[B.layers.length - 1];
    let inter = 0;
    let uni = 0;
    for (let i = 0; i < N; i++) {
      for (let w = 0; w < RA[i].length; w++) {
        inter += E.popcount32(RA[i][w] & RB[i][w]);
        uni += E.popcount32(RA[i][w] | RB[i][w]);
      }
    }
    const jac = uni ? inter / uni : 1;
    $('overlap').textContent =
      `Shared reach: ${inter.toLocaleString('en-US')} of ${uni.toLocaleString('en-US')} directed pairs are reached by both (Jaccard ${jac.toFixed(2)}).`;
  }

  function render() {
    const A = evaluate(PATTERNS[state.a]);
    const B = evaluate(PATTERNS[state.b]);
    drawSide('A', A);
    drawSide('B', B);
    renderVerdict(A, B);
    syncURL();
  }

  function syncURL() {
    const p = new URLSearchParams();
    p.set('a', state.a);
    p.set('b', state.b);
    p.set('L', state.L);
    history.replaceState(null, '', '#' + p.toString());
  }

  function loadURL() {
    if (!location.hash) return;
    const p = new URLSearchParams(location.hash.slice(1));
    const num = (key, fallback) => {
      const v = parseInt(p.get(key), 10);
      return Number.isFinite(v) ? v : fallback;
    };
    if (p.has('a')) state.a = Math.min(PATTERNS.length - 1, Math.max(0, num('a', 1)));
    if (p.has('b')) state.b = Math.min(PATTERNS.length - 1, Math.max(0, num('b', 6)));
    if (p.has('L')) state.L = Math.min(12, Math.max(1, num('L', 6)));
  }

  function init() {
    loadURL();

    PATTERNS.forEach((p, i) => {
      $('selA').add(new Option(p.name, i));
      $('selB').add(new Option(p.name, i));
    });
    $('selA').value = state.a;
    $('selB').value = state.b;
    $('L').value = state.L;
    $('LVal').textContent = String(state.L);

    $('selA').addEventListener('change', (ev) => { state.a = +ev.target.value; render(); });
    $('selB').addEventListener('change', (ev) => { state.b = +ev.target.value; render(); });
    $('L').addEventListener('input', (ev) => {
      state.L = +ev.target.value;
      $('LVal').textContent = ev.target.value;
      render();
    });
    $('swap').addEventListener('click', () => {
      const t = state.a;
      state.a = state.b;
      state.b = t;
      $('selA').value = state.a;
      $('selB').value = state.b;
      render();
    });

    render();
    window.addEventListener('hashchange', () => { loadURL(); $('selA').value = state.a; $('selB').value = state.b; $('L').value = state.L; $('LVal').textContent = String(state.L); render(); });
  }

  init();
})();
