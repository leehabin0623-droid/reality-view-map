// 지도 타일 하나를 3D 장면 조각으로 바꾸기
import * as THREE from 'three';
import { polygons, clipLine, clipRing } from './mvt.js';
import { FACADE_W, FACADE_H, FACADE_N } from './textures.js';
import { treeGeoms, lampGeoms } from './models.js';

const E = 4096;
// 도로 폭(전체 m): [양방향, 일방]
const WIDTH = {
  motorway: [22, 11], trunk: [20, 10.5], primary: [17, 9], secondary: [13, 7], tertiary: [10, 6.5],
  minor: [7, 4.2], service: [4.5, 3.6], track: [3.2, 3], raceway: [8, 8], busway: [7, 3.6], bus_guideway: [7, 3.6]
};
const CAR = new Set(Object.keys(WIDTH));
const SIDEWALK = new Set(['trunk', 'primary', 'secondary', 'tertiary', 'minor']);
const TREES = new Set(['primary', 'secondary']);
export const isWalkLine = (p) => p.class === 'path' || p.class === 'pedestrian' ||
  ['footway', 'sidewalk', 'steps', 'pedestrian', 'path', 'crossing', 'bridleway', 'cycleway'].includes(p.subclass);

export function roadWidth(cls, oneway) {
  const w = WIDTH[cls];
  if (!w) return 2.6;
  return oneway ? w[1] : w[0];
}

class Buf {
  constructor(color = false) { this.p = []; this.n = []; this.u = []; this.c = color ? [] : null; }
  v(x, y, z, nx, ny, nz, u, w, col) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.u.push(u, w); if (this.c) this.c.push(col.r, col.g, col.b); }
  // 위를 향하는 바닥 삼각형 (평면 UV)
  triUp(a, b, c, y, s, col) {
    const cr = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
    if (cr < 0) { const t = b; b = c; c = t; }
    for (const q of [a, b, c]) this.v(q[0], y, q[1], 0, 1, 0, q[0] / s, q[1] / s, col);
  }
  get empty() { return !this.p.length; }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    if (this.c) g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere();
    return g;
  }
}

/* ---------- 선 도형 도구 (점: [x,z]) ---------- */
function normals(pts) {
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

function ribbon(buf, pts, hw, y, s, col) {
  if (pts.length < 2) return;
  const ns = normals(pts);
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], na = ns[i], nb = ns[i + 1];
    const al = [a[0] - na[0] * hw, a[1] - na[1] * hw], ar = [a[0] + na[0] * hw, a[1] + na[1] * hw];
    const bl = [b[0] - nb[0] * hw, b[1] - nb[1] * hw], br = [b[0] + nb[0] * hw, b[1] + nb[1] * hw];
    buf.triUp(al, ar, br, y, s, col); buf.triUp(al, br, bl, y, s, col);
  }
}

function disc(buf, c, r, y, s, col, seg = 12) {
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    buf.triUp(c, [c[0] + Math.cos(a0) * r, c[1] + Math.sin(a0) * r], [c[0] + Math.cos(a1) * r, c[1] + Math.sin(a1) * r], y, s, col);
  }
}

function dashes(pts, on, off) {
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

function lineLength(pts) { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return L; }

function along(pts, step, fn, start = step / 2) {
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

function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619); return h >>> 0; }
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function pointInRing(x, z, r) {
  let ins = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i], b = r[j];
    if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) ins = !ins;
  }
  return ins;
}

function ringPts(flat, tf) { const o = []; for (let i = 0; i < flat.length; i += 2) o.push(tf(flat[i], flat[i + 1])); return o; }
function areaOf(r) { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1]; return a / 2; }

