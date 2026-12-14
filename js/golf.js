/* Sparse Atlas - Reach Golf
 *
 * Five holes. On each: N tokens, L layers, and every pattern part except
 * global tokens. Connect every token to every other token for the least
 * compute. Par is found by a greedy machine searching the same controls.
 */
(function () {
  'use strict';

  const E = window.SparseEngine;
  const U = window.AtlasUI;
  const $ = (id) => document.getElementById(id);
  const bit = (R, i, j) => ((R[i][j >> 5] >>> (j & 31)) & 1) === 1;

  const HOLES = [
    { N: 32, L: 4 },
    { N: 64, L: 4 },
    { N: 64, L: 3 },
    { N: 128, L: 4 },
    { N: 128, L: 2 },
    { N: 64, L: 3, allowed: ['s', 'b', 'k'], note: 'no window on this one - stride, block and random only' },
  ];

  const BEST_KEY = 'sparse-atlas-golf';

  const state = { hole: 0, w: 2, s: 0, b: 0, k: 0 };
  const pars = {};
  const bests = loadBests();
  let current = null;

  const maskCanvas = $('maskCanvas');
  const reachCanvas = $('reachCanvas');
  const maskCtx = maskCanvas.getContext('2d');
  const reachCtx = reachCanvas.getContext('2d');

  /* ---------------------------------------------------------------- */

  function loadBests() {
    try { return JSON.parse(localStorage.getItem(BEST_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function saveBests() {
    try { localStorage.setItem(BEST_KEY, JSON.stringify(bests)); } catch (e) { /* private mode */ }
  }

  const hole = () => HOLES[state.hole];

  function spec() {
    const s = {};
    if (state.w > 0) s.local = state.w;
    if (state.s > 0) s.stride = state.s;
    if (state.b > 0) s.block = state.b;
    if (state.k > 0) s.random = state.k;
    return s;
  }

  function evaluate(N, L, sp) {
    const masks = E.layerMasks(N, sp, L, {});
    const { layers, stats } = E.computeReach(N, masks, {});
    return {
      masks,
      layers,
      stats,
      avgEdges: E.maskEdges(masks[0], N) / N,
      final: stats[stats.length - 1],
    };
  }

  const costOf = (r, N) => (100 * r.avgEdges) / N;

  /* ---------------------------------------------------------------- *
   *  par: a greedy machine searches the same controls, in chunks so the
   *  page never freezes.
   * ---------------------------------------------------------------- */

  function startParSearch(holeIdx) {
    if (pars[holeIdx] !== undefined) { renderPar(); return; }
    const { N, L } = HOLES[holeIdx];
    const allowed = HOLES[holeIdx].allowed || ['w', 's', 'b', 'k'];
    const ws = allowed.includes('w') ? [0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 16] : [0];
    const ss = allowed.includes('s') ? [0, 4, 8, 16, 32] : [0];
    const bs = allowed.includes('b') ? [0, 8, 16] : [0];
    const ks = allowed.includes('k') ? [0, 2, 4, 8, 16] : [0];
    const combos = [];
    for (const w of ws) for (const s of ss) for (const b of bs) for (const k of ks) combos.push({ w, s, b, k });
    let idx = 0;
    let best = null;
    pars[holeIdx] = null; // searching marker

    function step() {
      const end = Math.min(combos.length, idx + 25);
      for (; idx < end; idx++) {
        const c = combos[idx];
        const sp = {};
        if (c.w) sp.local = c.w;
        if (c.s) sp.stride = c.s;
        if (c.b) sp.block = c.b;
        if (c.k) sp.random = c.k;
        const r = evaluate(N, L, sp);
        if (r.final.coverage >= 1) {
          const cost = costOf(r, N);
          if (best === null || cost < best) best = cost;
        }
      }
      if (idx < combos.length) { setTimeout(step, 0); return; }
      pars[holeIdx] = best;
      renderScorecard();
      renderHoleChips();
      if (state.hole === holeIdx) { renderPar(); renderScore(); }
    }
    setTimeout(step, 0);
  }

  /* ---------------------------------------------------------------- *
   *  rendering
   * ---------------------------------------------------------------- */

  function rebuild() {
    const h = hole();
    const r = evaluate(h.N, h.L, spec());
    current = r;

    U.renderMatrix(maskCtx, h.N,
      (i, j) => E.getBit(r.masks[0], i, j),
      (i, j) => U.maskColor(i, j, h.N));

    const R = r.layers[r.layers.length - 1];
    U.renderMatrix(reachCtx, h.N,
      (i, j) => bit(R, i, j),
      (i, j) => (i === j ? [126, 231, 199] : [255, 184, 107]));

    $('statEdges').textContent = r.avgEdges.toFixed(1);
    $('statCost').textContent = costOf(r, h.N).toFixed(1) + '%';
    $('statCoverage').textContent = (100 * r.final.coverage).toFixed(1) + '%';
    $('meterFill').style.width = (100 * r.final.coverage).toFixed(1) + '%';

    renderScore();
    renderPar();
    startParSearch(state.hole);
    syncURL();
  }

  function renderScore() {
    if (!current) return;
    const N = hole().N;
    const cost = costOf(current, N);
    const cov = current.final.coverage;
    const connected = cov >= 1;
    const par = pars[state.hole];
    const scoreEl = $('score');

    $('holeLabel').textContent = `hole ${state.hole + 1} · N=${N} · L=${hole().L}`;

    if (!connected) {
      scoreEl.textContent = (100 * cov).toFixed(0) + '%';
      scoreEl.classList.remove('good');
      $('scoreSub').textContent = 'not connected yet - every token must reach every other token';
      renderBest();
      renderScorecard();
      return;
    }

    scoreEl.textContent = cost.toFixed(1) + '%';
    scoreEl.classList.toggle('good', par == null || cost <= par + 1e-9);

    if (par == null) {
      $('scoreSub').textContent = 'connected! par is still being searched';
    } else {
      const d = cost - par;
      const verdict = d < -1e-9 ? 'under par!' : Math.abs(d) <= 1e-9 ? 'par' : 'over par';
      $('scoreSub').textContent = `connected · par ${par.toFixed(1)}% · ${verdict}`;
    }

    const prev = bests[state.hole];
    if (prev == null || cost < prev - 1e-9) {
      bests[state.hole] = +cost.toFixed(2);
      saveBests();
    }
    renderBest();
    renderScorecard();
    renderHoleChips();
  }

  function renderPar() {
    const par = pars[state.hole];
    $('statPar').textContent = par == null ? (pars[state.hole] === null ? '...' : '-') : par.toFixed(1) + '%';
  }

  function renderBest() {
    const b = bests[state.hole];
    $('bestLine').textContent = b == null
      ? 'no score yet on this hole - connect everything to set one'
      : `your best on this hole: ${b.toFixed(1)}% of dense compute`;
  }

  function renderHoleChips() {
    const host = $('holeChips');
    host.innerHTML = '';
    HOLES.forEach((h, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const under = pars[i] != null && bests[i] != null && bests[i] <= pars[i] + 1e-9;
      btn.className = 'hole-chip' + (i === state.hole ? ' active' : '') + (bests[i] != null ? ' done' : '') + (under ? ' under' : '');
      btn.textContent = String(i + 1);
      btn.title = `N=${h.N}, L=${h.L}` + (h.allowed ? ' - ' + h.allowed.map((k) => ({ w: 'window', s: 'stride', b: 'block', k: 'random' }[k])).join(', ') + ' only' : '');
      btn.addEventListener('click', () => {
        state.hole = i;
        const allowed = HOLES[i].allowed || ['w', 's', 'b', 'k'];
        for (const key of ['w', 's', 'b', 'k']) if (!allowed.includes(key)) state[key] = 0;
        syncControls();
        updateHoleControls();
        renderHoleChips();
        rebuild();
      });
      host.appendChild(btn);
    });
  }

  function badgeFor(diff) {
    if (diff <= -2) return { label: 'eagle', cls: 'eagle' };
    if (diff < -0.05) return { label: 'birdie', cls: 'birdie' };
    if (diff <= 0.05) return { label: 'par', cls: 'par' };
    return { label: 'bogey', cls: 'bogey' };
  }

  function renderScorecard() {
    const host = $('scorecard');
    host.innerHTML = '';
    HOLES.forEach((h, i) => {
      const par = pars[i];
      const best = bests[i];
      const cell = document.createElement('div');
      cell.className = 'scorecard-cell';
      let badge = '';
      if (par != null && best != null) {
        const b = badgeFor(best - par);
        badge = '<span class="badge ' + b.cls + '">' + b.label + '</span>';
      }
      cell.innerHTML =
        '<span class="sc-hole">hole ' + (i + 1) + '</span>' +
        '<span class="sc-par">par ' + (par == null ? '&middot;' : par.toFixed(1) + '%') + '</span>' +
        '<span class="sc-best">' + (best == null ? '-' : best.toFixed(1) + '%') + '</span>' +
        badge;
      host.appendChild(cell);
    });
  }

  function updateHoleControls() {
    const allowed = hole().allowed || ['w', 's', 'b', 'k'];
    for (const key of ['w', 's', 'b', 'k']) {
      const el = $(key);
      el.disabled = !allowed.includes(key);
      el.title = allowed.includes(key) ? '' : 'not allowed on this hole';
    }
    $('holeNote').textContent = hole().note || '';
  }

  /* ---------------------------------------------------------------- *
   *  URL
   * ---------------------------------------------------------------- */

  function syncURL() {
    const p = new URLSearchParams();
    p.set('hole', state.hole + 1);
    p.set('w', state.w);
    p.set('s', state.s);
    p.set('b', state.b);
    p.set('k', state.k);
    history.replaceState(null, '', '#' + p.toString());
  }

  function loadURL() {
    if (!location.hash) return;
    const p = new URLSearchParams(location.hash.slice(1));
    const num = (key, fallback) => {
      const v = parseInt(p.get(key), 10);
      return Number.isFinite(v) ? v : fallback;
    };
    if (p.has('hole')) state.hole = Math.min(HOLES.length - 1, Math.max(0, num('hole', 1) - 1));
    if (p.has('w')) state.w = Math.min(16, Math.max(0, num('w', 2)));
    if (p.has('s')) state.s = Math.min(32, Math.max(0, num('s', 0)));
    if (p.has('b')) state.b = Math.min(16, Math.max(0, num('b', 0)));
    if (p.has('k')) state.k = Math.min(16, Math.max(0, num('k', 0)));
  }

  /* ---------------------------------------------------------------- *
   *  controls
   * ---------------------------------------------------------------- */

  function syncControls() {
    for (const key of ['w', 's', 'b', 'k']) {
      $(key).value = state[key];
      $(key + 'Val').textContent = String(state[key]);
    }
  }

  function bindRange(key) {
    $(key).addEventListener('input', (ev) => {
      state[key] = +ev.target.value;
      $(key + 'Val').textContent = ev.target.value;
      rebuild();
    });
  }

  /* ---------------------------------------------------------------- *
   *  init
   * ---------------------------------------------------------------- */

  function init() {
    loadURL();
    syncControls();
    for (const key of ['w', 's', 'b', 'k']) bindRange(key);
    $('resetHole').addEventListener('click', () => {
      state.w = 0; state.s = 0; state.b = 0; state.k = 0;
      syncControls();
      rebuild();
    });
    renderHoleChips();
    renderScorecard();
    updateHoleControls();
    rebuild();

    // warm every hole's par in the background so the scorecard fills in
    HOLES.forEach((h, i) => {
      if (i === state.hole) return;
      setTimeout(() => startParSearch(i), 500 + i * 250);
    });
    window.addEventListener('hashchange', () => { loadURL(); syncControls(); updateHoleControls(); rebuild(); });
  }

  init();
})();
