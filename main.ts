// Two-phase Rubik's Cube solver (Kociemba-style), written from scratch.
// Deterministic: search budgets are node counts, never wall-clock reads.
import * as fs from 'node:fs';
import * as path from 'node:path';

const FACES = ['U', 'R', 'F', 'D', 'L', 'B'];
const FACE_IDX = { U: 0, R: 1, F: 2, D: 3, L: 4, B: 5 };

// ---------- facelet geometry ----------
// Axes: x: R+/L-, y: U+/D-, z: F+/B-. Facelet order U,R,F,D,L,B, row-major.
const fPos = [];
const fNor = [];
for (let f = 0; f < 6; f++) {
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      let p, n;
      if (f === 0) { p = [c - 1, 1, r - 1]; n = [0, 1, 0]; }
      else if (f === 1) { p = [1, 1 - r, 1 - c]; n = [1, 0, 0]; }
      else if (f === 2) { p = [c - 1, 1 - r, 1]; n = [0, 0, 1]; }
      else if (f === 3) { p = [c - 1, -1, 1 - r]; n = [0, -1, 0]; }
      else if (f === 4) { p = [-1, 1 - r, c - 1]; n = [-1, 0, 0]; }
      else { p = [1 - c, 1 - r, -1]; n = [0, 0, -1]; }
      fPos.push(p); fNor.push(n);
    }
  }
}
const fIndex = new Map();
for (let i = 0; i < 54; i++) fIndex.set(fPos[i].join(',') + '|' + fNor[i].join(','), i);

// Clockwise quarter turn about outward axis a: v' = -(a x v) + a(a.v)
function rotCW(v, a) {
  const cx = a[1] * v[2] - a[2] * v[1];
  const cy = a[2] * v[0] - a[0] * v[2];
  const cz = a[0] * v[1] - a[1] * v[0];
  const d = a[0] * v[0] + a[1] * v[1] + a[2] * v[2];
  return [-cx + a[0] * d, -cy + a[1] * d, -cz + a[2] * d];
}
// faceletPerm[f][i] = destination index of sticker i after clockwise turn of face f
const faceletPerm = [];
for (let f = 0; f < 6; f++) {
  const axis = fNor[f * 9 + 4];
  const perm = new Array(54);
  for (let i = 0; i < 54; i++) {
    const p = fPos[i];
    if (p[0] * axis[0] + p[1] * axis[1] + p[2] * axis[2] === 1) {
      perm[i] = fIndex.get(rotCW(p, axis).join(',') + '|' + rotCW(fNor[i], axis).join(','));
    } else perm[i] = i;
  }
  faceletPerm.push(perm);
}
function applyFacelet(facelets, f) {
  const out = new Array(54);
  const perm = faceletPerm[f];
  for (let i = 0; i < 54; i++) out[perm[i]] = facelets[i];
  return out;
}

// ---------- cubie representation ----------
const CORNERS = [
  { p: [1, 1, 1], f: [0, 1, 2] }, { p: [-1, 1, 1], f: [0, 2, 4] },
  { p: [-1, 1, -1], f: [0, 4, 5] }, { p: [1, 1, -1], f: [0, 5, 1] },
  { p: [1, -1, 1], f: [3, 2, 1] }, { p: [-1, -1, 1], f: [3, 4, 2] },
  { p: [-1, -1, -1], f: [3, 5, 4] }, { p: [1, -1, -1], f: [3, 1, 5] },
];
const EDGES = [
  { p: [1, 1, 0], f: [0, 1] }, { p: [0, 1, 1], f: [0, 2] },
  { p: [-1, 1, 0], f: [0, 4] }, { p: [0, 1, -1], f: [0, 5] },
  { p: [1, -1, 0], f: [3, 1] }, { p: [0, -1, 1], f: [3, 2] },
  { p: [-1, -1, 0], f: [3, 4] }, { p: [0, -1, -1], f: [3, 5] },
  { p: [1, 0, 1], f: [2, 1] }, { p: [-1, 0, 1], f: [2, 4] },
  { p: [-1, 0, -1], f: [5, 4] }, { p: [1, 0, -1], f: [5, 1] },
];
function faceletAt(pos, face) {
  const n = fNor[face * 9 + 4];
  return fIndex.get(pos.join(',') + '|' + n.join(','));
}
const cFacelets = CORNERS.map((c) => c.f.map((fc) => faceletAt(c.p, fc)));
const eFacelets = EDGES.map((e) => e.f.map((fc) => faceletAt(e.p, fc)));
const cHome = CORNERS.map((c) => [...c.f].sort((a, b) => a - b).join(','));
const eHome = EDGES.map((e) => [...e.f].sort((a, b) => a - b).join(','));

