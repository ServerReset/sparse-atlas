/* Sparse Atlas - the pattern zoo */
(function () {
  'use strict';

  const E = window.SparseEngine;
  const U = window.AtlasUI;
  const PATTERNS = window.SparsePatterns;
  const N = 128;
  const bit = (R, i, j) => ((R[i][j >> 5] >>> (j & 31)) & 1) === 1;

  /* residents whose behaviour is argued out in proofs.html */
  const PROOF_LINKS = {
    'Sliding Window': 'window',
    'Causal Window': 'window',
    'Binary Dilation': 'doubling',
    'Causal Dilation': 'doubling',
    'Star': 'hubs',
    'Block Summaries': 'hierarchy',
  };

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
        '<a class="zoo-open" href="' + playgroundURL(p) + '">open in the playground &rarr;</a>' +
        (PROOF_LINKS[p.name] ? '<a class="zoo-open" style="margin-left:14px" href="proofs.html#' + PROOF_LINKS[p.name] + '">the proof &rarr;</a>' : '');

      grid.appendChild(card);

      const canvases = card.querySelectorAll('canvas');
      U.renderMatrix(canvases[0].getContext('2d'), N,
        (i, j) => E.getBit(masks[0], i, j),
        (i, j) => U.maskColor(i, j, N));
      const R = layers[layers.length - 1];
      U.renderMatrix(canvases[1].getContext('2d'), N,
        (i, j) => bit(R, i, j),
        (i, j) => (i === j ? [126, 231, 199] : [255, 184, 107]));

      rows.push({ name: p.name, tagClass: p.tagClass, L: p.L, avgEdges, cost, avg: final.avg, coverage: final.coverage });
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

    drawScatter(rows);
  }

  /* reach vs cost, log x. The dashed line is the Pareto frontier. */
  function drawScatter(rows) {
    const canvas = document.getElementById('scatterCanvas');
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    const padL = 70, padR = 30, padT = 30, padB = 52;
    const xMin = 2, xMax = 110, yMax = 128;
    const xAt = (v) => padL + ((Math.log10(v) - Math.log10(xMin)) / (Math.log10(xMax) - Math.log10(xMin))) * (W - padL - padR);
    const yAt = (v) => H - padB - (v / yMax) * (H - padT - padB);

    ctx.clearRect(0, 0, W, H);
    ctx.font = '12px ui-monospace, monospace';

    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 1;
    for (const v of [2.5, 5, 10, 25, 50, 100]) {
      const x = Math.round(xAt(v)) + 0.5;
      ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, H - padB); ctx.stroke();
      ctx.fillText(v + '%', x - 12, H - padB + 20);
    }
    for (const v of [0, 32, 64, 96, 128]) {
      const y = Math.round(yAt(v)) + 0.5;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke();
      ctx.fillText(String(v), 30, y + 4);
    }

    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.fillText('compute - % of dense (log)', padL, H - 14);
    ctx.save();
    ctx.translate(18, H / 2 + 60);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('average tokens visible', 0, 0);
    ctx.restore();

    const sorted = rows.slice().sort((a, b) => a.cost - b.cost || b.avg - a.avg);
    const frontier = [];
    let best = -1;
    for (const r of sorted) {
      if (r.avg > best) { frontier.push(r); best = r.avg; }
    }
    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = 'rgba(126,231,199,0.55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    frontier.forEach((r, idx) => {
      const x = xAt(r.cost), y = yAt(r.avg);
      if (idx) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    });
    ctx.stroke();
    ctx.restore();

    const colorFor = (tagClass) =>
      tagClass === 'mint' ? '#7ee7c7'
        : tagClass === 'amber' ? '#ffb86b'
          : tagClass === 'violet' ? '#a78bfa'
            : tagClass === 'rose' ? '#f472b6'
              : '#8b98ad';

    for (const r of rows) {
      const x = xAt(r.cost), y = yAt(r.avg);
      ctx.beginPath();
      ctx.arc(x, y, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = colorFor(r.tagClass);
      ctx.fill();

      ctx.font = '11px ui-monospace, monospace';
      const tw = ctx.measureText(r.name).width;
      const left = x + 8 + tw > W - padR;
      ctx.fillStyle = 'rgba(232,238,247,0.8)';
      ctx.fillText(r.name, left ? x - 8 - tw : x + 8, y < padT + 24 ? y + 18 : y - 7);
    }
  }

  render();
})();
