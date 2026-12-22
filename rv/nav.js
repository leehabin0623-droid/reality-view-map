// 도로 그래프 위를 움직이는 이동 장치 (내 차, 보행자, 주변 차량)
const CELL = 4, BC = 25;
function inRing(x, z, r) {
  let ins = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i], b = r[j];
    if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) ins = !ins;
  }
  return ins;
}

export class Graph {
  constructor() { this.tiles = new Map(); }
  addTile(key, lines, names, blds = []) {
    const h = new Map(), nh = new Map(), bh = new Map();
    for (const b of blds) {
      let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
      for (const p of b.ring) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
      for (let x = Math.floor(x0 / BC); x <= Math.floor(x1 / BC); x++) for (let z = Math.floor(z0 / BC); z <= Math.floor(z1 / BC); z++) {
        const k = x + ',' + z; let l = bh.get(k); if (!l) bh.set(k, (l = [])); l.push(b);
      }
    }
    for (const L of lines) L.pts.forEach((p, i) => push(h, p, { L, i }));
    for (const N of names) N.pts.forEach((p, i) => { if (i + 1 < N.pts.length) push(nh, p, { N, i }); });
    this.tiles.set(key, { lines, names, h, nh, bh });
  }
  removeTile(key) { this.tiles.delete(key); }
  /** (x, y, z) 가 건물 안인지 */
  solidAt(x, y, z) {
    const k = Math.floor(x / BC) + ',' + Math.floor(z / BC);
    for (const t of this.tiles.values()) {
      const l = t.bh.get(k);
      if (!l) continue;
      for (const b of l) if (y < b.top + 1 && y > b.bottom - 1 && inRing(x, z, b.ring)) return true;
    }
    return false;
  }
  near(p, r) {
    const out = [];
    const cx = Math.floor(p[0] / CELL), cz = Math.floor(p[1] / CELL);
    const k = Math.ceil(r / CELL);
    for (const t of this.tiles.values()) {
      for (let x = cx - k; x <= cx + k; x++) for (let z = cz - k; z <= cz + k; z++) {
        const l = t.h.get(x + ',' + z);
        if (!l) continue;
        for (const e of l) { const q = e.L.pts[e.i]; if (Math.hypot(q[0] - p[0], q[1] - p[1]) <= r) out.push(e); }
      }
    }
    return out;
  }
  /** 점에서 가장 가까운 선분 찾기 */
  nearestSegment(p, maxD, accept) {
    let best = null;
    for (const t of this.tiles.values()) for (const L of t.lines) {
      if (accept && !accept(L)) continue;
      const pts = L.pts;
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], b = pts[i + 1];
        const dx = b[0] - a[0], dz = b[1] - a[1];
        const l2 = dx * dx + dz * dz || 1;
        let t2 = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2;
        t2 = Math.max(0, Math.min(1, t2));
        const d = Math.hypot(a[0] + dx * t2 - p[0], a[1] + dz * t2 - p[1]);
        if (d < maxD && (!best || d < best.d)) best = { L, i, t: t2, d };
      }
    }
    return best;
  }
  nameAt(p, r = 25) {
    let best = null;
    const cx = Math.floor(p[0] / CELL), cz = Math.floor(p[1] / CELL), k = Math.ceil(r / CELL);
    for (const t of this.tiles.values()) for (let x = cx - k; x <= cx + k; x++) for (let z = cz - k; z <= cz + k; z++) {
      const l = t.nh.get(x + ',' + z);
      if (!l) continue;
      for (const e of l) {
        const a = e.N.pts[e.i], b = e.N.pts[e.i + 1];
        const d = segDist(p, a, b);
        if (d < r && (!best || d < best.d)) best = { d, name: e.N.name };
      }
    }
    return best ? best.name : '';
  }
  randomLine(accept, R = Math.random) {
    const all = [];
    for (const t of this.tiles.values()) for (const L of t.lines) if (!accept || accept(L)) all.push(L);
    return all.length ? all[(R() * all.length) | 0] : null;
  }
}

function push(h, p, e) {
  const k = Math.floor(p[0] / CELL) + ',' + Math.floor(p[1] / CELL);
  let l = h.get(k); if (!l) h.set(k, (l = [])); l.push(e);
}
function segDist(p, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2));
  return Math.hypot(a[0] + dx * t - p[0], a[1] + dz * t - p[1]);
}

export const bearingOf = (dx, dz) => Math.atan2(dx, -dz); // 0 = 북쪽, 시계 방향 +
export const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };

/**
 * mode: 'car' | 'walk'
 * leftHand: 좌측 통행 국가 여부
 */