function triangulate(buf, rings, y, s, col) {
  const contour = rings[0].map((p) => new THREE.Vector2(p[0], p[1]));
  const holes = rings.slice(1).map((r) => r.map((p) => new THREE.Vector2(p[0], p[1])));
  let faces;
  try { faces = THREE.ShapeUtils.triangulateShape(contour, holes); } catch (e) { return; }
  const all = contour.concat(...holes);
  for (const f of faces) {
    const a = all[f[0]], b = all[f[1]], c = all[f[2]];
    if (!a || !b || !c) continue;
    buf.triUp([a.x, a.y], [b.x, b.y], [c.x, c.y], y, s, col);
  }
}

const FACADE_PAL = [
  ['#ffffff', '#e6edf3', '#d5dee6', '#f0f2f4'],
  ['#ffffff', '#f6f1e7', '#eef2f5', '#f4ece2'],
  ['#ffffff', '#efe3d2', '#d8d3cb', '#c9a48c', '#b98b76', '#e3dfd7']
].map((l) => l.map((c) => new THREE.Color(c)));
const ROOF_PAL = ['#9d9e9c', '#8a8c8e', '#a9a49a', '#7f8a86', '#b0aeaa'].map((c) => new THREE.Color(c));
const WHITE = new THREE.Color('#ffffff');
let _bg = null;
const beaconGeo = () => _bg || (_bg = new THREE.SphereGeometry(0.45, 8, 6));

/**
 * @returns {{group:THREE.Group, lines:Array, names:Array, lamps:Array}}
 */
