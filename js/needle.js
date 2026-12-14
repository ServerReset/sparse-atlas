/* Sparse Atlas - The Needle
 *
 * A document, a needle sentence, a sparse pattern. The query token's reach
 * decides which words are still visible; hop distance says how far away the
 * needle is.
 */
(function () {
  'use strict';

  const E = window.SparseEngine;
  const $ = (id) => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  const DOC =
    'Long documents are mostly context. A reader - human or otherwise - does not hold every word at once; it holds a path through them. ' +
    'The lighthouse keeper in this passage keeps a log of ships, weather, and the small repairs that keep the lamp turning. ' +
    'Some entries matter years later; most matter only that night. The brass key is hidden under the seventh stair. ' +
    'What survives a document is not its length but the routes through it: a question at the end can only reach the answers its path allows. ' +
    'Sparse reading is old practice. You skim with a window, you jump by headings, you return to the one line that mattered, ' +
    'and the line matters because something connected it to where you stand now. Machines do the same, with numbers instead of intention, ' +
    'and the pattern is the promise about which connections exist before any content arrives. When the promise is good, a handful of edges per word ' +
    'is enough to find the needle. When it is bad, the document is a wall with no doors, and every word is on the other side.';

  const NEEDLE = 'The brass key is hidden under the seventh stair.';

  const PRESETS = {
    bigbird: { label: 'big bird mix', spec: { local: 3, stride: 8, globals: 2, random: 3 } },
    window: { label: 'sliding window (w=4)', spec: { local: 4 } },
    dilation: { label: 'binary dilation', spec: { dilation: true } },
    star: { label: 'star (1 hub)', spec: { globals: 1 } },
    random: { label: 'random k=4', spec: { random: 4 } },
    block: { label: 'block-sparse (8)', spec: { block: 8 } },
  };

  const state = { preset: 'bigbird', L: 6, causal: true, query: -1 };

  const words = DOC.trim().split(/\s+/);
  const N = words.length;
  const needleWords = NEEDLE.split(/\s+/);
  let needleStart = -1;
  for (let i = 0; i + needleWords.length <= N; i++) {
    if (words.slice(i, i + needleWords.length).join(' ') === NEEDLE) { needleStart = i; break; }
  }
  const needleEnd = needleStart + needleWords.length - 1;

  const bit = (R, i, j) => ((R[i][j >> 5] >>> (j & 31)) & 1) === 1;

  let current = null;

  function hopsFrom(layers) {
    const hops = new Uint8Array(N * N).fill(255);
    for (let i = 0; i < N; i++) hops[i * N + i] = 0;
    for (let l = 1; l < layers.length; l++) {
      const R = layers[l];
      const P = layers[l - 1];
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

  function rebuild() {
    const p = PRESETS[state.preset];
    const masks = E.layerMasks(N, p.spec, state.L, { causal: state.causal });
    const { layers } = E.computeReach(N, masks, { causal: state.causal });
    const hops = hopsFrom(layers);
    const query = state.query < 0 ? N - 1 : clamp(state.query, 0, N - 1);
    current = { layers, hops, query };

    const R = layers[layers.length - 1];
    const host = $('docWords');
    const frag = document.createDocumentFragment();
    let visible = 0;

    for (let j = 0; j < N; j++) {
      const span = document.createElement('span');
      span.className = 'word';
      span.textContent = words[j];
      span.dataset.i = String(j);
      const inNeedle = j >= needleStart && j <= needleEnd;
      const canSee = bit(R, query, j);
      if (canSee) visible++;
      if (inNeedle) span.classList.add('needle');
      if (canSee) span.classList.add('visible');
      if (j === query) span.classList.add('query');
      frag.appendChild(span);
    }
    host.innerHTML = '';
    host.appendChild(frag);

    let minHop = 255;
    for (let j = needleStart; j <= needleEnd; j++) minHop = Math.min(minHop, hops[query * N + j]);

    const avgEdges = E.maskEdges(masks[0], N) / N;
    const denseAvg = state.causal ? (N + 1) / 2 : N;
    $('statTokens').textContent = String(N);
    $('statVisible').textContent = ((100 * visible) / N).toFixed(0) + '%';
    $('statHops').textContent = minHop === 255 ? 'never' : String(minHop);
    $('statCost').textContent = ((100 * avgEdges) / denseAvg).toFixed(1) + '%';

    $('caption').textContent =
      'query is word ' + query + ' ("' + words[query] + '") · it can reach ' + visible + ' of ' + N + ' words · ' +
      (minHop === 255
        ? 'the needle is out of reach under this pattern'
        : 'the needle is ' + minHop + ' hop' + (minHop === 1 ? '' : 's') + ' away');

    syncURL();
  }

  function syncURL() {
    const p = new URLSearchParams();
    p.set('p', state.preset);
    p.set('L', state.L);
    if (!state.causal) p.set('causal', '0');
    if (state.query >= 0) p.set('q', state.query);
    history.replaceState(null, '', '#' + p.toString());
  }

  function loadURL() {
    if (!location.hash) return;
    const p = new URLSearchParams(location.hash.slice(1));
    if (p.has('p') && PRESETS[p.get('p')]) state.preset = p.get('p');
    if (p.has('L')) state.L = clamp(parseInt(p.get('L'), 10) || 6, 1, 8);
    if (p.get('causal') === '0') state.causal = false;
    if (p.has('q')) state.query = clamp(parseInt(p.get('q'), 10) || 0, 0, N - 1);
  }

  function syncControls() {
    $('preset').value = state.preset;
    $('L').value = state.L;
    $('LVal').textContent = String(state.L);
    $('causal').checked = state.causal;
  }

  function init() {
    loadURL();
    const sel = $('preset');
    for (const [key, p] of Object.entries(PRESETS)) {
      sel.add(new Option(p.label, key));
    }
    syncControls();

    sel.addEventListener('change', (ev) => { state.preset = ev.target.value; rebuild(); });
    $('L').addEventListener('input', (ev) => {
      state.L = +ev.target.value;
      $('LVal').textContent = ev.target.value;
      rebuild();
    });
    $('causal').addEventListener('change', (ev) => { state.causal = ev.target.checked; rebuild(); });

    $('docWords').addEventListener('click', (ev) => {
      const word = ev.target.closest('.word');
      if (!word) return;
      state.query = +word.dataset.i;
      rebuild();
    });
    $('docWords').addEventListener('keydown', (ev) => {
      const q = state.query < 0 ? N - 1 : state.query;
      if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') { ev.preventDefault(); state.query = clamp(q + 1, 0, N - 1); rebuild(); }
      else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') { ev.preventDefault(); state.query = clamp(q - 1, 0, N - 1); rebuild(); }
      else if (ev.key === 'Home') { ev.preventDefault(); state.query = 0; rebuild(); }
      else if (ev.key === 'End') { ev.preventDefault(); state.query = N - 1; rebuild(); }
    });

    window.addEventListener('hashchange', () => { loadURL(); syncControls(); rebuild(); });
    rebuild();
  }

  init();
})();
