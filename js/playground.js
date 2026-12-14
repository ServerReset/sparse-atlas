/* Sparse Atlas - the playground */
(function () {
  'use strict';

  const E = window.SparseEngine;
  const U = window.AtlasUI;
  const $ = (id) => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const bit = (R, i, j) => ((R[i][j >> 5] >>> (j & 31)) & 1) === 1;

  const SAMPLE =
    'Attention is a matrix, and most of it is empty. A token does not need to look at every other token - it needs to look at the right ones. A window sees its neighbours. A stride sees across the room. A global token sees everything at once, and everything sees it back. Stack a few layers and the picture changes: what one layer could not reach, two layers can, because information hops. That is the quiet trick of sparse attention - you spend a fraction of the compute, and reach does the rest.';

  const DEFAULTS = { N: 128, L: 6, causal: true, w: 4, s: 8, b: 0, g: 2, k: 4, cs: 0, dilation: false, compare: '', rightView: 'reach' };

  const state = {
    ...DEFAULTS,
    selected: -1,
    mode: 'matrix',
    text: SAMPLE,
    tokens: [],
    shown: 6,
    paint: false,
    painted: null,
    cursor: { i: 0, j: 0 },
  };

  const PRESETS = {
    bigbird: { w: 3, s: 8, b: 0, g: 2, k: 3, dilation: false },
    longformer: { w: 5, s: 0, b: 0, g: 2, k: 0, dilation: false },
    dilated: { w: 1, s: 0, b: 0, g: 0, k: 0, dilation: true, L: 7 },
    block: { w: 0, s: 0, b: 8, g: 0, k: 0, dilation: false },
    star: { w: 1, s: 0, b: 0, g: 1, k: 0, dilation: false },
    clear: { w: 0, s: 0, b: 0, g: 0, k: 0, dilation: false },
  };

  const COMPARE_SPECS = {
    window: { spec: { local: 4 }, label: 'sliding window' },
    bigbird: { spec: { local: 3, stride: 8, globals: 2, random: 3 }, label: 'big bird mix' },
    dilation: { spec: { dilation: true }, label: 'binary dilation' },
    dense: { spec: { all: true }, label: 'dense attention' },
  };

  let current = null;
  let hover = null;
  let animating = null;

  const maskCanvas = $('maskCanvas');
  const reachCanvas = $('reachCanvas');
  const maskCtx = maskCanvas.getContext('2d');
  const reachCtx = reachCanvas.getContext('2d');
  const maskBase = document.createElement('canvas');
  const reachBase = document.createElement('canvas');
  maskBase.width = maskBase.height = U.SIZE;
  reachBase.width = reachBase.height = U.SIZE;

  /* ---------------------------------------------------------------- *
   *  state helpers
   * ---------------------------------------------------------------- */

  const effectiveN = () => (state.mode === 'text' ? state.tokens.length : state.N);

  function spec() {
    const s = {};
    if (state.w > 0) s.local = state.w;
    if (state.s > 0) s.stride = state.s;
    if (state.b > 0) s.block = state.b;
    if (state.g > 0) s.globals = state.g;
    if (state.k > 0) s.random = state.k;
    if (state.cs > 0) s.select = state.cs;
    if (state.dilation) s.dilation = true;
    return s;
  }

  function tokenize() {
    const words = state.text.trim().split(/\s+/).filter(Boolean);
    return words.length ? words.slice(0, 200) : ['(empty)'];
  }

  /* ---------------------------------------------------------------- *
   *  rebuild everything
   * ---------------------------------------------------------------- */

  function rebuild() {
    cancelAnim();
    hover = null;

    if (state.mode === 'text') state.tokens = tokenize();
    const N = effectiveN();
    state.selected = clamp(state.selected, 0, N - 1);

    const masks = state.paint && state.painted
      ? Array.from({ length: state.L }, () => state.painted)
      : E.layerMasks(N, spec(), state.L, { causal: state.causal });
    const { layers, stats } = E.computeReach(N, masks, { causal: state.causal });
    const mask0 = masks[0];

    current = {
      N,
      masks,
      mask0,
      layers,
      stats,
      avgEdges: E.maskEdges(mask0, N) / N,
      compare: null,
      hops: null,
    };

    if (state.compare && COMPARE_SPECS[state.compare]) {
      const c = COMPARE_SPECS[state.compare];
      const cMasks = E.layerMasks(N, c.spec, state.L, { causal: state.causal });
      const cReach = E.computeReach(N, cMasks, { causal: state.causal });
      current.compare = {
        label: c.label,
        avgEdges: E.maskEdges(cMasks[0], N) / N,
        stats: cReach.stats,
      };
    }
    state.shown = state.L;

    U.renderMatrix(maskBase.getContext('2d'), N,
      (i, j) => E.getBit(mask0, i, j),
      (i, j) => U.maskColor(i, j, N));

    renderReach(state.L);
    paintMask();
    paintReach();
    renderChart();
    renderStrip();
    if (state.mode === 'text') renderText(state.L);
    updateStats();
    $('reachLayerLabel').textContent = String(state.L);
    updateReachTitle();
    syncURL();
  }

  /* ---------------------------------------------------------------- *
   *  matrices
   * ---------------------------------------------------------------- */

  /* how many layers each pair needs: diff consecutive closures */
  function computeHops() {
    const N = current.N;
    const hops = new Uint8Array(N * N).fill(255);
    for (let i = 0; i < N; i++) hops[i * N + i] = 0;
    for (let l = 1; l < current.layers.length; l++) {
      const R = current.layers[l];
      const P = current.layers[l - 1];
      for (let i = 0; i < N; i++) {
        for (let w = 0; w < R[i].length; w++) {
          let bits = R[i][w] & ~P[i][w];
          while (bits) {
            const low = bits & -bits;
            const j = w * 32 + (31 - Math.clz32(low));
            hops[i * N + j] = l;
            bits ^= low;
          }
        }
      }
    }
    return hops;
  }

  function hopColor(d, L) {
    if (d === 0) return [139, 152, 173];
    const t = clamp((d - 1) / Math.max(1, L - 1), 0, 1);
    if (t < 0.5) {
      const u = t / 0.5;
      return [U.lerp(126, 167, u), U.lerp(231, 139, u), U.lerp(199, 250, u)];
    }
    const u = (t - 0.5) / 0.5;
    return [U.lerp(167, 255, u), U.lerp(139, 184, u), U.lerp(250, 107, u)];
  }

  function renderReach(layer) {
    const idx = clamp(layer, 0, current.layers.length - 1);
    const N = current.N;

    if (state.rightView === 'hops') {
      if (!current.hops) current.hops = computeHops();
      const hops = current.hops;
      U.renderMatrix(reachBase.getContext('2d'), N,
        (i, j) => hops[i * N + j] <= idx,
        (i, j) => hopColor(hops[i * N + j], state.L));
      return;
    }

    const R = current.layers[idx];
    U.renderMatrix(reachBase.getContext('2d'), N,
      (i, j) => bit(R, i, j),
      (i, j) => (i === j ? [126, 231, 199] : [255, 184, 107]));
  }

  function updateReachTitle() {
    const hops = state.rightView === 'hops';
    $('reachTitle').textContent = hops ? 'hops' : 'reach';
    $('reachLegend').textContent = hops ? 'mint = 1 hop · amber = L' : '';
  }

  function paintWithSelection(ctx, base) {
    ctx.clearRect(0, 0, U.SIZE, U.SIZE);
    ctx.drawImage(base, 0, 0);
    if (state.selected < 0) return;
    const cell = U.SIZE / current.N;
    const y = Math.floor(state.selected * cell);
    const h = Math.max(2, Math.round(cell));
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, y + 0.5, U.SIZE - 1, h - 1);
    ctx.restore();
  }

  function paintMask() {
    paintWithSelection(maskCtx, maskBase);
    if (state.paint) {
      const cell = U.SIZE / state.N;
      const x = Math.floor(state.cursor.j * cell);
      const y = Math.floor(state.cursor.i * cell);
      const s = Math.max(2, Math.ceil(cell));
      maskCtx.save();
      maskCtx.strokeStyle = '#ffb86b';
      maskCtx.lineWidth = 1.5;
      maskCtx.strokeRect(x + 1, y + 1, s - 2, s - 2);
      maskCtx.restore();
      return;
    }
    if (!hover) return;
    const cell = U.SIZE / current.N;
    maskCtx.save();
    maskCtx.strokeStyle = 'rgba(255,255,255,0.35)';
    maskCtx.lineWidth = 1;
    maskCtx.strokeRect(
      Math.floor(hover.j * cell) + 0.5,
      Math.floor(hover.i * cell) + 0.5,
      Math.max(1, Math.ceil(cell)),
      Math.max(1, Math.ceil(cell))
    );
    maskCtx.restore();
  }

  function paintReach() {
    paintWithSelection(reachCtx, reachBase);
  }

  function canvasCell(canvas, ev) {
    const rect = canvas.getBoundingClientRect();
    const x = ((ev.clientX - rect.left) * canvas.width) / rect.width;
    const y = ((ev.clientY - rect.top) * canvas.height) / rect.height;
    const N = current.N;
    return {
      i: clamp(Math.floor((y * N) / canvas.height), 0, N - 1),
      j: clamp(Math.floor((x * N) / canvas.width), 0, N - 1),
    };
  }

  /* ---------------------------------------------------------------- *
   *  text mode
   * ---------------------------------------------------------------- */

  function renderText(layer) {
    const R = current.layers[clamp(layer, 0, current.layers.length - 1)];
    const N = current.N;
    const sel = state.selected;
    const host = $('textWords');
    const frag = document.createDocumentFragment();
    let inCount = 0;
    let outCount = 0;

    for (let j = 0; j < N; j++) {
      const span = document.createElement('span');
      span.className = 'word';
      span.textContent = state.tokens[j];
      span.dataset.i = String(j);
      if (j === sel) {
        span.classList.add('self');
      } else if (bit(R, sel, j)) {
        span.classList.add('reach');
        inCount++;
      } else if (bit(R, j, sel)) {
        span.classList.add('out');
        outCount++;
      }
      frag.appendChild(span);
    }
    host.innerHTML = '';
    host.appendChild(frag);

    const word = state.tokens[sel] || '';
    $('textCaption').textContent =
      `"${word}" - ${inCount} of ${N - 1} other words can influence it, and it can influence ${outCount}. After ${clamp(layer, 0, current.layers.length - 1)} layer${layer === 1 ? '' : 's'}.`;
  }

  /* ---------------------------------------------------------------- *
   *  chart + strip
   * ---------------------------------------------------------------- */

  function renderChart(highlightLayer = -1) {
    const canvas = $('chartCanvas');
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    const padL = 40, padR = 12, padT = 12, padB = 24;
    const N = current.N;
    const stats = current.stats;
    const L = stats.length - 1;

    ctx.font = '10px ui-monospace, monospace';
    ctx.lineWidth = 1;
    for (const frac of [0, 0.5, 1]) {
      const y = padT + (1 - frac) * (H - padT - padB);
      ctx.strokeStyle = 'rgba(255,255,255,0.07)';
      ctx.beginPath(); ctx.moveTo(padL, y + 0.5); ctx.lineTo(W - padR, y + 0.5); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillText(Math.round(frac * 100) + '%', 6, y + 3);
    }

    const xAt = (l) => padL + (L === 0 ? 0 : (l / L) * (W - padL - padR));
    const yAt = (v) => padT + (1 - v / N) * (H - padT - padB);

    ctx.beginPath();
    ctx.moveTo(xAt(0), yAt(stats[0].avg));
    for (let l = 1; l <= L; l++) ctx.lineTo(xAt(l), yAt(stats[l].avg));
    ctx.lineTo(xAt(L), H - padB);
    ctx.lineTo(xAt(0), H - padB);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, padT, 0, H - padB);
    grad.addColorStop(0, 'rgba(255,184,107,0.22)');
    grad.addColorStop(1, 'rgba(255,184,107,0)');
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(xAt(0), yAt(stats[0].avg));
    for (let l = 1; l <= L; l++) ctx.lineTo(xAt(l), yAt(stats[l].avg));
    ctx.strokeStyle = '#ffb86b';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    if (current.compare) {
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(xAt(0), yAt(current.compare.stats[0].avg));
      for (let l = 1; l <= L; l++) ctx.lineTo(xAt(l), yAt(current.compare.stats[l].avg));
      ctx.strokeStyle = '#7ee7c7';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }

    for (let l = 0; l <= L; l++) {
      ctx.beginPath();
      ctx.arc(xAt(l), yAt(stats[l].avg), l === highlightLayer ? 4 : 2, 0, Math.PI * 2);
      ctx.fillStyle = l === highlightLayer ? '#fff' : '#ffb86b';
      ctx.fill();
    }

    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillText('layer 0', padL, H - 6);
    ctx.fillText('layer ' + L, W - padR - 44, H - 6);
  }

  function renderStrip() {
    const canvas = $('stripCanvas');
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;
    const N = current.N;
    const R = current.layers[current.layers.length - 1];
    const sel = state.selected;
    ctx.clearRect(0, 0, W, H);
    const cell = W / N;
    for (let j = 0; j < N; j++) {
      const on = sel >= 0 && bit(R, sel, j);
      ctx.fillStyle = j === sel ? '#7ee7c7' : on ? '#ffb86b' : '#1a2130';
      ctx.fillRect(j * cell, 0, Math.max(1, cell - (cell > 2 ? 1 : 0)), H);
    }
    if (sel < 0) return;
    let count = 0;
    for (let w = 0; w < R[sel].length; w++) count += E.popcount32(R[sel][w]);
    $('stripCaption').textContent =
      `token ${sel} sees ${count} of ${N} tokens after ${state.L} layers - click a row to follow another`;
  }

  function updateStats() {
    const N = current.N;
    const denseAvg = state.causal ? (N + 1) / 2 : N;
    const last = current.stats[current.stats.length - 1];
    $('statEdges').textContent = current.avgEdges.toFixed(1);
    $('statCost').textContent = ((100 * current.avgEdges) / denseAvg).toFixed(1) + '%';
    $('statReach').textContent = last.avg.toFixed(1);
    $('statCoverage').textContent = (100 * last.coverage).toFixed(1) + '%';
    $('maskCaption').textContent =
      Math.round(current.avgEdges * N).toLocaleString('en-US') + ' edges' + (state.paint ? ' · painted' : '');

    const cap = $('chartCaption');
    if (!current.compare) {
      cap.textContent = 'average reach, layer by layer';
    } else {
      const theirs = current.compare.stats[current.compare.stats.length - 1];
      const d = last.avg - theirs.avg;
      cap.textContent =
        `you ${last.avg.toFixed(1)} visible at ${((100 * current.avgEdges) / denseAvg).toFixed(1)}% cost` +
        ` · ${current.compare.label} ${theirs.avg.toFixed(1)} at ${((100 * current.compare.avgEdges) / denseAvg).toFixed(1)}%` +
        ` · ${d >= 0 ? '+' : ''}${d.toFixed(1)} for you`;
    }
  }

  /* ---------------------------------------------------------------- *
   *  layer animation
   * ---------------------------------------------------------------- */

  function cancelAnim() {
    if (animating) cancelAnimationFrame(animating);
    animating = null;
    $('play').textContent = 'play layers';
  }

  function renderShown() {
    $('reachLayerLabel').textContent = String(state.shown);
    if (state.mode === 'text') renderText(state.shown);
    else { renderReach(state.shown); paintReach(); }
    renderChart(state.shown);
  }

  function playLayers() {
    if (animating) {
      cancelAnim();
      state.shown = state.L;
      renderShown();
      return;
    }
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      state.shown = state.L;
      renderShown();
      return;
    }
    const L = state.L;
    const t0 = performance.now();
    const stepMs = Math.max(160, Math.min(400, 2800 / L));
    $('play').textContent = 'stop';

    animating = requestAnimationFrame(function tick(t) {
      const layer = Math.min(L, Math.floor((t - t0) / stepMs));
      state.shown = layer;
      renderShown();
      if (layer >= L) {
        animating = null;
        $('play').textContent = 'play layers';
        return;
      }
      animating = requestAnimationFrame(tick);
    });
  }

  /* ---------------------------------------------------------------- *
   *  URL
   * ---------------------------------------------------------------- */

  function syncURL() {
    const p = new URLSearchParams();
    p.set('N', state.N);
    p.set('L', state.L);
    p.set('w', state.w);
    p.set('s', state.s);
    p.set('b', state.b);
    p.set('g', state.g);
    p.set('k', state.k);
    p.set('cs', state.cs);
    if (!state.causal) p.set('causal', '0');
    if (state.dilation) p.set('dilation', '1');
    if (state.compare) p.set('cmp', state.compare);
    if (state.rightView === 'hops') p.set('rv', 'hops');
    if (state.selected !== effectiveN() - 1) p.set('sel', state.selected);
    history.replaceState(null, '', '#' + p.toString());
  }

  function loadURL() {
    Object.assign(state, DEFAULTS);
    state.selected = -1;
    if (!location.hash) return;
    const p = new URLSearchParams(location.hash.slice(1));
    const num = (key, fallback) => {
      const v = parseInt(p.get(key), 10);
      return Number.isFinite(v) ? v : fallback;
    };
    if (p.has('N')) state.N = clamp(Math.round(num('N', 128) / 32) * 32, 32, 256);
    if (p.has('L')) state.L = clamp(num('L', 6), 1, 12);
    if (p.get('causal') === '0') state.causal = false;
    if (p.has('w')) state.w = clamp(num('w', 4), 0, 16);
    if (p.has('s')) state.s = clamp(num('s', 8), 0, 32);
    if (p.has('b')) state.b = clamp(num('b', 0), 0, 16);
    if (p.has('g')) state.g = clamp(num('g', 2), 0, 8);
    if (p.has('k')) state.k = clamp(num('k', 4), 0, 16);
    if (p.has('cs')) state.cs = clamp(num('cs', 0), 0, 16);
    if (p.get('dilation') === '1') state.dilation = true;
    if (p.has('cmp') && COMPARE_SPECS[p.get('cmp')]) state.compare = p.get('cmp');
    if (p.get('rv') === 'hops') state.rightView = 'hops';
    if (p.has('sel')) state.selected = clamp(num('sel', 0), 0, 255);
  }

  /* ---------------------------------------------------------------- *
   *  controls
   * ---------------------------------------------------------------- */

  const RANGES = ['N', 'L', 'w', 's', 'b', 'g', 'k', 'cs'];

  function syncControls() {
    for (const key of RANGES) {
      $(key).value = state[key];
      $(key + 'Val').textContent = String(state[key]);
    }
    $('causal').checked = state.causal;
    $('dilation').checked = state.dilation;
    $('textInput').value = state.text;
    $('compare').value = state.compare;
    $('rightView').value = state.rightView;
  }

  function bindRange(key) {
    $(key).addEventListener('input', (ev) => {
      state[key] = +ev.target.value;
      $(key + 'Val').textContent = ev.target.value;
      rebuild();
    });
  }

  function setMode(mode) {
    state.mode = mode;
    $('tabMatrix').classList.toggle('active', mode === 'matrix');
    $('tabText').classList.toggle('active', mode === 'text');
    $('tabMatrix').setAttribute('aria-selected', String(mode === 'matrix'));
    $('tabText').setAttribute('aria-selected', String(mode === 'text'));
    $('matrixView').hidden = mode !== 'matrix';
    $('textView').hidden = mode !== 'text';
    $('row-text').hidden = mode !== 'text';
    $('row-N').hidden = mode !== 'matrix';
    if (mode === 'text') state.tokens = tokenize();
    state.selected = clamp(state.selected, 0, effectiveN() - 1);
    rebuild();
  }

  function selectToken(i) {
    state.selected = i;
    paintMask();
    paintReach();
    renderStrip();
    if (state.mode === 'text') renderText(state.shown);
    syncURL();
  }

  function moveSelection(delta) {
    const N = effectiveN();
    const next = state.selected < 0
      ? (delta > 0 ? 0 : N - 1)
      : clamp(state.selected + delta, 0, N - 1);
    selectToken(next);
  }

  /* ---------------------------------------------------------------- *
   *  painting the mask by hand
   * ---------------------------------------------------------------- */

  let painting = false;
  let paintValue = true;
  let lastPaintCell = null;
  let paintQueued = false;

  function paintable(i, j) {
    return !state.causal || j <= i;
  }

  function setCell(i, j, on) {
    if (on) state.painted[i][j >> 5] |= 1 << (j & 31);
    else state.painted[i][j >> 5] &= ~(1 << (j & 31));
  }

  /* every cell on the line between two pointer samples, so fast drags
   * do not leave dotted gaps */
  function lineCells(i0, j0, i1, j1, fn) {
    const di = Math.abs(i1 - i0);
    const dj = Math.abs(j1 - j0);
    const si = i0 < i1 ? 1 : -1;
    const sj = j0 < j1 ? 1 : -1;
    let err = dj - di;
    let i = i0;
    let j = j0;
    for (;;) {
      fn(i, j);
      if (i === i1 && j === j1) break;
      const e2 = 2 * err;
      if (e2 > -di) { err -= di; j += sj; }
      if (e2 < dj) { err += dj; i += si; }
    }
  }

  /* light update during a stroke: matrices only, no chart or URL churn */
  function paintLive() {
    if (paintQueued) return;
    paintQueued = true;
    requestAnimationFrame(() => {
      paintQueued = false;
      if (!state.paint || !state.painted) return;
      const N = state.N;
      const masks = Array.from({ length: state.L }, () => state.painted);
      const { layers, stats } = E.computeReach(N, masks, { causal: state.causal });
      current = {
        ...current,
        masks,
        mask0: state.painted,
        layers,
        stats,
        avgEdges: E.maskEdges(state.painted, N) / N,
      };
      U.renderMatrix(maskBase.getContext('2d'), N,
        (i, j) => E.getBit(state.painted, i, j),
        (i, j) => U.maskColor(i, j, N));
      renderReach(state.L);
      paintMask();
      paintReach();
    });
  }

  function startPainting() {
    const N = state.N;
    const base = E.layerMasks(N, spec(), 1, { causal: state.causal })[0];
    state.painted = E.cloneMask(base);
    if (state.causal) {
      for (let i = 0; i < N; i++) {
        for (let j = i + 1; j < N; j++) setCell(i, j, false);
      }
    }
    state.cursor = { i: clamp(state.selected, 0, N - 1), j: clamp(state.selected, 0, N - 1) };
  }

  /* hand-drawn recipes: each one fills a mask through put(i, j) */
  const RECIPES = {
    star(N, put) {
      for (let i = 0; i < N; i++) { put(i, i); put(i, 0); put(0, i); }
    },
    ladder(N, put) {
      for (let i = 0; i < N; i++) { put(i, i); put(i, i - 1); put(i, i - 8); }
    },
    butterfly(N, put) {
      for (let i = 0; i < N; i++) {
        put(i, i);
        for (let d = 1; d < N; d <<= 1) { put(i, i - d); put(i, i + d); }
      }
    },
    grid(N, put) {
      for (let i = 0; i < N; i++) {
        put(i, i);
        put(i, i - (i % 8));
        if (i % 8 === 0) for (let j = 0; j < N; j++) put(i, j);
      }
    },
    comet(N, put) {
      for (let i = 0; i < N; i++) {
        for (let j = Math.max(0, i - 40); j <= i; j++) {
          const d = i - j;
          if (d < 4 || ((i * 131 + j * 71) % 100) < Math.max(0, 18 - d / 3)) put(i, j);
        }
      }
    },
    scribble(N, put) {
      const rng = E.mulberry32(0xC0FFEE);
      for (let i = 0; i < N; i++) {
        put(i, i);
        for (let t = 0; t < 6; t++) put(i, Math.floor(rng() * (i + 1)));
      }
    },
  };

  function applyRecipe(name) {
    const N = state.N;
    const mask = Array.from({ length: N }, () => new Uint32Array(E.wordsFor(N)));
    const put = (i, j) => {
      if (i < 0 || j < 0 || i >= N || j >= N) return;
      if (state.causal && j > i) return;
      mask[i][j >> 5] |= 1 << (j & 31);
    };
    if (RECIPES[name]) RECIPES[name](N, put);
    state.painted = mask;
    state.cursor = { i: clamp(state.cursor.i, 0, N - 1), j: clamp(state.cursor.j, 0, N - 1) };
    rebuild();
  }

  function updatePaintControls() {
    const on = state.paint;
    for (const key of ['N', 'w', 's', 'b', 'g', 'k', 'cs']) $(key).disabled = on;
    $('dilation').disabled = on;
    $('compare').disabled = on;
    $('tabText').disabled = on;
    $('paintActions').hidden = !on;
    $('dice').disabled = on;
    document.querySelectorAll('.chip[data-preset]').forEach((ch) => { ch.disabled = on; });
  }

  /* ---------------------------------------------------------------- *
   *  init
   * ---------------------------------------------------------------- */

  function init() {
    loadURL();
    state.tokens = tokenize();
    if (state.selected < 0) state.selected = effectiveN() - 1;

    syncControls();

    for (const key of RANGES) bindRange(key);

    $('causal').addEventListener('change', (ev) => {
      state.causal = ev.target.checked;
      if (state.paint && state.painted && state.causal) {
        for (let i = 0; i < state.N; i++) {
          for (let j = i + 1; j < state.N; j++) setCell(i, j, false);
        }
      }
      rebuild();
    });
    $('dilation').addEventListener('change', (ev) => { state.dilation = ev.target.checked; rebuild(); });
    $('textInput').addEventListener('input', (ev) => { state.text = ev.target.value; rebuild(); });
    $('play').addEventListener('click', playLayers);
    $('compare').addEventListener('change', (ev) => { state.compare = ev.target.value; rebuild(); });
    $('rightView').addEventListener('change', (ev) => { state.rightView = ev.target.value; rebuild(); });

    $('paint').addEventListener('change', (ev) => {
      state.paint = ev.target.checked;
      if (state.paint) {
        startPainting();
        if (state.mode !== 'matrix') setMode('matrix');
        maskCanvas.style.touchAction = 'none';
      } else {
        state.painted = null;
        maskCanvas.style.touchAction = '';
      }
      updatePaintControls();
      rebuild();
    });
    $('paintEmpty').addEventListener('click', () => {
      state.painted = Array.from({ length: state.N }, () => new Uint32Array(E.wordsFor(state.N)));
      rebuild();
    });
    $('paintReset').addEventListener('click', () => { startPainting(); rebuild(); });
    document.querySelectorAll('[data-recipe]').forEach((btn) => {
      btn.addEventListener('click', () => applyRecipe(btn.dataset.recipe));
    });

    /* the chart is also a control: scrub through the layers */
    let scrubbing = false;
    const chart = $('chartCanvas');
    const layerFromChart = (ev) => {
      const rect = chart.getBoundingClientRect();
      const x = ((ev.clientX - rect.left) * chart.width) / rect.width;
      const padL = 40;
      const padR = 12;
      const t = clamp((x - padL) / (chart.width - padL - padR), 0, 1);
      return Math.round(t * state.L);
    };
    const scrubTo = (layer) => {
      if (animating) cancelAnim();
      state.shown = clamp(layer, 0, state.L);
      renderShown();
    };
    chart.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      scrubbing = true;
      try { chart.setPointerCapture(ev.pointerId); } catch (e) { /* synthetic pointers */ }
      scrubTo(layerFromChart(ev));
    });
    chart.addEventListener('pointermove', (ev) => { if (scrubbing) scrubTo(layerFromChart(ev)); });
    chart.addEventListener('pointerup', () => { scrubbing = false; });
    chart.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowLeft') { ev.preventDefault(); scrubTo(state.shown - 1); }
      else if (ev.key === 'ArrowRight') { ev.preventDefault(); scrubTo(state.shown + 1); }
      else if (ev.key === 'Home') { ev.preventDefault(); scrubTo(0); }
      else if (ev.key === 'End') { ev.preventDefault(); scrubTo(state.L); }
    });

    $('dice').addEventListener('click', () => {
      if (state.paint) return;
      const r = (lo, hi, step) => lo + step * Math.floor(Math.random() * ((hi - lo) / step + 1));
      state.w = r(0, 8, 1);
      state.s = r(0, 16, 4);
      state.b = Math.random() < 0.25 ? r(4, 16, 4) : 0;
      state.g = r(0, 3, 1);
      state.k = r(0, 6, 1);
      state.cs = Math.random() < 0.25 ? r(2, 8, 1) : 0;
      state.dilation = Math.random() < 0.2;
      syncControls();
      rebuild();
    });

    $('tabMatrix').addEventListener('click', () => setMode('matrix'));
    $('tabText').addEventListener('click', () => setMode('text'));

    document.querySelectorAll('.chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        Object.assign(state, PRESETS[chip.dataset.preset]);
        syncControls();
        rebuild();
      });
    });

    maskCanvas.addEventListener('pointerdown', (ev) => {
      if (!state.paint) return;
      ev.preventDefault();
      try { maskCanvas.setPointerCapture(ev.pointerId); } catch (e) { /* synthetic pointers */ }
      const { i, j } = canvasCell(maskCanvas, ev);
      if (!paintable(i, j)) return;
      state.cursor = { i, j };
      painting = true;
      paintValue = !E.getBit(state.painted, i, j);
      setCell(i, j, paintValue);
      lastPaintCell = { i, j };
      paintLive();
    });
    maskCanvas.addEventListener('pointermove', (ev) => {
      if (state.paint) {
        if (!painting) return;
        const { i, j } = canvasCell(maskCanvas, ev);
        if (lastPaintCell && lastPaintCell.i === i && lastPaintCell.j === j) return;
        const from = lastPaintCell || { i, j };
        lineCells(from.i, from.j, i, j, (ci, cj) => {
          if (paintable(ci, cj)) setCell(ci, cj, paintValue);
        });
        lastPaintCell = { i, j };
        paintLive();
        return;
      }
      hover = canvasCell(maskCanvas, ev);
      paintMask();
    });
    maskCanvas.addEventListener('pointerleave', () => { hover = null; paintMask(); });
    maskCanvas.addEventListener('pointerup', () => {
      if (!painting) return;
      painting = false;
      lastPaintCell = null;
      rebuild();
    });
    maskCanvas.addEventListener('click', (ev) => {
      if (!state.paint) selectToken(canvasCell(maskCanvas, ev).i);
    });
    reachCanvas.addEventListener('click', (ev) => {
      if (!state.paint) selectToken(canvasCell(reachCanvas, ev).i);
    });

    $('textWords').addEventListener('click', (ev) => {
      const word = ev.target.closest('.word');
      if (word) selectToken(+word.dataset.i);
    });

    /* keyboard: focus a matrix (or the words) and walk the selection */
    const onMatrixKey = (ev) => {
      if (state.paint) {
        const N = state.N;
        const moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
        const m = moves[ev.key];
        if (m) {
          ev.preventDefault();
          state.cursor.i = clamp(state.cursor.i + m[0], 0, N - 1);
          state.cursor.j = clamp(state.cursor.j + m[1], 0, N - 1);
          paintMask();
          return;
        }
        if (ev.key === ' ' || ev.key === 'Enter') {
          ev.preventDefault();
          const { i, j } = state.cursor;
          if (paintable(i, j)) {
            setCell(i, j, !E.getBit(state.painted, i, j));
            rebuild();
          }
          return;
        }
      }
      const steps = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1, PageDown: 16, PageUp: -16 };
      if (steps[ev.key] != null) {
        ev.preventDefault();
        moveSelection(steps[ev.key]);
      } else if (ev.key === 'Home') {
        ev.preventDefault();
        selectToken(0);
      } else if (ev.key === 'End') {
        ev.preventDefault();
        selectToken(effectiveN() - 1);
      }
    };
    maskCanvas.addEventListener('keydown', onMatrixKey);
    reachCanvas.addEventListener('keydown', onMatrixKey);
    $('textWords').addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') { ev.preventDefault(); moveSelection(1); }
      else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') { ev.preventDefault(); moveSelection(-1); }
      else if (ev.key === 'Home') { ev.preventDefault(); selectToken(0); }
      else if (ev.key === 'End') { ev.preventDefault(); selectToken(effectiveN() - 1); }
    });

    window.addEventListener('hashchange', () => {
      loadURL();
      syncControls();
      state.selected = state.selected < 0 ? effectiveN() - 1 : state.selected;
      rebuild();
    });

    setMode(state.mode);
  }

  init();
})();
