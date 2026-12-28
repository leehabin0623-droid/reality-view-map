// 타일 만들기에 함께 쓰는 도형 도구 (점: [x, z])
import * as THREE from '../vendor/three/three.module.js'; // 워커에서도 읽히게 (워커는 importmap 을 못 써요)

/* 같이 쓰는 모양(나무·가로등·소품 등)의 이름표.
   타일은 워커에서 만들고 화면 쪽에서 다시 잇는데, 같이 쓰는 모양은 데이터 대신 이 이름만 보내요 (rv/tilecodec.js) */
export const GEO = new Map();
export function tagGeoms(obj, path) {
  if (!obj || typeof obj !== 'object') return obj;
  if (obj.isBufferGeometry) { obj.userData.gk = path; GEO.set(path, obj); return obj; }
  if (Array.isArray(obj)) obj.forEach((v, i) => tagGeoms(v, path + '.' + i));
  else if (Object.getPrototypeOf(obj) === Object.prototype) for (const [k, v] of Object.entries(obj)) tagGeoms(v, path + '.' + k);
  return obj;
}

/** 정점 버퍼. JS 배열에 push 한 뒤 Float32Array 로 바꾸던 것을, 처음부터 늘어나는 Float32Array 에 바로 써요
 *  (값은 똑같이 float32 로 반올림돼서 결과는 같고, 복사·쓰레기가 줄어 거리 만들기가 빨라요) */
export class Buf {
  constructor(color = false) {
    this.k = 0; this.cap = 256;
    this.p = new Float32Array(768); this.n = new Float32Array(768); this.u = new Float32Array(512); this.c = color ? new Float32Array(768) : null;
  }
  grow() {
    const cap = this.cap * 2, g = (a, s) => { const b = new Float32Array(cap * s); b.set(a); return b; };
    this.p = g(this.p, 3); this.n = g(this.n, 3); this.u = g(this.u, 2); if (this.c) this.c = g(this.c, 3);
    this.cap = cap;
  }
  v(x, y, z, nx, ny, nz, u, w, col) {
    if (this.k === this.cap) this.grow();
    const i = this.k * 3, j = this.k * 2, p = this.p, n = this.n;
    p[i] = x; p[i + 1] = y; p[i + 2] = z; n[i] = nx; n[i + 1] = ny; n[i + 2] = nz;
    this.u[j] = u; this.u[j + 1] = w;
    if (this.c) { const c = this.c; c[i] = col.r; c[i + 1] = col.g; c[i + 2] = col.b; }
    this.k++;
  }
  // 위를 향하는 바닥 삼각형 (평면 UV)
  triUp(a, b, c, y, s, col) {
    const cr = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
    if (cr < 0) { const t = b; b = c; c = t; }
    this.v(a[0], y, a[1], 0, 1, 0, a[0] / s, a[1] / s, col);
    this.v(b[0], y, b[1], 0, 1, 0, b[0] / s, b[1] / s, col);
    this.v(c[0], y, c[1], 0, 1, 0, c[0] / s, c[1] / s, col);
  }
  // 위를 향하는 사각형 (네 점, UV 0..1 을 직접 줌)
  quadUp(P, y, uvs, col) {
    const tri = (i, j, k) => {
      let a = i, b = j, c = k;
      const cr = (P[b][1] - P[a][1]) * (P[c][0] - P[a][0]) - (P[b][0] - P[a][0]) * (P[c][1] - P[a][1]);
      if (cr < 0) { const t = b; b = c; c = t; }
      for (const q of [a, b, c]) this.v(P[q][0], y, P[q][1], 0, 1, 0, uvs[q][0], uvs[q][1], col);
    };
    tri(0, 1, 2); tri(0, 2, 3);
  }
  // 세로 벽 사각형 (a→b, 아래 y0 위 y1), 바깥 방향 (nx, nz)
  wall(a, b, y0, y1, nx, nz, u0, u1, col) {
    // 바깥쪽에서 볼 때 반시계가 되도록: A0 B0 B1 A0 B1 A1, 반대면 A0 B1 B0 A0 A1 B1 (임시 배열 없이)
    const cr = (b[0] - a[0]) * nz - (b[1] - a[1]) * nx;
    const ax = a[0], az = a[1], bx = b[0], bz = b[1];
    this.v(ax, y0, az, nx, 0, nz, u0, 0, col);
    if (cr > 0) { this.v(bx, y0, bz, nx, 0, nz, u1, 0, col); this.v(bx, y1, bz, nx, 0, nz, u1, 1, col); }
    else { this.v(bx, y1, bz, nx, 0, nz, u1, 1, col); this.v(bx, y0, bz, nx, 0, nz, u1, 0, col); }
    this.v(ax, y0, az, nx, 0, nz, u0, 0, col);
    if (cr > 0) { this.v(bx, y1, bz, nx, 0, nz, u1, 1, col); this.v(ax, y1, az, nx, 0, nz, u0, 1, col); }
    else { this.v(ax, y1, az, nx, 0, nz, u0, 1, col); this.v(bx, y1, bz, nx, 0, nz, u1, 1, col); }
  }
  get empty() { return !this.k; }
  geometry() {
    const g = new THREE.BufferGeometry(), k = this.k;
    g.setAttribute('position', new THREE.BufferAttribute(this.p.slice(0, k * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.n.slice(0, k * 3), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(this.u.slice(0, k * 2), 2));
    if (this.c) g.setAttribute('color', new THREE.BufferAttribute(this.c.slice(0, k * 3), 3));
    g.computeBoundingSphere();
    return g;
  }
}

/** 꺾이는 곳에서 폭이 유지되도록 늘린 오른쪽 법선 */
export function normals(pts) {
  const n = pts.length, out = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[i], c = pts[Math.min(n - 1, i + 1)];
    let d1x = b[0] - a[0], d1z = b[1] - a[1], d2x = c[0] - b[0], d2z = c[1] - b[1];
    const l1 = Math.hypot(d1x, d1z) || 1, l2 = Math.hypot(d2x, d2z) || 1;
    d1x /= l1; d1z /= l1; d2x /= l2; d2z /= l2;
    if (i === 0) { d1x = d2x; d1z = d2z; }
    if (i === n - 1) { d2x = d1x; d2z = d1z; }
    // 진행 방향의 오른쪽 = (-dz, dx)
    const r1x = -d1z, r1z = d1x, r2x = -d2z, r2z = d2x;
    let mx = r1x + r2x, mz = r1z + r2z;
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-6) { out.push([r2x, r2z]); continue; }
    mx /= ml; mz /= ml;
    const k = Math.min(3, 1 / Math.max(0.2, mx * r2x + mz * r2z));
    out.push([mx * k, mz * k]);
  }
  return out;
}