function parseCube(facelets) {
  const col = facelets.map((ch) => FACE_IDX[ch]);
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    const cs = cFacelets[i].map((fi) => col[fi]);
    cp[i] = cHome.indexOf([...cs].sort((a, b) => a - b).join(','));
    co[i] = cs.findIndex((c) => c === 0 || c === 3);
  }
  for (let i = 0; i < 12; i++) {
    const cs = eFacelets[i].map((fi) => col[fi]);
    ep[i] = eHome.indexOf([...cs].sort((a, b) => a - b).join(','));
    eo[i] = cs[0] === EDGES[ep[i]].f[0] ? 0 : 1;
  }
  return { cp, co, ep, eo };
}

// Cubie move tables for 18 moves, derived from the facelet geometry above.
const SOLVED_F = [];
for (let f = 0; f < 6; f++) for (let i = 0; i < 9; i++) SOLVED_F.push(FACES[f]);
const cpPerm = [], coDelta = [], epPerm = [], eoDelta = [];
for (let f = 0; f < 6; f++) {
  const q = parseCube(applyFacelet(SOLVED_F, f));
  // compose quarter turns for powers 1,2,3
  let cur = { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: new Array(12).fill(0) };
  for (let pw = 0; pw < 3; pw++) {
    const nxt = { cp: [], co: [], ep: [], eo: [] };
    for (let i = 0; i < 8; i++) { nxt.cp[i] = cur.cp[q.cp[i]]; nxt.co[i] = (cur.co[q.cp[i]] + q.co[i]) % 3; }
    for (let i = 0; i < 12; i++) { nxt.ep[i] = cur.ep[q.ep[i]]; nxt.eo[i] = (cur.eo[q.ep[i]] + q.eo[i]) % 2; }
    cur = nxt;
    cpPerm.push(cur.cp); coDelta.push(cur.co); epPerm.push(cur.ep); eoDelta.push(cur.eo);
  }
}
function applyMove(st, m) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[i] = st.cp[cpPerm[m][i]]; co[i] = (st.co[cpPerm[m][i]] + coDelta[m][i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[i] = st.ep[epPerm[m][i]]; eo[i] = (st.eo[epPerm[m][i]] + eoDelta[m][i]) % 2; }
  return { cp, co, ep, eo };
}

// ---------- coordinates ----------
const POW3 = [1, 3, 9, 27, 81, 243, 729];
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const BINOM = [];
for (let n = 0; n <= 12; n++) { BINOM[n] = []; for (let k = 0; k <= 12; k++) BINOM[n][k] = (k === 0 || k === n) ? 1 : (k > n ? 0 : BINOM[n - 1][k - 1] + BINOM[n - 1][k]); }

