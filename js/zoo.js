/* Sparse Atlas - the pattern zoo */
(function () {
  'use strict';

  const E = window.SparseEngine;
  const U = window.AtlasUI;
  const PATTERNS = window.SparsePatterns;
  const N = 128;
  const bit = (R, i, j) => ((R[i][j >> 5] >>> (j & 31)) & 1) === 1;

  function playgroundURL(p) {
    const q = new URLSearchParams();
    q.set('N', N);
    q.set('L', p.L);
    q.set('w', p.spec.local || 0);
    q.set('s', p.spec.stride || 0);
    q.set('b', p.spec.block || 0);
    q.set('g', p.spec.globals || 0);
    q.set('k', p.spec.random || 0);
    if (p.spec.dilation) q.set('dilation', '1');
    if (!p.causal) q.set('causal', '0');
    return 'playground.html#' + q.toString();
  }

  function render() {
    const grid = document.getElementById('zooCards');
    const tbody = document.getElementById('zooTable');
    const rows = [];

    for (const p of PATTERNS) {
      const opts = p.causal ? { causal: true } : {};
      const masks = E.layerMasks(N, p.spec, p.L, opts);
      const { layers, stats } = E.computeReach(N, masks, opts);
      const avgEdges = E.maskEdges(masks[0], N) / N;
      const cost = (100 * avgEdges) / N;
      const final = stats[stats.length - 1];

      const card = document.createElement('article');
      card.className = 'panel zoo-card';
      card.innerHTML =
        '<div class="spread">' +
          '<h3>' + p.name + '</h3>' +
          '<span class="tag ' + p.tagClass + '">' + p.tag + '</span>' +
        '</div>' +
        '<p class="zoo-blurb">' + p.blurb + '</p>' +
        '<div class="zoo-matrices">' +
          '<figure><canvas class="matrix-canvas" width="512" height="512" aria-hidden="true"></canvas>' +
            '<figcaption><span class="dot mint"></span> one layer</figcaption></figure>' +
          '<figure><canvas class="matrix-canvas" width="512" height="512" aria-hidden="true"></canvas>' +
            '<figcaption><span class="dot amber"></span> reach after ' + p.L + '</figcaption></figure>' +
        '</div>' +
        '<div class="zoo-stats">' +
          '<span><b>' + avgEdges.toFixed(1) + '</b> edges/query</span>' +
          '<span><b>' + cost.toFixed(1) + '%</b> of dense</span>' +
          '<span><b>' + final.avg.toFixed(1) + '</b> visible (avg)</span>' +
          '<span><b>' + (100 * final.coverage).toFixed(1) + '%</b> coverage</span>' +
        '</div>' +
        '<p class="zoo-note">' + p.note + '</p>' +
        '<a class="zoo-open" href="' + playgroundURL(p) + '">open in the playground &rarr;</a>';

      grid.appendChild(card);

      const canvases = card.querySelectorAll('canvas');
      U.renderMatrix(canvases[0].getContext('2d'), N,
        (i, j) => E.getBit(masks[0], i, j),
        (i, j) => U.maskColor(i, j, N));
      const R = layers[layers.length - 1];
      U.renderMatrix(canvases[1].getContext('2d'), N,
        (i, j) => bit(R, i, j),
        (i, j) => (i === j ? [126, 231, 199] : [255, 184, 107]));

      rows.push({ name: p.name, L: p.L, avgEdges, cost, avg: final.avg, coverage: final.coverage });
    }

    rows.sort((a, b) => a.cost - b.cost);
    for (const r of rows) {
      const tr = document.createElement('tr');
      tr.innerHTML =
        '<td>' + r.name + '</td>' +
        '<td class="num">' + r.L + '</td>' +
        '<td class="num">' + r.avgEdges.toFixed(1) + '</td>' +
        '<td class="num">' + r.cost.toFixed(1) + '%</td>' +
        '<td class="num">' + r.avg.toFixed(1) + '</td>' +
        '<td class="num' + (r.coverage > 0.99 ? ' good' : '') + '">' + (100 * r.coverage).toFixed(1) + '%</td>';
      tbody.appendChild(tr);
    }
  }

  render();
})();
