/* Sparse Atlas UI helpers - canvas rendering shared by every page. */
(function (root) {
  'use strict';

  const SIZE = 512;

  function setupCanvas(canvas, size) {
    const s = size || SIZE;
    canvas.width = s;
    canvas.height = s;
    return canvas.getContext('2d');
  }

  function lerp(a, b, t) { return Math.round(a + (b - a) * t); }

  /* near-diagonal cells mint, distant cells drift through cyan into violet */
  function maskColor(i, j, N) {
    const d = Math.abs(i - j) / Math.max(1, N - 1);
    if (d < 0.5) {
      const t = d / 0.5;
      return [lerp(126, 88, t), lerp(231, 196, t), lerp(199, 221, t)];
    }
    const t = (d - 0.5) / 0.5;
    return [lerp(88, 167, t), lerp(196, 139, t), lerp(221, 250, t)];
  }

  function drawGrid(ctx, N) {
    const W = ctx.canvas.width, H = ctx.canvas.height;
    const step = N >= 192 ? 32 : 16;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    for (let g = step; g < N; g += step) {
      const x = Math.round(g * W / N) + 0.5;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
      const y = Math.round(g * H / N) + 0.5;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
    ctx.restore();
  }

  /* paint an N x N boolean matrix onto a canvas with per-cell colours */
  function renderMatrix(ctx, N, isOn, colorFn) {
    const W = ctx.canvas.width, H = ctx.canvas.height;
    const img = ctx.createImageData(W, H);
    const data = img.data;
    for (let p = 0; p < W * H; p++) {
      data[p * 4] = 10; data[p * 4 + 1] = 13; data[p * 4 + 2] = 19; data[p * 4 + 3] = 255;
    }
    const cellX = W / N, cellY = H / N;
    for (let i = 0; i < N; i++) {
      const y0 = Math.round(i * cellY);
      const y1 = Math.max(y0 + 1, Math.round((i + 1) * cellY));
      for (let j = 0; j < N; j++) {
        if (!isOn(i, j)) continue;
        const c = colorFn(i, j);
        const x0 = Math.round(j * cellX);
        const x1 = Math.max(x0 + 1, Math.round((j + 1) * cellX));
        for (let y = y0; y < y1; y++) {
          let p = (y * W + x0) * 4;
          for (let x = x0; x < x1; x++, p += 4) {
            data[p] = c[0]; data[p + 1] = c[1]; data[p + 2] = c[2];
          }
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    drawGrid(ctx, N);
  }

  root.AtlasUI = { SIZE, setupCanvas, renderMatrix, drawGrid, maskColor, lerp };
})(typeof self !== 'undefined' ? self : this);
