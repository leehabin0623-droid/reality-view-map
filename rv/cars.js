// 차 모양: 길이 방향으로 단면을 이어 붙여 만든 일반 세단·해치백·SUV (특정 차종을 따라 하지 않아요)
// 좌표: x = 앞(+), y = 위, z = 옆. 바퀴는 땅에 닿아요(y = 0).
// near: 가까이에서 볼 모델 (바퀴 휠하우스, 휠, 라이트, 번호판, 사이드미러)
// far: 멀리서 볼 가벼운 모델 (같은 실루엣, 면 수는 약 1/5)
import * as THREE from '../vendor/three/three.module.js'; // 워커에서도 읽히게 (워커는 importmap 을 못 써요)
import { mergeGeometries } from '../vendor/three/addons/utils/BufferGeometryUtils.js';

/* 차종별 치수 (m). 표는 [x, 값] 쌍이고 사이 값은 직선으로 이어요.
   cowl: 앞유리 아래, roofF/roofR: 지붕 앞/뒤, deck: 뒷유리 아래, side: 옆유리 범위, bp: B필러 */
export const CAR_TYPES = [
  { // 세단
    L: 4.7, rw: 0.33, tw: 0.22, track: 0.78, Ra: 0.42, axles: [1.38, -1.42], roofW: 0.66,
    cowl: 1.05, roofF: 0.25, roofR: -0.75, deck: -1.75, side: [-1.3, 0.98], bp: -0.3,
    yb: [[-2.35, 0.4], [-2.15, 0.27], [2.1, 0.27], [2.35, 0.36]],
    belt: [[-2.35, 0.86], [-2.15, 0.94], [-1.75, 0.97], [1.05, 0.96], [2.05, 0.84], [2.35, 0.74]],
    top: [[-2.35, 0.88], [-2.15, 0.98], [-1.75, 1.0], [-0.75, 1.43], [0.25, 1.45], [1.05, 0.98], [2.05, 0.86], [2.35, 0.76]],
    hw: [[-2.35, 0.64], [-2.3, 0.75], [-2.2, 0.835], [-2.0, 0.885], [-1.6, 0.9], [1.7, 0.9], [2.05, 0.882], [2.22, 0.825], [2.31, 0.74], [2.35, 0.62]]
  },
  { // 해치백 (작은 차)
    L: 4.1, rw: 0.31, tw: 0.2, track: 0.75, Ra: 0.4, axles: [1.25, -1.3], roofW: 0.64,
    cowl: 0.95, roofF: 0.15, roofR: -1.7, deck: -1.97, side: [-1.62, 0.88], bp: -0.35,
    yb: [[-2.05, 0.36], [-1.9, 0.26], [1.85, 0.26], [2.05, 0.36]],
    belt: [[-2.05, 0.95], [-1.95, 0.99], [0.95, 0.97], [1.85, 0.86], [2.05, 0.76]],
    top: [[-2.05, 1.0], [-1.97, 1.32], [-1.7, 1.5], [0.15, 1.5], [0.95, 0.99], [1.85, 0.88], [2.05, 0.78]],
    hw: [[-2.05, 0.64], [-2.0, 0.74], [-1.9, 0.815], [-1.7, 0.86], [-1.4, 0.87], [1.5, 0.87], [1.8, 0.852], [1.95, 0.795], [2.02, 0.71], [2.05, 0.6]]
  },
  { // SUV
    L: 4.75, rw: 0.37, tw: 0.24, track: 0.8, Ra: 0.46, axles: [1.42, -1.42], roofW: 0.7,
    cowl: 1.25, roofF: 0.4, roofR: -2.1, deck: -2.3, side: [-1.95, 1.18], bp: -0.4,
    yb: [[-2.375, 0.48], [-2.2, 0.36], [2.15, 0.36], [2.375, 0.48]],
    belt: [[-2.375, 1.06], [-2.25, 1.1], [1.25, 1.1], [2.1, 1.02], [2.375, 0.94]],
    top: [[-2.375, 1.12], [-2.3, 1.45], [-2.1, 1.7], [0.4, 1.72], [1.25, 1.13], [2.1, 1.04], [2.375, 0.96]],
    hw: [[-2.375, 0.72], [-2.32, 0.83], [-2.2, 0.9], [-1.95, 0.935], [-1.6, 0.94], [1.7, 0.94], [2.05, 0.925], [2.25, 0.865], [2.34, 0.78], [2.375, 0.68]]
  }
];

