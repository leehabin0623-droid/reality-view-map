// 지도 타일 하나를 3D 장면 조각으로 바꾸기
import * as THREE from '../vendor/three/three.module.js'; // 워커에서도 읽히게 (워커는 importmap 을 못 써요)
import { polygons, clipLine, clipRing } from './mvt.js?v=25';
import { FACADE_W, FACADE_H, FACADE_N } from './textures.js?v=25';
import { FBuf, ST, pickStyle, wallColor, floorHeight } from './facade.js?v=25';
import { treeGeoms, lampGeoms, utilGeoms, signalGeoms, pedGeoms, parkedCarGeoms, propGeoms, stoopGeoms } from './models.js?v=25';
import { carTypeOf } from './cars.js?v=25';
import { Buf, ribbon, disc, hash, rng, pointInRing, areaOf, densify, tagGeoms } from './geom.js?v=25';
import { buildStreets, Y_ROAD } from './streets.js?v=25';
import { placeSigns } from './signs.js?v=25';

const E = 4096;
// 도로 폭(전체 m): [양방향, 일방]
const WIDTH = {
  motorway: [22, 11], trunk: [20, 10.5], primary: [17, 9], secondary: [13, 7], tertiary: [10, 6.5],
  minor: [7, 4.2], service: [4.5, 3.6], track: [3.2, 3], raceway: [8, 8], busway: [7, 3.6], bus_guideway: [7, 3.6]
};
const CAR = new Set(Object.keys(WIDTH));
export const isWalkLine = (p) => p.class === 'path' || p.class === 'pedestrian' ||
  ['footway', 'sidewalk', 'steps', 'pedestrian', 'path', 'crossing', 'bridleway', 'cycleway'].includes(p.subclass);

export function roadWidth(cls, oneway, region) {
  // 미국·유럽 주택가 길은 양쪽에 주차 줄이 있어 더 넓어요 (OSM에는 폭 정보가 없어요)
  if (cls === 'minor' && (region === 'us' || region === 'eu')) return region === 'us' ? (oneway ? 8.6 : 10.4) : (oneway ? 6.8 : 8.4);
  const w = WIDTH[cls];
  if (!w) return 2.6;
  return oneway ? w[1] : w[0];
}

function ringPts(flat, tf) { const o = []; for (let i = 0; i < flat.length; i += 2) o.push(tf(flat[i], flat[i + 1])); return o; }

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

const ROOF_PAL = ['#9d9e9c', '#8a8c8e', '#a9a49a', '#7f8a86', '#b0aeaa'].map((c) => new THREE.Color(c));
const STOOP_COLORS = ['#6c5345', '#b5ab9d', '#a29f99']; // 갈색 사암, 밝은 석회암, 콘크리트
const PARK_COLORS = ['#e9eaec', '#1c1e21', '#9aa0a6', '#c5c9cd', '#2f3d52', '#6d1f22', '#f4f4f2', '#3c4a3b', '#857a6a', '#20242a'];
let _bg = null;
export const beaconGeo = () => _bg || (_bg = tagGeoms(new THREE.OctahedronGeometry(0.5), 'beacon')); // 작은 불빛이라 8면이면 충분

/**
 * @returns {{group:THREE.Group, lines:Array, names:Array, lamps:Array}}
 */
/** 잎 색: 계절·지역·늘푸른나무 여부와 나무마다 고정된 난수 세 개(rr)로 */
// 처마 까치발 한 개: 폭 0.12m, 높이 0.32m (y -0.32~0), 깊이 1 (z 0~1, 인스턴스에서 늘려요)
let _bracket = null;
export function bracketGeom() {
  if (_bracket) return _bracket;
  const P = [], N = [], C = [];
  const quad = (a, b, c, d, n, k) => { for (const p of [a, b, c, a, c, d]) { P.push(...p); N.push(...n); C.push(k, k, k); } };
  const w = 0.06, h = -0.32;
  quad([-w, h, 1], [w, h, 1], [w, 0, 1], [-w, 0, 1], [0, 0, 1], 1); // 앞
  quad([w, h, 0], [w, 0, 0], [w, 0, 1], [w, h, 1], [1, 0, 0], 0.8); // 옆
  quad([-w, h, 1], [-w, 0, 1], [-w, 0, 0], [-w, h, 0], [-1, 0, 0], 0.8);
  quad([-w, h, 0], [w, h, 0], [w, h, 1], [-w, h, 1], [0, -1, 0], 0.62); // 밑
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  return (_bracket = tagGeoms(g, 'bracket'));
}

export function leafColor(season, east, ever, rr, c = new THREE.Color()) {
  const [r, a, b] = rr;
  if (ever) return c.setHSL(0.3 + r * 0.06, 0.35 + a * 0.15, 0.36 + b * 0.1);
  if (season === 'winter') return c.setHSL(0.07, 0.06 + r * 0.06, 0.62 + a * 0.16);
  if (season === 'autumn') {
    // 노랑·주황·갈색·아직 푸른 잎이 섞인 가을
    if (r < 0.5) return c.setHSL(0.11 + a * 0.025, 0.9, 0.56 + b * 0.12);
    if (r < 0.8) return c.setHSL(0.078 + a * 0.02, 0.85, 0.52 + b * 0.1);
    if (r < 0.93) return c.setHSL(0.055 + a * 0.02, 0.7, 0.44 + b * 0.08);
    return c.setHSL(0.15 + a * 0.04, 0.6, 0.5 + b * 0.1);
  }
  if (season === 'spring') return east && r < 0.22 ? c.setHSL(0.95 + a * 0.04, 0.4, 0.88) : c.setHSL(0.2 + a * 0.06, 0.6 + b * 0.15, 0.62 + r * 0.12);
  return c.setHSL(0.22 + r * 0.08, 0.45 + a * 0.2, 0.46 + b * 0.16);
}