function twistOf(co) { let t = 0; for (let i = 0; i < 7; i++) t += co[i] * POW3[i]; return t; }
function coOfTwist(t) { const co = []; let s = 0; for (let i = 0; i < 7; i++) { co[i] = t % 3; s += co[i]; t = (t / 3) | 0; } co[7] = (3 - (s % 3)) % 3; return co; }
function flipOf(eo) { let t = 0; for (let i = 0; i < 11; i++) t += eo[i] << i; return t; }
function eoOfFlip(t) { const eo = []; let s = 0; for (let i = 0; i < 11; i++) { eo[i] = (t >> i) & 1; s += eo[i]; } eo[11] = s % 2; return eo; }
function sliceOf(ep) { const pos = []; for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i); let r = 0; for (let k = 0; k < 4; k++) r += BINOM[pos[k]][k + 1]; return r; }
function epOfSlice(rank) {
  const pos = [0, 0, 0, 0];
  for (let k = 3; k >= 0; k--) { let p = k; while (BINOM[p + 1][k + 1] <= rank) p++; pos[k] = p; rank -= BINOM[p][k + 1]; }
  const ep = new Array(12); let ud = 0, sl = 8;
  for (let i = 0; i < 12; i++) ep[i] = pos.includes(i) ? sl++ : ud++;
  return ep;
}
const SLICE_GOAL = sliceOf([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
function permRank(p) { let r = 0; for (let i = 0; i < p.length; i++) { let c = 0; for (let j = i + 1; j < p.length; j++) if (p[j] < p[i]) c++; r += c * FACT[p.length - 1 - i]; } return r; }
function permOfRank(rank, n) { const list = []; for (let i = 0; i < n; i++) list.push(i); const p = []; for (let i = 0; i < n; i++) { const f = FACT[n - 1 - i]; const idx = Math.floor(rank / f); rank %= f; p.push(list.splice(idx, 1)[0]); } return p; }

// phase-1 move tables
const twistMove = new Int32Array(2187 * 18);
const flipMove = new Int32Array(2048 * 18);
const sliceMove = new Int32Array(495 * 18);
for (let t = 0; t < 2187; t++) { const co = coOfTwist(t); for (let m = 0; m < 18; m++) { const nco = []; for (let i = 0; i < 8; i++) nco[i] = (co[cpPerm[m][i]] + coDelta[m][i]) % 3; twistMove[t * 18 + m] = twistOf(nco); } }
for (let t = 0; t < 2048; t++) { const eo = eoOfFlip(t); for (let m = 0; m < 18; m++) { const neo = []; for (let i = 0; i < 12; i++) neo[i] = (eo[epPerm[m][i]] + eoDelta[m][i]) % 2; flipMove[t * 18 + m] = flipOf(neo); } }
for (let s = 0; s < 495; s++) { const ep = epOfSlice(s); for (let m = 0; m < 18; m++) { const nep = []; for (let i = 0; i < 12; i++) nep[i] = ep[epPerm[m][i]]; sliceMove[s * 18 + m] = sliceOf(nep); } }

// phase-2 moves: U,U2,U',D,D2,D',R2,L2,F2,B2
const P2 = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const P2FACE = P2.map((m) => Math.floor(m / 3));
const cornerMove = new Int32Array(40320 * 10);
const edgeMove = new Int32Array(40320 * 10);
const slicePermMove = new Int32Array(24 * 10);
for (let r = 0; r < 40320; r++) {
  const cp = permOfRank(r, 8);
  for (let k = 0; k < 10; k++) { const m = P2[k]; const np = []; for (let i = 0; i < 8; i++) np[i] = cp[cpPerm[m][i]]; cornerMove[r * 10 + k] = permRank(np); }
  const ep = permOfRank(r, 8);
  for (let k = 0; k < 10; k++) { const m = P2[k]; const np = []; for (let i = 0; i < 8; i++) np[i] = ep[epPerm[m][i]]; edgeMove[r * 10 + k] = permRank(np); }
}
for (let r = 0; r < 24; r++) {
  const sp = permOfRank(r, 4);
  for (let k = 0; k < 10; k++) { const m = P2[k]; const np = []; for (let i = 0; i < 4; i++) np[i] = sp[epPerm[m][8 + i] - 8]; slicePermMove[r * 10 + k] = permRank(np); }
}

function bfs(sizeA, sizeB, moveA, moveB, stride, moves, goalA, goalB) {
  const dist = new Uint8Array(sizeA * sizeB).fill(255);
  const q = new Int32Array(sizeA * sizeB);
  let head = 0, tail = 0;
  const g = goalA * sizeB + goalB;
  dist[g] = 0; q[tail++] = g;
  while (head < tail) {
    const cur = q[head++];
    const a = Math.floor(cur / sizeB), b = cur % sizeB;
    const d = dist[cur] + 1;
    for (let k = 0; k < moves.length; k++) {
      const mv = moves[k];
      const na = moveA[a * stride + mv], nb = moveB[b * stride + mv];
      const idx = na * sizeB + nb;
      if (dist[idx] === 255) { dist[idx] = d; q[tail++] = idx; }
    }
  }
  return dist;
}
const ALL18 = []; for (let m = 0; m < 18; m++) ALL18.push(m);
const P2K = []; for (let k = 0; k < 10; k++) P2K.push(k);
const pruneTS = bfs(2187, 495, twistMove, sliceMove, 18, ALL18, 0, SLICE_GOAL);
const pruneFS = bfs(2048, 495, flipMove, sliceMove, 18, ALL18, 0, SLICE_GOAL);
const pruneCS = bfs(40320, 24, cornerMove, slicePermMove, 10, P2K, 0, 0);
const pruneES = bfs(40320, 24, edgeMove, slicePermMove, 10, P2K, 0, 0);

const h1 = (tw, fl, sl) => Math.max(pruneTS[tw * 495 + sl], pruneFS[fl * 495 + sl]);
const h2 = (cp, ep, sp) => Math.max(pruneCS[cp * 24 + sp], pruneES[ep * 24 + sp]);
const faceOf = (m) => Math.floor(m / 3);
function allowed(prevFace, face) {
  if (prevFace < 0) return true;
  if (face === prevFace) return false;
  if (face % 3 === prevFace % 3 && face < prevFace) return false;
  return true;
}

// ---------- search ----------
function phase2Solve(cp, ep, sp, limit, budget, cap) {
  // Branch-and-bound: first solution within `limit`, children ordered by heuristic.
  const seq = [];
  const startNodes = budget.nodes;
  let capped = false;
  const sH = [], sM = [], sC = [], sE = [], sS = [], sF = [];
  for (let d = 0; d < 32; d++) { sH.push(new Int32Array(10)); sM.push(new Int32Array(10)); sC.push(new Int32Array(10)); sE.push(new Int32Array(10)); sS.push(new Int32Array(10)); sF.push(new Int32Array(10)); }
  function dfs(rem, c, e, s, prevFace, depth, hh) {
    if (++budget.nodes > budget.limit) { budget.exhausted = true; return false; }
    if (budget.nodes - startNodes > cap) { capped = true; return false; }
    if (c === 0 && e === 0 && s === 0) return true;
    if (rem === 0 || hh > rem) return false;
    const H = sH[depth], M = sM[depth], C = sC[depth], E = sE[depth], S = sS[depth], F = sF[depth];
    let n = 0;
    for (let k = 0; k < 10; k++) {
      const face = P2FACE[k];
      if (face === prevFace || (prevFace >= 0 && face % 3 === prevFace % 3 && face < prevFace)) continue;
      const nc = cornerMove[c * 10 + k], ne = edgeMove[e * 10 + k], ns = slicePermMove[s * 10 + k];
      const ch = Math.max(pruneCS[nc * 24 + ns], pruneES[ne * 24 + ns]);
      if (ch > rem - 1) continue;
      H[n] = ch; M[n] = P2[k]; C[n] = nc; E[n] = ne; S[n] = ns; F[n] = face; n++;
    }
    for (let i = 1; i < n; i++) {
      const hh2 = H[i], mm = M[i], cc = C[i], ee = E[i], ss = S[i], ff = F[i];
      let j = i - 1;
      while (j >= 0 && (H[j] > hh2 || (H[j] === hh2 && M[j] > mm))) { H[j + 1] = H[j]; M[j + 1] = M[j]; C[j + 1] = C[j]; E[j + 1] = E[j]; S[j + 1] = S[j]; F[j + 1] = F[j]; j--; }
      H[j + 1] = hh2; M[j + 1] = mm; C[j + 1] = cc; E[j + 1] = ee; S[j + 1] = ss; F[j + 1] = ff;
    }
    for (let i = 0; i < n; i++) {
      seq.push(M[i]);
      if (dfs(rem - 1, C[i], E[i], S[i], F[i], depth + 1, H[i])) return true;
      seq.pop();
      if (budget.exhausted || capped) return false;
    }
    return false;
  }
  return dfs(limit, cp, ep, sp, -1, 0, h2(cp, ep, sp)) ? [...seq] : null;
}

function simplify(seq) {
  const st = [];
  for (const m of seq) {
    let face = faceOf(m), pw = (m % 3) + 1;
    while (st.length && st[st.length - 1][0] === face) {
      pw = (pw + st.pop()[1]) % 4;
      if (pw === 0) break;
    }
    if (pw !== 0) st.push([face, pw]);
  }
  return st.map(([f, p]) => f * 3 + (p - 1));
}

function solveCube(facelets, nodeLimit) {
  const st = parseCube(facelets);
  const tw0 = twistOf(st.co), fl0 = flipOf(st.eo), sl0 = sliceOf(st.ep);
  const budget = { nodes: 0, limit: nodeLimit, exhausted: false };
  let best = Infinity, bestSeq = null;
  const seq1 = [];
  const ENDPOINT_CAP = 60000;
  const P2_CAP = 20000;
  function processEndpoint(D, seqArr, cp, ep, sp, h) {
    if (D + h >= best) return;
    const startNodes = budget.nodes;
    for (;;) {
      const lim = best === Infinity ? 30 - D : best - D - 1;
      if (lim < h) return;
      const capLeft = P2_CAP - (budget.nodes - startNodes);
      if (capLeft <= 0) return;
      const s2 = phase2Solve(cp, ep, sp, lim, budget, capLeft);
      if (!s2) return;
      const cand = simplify([...seqArr, ...s2]);
      if (cand.length >= best) return;
      best = cand.length; bestSeq = cand;
      if (budget.exhausted) return;
    }
  }
  // scratch child tables for phase-1 move ordering, per depth
  const qH = [], qM = [], qT = [], qF = [], qS = [];
  for (let d = 0; d < 32; d++) { qH.push(new Int32Array(18)); qM.push(new Int32Array(18)); qT.push(new Int32Array(18)); qF.push(new Int32Array(18)); qS.push(new Int32Array(18)); }
  function collectEndpoints(D) {
    const endpoints = [];
    // Reserve part of the remaining budget for processing the endpoints.
    const collectStop = budget.nodes + Math.floor((budget.limit - budget.nodes) * 0.55);
    function dfs1(depth, tw, fl, sl, prevFace, hh) {
      if (++budget.nodes > budget.limit) { budget.exhausted = true; return; }
      if (budget.nodes > collectStop) return;
      if (depth === D) {
        if (tw === 0 && fl === 0 && sl === SLICE_GOAL) {
          let s = st;
          for (const m of seq1) s = applyMove(s, m);
          const cp = permRank(s.cp);
          const ep = permRank(s.ep.slice(0, 8));
          const sp = permRank(s.ep.slice(8, 12).map((v) => v - 8));
          const h = h2(cp, ep, sp);
          if (D + h < best) endpoints.push({ seq: [...seq1], cp, ep, sp, h });
        }
        return;
      }
      if (hh > D - depth) return;
      for (let m = 0; m < 18; m++) {
        const face = Math.floor(m / 3);
        if (face === prevFace || (prevFace >= 0 && face % 3 === prevFace % 3 && face < prevFace)) continue;
        const ntw = twistMove[tw * 18 + m], nfl = flipMove[fl * 18 + m], nsl = sliceMove[sl * 18 + m];
        const ch = Math.max(pruneTS[ntw * 495 + nsl], pruneFS[nfl * 495 + nsl]);
        if (ch > D - depth - 1) continue;
        seq1.push(m);
        dfs1(depth + 1, ntw, nfl, nsl, face, ch);
        seq1.pop();
        if (budget.exhausted || endpoints.length >= ENDPOINT_CAP) return;
      }
    }
    seq1.length = 0;
    dfs1(0, tw0, fl0, sl0, -1, h1(tw0, fl0, sl0));
    endpoints.sort((a, b) => a.h - b.h); // stable sort: deterministic
    return endpoints;
  }
  for (let D = h1(tw0, fl0, sl0); D < best && !budget.exhausted; D++) {
    const endpoints = collectEndpoints(D);
    for (const e of endpoints) {
      if (D + e.h >= best) break;
      processEndpoint(D, e.seq, e.cp, e.ep, e.sp, e.h);
      if (budget.exhausted) break;
    }
  }
  return bestSeq;
}

const NODE_LIMIT = 4000000;
const inputDir = process.argv[2] || process.env.MAKEFUN_INPUT_DIR || '/input';
const outputDir = process.argv[3] || process.env.MAKEFUN_OUTPUT_DIR || '/output';
for (let i = 1; i <= 10; i++) {
  const id = 'i' + String(i).padStart(3, '0');
  const raw = fs.readFileSync(path.join(inputDir, id, 'cube.txt'), 'utf8');
  const facelets = raw.replace(/[^URFDLB]/g, '').slice(0, 54).split('');
  const sol = solveCube(facelets, NODE_LIMIT) || [];
  const tokens = sol.map((m) => FACES[faceOf(m)] + (m % 3 === 0 ? '' : m % 3 === 1 ? '2' : "'"));
  fs.mkdirSync(path.join(outputDir, id), { recursive: true });
  fs.writeFileSync(path.join(outputDir, id, 'solution.txt'), tokens.join(' ') + '\n');
}
