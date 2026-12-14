/* Sparse Atlas - the pattern zoo */
(function () {
  'use strict';

  const E = window.SparseEngine;
  const U = window.AtlasUI;
  const N = 128;
  const bit = (R, i, j) => ((R[i][j >> 5] >>> (j & 31)) & 1) === 1;

  const PATTERNS = [
    {
      name: 'Dense', tag: 'baseline', tagClass: '', spec: { all: true }, L: 1,
      blurb: 'Every token sees every token.',
      note: 'The thing sparsity is measured against. N squared edges - the reason the rest of this page exists.',
    },
    {
      name: 'Sliding Window', tag: 'local', tagClass: 'mint', spec: { local: 4 }, L: 6,
      blurb: 'Each token attends to its four nearest neighbours.',
      note: 'Linear cost, linear reach: L*(w-1)+1 tokens after L layers. The backbone of Longformer and Mistral.',
    },
    {
      name: 'Strided', tag: 'local + across', tagClass: 'mint', spec: { local: 2, stride: 8 }, L: 6,
      blurb: 'A window plus every eighth token.',
      note: "Sparse Transformer's strided attention: cheap long-range edges without a hub.",
    },
    {
      name: 'Block-Sparse', tag: 'structured', tagClass: 'violet', spec: { block: 8 }, L: 6,
      blurb: 'Tokens inside a block of eight attend to each other.',
      note: 'Hardware-friendly: dense blocks are exactly what tensor cores are good at.',
    },
    {
      name: 'Star', tag: 'global', tagClass: 'amber', spec: { globals: 1 }, L: 2,
      blurb: 'One hub token sees everything; everything sees it.',
      note: 'Every pair is two hops apart, for two edges per query. The cheapest diameter-2 graph there is.',
    },
    {
      name: 'Longformer-ish', tag: 'local + global', tagClass: 'mint', spec: { local: 4, globals: 2 }, L: 6,
      blurb: 'A window plus two global tokens.',
      note: 'The long-document recipe: cheap local attention, a few tokens allowed to see everything.',
    },
    {
      name: 'BigBird-ish', tag: 'mix', tagClass: 'violet', spec: { local: 3, stride: 8, globals: 2, random: 3 }, L: 6,
      blurb: 'Window, stride, globals and random edges together.',
      note: 'Linear cost with universal-approximation hopes - the mix that made BigBird famous.',
    },
    {
      name: 'Random-k', tag: 'random', tagClass: 'amber', spec: { random: 4 }, L: 6,
      blurb: 'Four random keys per query, nothing else.',
      note: 'Surprisingly small diameter, terrible locality. Cheap insurance against disconnected pockets.',
    },
    {
      name: 'Binary Dilation', tag: 'structured', tagClass: 'violet', spec: { dilation: true }, L: 7,
      blurb: 'Each layer the distance doubles: 1, 2, 4, 8...',
      note: 'log2(N) layers at about two edges per query reaches everything. Structure beats brute force.',
    },
  ];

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
    return 'playground.html#' + q.toString();
  }

  function render() {
    const grid = document.getElementById('zooCards');
    const tbody = document.getElementById('zooTable');
    const rows = [];

    for (const p of PATTERNS) {
      const masks = E.layerMasks(N, p.spec, p.L, {});
      const { layers, stats } = E.computeReach(N, masks, {});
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