/** 이미 만든 나무 잎 색을 다른 계절로 다시 칠하기 */
export function recolorCrowns(crowns, season) {
  const c = new THREE.Color();
  for (const m of crowns) {
    const L = m.userData.leaf;
    if (!L || L.ever) continue;
    L.rs.forEach((rr, i) => m.setColorAt(i, leafColor(season, L.east, false, rr, c)));
    m.instanceColor.needsUpdate = true;
  }
}

export function buildTile(data, tz, tx, ty, O, M) {
  const n = 2 ** tz;
  const sc = O.Ck / (n * E);
  const ox = (tx / n - O.X0) * O.Ck, oz = (ty / n - O.Y0) * O.Ck;
  const tf = (px, py) => [ox + px * sc, oz + py * sc];
  const seed = hash(`${tz}/${tx}/${ty}`);
  const R = rng(seed);

  const B = {
    fac: new FBuf(), roofs: new Buf(true), mech: new Buf(true), pad: new Buf(), trim: new Buf(true), fe: new Buf(),
    asphalt: new Buf(), flush: new Buf(), sidewalk: new Buf(), path: new Buf(), white: new Buf(), whiteFlush: new Buf(), yellow: new Buf(), blue: new Buf(),
    curb: new Buf(), curbTop: new Buf(), tactile: new Buf(), pit: new Buf(),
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
          for (let k = 0, tries = 0; k < want && tries < want * 4 && trees.length < 450; tries++) {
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
  // 건물 외벽 (facade.js 셰이더용): 벽마다 길이·가로 위치(m)·가게 여부를 넣어요
  const fwalls = (fb, rings, flats, y0, y1, F, cp, shops, bOf = null) => {
    rings.forEach((r, ri) => {
      const flat = flats && flats[ri];
      const s = Math.sign(areaOf(r)) || 1;
      const hole = ri > 0;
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
        // 가로 위치는 바깥에서 볼 때 오른쪽으로 커져요 (셰이더의 T = (nz, -nx))
        const fwd = dx * nz - dz * nx >= 0;
        let ua = fwd ? 0 : len, ub = fwd ? len : 0;
        if (nx * -dz + nz * dx < 0) { const t = a; a = b; b = t; const tu = ua; ua = ub; ub = tu; }
        const shop = !hole && shops && shops.has(i) ? 1 : 0;
        fb.quad(a, b, y0, y1, nx, nz, ua, ub, F, [len, shop, cp], bOf ? bOf(ri, i) : undefined);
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
  const recs = [];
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
      // 길쭉한 판상형인지 (아파트)
      let longest = 0;
      for (let i = 0; i < rings[0].length; i++) { const a = rings[0][i], b = rings[0][(i + 1) % rings[0].length]; longest = Math.max(longest, Math.hypot(b[0] - a[0], b[1] - a[1])); }
      const slab = area > 250 && (longest * longest) / area > 2.6;
      const style = pickStyle(O.region || 'other', top, area, slab, (h % 1000) / 1000);
      const seed = ((h >>> 10) % 1000) / 1000;
      const fh = floorHeight(style, seed);
      const cp = wallColor(style, seed, f.props.colour);
      // 고층은 위쪽을 살짝 들여쌓기
      const setback = top > 70 && area > 500 && area < 12000;
      const yA = setback ? top * 0.78 : top;
      const bRec = { ring: rings[0], top, bottom, shop: null };
      const rec = { rings, clipped, bottom, top, yA, setback, inner: null, style, seed, fh, cp, b: bRec };
      recs.push(rec);
      const roofCol = ROOF_PAL[(h >>> 3) % ROOF_PAL.length];
      let roofRing = rings[0], roofTop = top;
      if (setback) {
        const k = 0.86;
        const inner = rings.map((r) => r.map((p) => [cx + (p[0] - cx) * k, cz + (p[1] - cz) * k]));
        rec.inner = inner;
        triangulate(B.roofs, rings, yA, 12, roofCol); // 아래층 지붕(테라스)
        triangulate(B.roofs, inner, top, 12, roofCol);
        roofRing = inner[0];
      } else triangulate(B.roofs, rings, top, 12, roofCol);
      blds.push(bRec);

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

  /* 건물 자리 격자 (가로수·신호등이 건물 안에 서지 않게) */
  const BG = 25, bgrid = new Map();
  const gk = (x, z) => (x + 16384) * 32768 + (z + 16384); // 칸 번호를 숫자 하나로
  for (const b of blds) {
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
    for (const p of b.ring) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
    b.bb = [x0, z0, x1, z1];
    for (let x = Math.floor(x0 / BG); x <= Math.floor(x1 / BG); x++) for (let z = Math.floor(z0 / BG); z <= Math.floor(z1 / BG); z++) {
      const k = gk(x, z); let l = bgrid.get(k); if (!l) bgrid.set(k, (l = [])); l.push(b);
    }
  }
  const inBld = (x, z) => {
    const l = bgrid.get(gk(Math.floor(x / BG), Math.floor(z / BG)));
    if (!l) return false;
    for (const b of l) if (x >= b.bb[0] && x <= b.bb[2] && z >= b.bb[1] && z <= b.bb[3] && b.bottom < 3 && pointInRing(x, z, b.ring)) return true;
    return false;
  };

  /* 도로·인도 */
  const carLines = [];
  for (const f of data.transportation || []) {
    if (f.type !== 2) continue;
    const p = f.props;
    const cls = p.class;
    if (['ferry', 'aerialway', 'transit', 'pier', 'bridge'].includes(cls)) continue;
    const tunnel = p.brunnel === 'tunnel';
    const oneway = p.oneway === 1 ? 1 : p.oneway === -1 ? -1 : 0;
    const walk = isWalkLine(p);
    const rail = cls === 'rail';
    const car = CAR.has(cls);
    const width = rail ? 3.4 : roadWidth(cls, !!oneway, O.region);
    const hw = width / 2;
    for (const part of f.parts) {
      for (const seg of clipLine(part, E)) {
        let pts = ringPts(seg, tf);
        if (pts.length < 2) continue;
        if (car && !tunnel) pts = densify(pts, 15);
        const L = { pts, cls, sub: p.subclass || '', oneway, walk, hw, tunnel, car, ramp: p.ramp === 1, bridge: p.brunnel === 'bridge' };
        if (!rail) lines.push(L);
        if (tunnel) continue;
        if (rail) { ribbon(B.rail, pts, hw, 0, 6); continue; }
        if (walk) {
          const b = p.subclass === 'cycleway' ? B.plaza : B.path;
          ribbon(b, pts, cls === 'pedestrian' || p.subclass === 'pedestrian' ? 3 : 1.4, 0, 2);
          continue;
        }
        if (car) carLines.push(L);
      }
    }
  }
  const st = buildStreets(carLines, B, { alley: !!O.alley, leftHand: !!O.leftHand, region: O.region || 'other', inBld, seed });
  // 공원 나무가 찻길 위에 서지 않게
  for (let i = trees.length - 1; i >= 0; i--) if (st.onRoad(trees[i][0], trees[i][1], 0.4)) trees.splice(i, 1);
  const parkTrees = trees.length;
  trees.push(...st.trees);
  lamps.push(...st.lamps);

  /* 1층 가게 간판 (실제 가게 이름) */
  const pois = [];
  for (const f of data.poi || []) {
    const p = f.props;
    if (f.type !== 1 || !f.parts[0]) continue;
    const nm = p['name:ko'] || p.name;
    if (!nm) continue;
    const [px, py] = f.parts[0];
    if (px < 0 || py < 0 || px > E || py > E) continue;
    pois.push({ p: tf(px, py), name: String(nm), cls: p.class, sub: p.subclass || '', rank: +p.rank || 100, level: p.level != null ? +p.level : null });
  }
  const signs = placeSigns(pois, (x, z) => bgrid.get(gk(Math.floor(x / BG), Math.floor(z / BG))) || [], st.onRoad);

  const stoops = [];
  const planters = [];
  const west = O.region === 'us' || O.region === 'eu';
  // 네 점 사각형 (양면 재질용, 법선 n, uv 네 개)
  const quad4 = (buf, P, n, uv, col) => {
    for (const k of [0, 1, 2, 0, 2, 3]) buf.v(P[k][0], P[k][1], P[k][2], n[0], n[1], n[2], uv[k][0], uv[k][1], col);
  };
  // 처마 돌림띠: 벽 a→b 꼭대기에서 바깥(nx,nz)으로 d 만큼 튀어나온 상자 + 아래 받침(까치발)
  const cornice = (a, b, nx, nz, y1, h, d, col, colD) => {
    const T = B.trim, y0 = y1 - h;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / len, tz = (b[1] - a[1]) / len;
    const ea = [a[0] - tx * 0.12, a[1] - tz * 0.12], eb = [b[0] + tx * 0.12, b[1] + tz * 0.12];
    const A = [ea[0] + nx * d, ea[1] + nz * d], Bp = [eb[0] + nx * d, eb[1] + nz * d];
    T.wall(A, Bp, y0 + h * 0.35, y1, nx, nz, 0, 1, col); // 앞면 (위쪽 굵은 띠)
    const A2 = [ea[0] + nx * d * 0.7, ea[1] + nz * d * 0.7], B2 = [eb[0] + nx * d * 0.7, eb[1] + nz * d * 0.7];
    T.wall(A2, B2, y0, y0 + h * 0.35, nx, nz, 0, 1, colD); // 아래 띠 (조금 안쪽, 그늘진 색)
    T.quadUp([ea, eb, Bp, A], y1, [[0, 0], [1, 0], [1, 1], [0, 1]], col);
    // 밑면 (아래를 봐요)
    const dn = (P, y) => { for (const k of [0, 2, 1, 0, 3, 2]) T.v(P[k][0], y, P[k][1], 0, -1, 0, 0, 0, colD); };
    dn([ea, eb, Bp, A], y0 + h * 0.35); dn([ea, eb, B2, A2], y0);
    T.wall(ea, A, y0, y1, -tx, -tz, 0, 1, colD); T.wall(Bp, eb, y0, y1, tx, tz, 0, 1, colD);
    // 까치발: 0.9m 마다 작은 받침. 수가 아주 많아서 한 덩어리에 넣지 않고, 가까운 칸에서만 그리는 인스턴스로 모아요
    const nB = Math.max(2, Math.round(len / 0.9)), yaw = Math.atan2(nx, nz);
    for (let i = 0; i <= nB; i++) {
      const t = i / nB;
      brackets.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, yaw, y0, d * 0.68, col]);
    }
  };
  const brackets = [];
  // 비상계단 (뉴욕 벽돌집): 층마다 철망 발판 + 난간 + 아래층으로 내려가는 계단, 맨 아래는 접이식 사다리
  // P(u): 벽 위 가로 위치 u 의 점. 무늬는 한 장의 그림을 띠로 나눠 써요 (난간 0.7~0.98, 발판 0.38~0.62, 계단 0.04~0.3)
  const fireEscape = (P, nx, nz, tx, tz, u0, u1, floors) => {
    const F = B.fe, Wd = u1 - u0;
    const at = (u, out, y) => { const p = P(u); return [p[0] + nx * out, y, p[1] + nz * out]; };
    const RL = [0.7, 0.98], GR = [0.38, 0.62], SR = [0.04, 0.3];
    floors.forEach((y, k) => {
      const yp = y + 0.03;
      quad4(F, [at(u0, 0.05, yp), at(u1, 0.05, yp), at(u1, 0.95, yp), at(u0, 0.95, yp)], [0, 1, 0], [[0, GR[0]], [Wd, GR[0]], [Wd, GR[1]], [0, GR[1]]]);
      quad4(F, [at(u0, 0.95, yp), at(u1, 0.95, yp), at(u1, 0.95, yp + 0.95), at(u0, 0.95, yp + 0.95)], [nx, 0, nz], [[0, RL[0]], [Wd / 1.6, RL[0]], [Wd / 1.6, RL[1]], [0, RL[1]]]);
      for (const u of [u0, u1]) quad4(F, [at(u, 0.05, yp), at(u, 0.95, yp), at(u, 0.95, yp + 0.95), at(u, 0.05, yp + 0.95)], [tx, 0, tz], [[0, RL[0]], [0.9 / 1.6, RL[0]], [0.9 / 1.6, RL[1]], [0, RL[1]]]);
      if (k > 0) {
        // 아래 발판에서 이 발판으로 오르는 계단 (층마다 방향을 바꿔요)
        const yl = floors[k - 1] + 0.03, run = Math.min(Wd - 0.5, (yp - yl) * 0.85);
        const s0 = k % 2 ? u0 + 0.25 : u1 - 0.25, s1 = k % 2 ? s0 + run : s0 - run;
        quad4(F, [at(s0, 0.4, yl), at(s1, 0.4, yp), at(s1, 0.88, yp), at(s0, 0.88, yl)], [0, 0.7, 0], [[0, SR[0]], [run / 1.6, SR[0]], [run / 1.6, SR[1]], [0, SR[1]]]);
      } else {
        // 맨 아래: 길 쪽으로 내려가는 접이식 사다리 (반쯤 올려 둔 모습)
        const s0 = u1 - 0.7, s1 = u1 - 0.25;
        quad4(F, [at(s0, 0.9, yp - 1.9), at(s1, 0.9, yp - 1.9), at(s1, 0.9, yp), at(s0, 0.9, yp)], [nx, 0, nz], [[0, SR[0]], [0, SR[1]], [1.9 / 2.4, SR[1]], [1.9 / 2.4, SR[0]]]); // 사다리는 세로로 계단 무늬
      }
    });
  };
  const BAYW = [1.5, 3.0, 3.3, 2.6, 2.2, 2.6, 2.4, 3.0]; // facade.js 종류별 창 칸 폭과 같게
  /* 외벽: 1층 가게는 실제 가게(간판)가 있는 벽과 큰길을 보는 벽에만 */
  const COMM = O.region === 'kr' || O.region === 'jp' ? new Set(['trunk', 'primary', 'secondary', 'tertiary']) : new Set(['primary', 'secondary']);
  for (const r of recs) {
    const b = r.b;
    let shops = b.shop;
    if (r.bottom < 1 && r.top >= 6 && r.style !== ST.VILLA && r.style !== ST.APT) {
      const ring = r.rings[0], sg = Math.sign(areaOf(ring)) || 1;
      for (let i = 0; i < ring.length; i++) {
        if (shops && shops.has(i)) continue;
        const a = ring[i], c = ring[(i + 1) % ring.length];
        const dx = c[0] - a[0], dz = c[1] - a[1], len = Math.hypot(dx, dz);
        if (len < 4) continue;
        const nx = (sg > 0 ? dz : -dz) / len, nz = (sg > 0 ? -dx : dx) / len;
        const mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2;
        for (const k of [3, 6, 10, 14]) {
          const L = st.roadAt(mx + nx * k, mz + nz * k, 0.3);
          if (!L) continue;
          if (COMM.has(L.cls) || (r.style === ST.SHOP && L.cls === 'minor')) { if (!shops) shops = b.shop = new Set(); shops.add(i); }
          break;
        }
      }
    }
    // 현관 계단 (미국·유럽 주택): 길을 보는 벽의 문 앞에 계단을 놓고, 1층은 계단 높이만큼 올려요
    let bOf = null, bIn = null;
    if (west && r.bottom < 1 && r.top >= 6 && (r.style === ST.BRICK || r.style === ST.STUCCO || r.style === ST.STONE)) {
      const ring = r.rings[0], sg = Math.sign(areaOf(ring)) || 1, flat = r.clipped && r.clipped[0];
      const RS = rng((Math.floor(r.seed * 1e9) ^ 0x2545f491) >>> 0);
      const KS = [7, 5, 3, 2, 0]; // 계단 수는 몇 가지로만 (그리는 횟수를 줄여요)
      let want = O.region === 'us' ? [3, 5, 5, 7][(RS() * 4) | 0] : [0, 2, 3][(RS() * 3) | 0];
      const doors = new Map(), found = [];
      for (let i = 0; i < ring.length && want > 0; i++) {
        if (shops && shops.has(i)) continue;
        const j = (i + 1) % ring.length;
        if (flat) {
          const pa = [flat[i * 2], flat[i * 2 + 1]], pb = [flat[j * 2], flat[j * 2 + 1]];
          if ((pa[0] <= 0 && pb[0] <= 0) || (pa[0] >= E && pb[0] >= E) || (pa[1] <= 0 && pb[1] <= 0) || (pa[1] >= E && pb[1] >= E)) continue;
        }
        const a = ring[i], c = ring[j];
        const dx = c[0] - a[0], dz = c[1] - a[1], len = Math.hypot(dx, dz);
        if (len < 4.5) continue;
        const nx = (sg > 0 ? dz : -dz) / len, nz = (sg > 0 ? -dx : dx) / len;
        const mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2;
        if (![3, 5, 7, 9].some((k) => st.roadAt(mx + nx * k, mz + nz * k, 0.3))) continue;
        const nb = Math.max(1, Math.floor(len / (BAYW[r.style] * (0.92 + 0.18 * RS())) + 0.5));
        const bay = Math.floor(RS() * nb);
        const uc = ((bay + 0.5) * len) / nb;
        const t = dx * nz - dz * nx >= 0 ? uc / len : 1 - uc / len; // 가로 위치는 바깥에서 볼 때 오른쪽으로 커져요
        const px = a[0] + dx * t, pz = a[1] + dz * t;
        // 계단 끝이 찻길이나 다른 건물에 닿지 않을 만큼만
        const ok = (k) => { const d = 0.9 + k * 0.28; return !st.onRoad(px + nx * (d + 0.5), pz + nz * (d + 0.5), 0.1) && !inBld(px + nx * d, pz + nz * d); };
        while (want > 0 && !ok(want)) want = KS[KS.indexOf(want) + 1];
        doors.set(i, [nb, bay]);
        found.push([px, pz, nx, nz]);
      }
      if (want > 0 && found.length) {
        const raise = want * 0.18;
        bOf = (ri, i) => (ri === 0 && doors.has(i) ? [...doors.get(i), raise] : [0, -1, raise]);
        bIn = () => [0, -1, raise];
        const col = O.region === 'us' && r.style === ST.BRICK && RS() < 0.5 ? 0 : (RS() * 3) | 0;
        for (const [px, pz, nx, nz] of found) {
          stoops.push([px, pz, Math.atan2(nx, nz), want, col]);
          // 계단 옆 화분 (벽에 붙여서)
          for (const sd of [1, -1]) {
            if (RS() > 0.45) continue;
            const qx = px + nx * 0.4 + nz * sd * 1.35, qz = pz + nz * 0.4 - nx * sd * 1.35;
            if (st.onRoad(qx, qz, 0.6) || inBld(qx, qz)) continue;
            st.props.push([qx, qz, Math.atan2(nx, nz), RS() < 0.5 ? 'planter' : 'planterR']);
          }
        }
      }
    }
    fwalls(B.fac, r.rings, r.clipped, r.bottom, r.yA, [r.style, r.seed, r.fh, r.yA], r.cp, shops, bOf);
    if (r.inner) fwalls(B.fac, r.inner, null, r.yA, r.top, [r.style, r.seed, r.fh, r.top], r.cp, null, bIn);
    // 길을 보는 벽 꼭대기의 처마 돌림띠 (미국·유럽 벽돌·돌·회벽 저층 건물)
    if (west && r.bottom < 1 && r.yA >= 6 && r.yA <= 32 && (r.style === ST.BRICK || r.style === ST.STONE || r.style === ST.STUCCO)) {
      const RC = rng((Math.floor(r.seed * 1e9) ^ 0x51ed27) >>> 0);
      if (RC() < (O.region === 'us' ? 0.85 : 0.6)) {
        const ring = r.rings[0], sg = Math.sign(areaOf(ring)) || 1, flat = r.clipped && r.clipped[0];
        const pick = RC();
        const hex = r.style === ST.BRICK ? (pick < 0.55 ? '#2e2925' : pick < 0.85 ? '#d8d0c0' : '#5a4636') : r.style === ST.STONE ? '#cbc2ae' : '#e4ddcf';
        const col = new THREE.Color(hex), colD = col.clone().multiplyScalar(0.62);
        const h = r.style === ST.BRICK ? 0.55 + RC() * 0.25 : 0.4 + RC() * 0.2;
        for (let i = 0; i < ring.length; i++) {
          const j = (i + 1) % ring.length;
          if (flat) {
            const pa = [flat[i * 2], flat[i * 2 + 1]], pb = [flat[j * 2], flat[j * 2 + 1]];
            if ((pa[0] <= 0 && pb[0] <= 0) || (pa[0] >= E && pb[0] >= E) || (pa[1] <= 0 && pb[1] <= 0) || (pa[1] >= E && pb[1] >= E)) continue;
          }
          const a = ring[i], c = ring[j];
          const dx = c[0] - a[0], dz = c[1] - a[1], len = Math.hypot(dx, dz);
          if (len < 3) continue;
          const nx = (sg > 0 ? dz : -dz) / len, nz = (sg > 0 ? -dx : dx) / len;
          const mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2;
          if (![3, 6, 10, 14].some((k) => st.roadAt(mx + nx * k, mz + nz * k, 0.3))) continue;
          cornice(a, c, nx, nz, r.yA, h, r.style === ST.BRICK ? 0.42 : 0.3, col, colD);
        }
      }
    }
    // 비상계단: 뉴욕 벽돌 저층 아파트 (4~7층), 문이 있는 길 쪽 벽에서 문과 떨어진 두 칸
    if (O.region === 'us' && bOf && r.style === ST.BRICK && r.yA >= 11 && r.yA <= 27) {
      const RF = rng((Math.floor(r.seed * 1e9) ^ 0x7f4a7c15) >>> 0);
      if (RF() < 0.55) {
        const ring = r.rings[0], sg = Math.sign(areaOf(ring)) || 1;
        for (let i = 0; i < ring.length; i++) {
          const bv = bOf(0, i);
          if (bv[1] < 0 || bv[0] < 3) continue;
          const [nb, bay, raise] = bv;
          const a = ring[i], c = ring[(i + 1) % ring.length];
          const dx = c[0] - a[0], dz = c[1] - a[1], len = Math.hypot(dx, dz);
          const nx = (sg > 0 ? dz : -dz) / len, nz = (sg > 0 ? -dx : dx) / len;
          const fwd = dx * nz - dz * nx >= 0;
          const P = (u) => { const t = fwd ? u / len : 1 - u / len; return [a[0] + dx * t, a[1] + dz * t]; };
          const tx = (fwd ? dx : -dx) / len, tz = (fwd ? dz : -dz) / len;
          const bw = len / nb, b0 = bay < nb / 2 ? nb - 2 : 0;
          const fhh = r.fh, gh = fhh + raise, floors = [];
          for (let y = gh; y + 2.7 < r.yA - 1.0; y += fhh) floors.push(y);
          if (floors.length >= 2) fireEscape(P, nx, nz, tx, tz, b0 * bw + 0.15, (b0 + 2) * bw - 0.15, floors);
          break;
        }
      }
    }
  }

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
  const add = (buf, mat, { cast = false, receive = true, order = 0 } = {}) => {
    if (buf.empty) return null;
    const mesh = new THREE.Mesh(buf.geometry(), mat);
    mesh.castShadow = cast; mesh.receiveShadow = receive;
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = order;
    group.add(mesh);
    return mesh;
  };
  add(B.fac, M.fac, { cast: true });
  add(B.roofs, M.roof, { cast: true });
  add(B.mech, M.mech, { cast: true });
  add(B.trim, M.stoop, { cast: true });
  add(B.fe, M.fe, { cast: true });
  add(B.pad, M.pad);
  if (beacons.length) {
    const bm = new THREE.InstancedMesh(beaconGeo(), M.beacon, beacons.length);
    const m4 = new THREE.Matrix4();
    beacons.forEach((b, i) => bm.setMatrixAt(i, m4.makeTranslation(b[0], b[1], b[2])));
    bm.computeBoundingSphere(); group.add(bm);
  }
  // 바닥에 붙은 것들은 깊이를 쓰지 않고 순서대로 덮어 그려요 (차도는 그보다 낮게, 깊이를 써서)
  const GROUND = ['water', 'grass', 'wood', 'sand', 'pitch', 'track', 'rail', 'plaza', 'path', 'flush', 'whiteFlush', 'sidewalk', 'tactile', 'curbTop', 'pit'];
  GROUND.forEach((k, i) => add(B[k], M[k], { order: -9 + i * 0.1 }));
  for (const k of ['asphalt', 'white', 'yellow', 'blue']) add(B[k], M[k]);
  add(B.curb, M.curb);

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s3 = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  const chunks = [];
  const inst = (geo, mat, list, setM, { cast = true, receive = true, colors = null, kind = null } = {}) => {
    if (!list.length) return null;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((it, i) => { setM(it, m4); im.setMatrixAt(i, m4); if (colors) im.setColorAt(i, colors(it, col)); });
    im.castShadow = cast; im.receiveShadow = receive;
    im.computeBoundingSphere(); group.add(im);
    if (kind) { const c = im.boundingSphere.center; chunks.push({ mesh: im, x: c.x, z: c.z, r: im.boundingSphere.radius, kind, cast }); }
    return im;
  };
  // 많은 것(나무·주차 차량)은 약 500m 칸으로 나눠서, 멀리 있는 칸은 화면에서 빼요
  const CH = 480;
  const byChunk = (list, xz, size = CH) => {
    const m = new Map();
    list.forEach((it) => { const [x, z] = xz(it); const k = gk(Math.floor(x / size), Math.floor(z / size)); let l = m.get(k); if (!l) m.set(k, (l = [])); l.push(it); });
    return [...m.values()];
  };
  // 나무: 가지 친 나무 모양 여러 가지 + 늘푸른나무. 잎 색은 오늘 계절대로 (O.season)
  const crowns = [];
  if (trees.length) {
    const tg = treeGeoms();
    const season = O.season || 'summer';
    const east = O.region === 'kr' || O.region === 'jp';
    const kinds = [...tg.street.map((g) => ({ g, list: [] })), ...tg.park.map((g) => ({ g, list: [] })), { g: tg.pine[0], list: [] }];
    const PINE = kinds.length - 1;
    trees.forEach((t, i) => {
      const r = R();
      let k;
      if (i < parkTrees) k = r < (east ? 0.3 : 0.15) ? PINE : 3 + (r < 0.6 ? 0 : 1);
      else k = Math.floor(r * 3);
      kinds[k].list.push(t);
    });
    kinds.forEach(({ g, list: all }) => {
      if (!all.length) return;
      for (const list of byChunk(all, (t) => t)) {
        const its = list.map(([x, z, k]) => {
          q.setFromAxisAngle(up, R() * 6.28);
          return [new THREE.Matrix4().compose(v.set(x, 0, z), q, s3.set(k, k * (0.9 + R() * 0.25), k)), [R(), R(), R()]];
        });
        // 가까운 칸은 잔가지까지, 먼 칸은 굵은 가지만 (reality.js updateChunks 가 바꿔 보여줘요)
        if (g.trunkLite) {
          inst(g.trunk, M.trunk, its, ([m], o) => o.copy(m), { kind: 'treeNear' });
          inst(g.trunkLite, M.trunk, its, ([m], o) => o.copy(m), { kind: 'treeFar' });
        } else inst(g.trunk, M.trunk, its, ([m], o) => o.copy(m), { kind: 'tree' });
        const cm = inst(g.crown, g.evergreen ? M.leafEver : M.leaf, its, ([m], o) => o.copy(m), { colors: ([, rr], o) => leafColor(season, east, g.evergreen, rr, o), kind: 'tree' });
        // 계절을 바꾸면 이 난수로 잎 색을 다시 칠해요 (recolorCrowns)
        cm.userData.leaf = { ever: !!g.evergreen, east, rs: its.map(([, rr]) => rr) };
        crowns.push(cm);
      }
    });
  }
  // 가을 낙엽: 길가 나무 둘레 땅(인도·찻길)에 흩어진 잎. 계절 버튼으로 켜고 꺼요 (reality.js setSeason)
  const litter = [];
  if (st.trees.length) {
    const leafG = new THREE.BufferGeometry();
    leafG.setAttribute('position', new THREE.Float32BufferAttribute([-0.085, 0, 0, 0, 0, -0.05, 0.085, 0, 0, 0, 0, 0.05], 3));
    leafG.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    leafG.setIndex([0, 2, 1, 0, 3, 2]);
    const pts = [];
    for (const [tx, tz] of st.trees) {
      for (let i = 0; i < 70; i++) {
        const a = R() * 6.283, d = Math.pow(R(), 0.8) * 5.0;
        const x = tx + Math.cos(a) * d, z = tz + Math.sin(a) * d;
        if (inBld(x, z)) continue;
        const L = st.roadAt(x, z, 0);
        pts.push([x, L && !L.flush ? Y_ROAD + 0.012 : 0.012, z, R()]);
      }
    }
    const lc = [new THREE.Color('#d9a520'), new THREE.Color('#c97a1e'), new THREE.Color('#8a5a2b'), new THREE.Color('#b8902c'), new THREE.Color('#a8461f')];
    for (const list of byChunk(pts, ([x, , z]) => [x, z], 240)) {
      const im = inst(leafG, M.litter, list, ([x, y, z, r], o) => o.compose(v.set(x, y, z), q.setFromAxisAngle(up, r * 40), s3.set(0.8 + r * 0.6, 1, 0.8 + r * 0.6)), { cast: false, colors: ([, , , r], c) => c.copy(lc[Math.floor(r * 997) % lc.length]), kind: 'litter' });
      if (im) { im.visible = O.season === 'autumn'; litter.push(im); }
    }
  }
  if (lamps.length) {
    const lg = lampGeoms();
    const setL = ([x, z, a], o) => o.compose(v.set(x, 0, z), q.setFromAxisAngle(up, a), s3.set(1, 1, 1));
    inst(lg.pole, M.metal, lamps, setL); inst(lg.arm, M.metal, lamps, setL); inst(lg.head, M.lamp, lamps, setL, { cast: false });
  }
  if (st.utils.length) {
    const ug = utilGeoms();
    const setU = ([x, z, a], o) => o.compose(v.set(x, 0, z), q.setFromAxisAngle(up, a), s3.set(1, 1, 1));
    for (const list of byChunk(st.utils, (u) => u)) {
      inst(ug.pole, M.concrete, list, setU, { kind: 'tree' });
      inst(ug.rig, M.metal, list, setU, { cast: false, kind: 'tree' });
      inst(ug.head, M.lamp, list, setU, { cast: false, kind: 'tree' });
    }
  }
  // 전깃줄: 두 점 사이를 살짝 처지게 (포물선 10마디)
  if (st.wires.length) {
    const pos = [];
    for (const [x0, y0, z0, x1, y1, z1, sag] of st.wires) {
      let px = x0, py = y0, pz = z0;
      for (let i = 1; i <= 10; i++) {
        const t = i / 10;
        const x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t, y = y0 + (y1 - y0) * t - 4 * sag * t * (1 - t);
        pos.push(px, py, pz, x, y, z);
        px = x; py = y; pz = z;
      }
    }
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    wg.computeBoundingSphere();
    const wl = new THREE.LineSegments(wg, M.wire);
    wl.matrixAutoUpdate = false;
    group.add(wl);
  }
  // 신호등
  const sg = signalGeoms(), pg = pedGeoms();
  const flat = (x, z, yaw, o) => o.compose(v.set(x, 0, z), q.setFromAxisAngle(up, yaw), s3.set(1, 1, 1));
  inst(sg.pole, M.sigPole, st.poles, ([x, z], o) => o.makeTranslation(x, 0, z));
  inst(sg.arm, M.sigPole, st.arms, ([x, z, a, len], o) => o.compose(v.set(x, 0, z), q.setFromAxisAngle(up, a), s3.set(len, 1, 1)));
  inst(sg.head, M.sigBody, st.heads, ([x, z, yaw], o) => flat(x, z, yaw, o));
  const lampAt = (x, z, yaw, lx, ly, lz, o) => { flat(x, z, yaw, o); return o.multiply(new THREE.Matrix4().makeTranslation(lx, ly, lz)); };
  for (const axis of [0, 1]) {
    const hs = st.heads.filter((h) => h[3] === axis);
    ['r', 'y', 'a', 'g'].forEach((c, ci) => {
      const mat = c === 'a' ? M.sigOff : M.sigLamp[c][axis];
      inst(sg.lamp, mat, hs, ([x, z, yaw], o) => lampAt(x, z, yaw, sg.lampX[ci], sg.lampY, sg.lampZ, o), { cast: false, receive: false });
    });
    const ps = st.peds.filter((h) => h[3] === axis);
    inst(pg.lamp, M.pedLamp.r[axis], ps, ([x, z, yaw], o) => lampAt(x, z, yaw, 0, pg.redY, pg.lampZ, o), { cast: false, receive: false });
    inst(pg.lamp, M.pedLamp.g[axis], ps, ([x, z, yaw], o) => lampAt(x, z, yaw, 0, pg.greenY, pg.lampZ, o), { cast: false, receive: false });
  }
  inst(pg.pole, M.sigPole, st.peds, ([x, z, yaw], o) => flat(x, z, yaw, o));
  inst(pg.box, M.sigBody, st.peds, ([x, z, yaw], o) => flat(x, z, yaw, o));
  // 길가에 세워 둔 차
  // 주차 차: 먼 모델은 칸마다 한꺼번에 그리고, 가까운 차는 reality.js가 자세한 모델로 바꿔 그려요
  const parked = [];
  if (st.parked.length) {
    const cg = parkedCarGeoms();
    const setC = ([x, y, z, yaw], o) => o.compose(v.set(x, y, z), q.setFromAxisAngle(up, yaw), s3.set(1, 1, 1));
    for (const all of byChunk(st.parked, ([x, , z]) => [x, z])) {
      cg.far.forEach((g, t) => {
        const list = all.filter((c) => carTypeOf(c[4]) === t);
        const body = inst(g.body, M.carPaint, list, setC, { colors: ([, , , , h], c) => c.set(PARK_COLORS[h % PARK_COLORS.length]), kind: 'car' });
        if (!body) return;
        // 유리·바퀴는 차체와 같은 위치 버퍼를 함께 써요 (가까운 차를 숨길 때 한 번만 고치면 돼요)
        for (const [geo, mat] of [[g.glassLit, M.carGlass], [g.trim, M.carTire], [g.blob, M.carShadow]]) {
          const im = new THREE.InstancedMesh(geo, mat, list.length);
          im.instanceMatrix = body.instanceMatrix; im.boundingSphere = body.boundingSphere;
          im.castShadow = false; im.receiveShadow = mat !== M.carShadow; group.add(im);
          if (mat === M.carShadow) im.renderOrder = 10;
          chunks.push({ mesh: im, x: body.boundingSphere.center.x, z: body.boundingSphere.center.z, r: body.boundingSphere.radius, kind: 'car', cast: false });
        }
        list.forEach(([x, y, z, yaw, h], i) => parked.push({ x, y, z, yaw, t, color: PARK_COLORS[h % PARK_COLORS.length], mesh: body, i }));
      });
    }
  }
  // 가로수 둘레 낮은 쇠 울타리 (비상계단과 같은 난간 무늬)
  for (const [gx, gz, yaw] of st.guards) {
    const c = Math.cos(yaw), sn = Math.sin(yaw), h = 0.62, H = 0.46;
    const P = [[-h, -h], [h, -h], [h, h], [-h, h]].map(([a, b]) => [gx + a * c + b * sn, gz - a * sn + b * c]);
    for (let i = 0; i < 4; i++) {
      const a = P[i], b = P[(i + 1) % 4];
      const nx = b[1] - a[1], nz = a[0] - b[0];
      B.fe.v(a[0], 0, a[1], nx, 0, nz, 0, 0.7); B.fe.v(b[0], 0, b[1], nx, 0, nz, 0.8, 0.7); B.fe.v(b[0], H, b[1], nx, 0, nz, 0.8, 0.98);
      B.fe.v(a[0], 0, a[1], nx, 0, nz, 0, 0.7); B.fe.v(b[0], H, b[1], nx, 0, nz, 0.8, 0.98); B.fe.v(a[0], H, a[1], nx, 0, nz, 0, 0.98);
    }
  }
  // 길가 소품 (소화전·쓰레기통·표지판·볼라드·맨홀·자전거 거치대·화분)
  if (st.props.length) {
    const pg = propGeoms();
    const kinds = new Map();
    for (const it of st.props) { let l = kinds.get(it[3]); if (!l) kinds.set(it[3], (l = [])); l.push(it); }
    const setP = ([x, z, yaw, , y], o) => o.compose(v.set(x, y || 0, z), q.setFromAxisAngle(up, yaw), s3.set(1, 1, 1));
    for (const [k, all] of kinds) {
      for (const list of byChunk(all, (it) => it, 240)) inst(pg[k], k === 'man' ? M.manhole : k.startsWith('planter') ? M.stoop : M.prop, list, setP, { cast: k !== 'man', kind: 'prop' });
    }
  }
  // 현관 계단과 난간
  if (stoops.length) {
    const byK = new Map();
    for (const it of stoops) { let l = byK.get(it[3]); if (!l) byK.set(it[3], (l = [])); l.push(it); }
    const setS = ([x, z, yaw], o) => o.compose(v.set(x, 0, z), q.setFromAxisAngle(up, yaw), s3.set(1, 1, 1));
    for (const [k, all] of byK) {
      const g = stoopGeoms(k);
      for (const list of byChunk(all, (it) => it, 240)) inst(g, M.stoop, list, setS, { colors: ([, , , , c], o) => o.set(STOOP_COLORS[c]), kind: 'prop' });
    }
  }
  // 처마 까치발 (가까운 칸만): 앞면·옆면·밑면, 밝기는 꼭짓점 색으로 (옆 0.8, 밑 0.62)
  if (brackets.length) {
    const g = bracketGeom();
    const setB = ([x, z, yaw, y, dd], o) => o.compose(v.set(x, y, z), q.setFromAxisAngle(up, yaw), s3.set(1, 1, dd));
    for (const list of byChunk(brackets, (it) => it, 160)) inst(g, M.stoop, list, setB, { cast: false, colors: (it, c) => c.copy(it[5]), kind: 'trim' });
  }
  // 가로등 불빛 위치 (밤에 점광원 배치용): 팔 끝 방향
  const lampPts = lamps.map(([x, z, a]) => [x - Math.sin(a) * 1.45, z - Math.cos(a) * 1.45]).concat(st.utils.map(([x, z, a]) => [x - Math.sin(a) * 1.1, z - Math.cos(a) * 1.1]));
  return { group, lines, names, lamps: lampPts, blds, labels, chunks, signs, parked, crowns, litter };
}