export class Mover {
  constructor(graph, mode, opts = {}) {
    this.g = graph; this.mode = mode; this.leftHand = !!opts.leftHand;
    this.random = opts.random || Math.random;
    this.wander = opts.wander ?? 0; // 교차로에서 아무 길이나 꺾을 확률
    this.turn = null; // 'left' | 'right' : 다음 교차로에서 꺾기 예약
    this.onJunction = opts.onJunction || null;
    this.L = null; this.i = 0; this.dir = 1; this.s = 0;
  }
  accept(L) {
    if (L.tunnel) return false;
    if (this.mode === 'car') return L.car;
    return L.walk || (L.car && !['motorway', 'trunk'].includes(L.cls));
  }
  place(L, i, t, dir) {
    this.L = L; this.dir = dir;
    if (dir > 0) { this.i = i; this.s = t * this.segLen(); }
    else { this.i = i + 1; this.s = (1 - t) * this.segLen(); }
  }
  segLen() { const a = this.L.pts[this.i], b = this.L.pts[this.i + this.dir]; return b ? Math.hypot(b[0] - a[0], b[1] - a[1]) : 0; }
  heading() {
    const a = this.L.pts[this.i], b = this.L.pts[this.i + this.dir];
    return bearingOf(b[0] - a[0], b[1] - a[1]);
  }
  laneOffset() {
    const L = this.L;
    if (this.mode === 'walk') {
      if (L.walk) return 0;
      const o = L.hw + (L.sw ? Math.min(2.2, L.sw * 0.5) : 1.1);
      return L.outer ? o * L.outer * this.dir : o; // 중앙분리 도로는 바깥 인도로만
    }
    if (L.oneway) return 0.2 * (L.hw - 1.8);
    return Math.min(L.hw * 0.5, Math.max(1.7, L.hw - 1.8 - (this.lane || 0) * 3.3)) * 0.98;
  }
  position() {
    const a = this.L.pts[this.i], b = this.L.pts[this.i + this.dir];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const t = this.s / len;
    const dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len;
    let off;
    if (this.mode === 'car' && this.L.carOffs) off = this.L.carOffs[this.dir > 0 ? 1 : 0] * this.dir; // 주차 차량을 피한 자리
    else { off = this.laneOffset(); if (this.leftHand && this.mode === 'car') off = -off; }
    // 오른쪽 = (-dz, dx)
    return [a[0] + (b[0] - a[0]) * t - dz * off, a[1] + (b[1] - a[1]) * t + dx * off];
  }
  allowed(L, dir) {
    if (!this.accept(L)) return false;
    if (this.mode === 'car' && L.oneway && L.oneway !== dir) return false;
    return true;
  }
  options(p, cur) {
    const out = [];
    for (const e of this.g.near(p, 0.6)) {
      const { L, i } = e, n = L.pts.length;
      for (const dir of [1, -1]) {
        const j = i + dir;
        if (j < 0 || j >= n) continue;
        if (!this.allowed(L, dir)) continue;
        const a = L.pts[i], b = L.pts[j];
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.05) continue;
        const h = bearingOf(b[0] - a[0], b[1] - a[1]);
        out.push({ L, i, dir, h, a: angDiff(cur, h) });
      }
    }
    return out;
  }
  choose(opts, cur) {
    const fwd = opts.filter((o) => Math.abs(o.a) < 2.6); // 유턴 제외
    if (!fwd.length) return opts.find((o) => o.L === this.L) || opts[0] || null;
    const straight = fwd.reduce((m, o) => (Math.abs(o.a) < Math.abs(m.a) ? o : m));
    const branching = fwd.some((o) => Math.abs(o.a) > 0.5) && fwd.length > 1;
    if (this.turn && branching) {
      const want = this.turn === 'left' ? -Math.PI / 2 : Math.PI / 2;
      const cands = fwd.filter((o) => (this.turn === 'left' ? o.a < -0.45 : o.a > 0.45));
      if (cands.length) {
        this.turn = null;
        const pick = cands.reduce((m, o) => (Math.abs(o.a - want) < Math.abs(m.a - want) ? o : m));
        if (this.onJunction) this.onJunction('turned');
        return pick;
      }
    }
    if (branching && this.wander && this.random() < this.wander) return fwd[(this.random() * fwd.length) | 0];
    if (Math.abs(straight.a) > 0.9 && fwd.length > 1 && !this.turn) {
      // 직진이 없는 T자 길: 무작위
      return fwd[(this.random() * fwd.length) | 0];
    }
    return straight;
  }
  advance(d) {
    let guard = 0;
    while (d > 0 && guard++ < 50) {
      const len = this.segLen();
      const remain = len - this.s;
      if (d < remain) { this.s += d; return; }
      d -= remain;
      const j = this.i + this.dir;
      const p = this.L.pts[j];
      const cur = this.heading();
      const opts = this.options(p, cur);
      const next = this.choose(opts, cur);
      if (!next) { // 막다른 길 → 되돌아가기
        this.i = j; this.dir = -this.dir; this.s = 0;
        if (!this.L.pts[this.i + this.dir] || (this.mode === 'car' && this.L.oneway)) return;
        continue;
      }
      this.L = next.L; this.i = next.i; this.dir = next.dir; this.s = 0;
    }
  }
  /** 앞으로 dist m 안의 갈림길 개수 미리 보기(안내용) */
  upcoming(dist) {
    let i = this.i, L = this.L, dir = this.dir, rem = this.segLen() - this.s;
    if (rem > dist) return null;
    const p = L.pts[i + dir];
    const opts = this.options(p, bearingOf(p[0] - L.pts[i][0], p[1] - L.pts[i][1])).filter((o) => Math.abs(o.a) < 2.6);
    return { dist: rem, branching: opts.length > 1 };
  }
}
