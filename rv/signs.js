// 1층 가게 간판: 지도에 있는 실제 가게 이름(OSM)만 써서, 길을 바라보는 건물 벽에 붙여요
// (없는 가게 이름을 지어내지 않아요. 상표 모양은 흉내 내지 않고 종류별 색만 써요)
import * as THREE from '../vendor/three/three.module.js'; // 워커에서도 읽히게 (워커는 importmap 을 못 써요)
import { pointInRing, areaOf } from './geom.js?v=26';

const KINDS = {
  cafe: ['#2f5d50', 3], fast_food: ['#c8551f', 3], restaurant: ['#a8322d', 2], bar: ['#6a2350', 1], beer: ['#7a4a12', 1],
  bakery: ['#9b5a2c', 2], ice_cream: ['#d46a8f', 1], bank: ['#1f3a7a', 3], pharmacy: ['#2c7a3a', 3], hospital: ['#13806e', 2],
  dentist: ['#13806e', 1], doctors: ['#13806e', 1], hairdresser: ['#7d3c98', 1], shop: ['#2d4f8a', 2], grocery: ['#1d7a46', 3],
  clothing_store: ['#38434f', 1], mobile_phone: ['#2a5db0', 1], optician: ['#45526b', 1], laundry: ['#3b7bbf', 1], books: ['#5b4636', 1],
  cosmetics: ['#b04a74', 1], post: ['#c0392b', 2], cinema: ['#2b2b3a', 2], fuel: ['#2a6f97', 1], alcohol_shop: ['#6e2c4f', 1],
  shoe_shop: ['#3d4652', 1], jewelry: ['#6b5a2a', 1], music: ['#3e3a6e', 1], car: ['#40505e', 1], hotel: ['#3d3b6e', 1],
};
const SKIP_SUB = new Set(['vending_machine', 'atm', 'bicycle_rental', 'parking', 'bus_stop', 'subway_entrance', 'charging_station']);
const AW = 2048, AH = 2048, CW = 256, CH = 64, COLS = AW / CW, ROWS = AH / CH, SLOTS = COLS * ROWS;
const SIGN_H = 0.78; // 간판 높이(m)
const FONT = (px) => `700 ${px}px "Noto Sans KR", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif`;
const yOf = (floor) => (floor === 0 ? 3.45 : 3.3 * floor + 2.2);
let measureCtx = null;

/**
 * @param pois [{p:[x,z], name, cls, sub, rank, level}]
 * @param blds 건물 [{ring, top, bottom, bb}]
 * @param bldsAt (x, z) → 그 칸의 건물 목록
 * @param onRoad (x, z, pad) → 찻길 위인지
 */