export function offsetLine(pts, d) {
  const ns = normals(pts);
  return pts.map((p, i) => [p[0] + ns[i][0] * d, p[1] + ns[i][1] * d]);
}

export function ribbon(buf, pts, hw, y, s, col) {
  if (pts.length < 2) return;
  const ns = normals(pts);
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], na = ns[i], nb = ns[i + 1];
    const al = [a[0] - na[0] * hw, a[1] - na[1] * hw], ar = [a[0] + na[0] * hw, a[1] + na[1] * hw];
    const bl = [b[0] - nb[0] * hw, b[1] - nb[1] * hw], br = [b[0] + nb[0] * hw, b[1] + nb[1] * hw];
    buf.triUp(al, ar, br, y, s, col); buf.triUp(al, br, bl, y, s, col);
  }
}

export function disc(buf, c, r, y, s, col, seg = 12) {
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    buf.triUp(c, [c[0] + Math.cos(a0) * r, c[1] + Math.sin(a0) * r], [c[0] + Math.cos(a1) * r, c[1] + Math.sin(a1) * r], y, s, col);
  }
}

export function dashes(pts, on, off) {
  const out = [];
  let state = true, left = on, cur = [pts[0]];
  for (let i = 0; i + 1 < pts.length; i++) {
    let a = pts[i]; const b = pts[i + 1];
    let segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
    while (segLen > 1e-6) {
      const step = Math.min(left, segLen);
      const t = step / segLen;
      const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      if (state) cur.push(p);
      segLen -= step; left -= step; a = p;
      if (left <= 1e-6) {
        if (state) { if (cur.length > 1) out.push(cur); }
        state = !state; left = state ? on : off; cur = [p];
      }
    }
  }
  if (state && cur.length > 1) out.push(cur);
  return out;
}

export function lineLength(pts) { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return L; }

export function along(pts, step, fn, start = step / 2) {
  let need = start;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let s = need;
    while (s <= L) {
      const t = s / L;
      fn([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], [(b[0] - a[0]) / L, (b[1] - a[1]) / L]);
      s += step;
    }
    need = s - L;
  }
}

/** 긴 선분을 잘게 나누기 (원래 꼭짓점은 그대로) */
export function densify(pts, maxLen) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.ceil(L / maxLen);
    for (let k = 1; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    out.push(b);
  }
  return out;
}

export function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619); return h >>> 0; }
export function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

export function pointInRing(x, z, r) {
  let ins = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i], b = r[j];
    if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) ins = !ins;
  }
  return ins;
}

export function areaOf(r) { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1]; return a / 2; }