/** 주차 차 번호(해시)로 차종 고르기: 세단 45%, 해치백 25%, SUV 30% */
export function carTypeOf(h) { const r = (h >>> 5) % 20; return r < 9 ? 0 : r < 14 ? 1 : 2; }

const tab = (t, x) => {
  if (x <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) if (x <= t[i][0]) { const [x0, y0] = t[i - 1], [x1, y1] = t[i]; return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0); }
  return t[t.length - 1][1];
};
const mix = (a, b, k) => a + (b - a) * k;
const lin = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; }; // 정점 색은 선형 값
const COL = {
  window: lin('#0b0f14'), head: lin('#c9d1d8'), tail: lin('#7a1014'), plate: lin('#e6e6e0'), grille: lin('#111214'),
  tire: lin('#17181a'), rim: lin('#9ba1a7'), hub: lin('#4a4e53'), liner: lin('#0d0d0e'), mirror: lin('#151618')
};

// 삼각형 모으기 (같은 키의 꼭짓점은 함께 써서 법선이 부드럽게 이어져요)
class Build {
  constructor(color) { this.p = []; this.c = []; this.i = []; this.keys = new Map(); this.color = color; }
  v(x, y, z, col, key) {
    if (key !== undefined && this.keys.has(key)) return this.keys.get(key);
    this.p.push(x, y, z);
    if (this.color) { const c = col || [1, 1, 1]; this.c.push(c[0], c[1], c[2]); }
    const n = this.p.length / 3 - 1;
    if (key !== undefined) this.keys.set(key, n);
    return n;
  }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    if (this.color) g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    g.computeVertexNormals();
    return g;
  }
}