export function placeSigns(pois, bldsAt, onRoad, max = 1200) {
  // 1) 고르기: 같은 이름은 한 번만, 종류 가중치와 중요도 순으로
  const seen = new Set();
  const cand = [];
  for (const q of pois) {
    const k = KINDS[q.cls];
    if (!k || SKIP_SUB.has(q.sub)) continue;
    const key = q.name + '@' + Math.round(q.p[0] / 30) + ',' + Math.round(q.p[1] / 30);
    if (seen.has(key)) continue;
    seen.add(key);
    cand.push({ ...q, color: k[0], score: (q.rank || 100) / k[1] });
  }
  cand.sort((a, b) => a.score - b.score);

  // 2) 건물 벽 찾기: 가게가 든 건물에서 찻길을 바라보는 벽
  const edgeCache = new Map();
  const roadEdges = (b) => {
    if (edgeCache.has(b)) return edgeCache.get(b);
    const r = b.ring, s = Math.sign(areaOf(r)) || 1, out = [];
    for (let i = 0; i < r.length; i++) {
      const a = r[i], c = r[(i + 1) % r.length];
      const dx = c[0] - a[0], dz = c[1] - a[1], len = Math.hypot(dx, dz);
      if (len < 2.6) continue;
      const nx = (s > 0 ? dz : -dz) / len, nz = (s > 0 ? -dx : dx) / len; // 바깥쪽
      const mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2;
      let road = 0;
      for (const k of [2.5, 5, 8, 12, 16]) if (onRoad(mx + nx * k, mz + nz * k, 0.3)) { road = k; break; }
      if (!road) continue;
      out.push({ a, c, i, len, nx, nz, ux: dx / len, uz: dz / len, road, used: [[], [], []], b });
    }
    edgeCache.set(b, out);
    return out;
  };
  const findBld = (x, z) => {
    let best = null, bd = 14;
    for (const b of bldsAt(x, z)) {
      if (b.bottom > 2 || b.top < 3.5) continue;
      if (pointInRing(x, z, b.ring)) return b;
      // 가까운 건물 (가게 점이 건물 밖에 찍힌 경우)
      const r = b.ring;
      for (let i = 0; i < r.length; i++) {
        const a = r[i], c = r[(i + 1) % r.length];
        const dx = c[0] - a[0], dz = c[1] - a[1], l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
        const d = Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z);
        if (d < bd) { bd = d; best = b; }
      }
    }
    return best;
  };

  const placed = [];
  if (!measureCtx) {
    // 워커에서는 OffscreenCanvas, 그것도 없으면 글자 수로 어림해요
    const cv = typeof document !== 'undefined' ? document.createElement('canvas') : typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(8, 8) : null;
    measureCtx = (cv && cv.getContext('2d')) || { font: '', measureText: (t) => ({ width: [...t].length * 40 }) };
  }
  const g = measureCtx;
  g.font = FONT(38);
  for (const q of cand) {
    if (placed.length >= max) break;
    const b = findBld(q.p[0], q.p[1]);
    if (!b) continue;
    const edges = roadEdges(b);
    if (!edges.length) continue;
    // 가까운 찻길을 보는 벽 중 가게에서 가까운 것
    let e = null, es = 1e9;
    for (const E of edges) {
      const dx = E.c[0] - E.a[0], dz = E.c[1] - E.a[1];
      const t = Math.max(0, Math.min(1, ((q.p[0] - E.a[0]) * dx + (q.p[1] - E.a[1]) * dz) / (E.len * E.len)));
      const d = Math.hypot(E.a[0] + dx * t - q.p[0], E.a[1] + dz * t - q.p[1]);
      const sc = d + E.road * 0.6;
      if (sc < es) { es = sc; e = E; }
    }
    // 간판 크기 (글자 길이에 맞춤)
    let name = q.name.trim();
    if (name.length > 14) name = name.slice(0, 14);
    const tw = g.measureText(name).width;
    const px = Math.min(CW - 4, Math.max(96, tw + 30));
    const w = (px / CH) * SIGN_H;
    if (w > e.len - 0.4) continue;
    // 벽 위 자리 (겹치면 위층으로)
    const t0 = (q.p[0] - e.a[0]) * e.ux + (q.p[1] - e.a[1]) * e.uz;
    let floor = q.level >= 2 ? Math.min(2, q.level - 1) : 0, at = -1;
    for (; floor < 3; floor++) {
      const y0 = yOf(floor);
      if (y0 + SIGN_H > b.top - 0.3) break;
      const used = e.used[floor];
      const lo = w / 2 + 0.2, hi = e.len - w / 2 - 0.2;
      let c = Math.max(lo, Math.min(hi, t0));
      for (let tries = 0; tries < 6; tries++) {
        const hit = used.find(([a, z]) => c + w / 2 + 0.25 > a && c - w / 2 - 0.25 < z);
        if (!hit) break;
        c = c < (hit[0] + hit[1]) / 2 ? hit[0] - w / 2 - 0.3 : hit[1] + w / 2 + 0.3;
        if (c < lo || c > hi) { c = -1; break; }
      }
      if (c >= 0 && !used.some(([a, z]) => c + w / 2 + 0.25 > a && c - w / 2 - 0.25 < z)) { at = c; used.push([c - w / 2, c + w / 2]); break; }
    }
    if (at < 0) continue;
    // 이 벽 1층은 가게로 그려요 (facade.js)
    if (!b.shop) b.shop = new Set();
    b.shop.add(e.i);
    placed.push({
      name, color: q.color, px, w, y: yOf(floor),
      x: e.a[0] + e.ux * at + e.nx * 0.12, z: e.a[1] + e.uz * at + e.nz * 0.12, nx: e.nx, nz: e.nz,
    });
  }
  return placed;
}