export function buildTile(data, tz, tx, ty, O, M) {
  const n = 2 ** tz;
  const sc = O.Ck / (n * E);
  const ox = (tx / n - O.X0) * O.Ck, oz = (ty / n - O.Y0) * O.Ck;
  const tf = (px, py) => [ox + px * sc, oz + py * sc];
  const seed = hash(`${tz}/${tx}/${ty}`);
  const R = rng(seed);

  const B = {
    walls: [new Buf(true), new Buf(true), new Buf(true)], roofs: new Buf(true), shop: new Buf(true), mech: new Buf(true), pad: new Buf(),
    asphalt: new Buf(), sidewalk: new Buf(), path: new Buf(), white: new Buf(), yellow: new Buf(),
    grass: new Buf(), wood: new Buf(), sand: new Buf(), pitch: new Buf(), track: new Buf(), water: new Buf(), rail: new Buf(), plaza: new Buf()
  };
  const trees = [], lamps = [], lines = [], names = [], blds = [];

  /* 녹지·물 */
  const AREA = {
    landcover: { grass: 'grass', wood: 'wood', farmland: 'grass', sand: 'sand', wetland: 'grass', scrub: 'grass', rock: 'sand' },
    landuse: { pitch: 'pitch', track: 'track', cemetery: 'grass', playground: 'plaza', stadium: 'pitch', zoo: 'grass', theme_park: 'plaza' },
    park: { park: 'grass', nature_reserve: 'wood', national_park: 'wood', protected_area: 'wood' }
  };
  const Y = { grass: 0.03, wood: 0.035, sand: 0.03, pitch: 0.04, track: 0.045, plaza: 0.04, water: 0.02 };
  for (const L of ['landcover', 'landuse', 'park', 'water']) {
    for (const f of data[L] || []) {
      const kind = L === 'water' ? 'water' : AREA[L][f.props.class];
      if (!kind || f.type !== 3) continue;
      for (const poly of polygons(f.parts)) {
        const rings = poly.map((r) => ringPts(clipRing(r, E), tf)).filter((r) => r.length >= 3);
        if (!rings.length || rings[0].length < 3) continue;
        triangulate(B[kind], rings, Y[kind], kind === 'water' ? 30 : 8);
        if (kind === 'wood' || (kind === 'grass' && L === 'park')) {
          const ar = Math.abs(areaOf(rings[0]));
          const want = Math.min(kind === 'wood' ? 220 : 90, ar / (kind === 'wood' ? 140 : 400));
          let minx = 1e9, minz = 1e9, maxx = -1e9, maxz = -1e9;
          for (const p of rings[0]) { minx = Math.min(minx, p[0]); maxx = Math.max(maxx, p[0]); minz = Math.min(minz, p[1]); maxz = Math.max(maxz, p[1]); }
          for (let k = 0, tries = 0; k < want && tries < want * 4; tries++) {
            const x = minx + R() * (maxx - minx), z = minz + R() * (maxz - minz);
            if (!pointInRing(x, z, rings[0]) || rings.slice(1).some((h) => pointInRing(x, z, h))) continue;
            trees.push([x, z, 0.85 + R() * 0.6]); k++;
          }
        }
      }
    }
  }

  /* 건물 */
  const LM = O.landmarks || [];
  const walls = (wb, rings, flats, y0, y1, col, per0, vOff, vScale) => {
    rings.forEach((r, ri) => {
      const flat = flats && flats[ri];
      const s = Math.sign(areaOf(r)) || 1;
      const hole = ri > 0;
      let per = per0;
      for (let i = 0; i < r.length; i++) {
        const j = (i + 1) % r.length;
        if (flat) {
          const pa = [flat[i * 2], flat[i * 2 + 1]], pb = [flat[j * 2], flat[j * 2 + 1]];
          if ((pa[0] <= 0 && pb[0] <= 0) || (pa[0] >= E && pb[0] >= E) || (pa[1] <= 0 && pb[1] <= 0) || (pa[1] >= E && pb[1] >= E)) continue;
        }
        let a = r[i], b = r[j];
        const dx = b[0] - a[0], dz = b[1] - a[1];
        const len = Math.hypot(dx, dz);
        if (len < 0.05) continue;
        let nx = s > 0 ? dz : -dz, nz = s > 0 ? -dx : dx;
        if (hole) { nx = -nx; nz = -nz; }
        nx /= len; nz /= len;
        const u0 = per / (FACADE_W * FACADE_N), u1 = (per + len) / (FACADE_W * FACADE_N);
        let ua = u0, ub = u1;
        if (nx * -dz + nz * dx < 0) { const t = a; a = b; b = t; ua = u1; ub = u0; }
        const v0 = vScale ? 0 : y0 / (FACADE_H * FACADE_N) + vOff, v1 = vScale ? 1 : y1 / (FACADE_H * FACADE_N) + vOff;
        const A0 = [a[0], y0, a[1], ua, v0], B0 = [b[0], y0, b[1], ub, v0], B1 = [b[0], y1, b[1], ub, v1], A1 = [a[0], y1, a[1], ua, v1];
        for (const q of [A0, B0, B1, A0, B1, A1]) wb.v(q[0], q[1], q[2], nx, 0, nz, q[3], q[4], col);
        per += len;
      }
    });
  };
  // 상자(옥상 설비·첨탑)
  const box = (buf, cx, cz, w, d, y0, y1, ang, col) => {
    const c = Math.cos(ang), s2 = Math.sin(ang);
    const P = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([x, z]) => [cx + x * c - z * s2, cz + x * s2 + z * c]);
    walls(buf, [P], null, y0, y1, col, 0, 0, false);
    buf.triUp(P[0], P[1], P[2], y1, 6, col); buf.triUp(P[0], P[2], P[3], y1, 6, col);
  };
  const beacons = [];
  const MECH = new THREE.Color('#b9bbbd'), MECH2 = new THREE.Color('#8f9499'), STEEL = new THREE.Color('#d8dde2');
  for (const f of data.building || []) {
    if (f.type !== 3 || f.props.hide_3d) continue;
    const top = Math.max(3, +f.props.render_height || 6);
    const bottom = +f.props.render_min_height || 0;
    if (top - bottom < 0.5) continue;
    for (const poly of polygons(f.parts)) {
      const clipped = poly.map((r) => clipRing(r, E)).filter((r) => r.length >= 6);
      if (!clipped.length) continue;
      const rings = clipped.map((r) => ringPts(r, tf));
      // 직접 만든 랜드마크 자리면 지도 건물은 빼기
      let cx = 0, cz = 0;
      for (const p of rings[0]) { cx += p[0]; cz += p[1]; }
      cx /= rings[0].length; cz /= rings[0].length;
      if (LM.some((l) => Math.hypot(l.x - cx, l.z - cz) < l.r)) continue;
      const area = Math.abs(areaOf(rings[0]));
      const c0 = rings[0][0];
      const h = hash(`${c0[0].toFixed(1)},${c0[1].toFixed(1)}`);
      const type = top > 32 ? (h % 4 === 0 ? 1 : 0) : top > 13 ? (h % 3 === 0 ? 2 : 1) : (h % 5 === 0 ? 1 : 2);
      const pal = FACADE_PAL[type];
      let col = pal[h % pal.length];
      if (f.props.colour) { try { col = new THREE.Color(f.props.colour).lerp(WHITE, 0.35); } catch (e) { /* 무시 */ } }
      const vOff = (h % 7) * 0.13;
      const per0 = (h % 5) * 1.3;
      // 1층 상가 (낮은 상가 건물·중층 건물의 길가 쪽)
      const shop = bottom === 0 && top >= 7 && top <= 120 && type !== 0 ? 4.5 : bottom === 0 && top > 32 && area > 400 ? 6 : 0;
      if (shop) walls(B.shop, rings, clipped, 0, shop, WHITE, per0, 0, true);
      // 고층은 위쪽을 살짝 들여쌓기
      const setback = top > 70 && area > 500 && area < 12000;
      const yA = setback ? top * 0.78 : top;
      walls(B.walls[type], rings, clipped, Math.max(bottom, shop), yA, col, per0, vOff, false);
      const roofCol = ROOF_PAL[(h >>> 3) % ROOF_PAL.length];
      let roofRing = rings[0], roofTop = top;
      if (setback) {
        const k = 0.86;
        const inner = rings.map((r) => r.map((p) => [cx + (p[0] - cx) * k, cz + (p[1] - cz) * k]));
        walls(B.walls[type], inner, null, yA, top, col, per0, vOff, false);
        triangulate(B.roofs, rings, yA, 12, roofCol); // 아래층 지붕(테라스)
        triangulate(B.roofs, inner, top, 12, roofCol);
        roofRing = inner[0];
      } else triangulate(B.roofs, rings, top, 12, roofCol);
      blds.push({ ring: rings[0], top, bottom });

      // 옥상 디테일
      if (top >= 12 && area > 120) {
        let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
        for (const p of roofRing) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
        // 가장 긴 변 방향으로 설비를 정렬
        let ang = 0, best = 0;
        for (let i = 0; i < roofRing.length; i++) { const a = roofRing[i], b = roofRing[(i + 1) % roofRing.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > best) { best = L; ang = Math.atan2(b[1] - a[1], b[0] - a[0]); } }
        const span = Math.min(x1 - x0, z1 - z0);
        const R2 = rng(h);
        const n = top > 30 ? 2 + (h % 3) : 1;
        for (let k = 0; k < n; k++) {
          const w = span * (0.18 + R2() * 0.22), d = span * (0.14 + R2() * 0.2);
          const px = cx + (R2() - 0.5) * span * 0.35, pz = cz + (R2() - 0.5) * span * 0.35;
          if (!pointInRing(px, pz, roofRing)) continue;
          box(B.mech, px, pz, Math.max(2, w), Math.max(2, d), roofTop, roofTop + 2 + R2() * (top > 60 ? 6 : 2.5), ang, k % 2 ? MECH : MECH2);
        }
        if (top > 80 && span > 22 && h % 3 === 0 && pointInRing(cx, cz, roofRing)) { // 헬기장
          const rr = Math.min(9, span * 0.3);
          const hp = [cx + Math.cos(ang) * span * 0.18, cz + Math.sin(ang) * span * 0.18];
          if (pointInRing(hp[0], hp[1], roofRing)) {
            disc(B.pad, hp, rr, roofTop + 0.08, 8);
            for (const [ox, oz, w, d] of [[-rr * 0.3, 0, rr * 0.12, rr * 0.9], [rr * 0.3, 0, rr * 0.12, rr * 0.9], [0, 0, rr * 0.6, rr * 0.12]]) {
              const c = Math.cos(ang), s2 = Math.sin(ang);
              const qx = hp[0] + ox * c - oz * s2, qz = hp[1] + ox * s2 + oz * c;
              const Q = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([x, z]) => [qx + x * c - z * s2, qz + x * s2 + z * c]);
              B.white.triUp(Q[0], Q[1], Q[2], roofTop + 0.12, 5); B.white.triUp(Q[0], Q[2], Q[3], roofTop + 0.12, 5);
            }
          }
        }
        if (top > 120 && pointInRing(cx, cz, roofRing)) { // 첨탑과 항공 장애등
          const sh = Math.min(40, top * 0.15);
          box(B.mech, cx, cz, 1.2, 1.2, roofTop, roofTop + sh, ang, STEEL);
          beacons.push([cx, roofTop + sh + 0.6, cz]);
        } else if (top > 60) {
          beacons.push([x0 + (x1 - x0) * 0.1, roofTop + 1.5, z0 + (z1 - z0) * 0.1], [x1 - (x1 - x0) * 0.1, roofTop + 1.5, z1 - (z1 - z0) * 0.1]);
        }
      }
    }
  }

  /* 도로·인도 */
  const caps = [];
  for (const f of data.transportation || []) {
    if (f.type !== 2) continue;
    const p = f.props;
    const cls = p.class;
    if (['ferry', 'aerialway', 'transit', 'pier', 'bridge'].includes(cls)) continue;
    const tunnel = p.brunnel === 'tunnel';
    const oneway = p.oneway === 1 ? 1 : p.oneway === -1 ? -1 : 0;
    const walk = isWalkLine(p);
    const rail = cls === 'rail';
    const width = rail ? 3.4 : roadWidth(cls, !!oneway);
    const hw = width / 2;
    for (const part of f.parts) {
      for (const seg of clipLine(part, E)) {
        const pts = ringPts(seg, tf);
        if (pts.length < 2) continue;
        if (!rail) lines.push({ pts, cls, sub: p.subclass || '', oneway, walk, hw, tunnel, car: CAR.has(cls) });
        if (tunnel) continue;
        if (rail) { ribbon(B.rail, pts, hw, 0.05, 6); continue; }
        if (walk) {
          const b = p.subclass === 'cycleway' ? B.plaza : B.path;
          ribbon(b, pts, cls === 'pedestrian' || p.subclass === 'pedestrian' ? 3 : 1.4, 0.06, 2);
          continue;
        }
        ribbon(B.asphalt, pts, hw, 0.1, 7);
        caps.push([pts[0], hw], [pts[pts.length - 1], hw]);
        // 인도와 가로수·가로등
        if (SIDEWALK.has(cls) && p.brunnel !== 'bridge') {
          const sw = cls === 'minor' ? 2.2 : 3.4;
          for (const side of [1, -1]) {
            const ctr = offsetLine(pts, side * (hw + sw / 2));
            ribbon(B.sidewalk, ctr, sw / 2, 0.08, 2);
          }
          if (TREES.has(cls) || (cls === 'tertiary' && R() < 0.5)) {
            for (const side of [1, -1]) {
              along(offsetLine(pts, side * (hw + 0.9)), 13 + R() * 3, (q) => trees.push([q[0], q[1], 0.75 + R() * 0.45]));
            }
          }
          if (cls !== 'minor') {
            let k = 0;
            along(offsetLine(pts, hw + 0.4), 32, (q, d) => { lamps.push([q[0], q[1], Math.atan2(-d[1], d[0]) ]); k++; }, 12);
          }
        }
        // 차선
        const total = lineLength(pts);
        if (total < 4) continue;
        const major = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'].includes(cls);
        if (!major) continue;
        const lane = 3.3;
        if (oneway) {
          const nl = Math.max(1, Math.round(width / lane));
          const lw = width / nl;
          for (let k = 1; k < nl; k++) for (const d of dashes(offsetLine(pts, -hw + k * lw), 3, 5)) ribbon(B.white, d, 0.08, 0.13, 5);
          ribbon(B.white, offsetLine(pts, hw - 0.35), 0.08, 0.13, 5);
          ribbon(B.yellow, offsetLine(pts, -hw + 0.35), 0.08, 0.13, 5);
        } else {
          ribbon(B.yellow, offsetLine(pts, 0.17), 0.08, 0.13, 5);
          ribbon(B.yellow, offsetLine(pts, -0.17), 0.08, 0.13, 5);
          const per = Math.max(1, Math.floor(hw / lane));
          const lw = (hw - 0.3) / per;
          for (const side of [1, -1]) {
            for (let k = 1; k < per; k++) for (const d of dashes(offsetLine(pts, side * (0.3 + k * lw)), 3, 5)) ribbon(B.white, d, 0.08, 0.13, 5);
            ribbon(B.white, offsetLine(pts, side * (hw - 0.35)), 0.08, 0.13, 5);
          }
        }
      }
    }
  }
  for (const [c, r] of caps) disc(B.asphalt, c, r, 0.1, 7);

  /* 차도 위에 놓인 가로수·가로등 빼기 */
  const G = 12, road = new Map();
  for (const L of lines) {
    if (!L.car || L.tunnel) continue;
    for (let i = 0; i + 1 < L.pts.length; i++) {
      const a = L.pts[i], b = L.pts[i + 1];
      const x0 = Math.floor((Math.min(a[0], b[0]) - L.hw) / G), x1 = Math.floor((Math.max(a[0], b[0]) + L.hw) / G);
      const z0 = Math.floor((Math.min(a[1], b[1]) - L.hw) / G), z1 = Math.floor((Math.max(a[1], b[1]) + L.hw) / G);
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
        const k = x + ',' + z; let l = road.get(k); if (!l) road.set(k, (l = [])); l.push([a, b, L.hw]);
      }
    }
  }
  const onRoad = (x, z, pad) => {
    const l = road.get(Math.floor(x / G) + ',' + Math.floor(z / G));
    if (!l) return false;
    for (const [a, b, hw] of l) {
      const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
      if (Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z) < hw + pad) return true;
    }
    return false;
  };
  for (let i = trees.length - 1; i >= 0; i--) if (onRoad(trees[i][0], trees[i][1], 0.4)) trees.splice(i, 1);
  for (let i = lamps.length - 1; i >= 0; i--) if (onRoad(lamps[i][0], lamps[i][1], 0.1)) lamps.splice(i, 1);

  /* 랜드마크 이름 표지 */
  const labels = [];
  const POI = { attraction: 1, museum: 1, castle: 1, monument: 1, stadium: 1, theatre: 2, art_gallery: 2, college: 2, library: 3, lodging: 3, hospital: 3, town_hall: 4, grocery: 2 };
  const cand = [];
  for (const f of data.poi || []) {
    const p = f.props, w = POI[p.class];
    if (!w || f.type !== 1) continue;
    const nm = p['name:ko'] || p.name;
    if (!nm || nm.length > 22) continue;
    if (p.subclass === 'viewpoint' || p.subclass === 'artwork' || p.subclass === 'clinic' || p.subclass === 'townhall' && !/청$|시청|구청|군청/.test(nm)) continue;
    if (p.class === 'grocery' && p.subclass !== 'department_store') continue;
    if (p.class === 'lodging' && p.subclass !== 'hotel') continue;
    if (p.class === 'hospital' && p.subclass !== 'hospital') continue;
    const [px, py] = f.parts[0] ? [f.parts[0][0], f.parts[0][1]] : [-1, -1];
    if (px < 0 || py < 0 || px > E || py > E) continue;
    cand.push({ p: tf(px, py), name: nm, cls: p.class, score: w * 10 + (+p.rank || 30) });
  }
  cand.sort((a, b) => a.score - b.score);
  const seen = new Set();
  for (const c of cand) {
    if (labels.length >= 12 || seen.has(c.name)) continue;
    if (labels.some((l) => Math.hypot(l.x - c.p[0], l.z - c.p[1]) < 60)) continue;
    seen.add(c.name);
    let y = 0;
    for (const b of blds) if (b.top > y && pointInRing(c.p[0], c.p[1], b.ring)) y = b.top;
    labels.push({ x: c.p[0], z: c.p[1], y: y + 7, name: c.name, cls: c.cls });
  }

  /* 도로 이름 */
  for (const f of data.transportation_name || []) {
    const nm = f.props['name:ko'] || f.props.name;
    if (!nm || f.type !== 2) continue;
    for (const part of f.parts) for (const seg of clipLine(part, E)) names.push({ name: nm, pts: ringPts(seg, tf) });
  }

  /* 메시 만들기 */
  const group = new THREE.Group();
  const add = (buf, mat, { cast = false, receive = true } = {}) => {
    if (buf.empty) return null;
    const mesh = new THREE.Mesh(buf.geometry(), mat);
    mesh.castShadow = cast; mesh.receiveShadow = receive;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    return mesh;
  };
  B.walls.forEach((b, i) => add(b, M.facade[i], { cast: true }));
  add(B.roofs, M.roof, { cast: true });
  add(B.shop, M.shop, { cast: false });
  add(B.mech, M.mech, { cast: true });
  add(B.pad, M.pad);
  if (beacons.length) {
    const bm = new THREE.InstancedMesh(beaconGeo(), M.beacon, beacons.length);
    const m4 = new THREE.Matrix4();
    beacons.forEach((b, i) => bm.setMatrixAt(i, m4.makeTranslation(b[0], b[1], b[2])));
    bm.computeBoundingSphere(); group.add(bm);
  }
  for (const k of ['grass', 'wood', 'sand', 'pitch', 'track', 'water', 'rail', 'plaza', 'path', 'sidewalk', 'asphalt', 'white', 'yellow']) add(B[k], M[k]);

  // 가로수 (인스턴스)
  if (trees.length) {
    const tg = treeGeoms();
    const trunk = new THREE.InstancedMesh(tg.trunk, M.trunk, trees.length);
    const crown = new THREE.InstancedMesh(tg.crown, M.leaf, trees.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
    trees.forEach(([x, z, k], i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), R() * 6.28);
      m4.compose(v.set(x, 0, z), q, s.set(k, k * (0.9 + R() * 0.3), k));
      trunk.setMatrixAt(i, m4); crown.setMatrixAt(i, m4);
      c.setHSL(0.22 + R() * 0.09, 0.4 + R() * 0.2, 0.22 + R() * 0.09);
      crown.setColorAt(i, c);
    });
    for (const im of [trunk, crown]) { im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); group.add(im); }
  }
  if (lamps.length) {
    const lg = lampGeoms();
    const meshes = [new THREE.InstancedMesh(lg.pole, M.metal, lamps.length), new THREE.InstancedMesh(lg.arm, M.metal, lamps.length), new THREE.InstancedMesh(lg.head, M.lamp, lamps.length)];
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
    lamps.forEach(([x, z, a], i) => {
      q.setFromAxisAngle(up, a);
      m4.compose(v.set(x, 0, z), q, s);
      for (const im of meshes) im.setMatrixAt(i, m4);
    });
    meshes.forEach((im, i) => { im.castShadow = i < 2; im.computeBoundingSphere(); group.add(im); });
  }
  // 가로등 불빛 위치 (밤에 점광원 배치용): 팔 끝 방향
  const lampPts = lamps.map(([x, z, a]) => [x - Math.sin(a) * 1.45, z - Math.cos(a) * 1.45]);
  return { group, lines, names, lamps: lampPts, blds, labels };
}