// 기본 도형에 정점 색을 칠하고 uv는 빼서 합칠 수 있게
function paint(g, col) {
  g.deleteAttribute('uv');
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set(col, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

/** 차체 하나 만들기. near=true면 자세한 모델 */
function hull(T, near) {
  const L2 = T.L / 2;
  // 단면 위치: 앞뒤 끝은 둥글게, 유리 경계마다, 바퀴 휠하우스 둘레는 촘촘히
  let xs = near
    ? [-L2, -L2 + 0.04, -L2 + 0.1, -L2 + 0.2, -L2 + 0.38, L2 - 0.38, L2 - 0.2, L2 - 0.1, L2 - 0.04, L2, T.cowl, (T.cowl + T.roofF) / 2, T.roofF, T.roofR, (T.roofR + T.deck) / 2, T.deck, T.bp - 0.05, T.bp + 0.05, T.side[0], T.side[1]]
    : [-L2, -L2 + 0.12, -L2 + 0.35, T.deck, T.roofR, T.roofF, T.cowl, L2 - 0.35, L2 - 0.12, L2];
  if (near) for (const ax of T.axles) for (let i = -3; i <= 3; i++) xs.push(ax + (T.Ra * i) / 3);
  xs.sort((a, b) => a - b);
  const st = [];
  for (const x of xs) if (!st.length || x - st[st.length - 1] > 0.03) st.push(x);
  st[st.length - 1] = L2;

  const archAt = (x) => {
    let y = -1;
    for (const ax of T.axles) { const d = Math.abs(x - ax); if (d <= T.Ra + 1e-6) y = Math.max(y, T.rw + Math.sqrt(Math.max(0, T.Ra * T.Ra - d * d))); }
    return y;
  };
  // 반쪽 단면 (아래 가운데 → 옆 → 지붕 가운데)
  const half = (x) => {
    const hw = tab(T.hw, x), yb = tab(T.yb, x), belt = tab(T.belt, x);
    const top = Math.max(tab(T.top, x), belt + 0.02), gh = top - belt, k = Math.min(1, gh / 0.3);
    const ay = near ? archAt(x) : -1, arch = ay > 0;
    const y4 = belt - 0.09;
    // 옆면은 가운데가 가장 볼록하고 아래(문턱)와 위(어깨)로 갈수록 안쪽으로 둥글게 말려요
    const p2 = arch ? [hw - 0.03, ay] : [hw - 0.07, yb + 0.06];
    const P = [[0, yb]];
    if (near) P.push(arch ? [hw - 0.28, ay] : [hw - 0.16, yb]);
    P.push(p2);
    if (near) P.push([hw, Math.min(Math.max(p2[1] + 0.05, yb + 0.26), y4 - 0.03)]);
    P.push([hw - 0.012, y4], [hw - 0.07, belt]);
    if (near) P.push([mix(hw - 0.06, T.roofW + 0.04, k), belt + 0.86 * gh]);
    P.push([mix(hw - 0.1, T.roofW - 0.05, k), belt + 0.97 * gh], [0, top + 0.025]);
    return { P, arch };
  };
  const roles = near ? ['under', 'sill', 'side', 'side', 'side', 'glass', 'rail', 'top'] : ['under', 'side', 'side', 'glass', 'top'];
  const rings = st.map((x) => {
    const { P, arch } = half(x);
    const pts = P.map(([z, y]) => [x, y, z]);
    for (let j = P.length - 2; j >= 1; j--) pts.push([x, P[j][1], -P[j][0]]);
    return { x, pts, arch };
  });
  const n = rings[0].pts.length, h = n / 2 + 1;
  const body = new Build(false), glass = new Build(true), trim = new Build(true);
  const winSide = (xm) => xm > T.side[0] && xm < T.side[1] && (!near || Math.abs(xm - T.bp) > 0.055);
  const winTop = (xm) => (xm > T.roofF + 0.01 && xm < T.cowl - 0.01) || (xm > T.deck + 0.01 && xm < T.roofR - 0.01);
  for (let s = 0; s < rings.length - 1; s++) {
    const A = rings[s], B = rings[s + 1], xm = (A.x + B.x) / 2, arch = A.arch && B.arch;
    for (let j = 0; j < n; j++) {
      const band = j < h - 1 ? j : n - 1 - j, role = roles[band], j2 = (j + 1) % n;
      let into = body, col;
      if (role === 'under' || role === 'sill') { if (arch) { into = trim; col = COL.liner; } else if (role === 'under') continue; }
      else if (role === 'glass' && winSide(xm)) { into = glass; col = COL.window; }
      else if (role === 'top' && winTop(xm)) { into = glass; col = COL.window; }
      const key = (ss, jj) => ss * n + jj;
      const v = (r, ss, jj) => into.v(r.pts[jj][0], r.pts[jj][1], r.pts[jj][2], col, key(ss, jj));
      into.quad(v(A, s, j), v(B, s + 1, j), v(B, s + 1, j2), v(A, s, j2));
    }
  }
  // 앞뒤 끝 막기 (평평한 면)
  for (const [r, dir] of [[rings[0], -1], [rings[rings.length - 1], 1]]) {
    let cy = 0; for (const p of r.pts) cy += p[1]; cy /= n;
    const c = body.v(r.x, cy, 0);
    const ids = r.pts.map((p) => body.v(p[0], p[1], p[2]));
    for (let j = 0; j < n; j++) { const a = ids[j], b = ids[(j + 1) % n]; if (dir < 0) body.i.push(c, a, b); else body.i.push(c, b, a); }
  }
  // 앞뒤 얼굴: 전조등·후미등·그릴·번호판 (차 끝면 바로 앞에 붙인 얇은 판)
  const face = (into, x, dir, z0, z1, y0, y1, col) => {
    const a = into.v(x, y0, z0, col), b = into.v(x, y0, z1, col), c = into.v(x, y1, z1, col), d = into.v(x, y1, z0, col);
    // dir: +1이면 +x를 보는 면
    if ((dir > 0) !== (z1 > z0)) into.quad(a, b, c, d); else into.quad(a, d, c, b);
  };
  const lights = new Build(true), head = new Build(true), tail = new Build(true);
  const fx = L2 + 0.006, rx = -L2 - 0.006;
  const fb = tab(T.belt, L2), rb = tab(T.belt, -L2), fy = tab(T.yb, L2), ry = tab(T.yb, -L2);
  const fw = tab(T.hw, L2), rwd = tab(T.hw, -L2);
  for (const sgn of [1, -1]) {
    face(head, fx, 1, sgn * 0.4, sgn * (fw - 0.05), fb - 0.13, fb - 0.03, COL.head);
    face(tail, rx, -1, sgn * 0.44, sgn * (rwd - 0.04), rb - 0.15, rb - 0.04, COL.tail);
  }
  if (near) {
    face(trim, fx, 1, -0.4, 0.4, fy + 0.13, Math.max(fy + 0.2, fb - 0.15), COL.grille);
    face(trim, fx, 1, -0.26, 0.26, fy + 0.02, fy + 0.12, COL.plate);
    face(trim, rx, -1, -0.26, 0.26, ry + 0.1, ry + 0.21, COL.plate);
  }
  const headG = head.geo(), tailG = tail.geo();
  // 바퀴
  const wheelParts = [];
  for (const ax of T.axles) for (const sgn of [1, -1]) {
    const parts = [];
    if (near) {
      const seg = 14;
      const tire = paint(new THREE.CylinderGeometry(T.rw, T.rw, T.tw, seg, 1, true), COL.tire); tire.rotateX(Math.PI / 2); parts.push(tire);
      const wall = paint(new THREE.RingGeometry(T.rw * 0.66, T.rw, seg), COL.tire); wall.translate(0, 0, T.tw / 2); parts.push(wall);
      const rim = paint(new THREE.CircleGeometry(T.rw * 0.66, seg), COL.rim); rim.translate(0, 0, T.tw / 2 - 0.01); parts.push(rim);
      const hub = paint(new THREE.CircleGeometry(T.rw * 0.2, 8), COL.hub); hub.translate(0, 0, T.tw / 2 - 0.006); parts.push(hub);
    } else {
      const tire = paint(new THREE.CylinderGeometry(T.rw, T.rw, T.tw, 6, 1, true), COL.tire); tire.rotateX(Math.PI / 2); parts.push(tire);
      const cap = paint(new THREE.CircleGeometry(T.rw * 0.97, 6), COL.tire); cap.translate(0, 0, T.tw / 2); parts.push(cap);
    }
    const w = mergeGeometries(parts);
    if (sgn < 0) w.rotateY(Math.PI);
    w.translate(ax, T.rw, sgn * T.track);
    wheelParts.push(w);
  }
  // 사이드미러
  if (near) for (const sgn of [1, -1]) {
    const mz = tab(T.hw, T.cowl - 0.15) + 0.06;
    const mb = paint(new THREE.BoxGeometry(0.15, 0.11, 0.16), COL.mirror);
    mb.translate(T.cowl - 0.15, tab(T.belt, T.cowl) + 0.11, sgn * mz);
    wheelParts.push(mb);
  }
  const trimG = trim.i.length ? mergeGeometries([trim.geo(), ...wheelParts]) : mergeGeometries(wheelParts);
  const glassG = glass.geo();
  // 차 밑 그림자 (바닥에 붙은 부드러운 어두운 판)
  const blob = new THREE.PlaneGeometry(T.L + 0.7, tab(T.hw, 0) * 2 + 0.7);
  blob.rotateX(-Math.PI / 2); blob.translate(0, 0.02, 0);
  return { body: body.geo(), glass: glassG, glassLit: mergeGeometries([glassG, headG, tailG]), trim: trimG, head: headG, tail: tailG, blob };
}

let cache = null;
/** 차종별 { near: {body, glass, glassLit, trim, head, tail}, far: {...} } */
export function carGeoms() {
  if (cache) return cache;
  cache = { near: CAR_TYPES.map((T) => hull(T, true)), far: CAR_TYPES.map((T) => hull(T, false)) };
  return cache;
}
