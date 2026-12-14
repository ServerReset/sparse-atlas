/* Sparse Atlas - the Recognition Test
 *
 * One mask, four names. The mask shown is the union of all of the pattern's
 * layers, so layer-dependent patterns (dilation) look like themselves.
 */
(function () {
  'use strict';

  const E = window.SparseEngine;
  const U = window.AtlasUI;
  const PATTERNS = window.SparsePatterns;
  const $ = (id) => document.getElementById(id);
  const N = 128;
  const BEST_KEY = 'sparse-atlas-quiz-best';

  const state = {
    score: 0,
    streak: 0,
    best: loadBest(),
    question: 0,
    correct: -1,
    options: [],
    answered: false,
  };

  function loadBest() {
    try { return parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0; } catch (e) { return 0; }
  }
  function saveBest() {
    try { localStorage.setItem(BEST_KEY, String(state.best)); } catch (e) { /* private mode */ }
  }

  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /* the union of every layer's edges: the pattern's whole identity */
  function unionMask(p) {
    const opts = p.causal ? { causal: true } : {};
    const masks = E.layerMasks(N, p.spec, p.L, opts);
    const union = E.createMask(N);
    for (const m of masks) {
      for (let i = 0; i < N; i++) {
        for (let w = 0; w < m[i].length; w++) union[i][w] |= m[i][w];
      }
    }
    return union;
  }

  function draw(mask) {
    const ctx = $('quizCanvas').getContext('2d');
    U.renderMatrix(ctx, N,
      (i, j) => E.getBit(mask, i, j),
      (i, j) => U.maskColor(i, j, N));
  }

  function ask() {
    state.answered = false;
    state.question++;
    state.correct = Math.floor(Math.random() * PATTERNS.length);
    const opts = [state.correct];
    while (opts.length < 4) {
      const r = Math.floor(Math.random() * PATTERNS.length);
      if (!opts.includes(r)) opts.push(r);
    }
    state.options = shuffle(opts);

    draw(unionMask(PATTERNS[state.correct]));

    $('progress').textContent = 'question ' + state.question;
    $('feedback').textContent = '';
    $('next').disabled = true;
    $('next').textContent = 'next question';

    const host = $('options');
    host.innerHTML = '';
    state.options.forEach((idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quiz-option';
      btn.textContent = PATTERNS[idx].name;
      btn.dataset.idx = String(idx);
      btn.addEventListener('click', () => answer(idx, btn));
      host.appendChild(btn);
    });
  }

  function answer(idx, btn) {
    if (state.answered) return;
    state.answered = true;
    const right = idx === state.correct;
    const p = PATTERNS[state.correct];

    if (right) {
      state.score++;
      state.streak++;
      if (state.streak > state.best) { state.best = state.streak; saveBest(); }
      $('feedback').innerHTML = '<span style="color: var(--mint)">right - that is ' + p.name + '.</span> ' + p.blurb;
    } else {
      state.streak = 0;
      $('feedback').innerHTML = '<span style="color: var(--rose)">not quite - that one is ' + p.name + '.</span> ' + p.blurb;
    }

    document.querySelectorAll('.quiz-option').forEach((b) => {
      b.disabled = true;
      const bi = +b.dataset.idx;
      if (bi === state.correct) b.classList.add('correct');
      else if (bi === idx) b.classList.add('wrong');
    });
    $('next').disabled = false;
    render();

    if (!right) btn.blur();
  }

  function render() {
    $('score').textContent = String(state.score);
    $('streak').textContent = String(state.streak);
    $('best').textContent = String(state.best);
  }

  $('next').addEventListener('click', ask);

  /* keys: 1-4 answer, n or enter goes to the next question */
  document.addEventListener('keydown', (ev) => {
    if (ev.target && /^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName)) return;
    if (ev.key >= '1' && ev.key <= '4') {
      const btn = document.querySelectorAll('.quiz-option')[+ev.key - 1];
      if (btn && !state.answered) { ev.preventDefault(); btn.click(); }
    } else if ((ev.key === 'n' || ev.key === 'N' || ev.key === 'Enter') && state.answered) {
      ev.preventDefault();
      ask();
    }
  });

  render();
  ask();
})();
