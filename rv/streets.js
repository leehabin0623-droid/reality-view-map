// 거리 만들기: 한 단 낮은 차도와 연석, 인도, 점자블록, 횡단보도, 정지선, 신호등, 가로수 자리, 골목 주차
// (사진 없이 지도 선 데이터만으로 직접 그려요)
import { normals, ribbon, dashes, disc, hash, rng } from './geom.js?v=27';

export const Y_ROAD = -0.15; // 차도는 인도(지면)보다 15cm 낮게
const MAJOR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary']);
const RANK = { motorway: 6, trunk: 5, primary: 4, secondary: 3, tertiary: 2, minor: 1, busway: 1, bus_guideway: 1, raceway: 0, service: 0, track: 0 };
const SW = { trunk: 5, primary: 5, secondary: 4.2, tertiary: 3.4, minor: 2.4 }; // 인도 폭(m)
const G = 12; // 격자 칸(m)
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ---------- 선 하나를 길이 기준으로 다루는 도구 ---------- */
function prep(L) {
  const P = L.pts, n = P.length;
  L.N = normals(P);
  L.S = [0]; L.T = [];
  for (let i = 1; i < n; i++) {
    const dx = P[i][0] - P[i - 1][0], dz = P[i][1] - P[i - 1][1], l = Math.hypot(dx, dz) || 1e-6;
    L.S.push(L.S[i - 1] + l); L.T.push([dx / l, dz / l]);
  }
  L.len = L.S[n - 1];
  L.eL = new Array(n).fill(L.hw); L.eR = new Array(n).fill(L.hw);
  L.mL = new Array(n).fill(false); L.mR = new Array(n).fill(false); // 그쪽이 중앙(반대 차로와 이어짐)인지
}
function segIdx(L, s) {
  const S = L.S; let lo = 0, hi = S.length - 2;
  if (s <= 0) return 0;
  if (s >= L.len) return hi;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (S[m] <= s) lo = m; else hi = m - 1; }
  return lo;
}
/** 길이 s 지점 (선 밖이면 끝 방향으로 이어서) */
function at(L, s) {
  const i = segIdx(L, s), a = L.pts[i], t = L.T[i];
  const d = s - L.S[i], len = L.S[i + 1] - L.S[i] || 1e-6, u = clamp(d / len, 0, 1);
  return { p: [a[0] + t[0] * d, a[1] + t[1] * d], t, n: [-t[1], t[0]], i, u,
    eL: L.eL[i] + (L.eL[i + 1] - L.eL[i]) * u, eR: L.eR[i] + (L.eR[i + 1] - L.eR[i]) * u,
    mL: L.mL[i] && L.mL[i + 1], mR: L.mR[i] && L.mR[i + 1] };
}
const off = (q, o, a = 0) => [q.p[0] + q.n[0] * o + q.t[0] * a, q.p[1] + q.n[1] * o + q.t[1] * a];
/** s0~s1 구간을 옆으로 띄운 선 (꼭짓점은 꺾임 보정 법선) */
function polyAt(L, s0, s1, fo) {
  const q0 = at(L, s0), out = [off(q0, fo(q0.eL, q0.eR))];
  for (let i = segIdx(L, s0) + 1; i < L.pts.length - 1 && L.S[i] < s1; i++) {
    if (L.S[i] <= s0) continue;
    const N = L.N[i], o = fo(L.eL[i], L.eR[i]);
    out.push([L.pts[i][0] + N[0] * o, L.pts[i][1] + N[1] * o]);
  }
  const q1 = at(L, s1); out.push(off(q1, fo(q1.eL, q1.eR)));
  return out;
}
/** 직사각형 (선 방향 a0~a1, 옆 방향 o0~o1) */
function rect(buf, q, o0, o1, a0, a1, y, s) {
  const A = off(q, o0, a0), B = off(q, o1, a0), C = off(q, o1, a1), D = off(q, o0, a1);
  buf.triUp(A, B, C, y, s); buf.triUp(A, C, D, y, s);
}
function rectUV(buf, q, o0, o1, a0, a1, y) {
  buf.quadUp([off(q, o0, a0), off(q, o1, a0), off(q, o1, a1), off(q, o0, a1)], y, [[0, 0], [1, 0], [1, 1], [0, 1]]);
}
/** 꼭짓점마다 다른 폭의 띠 (sd: +1 오른쪽, -1 왼쪽; fo(i) → [안쪽, 바깥쪽] 거리) */
function band(buf, L, sd, fo, y, s, ok) {
  const P = L.pts, N = L.N;
  for (let i = 0; i + 1 < P.length; i++) {
    if (ok && !ok(i)) continue;
    const [a0, a1] = fo(i), [b0, b1] = fo(i + 1);
    const A = [P[i][0] + N[i][0] * sd * a0, P[i][1] + N[i][1] * sd * a0], B = [P[i][0] + N[i][0] * sd * a1, P[i][1] + N[i][1] * sd * a1];
    const C = [P[i + 1][0] + N[i + 1][0] * sd * b1, P[i + 1][1] + N[i + 1][1] * sd * b1], D = [P[i + 1][0] + N[i + 1][0] * sd * b0, P[i + 1][1] + N[i + 1][1] * sd * b0];
    buf.triUp(A, B, C, y, s); buf.triUp(A, C, D, y, s);
  }
}
/** 꼭짓점 표시(참/거짓)가 같은 구간들 [s0, s1, 값] (s 범위 안에서) */
function runs(L, flags, s0, s1) {
  const out = [];
  let a = s0, cur = null;
  for (let i = 0; i + 1 < L.pts.length; i++) {
    const v = flags[i] && flags[i + 1];
    const x0 = Math.max(s0, L.S[i]), x1 = Math.min(s1, L.S[i + 1]);
    if (x1 <= x0) continue;
    if (cur === null) { cur = v; a = x0; }
    else if (v !== cur) { out.push([a, x0, cur]); cur = v; a = x0; }
  }
  if (cur !== null && s1 > a + 0.3) out.push([a, s1, cur]);
  return out;
}
/** [0, len] 에서 잘라 낼 구간들을 뺀 나머지 */
function keepRanges(len, cuts) {
  cuts = cuts.filter((c) => c[1] > 0 && c[0] < len).sort((a, b) => a[0] - b[0]);
  const out = []; let s = 0;
  for (const [a, b] of cuts) { if (a > s + 0.5) out.push([s, a]); s = Math.max(s, b); }
  if (len > s + 0.5) out.push([s, len]);
  return out;
}