/** 카메라 근처 간판만 글자를 그려서 보여 주는 판 (한 장의 글자 그림에 최대 256개) */
export class SignBoard {
  constructor() {
    this.cv = document.createElement('canvas'); this.cv.width = AW; this.cv.height = AH;
    this.g = this.cv.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.cv);
    this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 8;
    this.mat = new THREE.MeshStandardMaterial({ map: this.tex, emissiveMap: this.tex, emissive: '#ffffff', emissiveIntensity: 0.16, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(SLOTS * 12); this.uv = new Float32Array(SLOTS * 8); this.nor = new Float32Array(SLOTS * 12);
    const idx = [];
    for (let i = 0; i < SLOTS; i++) idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2).setUsage(THREE.DynamicDrawUsage));
    geo.setIndex(idx);
    geo.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false; this.mesh.receiveShadow = true;
    this.slots = new Map(); // 간판 → 칸 번호
    this.free = [...Array(SLOTS).keys()].reverse();
    this.at = null;
  }
  clear() { this.slots.clear(); this.free = [...Array(SLOTS).keys()].reverse(); this.mesh.geometry.setDrawRange(0, 0); this.at = null; }
  /** all: 불러온 타일들의 간판 목록들, (x, z): 카메라가 보는 곳 */
  update(all, x, z, force) {
    if (!force && this.at && Math.hypot(this.at[0] - x, this.at[1] - z) < 40) return;
    this.at = [x, z];
    const near = [];
    for (const list of all) for (const s of list) { const d = Math.hypot(s.x - x, s.z - z); if (d < 420) near.push([d, s]); }
    near.sort((a, b) => a[0] - b[0]);
    const want = new Set(near.slice(0, SLOTS).map((n) => n[1]));
    for (const [s, k] of this.slots) if (!want.has(s)) { this.slots.delete(s); this.free.push(k); }
    const g = this.g;
    let drawn = 0;
    for (const s of want) {
      if (this.slots.has(s)) continue;
      const k = this.free.pop();
      this.slots.set(s, k);
      const x0 = (k % COLS) * CW, y0 = ((k / COLS) | 0) * CH;
      g.clearRect(x0, y0, CW, CH);
      g.fillStyle = s.color; g.beginPath(); g.roundRect(x0 + 1, y0 + 2, s.px - 2, CH - 4, 6); g.fill();
      g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 2; g.beginPath(); g.roundRect(x0 + 4, y0 + 5, s.px - 8, CH - 10, 4); g.stroke();
      let fs = 38; g.font = FONT(fs);
      while (fs > 18 && g.measureText(s.name).width > s.px - 22) { fs -= 2; g.font = FONT(fs); }
      g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(s.name, x0 + s.px / 2, y0 + CH / 2 + 2);
      drawn++;
    }
    if (drawn) this.tex.needsUpdate = true;
    // 판 위치
    let i = 0;
    for (const [s, k] of this.slots) {
      const x0 = (k % COLS) * CW, y0 = ((k / COLS) | 0) * CH;
      const u0 = x0 / AW, u1 = (x0 + s.px) / AW, v0 = 1 - (y0 + CH) / AH, v1 = 1 - y0 / AH;
      const rx = s.nz, rz = -s.nx, hw = s.w / 2, ya = s.y, yb = s.y + SIGN_H;
      const P = [[s.x - rx * hw, ya, s.z - rz * hw], [s.x + rx * hw, ya, s.z + rz * hw], [s.x + rx * hw, yb, s.z + rz * hw], [s.x - rx * hw, yb, s.z - rz * hw]];
      const U = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
      for (let j = 0; j < 4; j++) {
        this.pos.set(P[j], (i * 4 + j) * 3); this.nor.set([s.nx, 0, s.nz], (i * 4 + j) * 3); this.uv.set(U[j], (i * 4 + j) * 2);
      }
      i++;
    }
    const geo = this.mesh.geometry;
    geo.attributes.position.needsUpdate = true; geo.attributes.normal.needsUpdate = true; geo.attributes.uv.needsUpdate = true;
    geo.setDrawRange(0, i * 6);
  }
  dispose() { this.tex.dispose(); this.mat.dispose(); this.mesh.geometry.dispose(); }
}
