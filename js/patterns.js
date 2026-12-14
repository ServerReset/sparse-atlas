/* Sparse Atlas - the pattern catalog, shared by the zoo and the compare view. */
(function (root) {
  'use strict';

  root.SparsePatterns = [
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
    {
      name: 'Learned Selection', tag: 'content-based', tagClass: 'rose', spec: { select: 6 }, L: 6,
      blurb: 'Each query picks the six keys whose content vectors are closest to its own - no geometry at all.',
      note: 'A toy of top-k attention: the vectors here are drawn, not learned, but the shape is the real one - data-dependent, clustered, non-geometric. This is what a learned mask looks like before training gives it meaning.',
    },
    {
      name: 'Block Summaries', tag: 'hierarchical', tagClass: 'violet', spec: { block: 8, summary: 8 }, L: 2,
      blurb: "Local blocks, plus each block's first token as a summary everyone can read.",
      note: 'Two levels instead of one: inside a block you see everything, across blocks you go through the summary. Full reach in two hops for about a fifth of dense compute - hierarchy is a cheap shortcut.',
    },
    {
      name: 'Small World', tag: 'ring + random', tagClass: 'amber', spec: { ring: true, random: 2 }, L: 6,
      blurb: 'A ring of neighbours with two random shortcuts per token.',
      note: 'Watts-Strogatz in miniature: perfect locality plus a little randomness gives short paths everywhere. The ring alone would need a hundred layers; two random edges collapse it.',
    },
    {
      name: 'Causal Window', tag: 'local', tagClass: 'mint', spec: { local: 4 }, L: 6, causal: true,
      blurb: 'A sliding window in a decoder: each token only looks left.',
      note: 'The upper triangle is unreachable by construction. Reach becomes a story about the past, not the whole.',
    },
    {
      name: 'Checkerboard', tag: 'structured', tagClass: 'violet', spec: { stride: 2 }, L: 6,
      blurb: 'Every other token, nothing else.',
      note: 'Half the sequence, perfectly spaced. Two hops reconnect the two halves - the cheapest parity trick.',
    },
    {
      name: 'Causal Dilation', tag: 'structured', tagClass: 'violet', spec: { dilation: true }, L: 7, causal: true,
      blurb: 'The doubling schedule in a decoder.',
      note: 'Each layer doubles how far back a token can look. log2(N) layers to see the entire past - the decoder version of the punchline.',
    },
    {
      name: 'Causal Longformer-ish', tag: 'local + global', tagClass: 'mint', spec: { local: 4, globals: 2 }, L: 6, causal: true,
      blurb: 'A window plus global tokens, in a decoder.',
      note: 'Globals become sinks: everyone sees them, they only see their own past. Compare with the bidirectional card - same pattern, opposite meaning.',
    },
  ];
})(typeof self !== 'undefined' ? self : this);