/**
 * @param lines 차도 선들 (pts 는 잘게 나눈 점, cls, oneway, hw, ramp, bridge)
 * @param B 버퍼 모음 (asphalt, flush, white, whiteFlush, yellow, blue, sidewalk, curb, curbTop, tactile, pit)
 * @param ctx { alley(골목은 인도 없이 평평하게), leftHand, inBld(x,z), seed }
 */
export function buildStreets(lines, B, ctx) {
  const { alley, leftHand, inBld } = ctx;
  const west = ctx.region === 'us' || ctx.region === 'eu'; // 주택가에 가로수·주차 줄이 많은 곳
  const RH = leftHand ? -1 : 1;
  const R = rng(ctx.seed ^ 0x5bd1e995);
  const out = { trees: [], lamps: [], utils: [], wires: [], poles: [], arms: [], heads: [], peds: [], parked: [], props: [], guards: [] };
  lines.forEach((L, id) => {
    L.id = id;
    L.flush = L.cls === 'service' || L.cls === 'track' || L.cls === 'raceway' || (alley && L.cls === 'minor');
    L.rank = RANK[L.cls] ?? 0;
    prep(L);
    L.sw = !L.flush && !L.ramp && !L.bridge && SW[L.cls] ? (west && L.cls === 'minor' ? 3.2 : SW[L.cls]) : 0;
    L.cross = []; L.clusters = [];
  });

  /* ---- 선분 격자 ---- */
  const grid = new Map();
  const gk = (x, z) => (x + 16384) * 32768 + (z + 16384); // 칸 번호를 숫자 하나로 (글자 키보다 빠르고 쓰레기가 안 생겨요)
  let stamp = 0;
  const build = (padOf) => {
    grid.clear();
    for (const L of lines) for (let i = 0; i + 1 < L.pts.length; i++) {
      const a = L.pts[i], b = L.pts[i + 1], pad = padOf(L, i);
      const e = { L, i, a, b, len: L.S[i + 1] - L.S[i], tx: L.T[i][0], tz: L.T[i][1], eLa: L.eL[i], eRa: L.eR[i], eLb: L.eL[i + 1], eRb: L.eR[i + 1], st: 0 };
      const x0 = Math.floor((Math.min(a[0], b[0]) - pad) / G), x1 = Math.floor((Math.max(a[0], b[0]) + pad) / G);
      const z0 = Math.floor((Math.min(a[1], b[1]) - pad) / G), z1 = Math.floor((Math.max(a[1], b[1]) + pad) / G);
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) { const k = gk(x, z); let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(e); }
    }
  };
  const visit = (x0, z0, x1, z1, fn) => {
    stamp++;
    for (let cx = Math.floor(x0 / G); cx <= Math.floor(x1 / G); cx++) for (let cz = Math.floor(z0 / G); cz <= Math.floor(z1 / G); cz++) {
      const l = grid.get(gk(cx, cz));
      if (!l) continue;
      for (const e of l) { if (e.st === stamp) continue; e.st = stamp; if (fn(e) === true) return true; }
    }
    return false;
  };
  const inside = (e, x, z, pad) => {
    const px = x - e.a[0], pz = z - e.a[1];
    const al = px * e.tx + pz * e.tz, lat = -px * e.tz + pz * e.tx;
    if (al >= -pad && al <= e.len + pad) {
      const u = clamp(al / e.len, 0, 1);
      const eL = e.eLa + (e.eLb - e.eLa) * u, eR = e.eRa + (e.eRb - e.eRa) * u;
      if (lat > -eL - pad && lat < eR + pad) return true;
    }
    if (e.i > 0) { const r = Math.min(e.eLa, e.eRa) + pad; if (r > 0 && px * px + pz * pz < r * r) return true; }
    return false;
  };
  /** 다른 차도(골목 제외) 면 안인지: 연석·인도 시설을 그리면 안 되는 곳 */
  const inStreet = (x, z, self) => visit(x, z, x, z, (e) => e.L !== self && !e.L.flush && inside(e, x, z, -0.05));
  /** 어떤 찻길이든 위인지 */
  const onRoad = (x, z, pad) => visit(x, z, x, z, (e) => inside(e, x, z, pad));

  /* ---- 1) 중앙분리 도로: 마주 보는 일방통행 짝 찾기 → 가운데까지 차도로 메우기 ---- */
  build((L) => L.hw + 1);
  const pairable = (M) => M.oneway && !M.flush && !M.ramp && MAJOR.has(M.cls);
  for (const L of lines) {
    if (!pairable(L)) continue;
    const n = L.pts.length, dL = new Array(n).fill(0), dR = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      const p = L.pts[i], N = L.N[i], nl = Math.hypot(N[0], N[1]) || 1;
      const t = L.T[Math.min(i, L.T.length - 1)], tw = [t[0] * L.oneway, t[1] * L.oneway];
      for (const sd of [1, -1]) {
        const dx = (N[0] / nl) * sd, dz = (N[1] / nl) * sd;
        let best = 0;
        const ex = p[0] + dx * 42, ez = p[1] + dz * 42;
        visit(Math.min(p[0], ex), Math.min(p[1], ez), Math.max(p[0], ex), Math.max(p[1], ez), (e) => {
          const M = e.L;
          if (M === L || !pairable(M)) return false;
          if (e.tx * M.oneway * tw[0] + e.tz * M.oneway * tw[1] > -0.8) return false; // 반대 방향만
          const den = dx * e.tz - dz * e.tx;
          if (Math.abs(den) < 1e-6) return false;
          const qx = e.a[0] - p[0], qz = e.a[1] - p[1];
          const tr = (qx * e.tz - qz * e.tx) / den, v = (qx * dz - qz * dx) / den;
          if (v < 0 || v > e.len || tr < L.hw + M.hw - 1.5 || tr > 42) return false;
          if (best && tr >= best) return false;
          // 사이에 건물이 있으면 다른 길
          for (const f of [0.3, 0.5, 0.7]) if (inBld(p[0] + dx * tr * f, p[1] + dz * tr * f)) return false;
          best = tr;
          return false;
        });
        (sd > 0 ? dR : dL)[i] = best;
      }
    }
    for (const d of [dL, dR]) { // 한 점만 튀는 곳 정리
      for (let i = 1; i + 1 < n; i++) {
        if (!d[i] && d[i - 1] && d[i + 1]) d[i] = (d[i - 1] + d[i + 1]) / 2;
        else if (d[i] && !d[i - 1] && !d[i + 1]) d[i] = 0;
      }
    }
    let left = 0, right = 0;
    for (let i = 0; i < n; i++) {
      if (dL[i]) { L.eL[i] = Math.max(L.hw, dL[i] / 2); L.mL[i] = true; left++; }
      if (dR[i]) { L.eR[i] = Math.max(L.hw, dR[i] / 2); L.mR[i] = true; right++; }
    }
    // 보행자가 걸을 바깥쪽 (+1: 오른쪽)
    if (left > n / 2 && right < n / 4) L.outer = 1; else if (right > n / 2 && left < n / 4) L.outer = -1;
  }
  build((L, i) => Math.max(L.eL[i], L.eR[i], L.eL[i + 1], L.eR[i + 1]) + 1.5);

  /* ---- 2) 교차점 찾기 ---- */
  const addCross = (L, i, sl, M, j, sm, cr) => {
    const segL = L.S[i + 1] - L.S[i], segM = M.S[j + 1] - M.S[j];
    const s = L.S[i] + clamp(sl, 0, segL), u = clamp(sm / segM, 0, 1);
    L.cross.push({ M, s, sin: Math.abs(cr), dn: -cr, tM: M.T[j],
      eML: M.eL[j] + (M.eL[j + 1] - M.eL[j]) * u, eMR: M.eR[j] + (M.eR[j + 1] - M.eR[j]) * u });
  };
  for (const L of lines) {
    for (let i = 0; i + 1 < L.pts.length; i++) {
      const a = L.pts[i], b = L.pts[i + 1], tL = L.T[i], lenL = L.S[i + 1] - L.S[i];
      visit(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]), (e) => {
        const M = e.L;
        if (M.id <= L.id) return false;
        const cr = tL[0] * e.tz - tL[1] * e.tx;
        if (Math.abs(cr) < 0.45) return false;
        const qx = e.a[0] - a[0], qz = e.a[1] - a[1];
        const sl = (qx * e.tz - qz * e.tx) / cr, sm = (qx * tL[1] - qz * tL[0]) / cr;
        if (sl < -0.6 || sl > lenL + 0.6 || sm < -0.6 || sm > e.len + 0.6) return false;
        addCross(L, i, sl, M, e.i, sm, cr);
        addCross(M, e.i, sm, L, i, sl, -cr);
        return false;
      });
    }
  }
  for (const L of lines) {
    L.cross.sort((p, q) => p.s - q.s);
    L.cross = L.cross.filter((c, k, A) => !A.slice(Math.max(0, k - 4), k).some((d) => d.M === c.M && Math.abs(d.s - c.s) < 1.5));
  }

  /* ---- 3) 교차로 묶음: 횡단보도·정지선·신호등 자리 ---- */
  for (const L of lines) {
    if (L.flush) continue;
    for (const c of L.cross) {
      if (c.M.flush) continue;
      const k = Math.max(0.35, c.sin), cot = Math.sqrt(Math.max(0, 1 - k * k)) / k;
      const q = at(L, c.s), ext = Math.max(q.eL, q.eR);
      const a = c.s - (c.dn > 0 ? c.eML : c.eMR) / k - ext * cot, b = c.s + (c.dn > 0 ? c.eMR : c.eML) / k + ext * cot;
      const last = L.clusters[L.clusters.length - 1];
      if (last && a - last.b < 12) { last.a = Math.min(last.a, a); last.b = Math.max(last.b, b); last.cs.push(c); }
      else L.clusters.push({ a, b, cs: [c] });
    }
    for (const C of L.clusters) {
      const top = C.cs.reduce((m, c) => (c.M.rank > m.M.rank ? c : m));
      C.maxRank = top.M.rank;
      C.sig = L.rank >= 2 && L.cls !== 'motorway' && C.maxRank >= 2 && top.M.cls !== 'motorway';
      // 신호 순서: 남북에 가까운 길이 0번, 다른 쪽이 1번
      const tl = L.T[segIdx(L, (C.a + C.b) / 2)], zl = Math.abs(tl[1]), zm = Math.abs(top.tM[1]);
      C.axis = zl > zm + 1e-3 ? 0 : zl < zm - 1e-3 ? 1 : L.id < top.M.id ? 0 : 1;
    }
  }

  /* ---- 4) 차도 면 ---- */
  for (const L of lines) {
    const P = L.pts;
    if (L.flush) {
      ribbon(B.flush, P, L.hw, 0, 12);
      disc(B.flush, P[0], L.hw, 0, 12); disc(B.flush, P[P.length - 1], L.hw, 0, 12);
      continue;
    }
    band(B.asphalt, L, 1, (i) => [0, L.eR[i]], Y_ROAD, 12);
    band(B.asphalt, L, -1, (i) => [0, L.eL[i]], Y_ROAD, 12);
    disc(B.asphalt, P[0], L.hw, Y_ROAD, 12); disc(B.asphalt, P[P.length - 1], L.hw, Y_ROAD, 12);
  }

  /* ---- 5) 인도·연석·점자블록 ---- */
  const korea = alley;
  for (const L of lines) {
    if (!L.sw) continue;
    for (const sd of [1, -1]) {
      const E = sd > 0 ? L.eR : L.eL, Md = sd > 0 ? L.mR : L.mL;
      const ok = (i) => !Md[i] && !Md[i + 1];
      band(B.sidewalk, L, sd, (i) => [E[i], E[i] + L.sw], 0, 2, ok);
      band(B.curbTop, L, sd, (i) => [E[i], E[i] + 0.22], 0, 2, ok);
      if (korea && L.sw >= 3.4 && MAJOR.has(L.cls)) {
        const m = L.sw * 0.6;
        band(B.tactile, L, sd, (i) => [E[i] + m - 0.15, E[i] + m + 0.15], 0, 0.3, ok);
      }
      // 연석 옆면: 다른 차도 안으로 들어가는 곳(교차로)은 빼기
      for (let i = 0; i + 1 < L.pts.length; i++) {
        if (!ok(i)) continue;
        const A = [L.pts[i][0] + L.N[i][0] * sd * E[i], L.pts[i][1] + L.N[i][1] * sd * E[i]];
        const Bp = [L.pts[i + 1][0] + L.N[i + 1][0] * sd * E[i + 1], L.pts[i + 1][1] + L.N[i + 1][1] * sd * E[i + 1]];
        const len = Math.hypot(Bp[0] - A[0], Bp[1] - A[1]);
        if (len < 0.05) continue;
        const k = Math.max(1, Math.ceil(len / 0.8));
        const t = L.T[i], nx = -sd * -t[1], nz = -sd * t[0]; // 차도 쪽을 바라봄
        let j0 = -1;
        const pt = (u) => [A[0] + (Bp[0] - A[0]) * u, A[1] + (Bp[1] - A[1]) * u];
        for (let j = 0; j <= k; j++) {
          const good = j < k && !inStreet(...pt((j + 0.5) / k), L);
          if (good && j0 < 0) j0 = j;
          if (!good && j0 >= 0) { B.curb.wall(pt(j0 / k), pt(j / k), Y_ROAD, 0.0, nx, nz, (j0 / k) * len, (j / k) * len); j0 = -1; }
        }
      }
    }
  }

  /* ---- 6) 노면 표시·횡단보도·정지선·신호등 ---- */
  const W = 0.15; // 차선 반폭
  const lineAt = (buf, L, s0, s1, fo, dashed, hw = W / 2) => {
    const pts = polyAt(L, s0, s1, fo);
    if (dashed) for (const d of dashes(pts, 3, 5)) ribbon(buf, d, hw, Y_ROAD, 5);
    else ribbon(buf, pts, hw, Y_ROAD, 5);
  };
  for (const L of lines) {
    if (L.flush) {
      // 골목: 가장자리 흰 실선 (보행자 길 표시)
      if (alley && L.cls === 'minor' && L.hw >= 2 && L.len > 8) {
        for (const sd of [1, -1]) {
          const pts = polyAt(L, 0, L.len, () => sd * (L.hw - 0.45));
          ribbon(B.whiteFlush, pts, 0.07, 0, 5);
        }
      }
      continue;
    }
    const cuts = [];
    for (const C of L.clusters) {
      const cw = C.sig ? (L.rank >= 3 ? 5 : 4) : 3;
      C.cw = cw;
      if (C.sig) cuts.push([C.a - cw - 2.6, C.b + cw + 1.8]);
      else if (L.rank < C.maxRank || L.rank <= 1) cuts.push([C.a - 0.5, C.b + 0.5]);
    }
    const keep = keepRanges(L.len, cuts);
    if (L.cls === 'busway' || L.cls === 'bus_guideway') {
      for (const [s0, s1] of keep) { lineAt(B.blue, L, s0, s1, (eL) => -eL + 0.25, false); lineAt(B.blue, L, s0, s1, (eL, eR) => eR - 0.25, false); }
    } else if (MAJOR.has(L.cls) && L.len > 4) {
      if (L.oneway) {
        const mid = at(L, L.len / 2), nl = Math.max(1, Math.round((mid.eL + mid.eR) / 3.3));
        for (const [s0, s1] of keep) {
          for (let k = 1; k < nl; k++) lineAt(B.white, L, s0, s1, (eL, eR) => -eL + (k * (eL + eR)) / nl, true);
          // 가장자리: 반대 차로와 맞닿은 곳은 노란 중앙선, 인도 쪽은 흰 실선
          for (const [m, sd] of [[L.mR, 1], [L.mL, -1]]) {
            for (const [a, b, med] of runs(L, m, s0, s1)) {
              lineAt(med ? B.yellow : B.white, L, a, b, (eL, eR) => (sd > 0 ? eR - (med ? 0.12 : 0.35) : -eL + (med ? 0.12 : 0.35)), false);
            }
          }
        }
      } else {
        const per = Math.max(1, Math.floor(L.hw / 3.3)), lw = (L.hw - 0.3) / per;
        for (const [s0, s1] of keep) {
          lineAt(B.yellow, L, s0, s1, () => 0.17, false); lineAt(B.yellow, L, s0, s1, () => -0.17, false);
          for (const sd of [1, -1]) {
            for (let k = 1; k < per; k++) lineAt(B.white, L, s0, s1, () => sd * (0.3 + k * lw), true);
            lineAt(B.white, L, s0, s1, (eL, eR) => (sd > 0 ? eR - 0.35 : -eL + 0.35), false);
          }
        }
      }
    }

    // 교차로마다
    if (!L.sw && !L.mL.some(Boolean) && !L.mR.some(Boolean)) continue; // 인도 없는 길(고속도로 등)은 건너뛰기
    L.clusters.forEach((C, ci) => {
      const prev = L.clusters[ci - 1], next = L.clusters[ci + 1];
      const lo = prev ? prev.b + 2 : 0, hi = next ? next.a - 2 : L.len;
      const cw = C.cw;
      let spots = [];
      if (C.sig) spots = [C.a - 1.2 - cw / 2, C.b + 1.2 + cw / 2];
      else if (L.cls === 'minor' && C.maxRank >= 3) spots = [C.a - 1.7, C.b + 1.7];
      const cwOK = [];
      for (const s of spots) {
        if (s - cw / 2 < lo || s + cw / 2 > hi) { cwOK.push(false); continue; }
        cwOK.push(true);
        const q = at(L, s);
        const o0 = -q.eL + (q.mL ? 0.25 : 0.4), o1 = q.eR - (q.mR ? 0.25 : 0.4);
        for (let o = o0; o + 0.45 <= o1 + 0.01; o += 0.95) rect(B.white, q, o, o + 0.45, -cw / 2, cw / 2, Y_ROAD, 5);
        // 횡단보도 앞 점자블록
        if (korea) for (const sd of [1, -1]) {
          if (sd > 0 ? q.mR : q.mL) continue;
          const e = sd > 0 ? q.eR : q.eL;
          rect(B.tactile, q, sd * (e + 0.3), sd * (e + 0.9), -cw / 2 + 0.3, cw / 2 - 0.3, 0, 0.3);
          // 차가 인도로 못 올라오게 세운 볼라드 (횡단보도 폭에 1.5m 간격)
          if (R() < 0.6) for (let a = -cw / 2 + 0.5; a <= cw / 2 - 0.5 + 0.01; a += 1.5) {
            const p = off(q, sd * (e + 0.22), a);
            if (!onRoad(p[0], p[1], 0.05) && !inBld(p[0], p[1])) out.props.push([p[0], p[1], 0, 'boll']);
          }
        }
        if (C.sig) { // 보행 신호등 (길 건너편을 바라봄)
          for (const sd of [1, -1]) {
            if (sd > 0 ? q.mR : q.mL) continue;
            const e = sd > 0 ? q.eR : q.eL;
            const p = off(q, sd * (e + 0.55), cw / 2 + 0.35);
            if (onRoad(p[0], p[1], 0.1) || inBld(p[0], p[1])) continue;
            const f = [-sd * q.n[0], -sd * q.n[1]];
            out.peds.push([p[0], p[1], Math.atan2(f[0], f[1]), C.axis]);
          }
        }
      }
      if (!C.sig) return;
      // 정지선과 차량 신호등: 다가오는 방향마다
      const dirs = L.oneway ? [L.oneway] : [1, -1];
      for (const g of dirs) {
        const sStop = g > 0 ? spots[0] - cw / 2 - 1.3 : spots[1] + cw / 2 + 1.3;
        if (sStop > lo && sStop < hi) {
          const q = at(L, sStop);
          let o0, o1;
          if (L.oneway) { o0 = -q.eL + 0.3; o1 = q.eR - 0.3; }
          else if (g * RH > 0) { o0 = 0.3; o1 = q.eR - 0.3; } else { o0 = -q.eL + 0.3; o1 = -0.3; }
          rect(B.white, q, o0, o1, -0.25, 0.25, Y_ROAD, 5);
        }
        // 신호등은 교차로 건너편, 운전자 쪽 길가에
        const sF = g > 0 ? spots[1] + cw / 2 + 1.6 : spots[0] - cw / 2 - 1.6;
        if ((g > 0 && next && sF > next.a - 1) || (g < 0 && prev && sF < prev.b + 1)) continue;
        if (sF < -25 || sF > L.len + 25) continue;
        const q = at(L, sF);
        const side = L.oneway ? (q.mR ? -1 : q.mL ? 1 : g * RH) : g * RH;
        const e = side > 0 ? q.eR : q.eL;
        const pole = off(q, side * (e + 0.7));
        if (onRoad(pole[0], pole[1], 0.15) || inBld(pole[0], pole[1])) continue;
        const dir = [-side * q.n[0], -side * q.n[1]];
        const armLen = clamp(e + 0.7 - 1.2, 2.5, 8.5);
        const head = [pole[0] + dir[0] * (armLen - 0.9), pole[1] + dir[1] * (armLen - 0.9)];
        const f = [-g * q.t[0], -g * q.t[1]];
        out.poles.push([pole[0], pole[1]]);
        out.arms.push([pole[0], pole[1], Math.atan2(-dir[1], dir[0]), armLen]);
        out.heads.push([head[0], head[1], Math.atan2(f[0], f[1]), C.axis]);
      }
    });
  }

  /* ---- 7) 가로수·가로등·골목 주차 ---- */
  const nearCluster = (L, s, pad) => L.clusters.some((C) => s > C.a - pad - (C.sig ? C.cw : 0) && s < C.b + pad + (C.sig ? C.cw : 0));
  for (const L of lines) {
    const homeTrees = west && L.cls === 'minor' && L.sw >= 2.4;
    if (homeTrees || (L.sw >= 3 && (L.cls === 'primary' || L.cls === 'secondary' || L.cls === 'trunk' || (L.cls === 'tertiary' && hash('t' + L.id) % 2)))) {
      for (const sd of [1, -1]) {
        let s = 5 + R() * 6;
        while (s < L.len - 4) {
          const q = at(L, s);
          if (!(sd > 0 ? q.mR : q.mL) && !nearCluster(L, s, 5)) {
            const e = sd > 0 ? q.eR : q.eL;
            const c = sd * (e + 1.05), p = off(q, c);
            if (!onRoad(p[0], p[1], 0.5) && !inBld(p[0], p[1])) out.trees.push([p[0], p[1], homeTrees ? 1.15 + R() * 0.45 : 0.85 + R() * 0.4, q, c]);
          }
          s += homeTrees ? 7.5 + R() * 5 : 11 + R() * 3.5;
        }
      }
    }
    if (MAJOR.has(L.cls) && L.sw) {
      const sd = RH;
      for (let s = 12; s < L.len - 4; s += 30) {
        const q = at(L, s);
        if ((sd > 0 ? q.mR : q.mL) || nearCluster(L, s, 2)) continue;
        const e = sd > 0 ? q.eR : q.eL;
        const p = off(q, sd * (e + 0.45));
        if (onRoad(p[0], p[1], 0.2) || inBld(p[0], p[1])) continue;
        out.lamps.push([p[0], p[1], Math.atan2(-sd * q.t[1], sd * q.t[0])]);
      }
    }
    // 한국 골목의 전봇대 (가로등 달린 콘크리트 기둥)와 전깃줄
    if (alley && L.flush && L.cls === 'minor' && L.len > 20) {
      const sd = -RH;
      const no = L.cross.map((c) => { const k = Math.max(0.35, c.sin), r = Math.max(c.eML, c.eMR) / k + 3; return [c.s - r, c.s + r]; });
      let prev = null;
      for (let s = 8 + R() * 10; s < L.len - 6; s += 26 + R() * 8) {
        if (no.some(([a, b]) => s > a && s < b)) continue;
        const q = at(L, s);
        const p = off(q, sd * (L.hw + 0.35));
        if (inBld(p[0], p[1]) || onRoad(p[0], p[1], 0.05)) continue;
        out.utils.push([p[0], p[1], Math.atan2(-sd * q.t[1], sd * q.t[0])]);
        // 가로대 위 전선 3가닥 + 아래쪽 통신선 2가닥 (기둥 기준 가로 위치 z, 높이 y)
        const across = [-q.t[1] * sd, q.t[0] * sd]; // 기둥의 z 방향(골목을 가로지름)
        const pin = (z, y) => [p[0] + across[0] * z, y, p[1] + across[1] * z];
        const pins = [pin(-0.85, 9.3), pin(0, 9.3), pin(0.85, 9.3), pin(-0.28, 7.5), pin(-0.28, 7.1)];
        if (prev && Math.hypot(p[0] - prev.p[0], p[1] - prev.p[1]) < 48) {
          pins.forEach((a, i) => out.wires.push([...prev.pins[i], ...a, i < 3 ? 0.45 : 0.75]));
        }
        prev = { p, pins };
        // 골목 건너편 집으로 가는 인입선 1~2가닥
        for (let k = 0; k < 1 + (R() < 0.5 ? 1 : 0); k++) {
          const along = (R() - 0.5) * 10;
          const e = off(q, -sd * (L.hw + 0.45));
          const ex = e[0] + q.t[0] * along, ez = e[1] + q.t[1] * along;
          const bx = ex - across[0] * 1.2, bz = ez - across[1] * 1.2;
          if (!inBld(bx, bz)) continue;
          out.wires.push([...pin(-0.28, 7.3), ex, 5.6 + R() * 1.2, ez, 0.3]);
        }
      }
    }
    // 골목·작은 길 주차 (교차점 근처는 비우기)
    const parkable = L.cls === 'minor' && L.hw >= 2 && L.len > 14 && (L.flush || L.hw >= 3);
    if (parkable) {
      const sides = L.flush ? [RH] : [1, -1];
      const y = L.flush ? 0 : Y_ROAD;
      const no = L.cross.map((c) => { const k = Math.max(0.35, c.sin), r = Math.max(c.eML, c.eMR) / k + 5; return [c.s - r, c.s + r]; });
      for (const sd of sides) {
        for (let s = 7; s < L.len - 7; s += 5.8) {
          if (R() > (alley ? 0.42 : 0.82)) continue;
          if (no.some(([a, b]) => s > a - 2.5 && s < b + 2.5)) continue;
          const q = at(L, s);
          const o = sd * (L.hw - (L.flush ? 0.95 : 1.05));
          const p = off(q, o + (R() - 0.5) * 0.15);
          if (inBld(p[0], p[1]) || inBld(...off(q, o, 2.2)) || inBld(...off(q, o, -2.2))) continue;
          const flip = R() < 0.5 ? 1 : -1;
          out.parked.push([p[0], y, p[1], Math.atan2(-q.t[1] * flip, q.t[0] * flip) + (R() - 0.5) * 0.04, (R() * 1e6) | 0]);
        }
      }
      // 움직이는 차가 주차된 차를 피해 다니도록 (선 기준 옆 거리: [거꾸로 갈 때, 정방향일 때])
      if (L.flush && L.oneway) L.carOffs = [-RH * 0.75, -RH * 0.75];
      else if (L.flush) L.carOffs = [-RH * 2.0, RH * 0.55];
      else L.carOffs = [-RH * 0.7, RH * 0.7];
    }
  }
  /* ---- 8) 길가 소품: 모퉁이 소화전·쓰레기통, 블록 중간 주차 표지판(미국·유럽), 찻길 맨홀 ---- */
  const us = ctx.region === 'us', eu = ctx.region === 'eu', east = ctx.region === 'kr' || ctx.region === 'jp';
  for (const L of lines) {
    if (L.sw >= 1.8) {
      for (const C of L.clusters) for (const [s0, dir] of [[C.a - 5.5 - (C.sig ? C.cw : 0), -1], [C.b + 5.5 + (C.sig ? C.cw : 0), 1]]) {
        for (const sd of [1, -1]) {
          const s = s0 + dir * R() * 3;
          if (s < 3 || s > L.len - 3) continue;
          const q = at(L, s);
          if (sd > 0 ? q.mR : q.mL) continue;
          const r = R();
          let kind = null;
          if (r < (us ? 0.42 : east ? 0.28 : 0.1)) kind = us && R() < 0.3 ? 'hydY' : 'hyd';
          else if ((us || eu) && r < (us ? 0.72 : 0.4)) kind = us ? 'bin' : 'binG';
          if (!kind) continue;
          const e = sd > 0 ? q.eR : q.eL;
          const p = off(q, sd * (e + (kind[0] === 'b' ? 0.75 : 0.55)));
          if (onRoad(p[0], p[1], 0.3) || inBld(p[0], p[1])) continue;
          out.props.push([p[0], p[1], Math.atan2(-sd * q.n[0], -sd * q.n[1]), kind]);
        }
      }
      if (us || eu) for (const sd of [1, -1]) {
        for (let s = 10 + R() * 15; s < L.len - 8; s += 22 + R() * 18) {
          if (nearCluster(L, s, 6)) continue;
          const q = at(L, s);
          if (sd > 0 ? q.mR : q.mL) continue;
          const e = sd > 0 ? q.eR : q.eL;
          if (R() < 0.16 && L.sw >= 2.4) {
            // 자전거 거치대 2~4개 (ㄷ자를 뒤집은 쇠 파이프, 연석과 나란히 0.9m 간격)
            const n = 2 + ((R() * 3) | 0);
            for (let k = 0; k < n; k++) {
              const qq = at(L, Math.min(L.len - 1, s + k * 0.9));
              const ee = sd > 0 ? qq.eR : qq.eL;
              const p = off(qq, sd * (ee + 0.75));
              if (onRoad(p[0], p[1], 0.3) || inBld(p[0], p[1])) continue;
              out.props.push([p[0], p[1], Math.atan2(-sd * qq.n[0], -sd * qq.n[1]), 'rack']);
            }
            continue;
          }
          const hyd = us && R() < 0.18;
          const p = off(q, sd * (e + (hyd ? 0.55 : 0.4)));
          if (onRoad(p[0], p[1], 0.2) || inBld(p[0], p[1])) continue;
          out.props.push([p[0], p[1], hyd ? Math.atan2(-sd * q.n[0], -sd * q.n[1]) : Math.atan2(q.t[0], q.t[1]), hyd ? 'hyd' : 'sign']);
        }
      }
    }
    if (L.ramp || L.bridge || L.hw < 2) continue;
    for (let s = 8 + R() * 30; s < L.len - 4; s += 35 + R() * 45) {
      const q = at(L, s);
      const lo = -q.eL + 1.1, hi = q.eR - 1.1;
      if (hi <= lo) continue;
      const p = off(q, lo + R() * (hi - lo));
      if (inBld(p[0], p[1])) continue;
      out.props.push([p[0], p[1], R() * 6.28, 'man', L.flush ? 0.004 : Y_ROAD + 0.004]);
    }
  }
  // 너무 많으면 골고루 덜어내기 (화면이 느려지지 않게)
  // 예전에는 splice 를 수천 번(느림). 같은 난수로 같은 것을 빼되, 남은 것 중 k번째를 펜윅 트리로 바로 찾아요
  const thin = (list, max) => {
    const n = list.length;
    if (n <= max) return;
    const bit = new Int32Array(n + 1), alive = new Uint8Array(n).fill(1);
    for (let i = 1; i <= n; i++) { bit[i]++; const j = i + (i & -i); if (j <= n) bit[j] += bit[i]; }
    let top = 1; while (top * 2 <= n) top *= 2;
    for (let len = n; len > max; len--) {
      let pos = 0, rem = ((R() * len) | 0) + 1; // 남은 것 중 rem 번째
      for (let st = top; st; st >>= 1) { const nx = pos + st; if (nx <= n && bit[nx] < rem) { pos = nx; rem -= bit[nx]; } }
      alive[pos] = 0;
      for (let i = pos + 1; i <= n; i += i & -i) bit[i]--;
    }
    let w = 0;
    for (let i = 0; i < n; i++) if (alive[i]) list[w++] = list[i];
    list.length = w;
  };
  thin(out.parked, west ? 2000 : 280); thin(out.trees, west ? 1600 : 900); thin(out.props, 2500);
  for (const t of out.trees) {
    const q = t[3], c = t[4];
    rectUV(B.pit, q, c - 0.65, c + 0.65, -0.65, 0.65, 0); // 가로수 흙 자리 (덮개)
    if ((us && R() < 0.55) || (eu && R() < 0.2)) out.guards.push([t[0], t[1], Math.atan2(q.t[0], q.t[1])]); // 낮은 쇠 울타리
    t.length = 3;
  }
  out.onRoad = onRoad;
  /** 그 점에 있는 찻길 (없으면 null) */
  out.roadAt = (x, z, pad) => { let hit = null; visit(x, z, x, z, (e) => { if (inside(e, x, z, pad)) { hit = e.L; return true; } return false; }); return hit; };
  return out;
}
