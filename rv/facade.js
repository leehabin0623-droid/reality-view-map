// 건물 외벽을 사진 없이 코드로 그려요.
// 벽마다 건물 종류·층 높이·벽 길이를 넘겨 주면, 화면의 점 하나하나에서
// 창문 자리, 벽돌·타일·돌 무늬, 움푹 들어간 창틀, 창 안쪽 방, 유리에 비친 하늘을 계산해요.
import * as THREE from '../vendor/three/three.module.js'; // 워커에서도 읽히게 (워커는 importmap 을 못 써요)

export const ST = { GLASS: 0, OFFICE: 1, APT: 2, VILLA: 3, BRICK: 4, STUCCO: 5, STONE: 6, SHOP: 7 };

// 종류별 벽 색 (sRGB)
const PAL = [
  ['#7f97a6', '#6f8a99', '#8b9ba6', '#5f7684', '#93a6b1', '#6b7f73'],
  ['#d9d6cf', '#c9c5bc', '#e4e1da', '#b9b6af', '#cfc8bb', '#a9adb1'],
  ['#eeebe4', '#f3f0ea', '#e6e2d8', '#ece6dc'],
  ['#b5715a', '#a8664f', '#c9a07c', '#d8c2a2', '#8f5a46', '#c4b29a', '#e0d8cc'],
  ['#8e3f2c', '#7c3a2b', '#9a4a35', '#6e3326', '#a35a42', '#874431', '#5e3a2f', '#93503b'],
  ['#e8dcc6', '#efe6d6', '#e2d2b8', '#d9cdb8', '#f1ebe0', '#e5d6c3', '#d7c3a6'],
  ['#cfc3ad', '#c2b59c', '#d8cdb8', '#b8ad98', '#a59e93'],
  ['#d6d3cd', '#c7c9cc', '#e0dcd2', '#b7b2a8', '#cdd2d6', '#a8acb0']
];
// 종류별 층 높이(m)
const FLOOR_H = [3.9, 3.6, 2.8, 2.8, 3.3, 3.0, 3.8, 3.4];

/** 지역과 건물 모양으로 종류 고르기. r: 0..1 난수, slab: 길쭉한 판상형인지 */
export function pickStyle(reg, top, area, slab, r) {
  if (reg === 'kr') {
    if (top > 60) return slab && r < 0.75 ? ST.APT : r < 0.6 ? ST.GLASS : ST.OFFICE;
    if (top > 24) return slab ? ST.APT : r < 0.3 ? ST.GLASS : r < 0.7 ? ST.OFFICE : ST.SHOP;
    if (top > 15) return r < 0.5 ? ST.SHOP : r < 0.8 ? ST.OFFICE : ST.VILLA;
    return area > 700 ? (r < 0.6 ? ST.SHOP : ST.OFFICE) : r < 0.62 ? ST.VILLA : ST.SHOP;
  }
  if (reg === 'jp') {
    if (top > 60) return r < 0.6 ? ST.GLASS : ST.OFFICE;
    if (top > 20) return slab && r < 0.5 ? ST.APT : r < 0.55 ? ST.OFFICE : ST.SHOP;
    return r < 0.55 ? ST.STUCCO : ST.SHOP;
  }
  if (reg === 'us') {
    if (top > 60) return r < 0.6 ? ST.GLASS : r < 0.85 ? ST.OFFICE : ST.STONE;
    if (top > 26) return r < 0.4 ? ST.BRICK : r < 0.7 ? ST.STONE : ST.OFFICE;
    return r < 0.72 ? ST.BRICK : r < 0.86 ? ST.STONE : ST.STUCCO;
  }
  if (reg === 'eu') {
    if (top > 50) return r < 0.6 ? ST.GLASS : ST.OFFICE;
    if (top > 24) return r < 0.5 ? ST.STONE : r < 0.8 ? ST.STUCCO : ST.OFFICE;
    return r < 0.55 ? ST.STUCCO : r < 0.8 ? ST.BRICK : ST.STONE;
  }
  if (top > 50) return r < 0.6 ? ST.GLASS : ST.OFFICE;
  if (top > 20) return r < 0.6 ? ST.OFFICE : ST.STUCCO;
  return r < 0.5 ? ST.STUCCO : ST.SHOP;
}

/** 지역 이름 (건물 종류 고르기용) */
export function regionOf([lng, lat], kr, jp) {
  if (kr) return 'kr';
  if (jp) return 'jp';
  if (lng > -170 && lng < -52 && lat > 14 && lat < 60) return 'us';
  if (lng > -12 && lng < 42 && lat > 34 && lat < 72) return 'eu';
  return 'other';
}

const _c = new THREE.Color(), _t = new THREE.Color();
const CSS = /^(#[0-9a-f]{3,8}|[a-z]+)$/i;
/** 벽 색을 숫자 하나로 (0xRRGGBB, sRGB. 셰이더에서 다시 풀어요). colour: OSM 색 태그 */
export function wallColor(style, seed, colour) {
  const p = PAL[style];
  _c.set(p[Math.floor(seed * 997) % p.length]);
  if (colour && CSS.test(colour.trim())) {
    _t.copy(_c);
    _t.setStyle(colour.trim(), THREE.SRGBColorSpace); // 모르는 이름이면 그대로 둬요
    _c.lerp(_t, 0.65); // 태그 색이 너무 원색이면 조금 누그러뜨려요
  }
  return _c.getHex();
}

export function floorHeight(style, seed) { return FLOOR_H[style] * (0.95 + seed * 0.1); }

/** 외벽 정점 버퍼: 위치, 법선, (벽 위 가로 m, 높이 m), 건물 정보, 벽 정보 */
const NO_B = [0, -2, 0];
// 늘어나는 Float32Array 들 (rv/geom.js 의 Buf 와 같은 방식: 결과는 같고 더 빨라요)
const FB_SIZES = { p: 3, n: 3, u: 2, f: 4, s: 3, b: 3 };
export class FBuf {
  constructor() {
    this.k = 0; this.cap = 192;
    for (const [a, sz] of Object.entries(FB_SIZES)) this[a] = new Float32Array(this.cap * sz);
  }
  get empty() { return !this.k; }
  // a→b 벽 한 장. ua/ub: 그 끝의 가로 위치(m). F: [종류, 난수, 층높이, 꼭대기], S: [벽 길이, 가게, 색]
  // Bv: [창 칸 수(0이면 셰이더가 정함), 문 칸(-2 셰이더가 정함, -1 없음), 1층을 올린 높이(m, 현관 계단)]
  quad(a, b, y0, y1, nx, nz, ua, ub, F, S, Bv = NO_B) {
    if (this.k + 6 > this.cap) {
      const cap = Math.max(this.cap * 2, this.k + 6);
      for (const [a2, sz] of Object.entries(FB_SIZES)) { const nb = new Float32Array(cap * sz); nb.set(this[a2]); this[a2] = nb; }
      this.cap = cap;
    }
    // 점 순서: A0 B0 B1 A0 B1 A1
    const ax = a[0], az = a[1], bx = b[0], bz = b[1], k = this.k;
    const P = [ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y0, az, bx, y1, bz, ax, y1, az];
    const U = [ua, y0, ub, y0, ub, y1, ua, y0, ub, y1, ua, y1];
    this.p.set(P, k * 3); this.u.set(U, k * 2);
    const n = this.n, f = this.f, s = this.s, bb = this.b;
    for (let i = 0; i < 6; i++) {
      const v = k + i;
      n[v * 3] = nx; n[v * 3 + 1] = 0; n[v * 3 + 2] = nz;
      f[v * 4] = F[0]; f[v * 4 + 1] = F[1]; f[v * 4 + 2] = F[2]; f[v * 4 + 3] = F[3];
      s[v * 3] = S[0]; s[v * 3 + 1] = S[1]; s[v * 3 + 2] = S[2];
      bb[v * 3] = Bv[0]; bb[v * 3 + 1] = Bv[1]; bb[v * 3 + 2] = Bv[2];
    }
    this.k = k + 6;
  }
  geometry() {
    const g = new THREE.BufferGeometry(), k = this.k;
    const at = (a, sz) => new THREE.BufferAttribute(this[a].slice(0, k * sz), sz);
    g.setAttribute('position', at('p', 3));
    g.setAttribute('normal', at('n', 3));
    g.setAttribute('uv', at('u', 2));
    g.setAttribute('aF', at('f', 4));
    g.setAttribute('aS', at('s', 3));
    g.setAttribute('aB', at('b', 3));
    g.computeBoundingSphere();
    return g;
  }
}

/* ---------------- 셰이더 ---------------- */
const U = {
  fSkyH: { value: new THREE.Vector3(2.2, 2.4, 2.6) },
  fSkyZ: { value: new THREE.Vector3(0.55, 0.8, 1.35) },
  fBld: { value: new THREE.Vector3(0.45, 0.47, 0.5) },
  fGnd: { value: new THREE.Vector3(0.25, 0.25, 0.25) },
  fAmb: { value: 0.45 }, // 낮에 창 안쪽 방이 보이는 밝기
  fLit: { value: 0.35 }, // 불 켜진 방 밝기
  fLitP: { value: 0.35 }, // 불 켜진 방 비율
  fShop: { value: 0.5 } // 가게·로비 안 밝기
};
const TIME_U = {
  day: { skyH: [2.2, 2.4, 2.6], skyZ: [0.55, 0.8, 1.35], bld: [0.22, 0.2, 0.19], gnd: [0.12, 0.12, 0.12], amb: 0.028, lit: 0.08, litP: 0.3, shop: 0.4 },
  sunset: { skyH: [1.9, 1.15, 0.7], skyZ: [0.35, 0.4, 0.62], bld: [0.18, 0.15, 0.14], gnd: [0.1, 0.08, 0.07], amb: 0.03, lit: 0.55, litP: 0.75, shop: 0.6 },
  night: { skyH: [0.035, 0.045, 0.08], skyZ: [0.01, 0.015, 0.032], bld: [0.025, 0.025, 0.035], gnd: [0.02, 0.02, 0.025], amb: 0.0, lit: 0.65, litP: 1.0, shop: 0.55 }
};
export function setFacadeTime(k) {
  const t = TIME_U[k] || TIME_U.day;
  U.fSkyH.value.fromArray(t.skyH); U.fSkyZ.value.fromArray(t.skyZ); U.fBld.value.fromArray(t.bld); U.fGnd.value.fromArray(t.gnd);
  U.fAmb.value = t.amb; U.fLit.value = t.lit; U.fLitP.value = t.litP; U.fShop.value = t.shop;
}

const VERT_PARS = /* glsl */`
attribute vec4 aF;
attribute vec3 aS;
attribute vec3 aB;
flat varying vec4 vF;
flat varying vec3 vS;
flat varying vec3 vB;
flat varying vec3 vWN;
varying vec2 vM;
varying vec3 vWP;
`;
const VERT_MAIN = /* glsl */`
vF = aF; vS = aS; vB = aB; vM = uv;
vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;
vWN = normalize(mat3(modelMatrix) * objectNormal);
`;

const FRAG_PARS = /* glsl */`
uniform vec3 fSkyH, fSkyZ, fBld, fGnd;
uniform float fAmb, fLit, fLitP, fShop;
flat varying vec4 vF;
flat varying vec3 vS;
flat varying vec3 vB;
flat varying vec3 vWN;
varying vec2 vM;
varying vec3 vWP;

float fh2(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float fh1(float n) { return fh2(vec2(n, n * 1.618)); }
float fnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(fh2(i), fh2(i + vec2(1, 0)), f.x), mix(fh2(i + vec2(0, 1)), fh2(i + vec2(1, 1)), f.x), f.y); }
vec3 fUnpack(float c) { float r = floor(c / 65536.0); float g = floor((c - r * 65536.0) / 256.0); float b = c - r * 65536.0 - g * 256.0;
  return pow(vec3(r, g, b) / 255.0, vec3(2.2)); }
// 사각형 안쪽 정도 (가장자리를 화면 점 크기 w 만큼 부드럽게)
float fBox(vec2 p, vec2 a, vec2 b, float w) {
  vec2 s = smoothstep(a - w, a + w, p) * (1.0 - smoothstep(b - w, b + w, p));
  return s.x * s.y;
}

// 유리에 비친 모습: 하늘, 맞은편 건물 지붕선, 바닥
vec3 fRefl(vec3 R, float sd, float y) {
  if (R.y < 0.0) return fGnd * (0.7 + 0.3 * smoothstep(-0.6, 0.0, R.y));
  float az = atan(R.x, R.z);
  // 맞은편 건물 높이(m)와 거리 → 비친 지붕선 높이. 낮은 창일수록 맞은편 건물이 크게 비쳐요
  float oppH = 12.0 + 40.0 * fnoise(vec2(az * 4.0 + sd * 40.0, 0.5)) * (0.5 + 0.5 * step(0.3, fnoise(vec2(az * 17.0, sd * 7.0))));
  float sk = clamp((oppH - y) / (18.0 + 0.4 * max(0.0, y)), 0.02, 0.8);
  vec3 sky = mix(fSkyH, fSkyZ, smoothstep(0.0, 0.75, R.y));
  float b = 1.0 - smoothstep(sk - 0.006, sk + 0.006, R.y);
  return mix(sky, fBld * (0.8 + 0.4 * fnoise(vec2(az * 40.0, R.y * 30.0))), b);
}

// 창 안쪽 방 (상자 안을 들여다보듯 계산). o: 유리 위 점(방 좌표), r: 방 안쪽으로 가는 방향, sz: 방 크기
// kind 0 집, 1 사무실, 2 가게, 3 필로티 주차장
vec3 fRoom(vec3 o, vec3 r, vec3 sz, float sd, float lk, float kind) {
  r = vec3(abs(r.x) < 1e-4 ? 1e-4 : r.x, abs(r.y) < 1e-4 ? 1e-4 : r.y, max(r.z, 1e-3));
  o = clamp(o, vec3(0.0), sz);
  vec3 t3 = vec3((r.x > 0.0 ? sz.x - o.x : -o.x) / r.x, (r.y > 0.0 ? sz.y - o.y : -o.y) / r.y, (sz.z - o.z) / r.z);
  float t = min(min(t3.x, t3.y), t3.z);
  vec3 h = o + r * t;
  vec3 wallC = kind > 2.5 ? vec3(0.42, 0.42, 0.42) : mix(vec3(0.78, 0.74, 0.66), vec3(0.66, 0.7, 0.74), fh1(sd * 7.1));
  vec3 c;
  float spot = 0.0;
  if (t == t3.z) {
    c = wallC;
    if (kind < 0.5) { // 집: 가구, 액자
      float fur = step(h.y, 0.8 + 0.5 * fh1(sd * 5.3)) * step(0.2, fract(h.x / sz.x + sd));
      c = mix(c, mix(vec3(0.3, 0.22, 0.16), vec3(0.55, 0.5, 0.45), fh1(sd * 2.7)), fur * 0.8);
      vec2 pc = vec2(sz.x * (0.25 + 0.5 * fh1(sd * 3.3)), 1.55);
      c = mix(c, vec3(0.3, 0.36, 0.42), step(abs(h.x - pc.x), 0.32) * step(abs(h.y - pc.y), 0.24) * 0.7);
    } else if (kind < 1.5) { // 사무실: 칸막이
      c = mix(c, vec3(0.5, 0.52, 0.55), step(h.y, 1.2) * 0.6);
    } else if (kind < 2.5) { // 가게: 진열대
      float sh = step(0.12, fract(h.y / 0.45)) * step(h.y, 2.0) * step(0.3, h.y);
      vec3 goods = mix(vec3(0.75, 0.3, 0.25), vec3(0.25, 0.45, 0.7), fh2(floor(h.xy * vec2(3.0, 2.2)) + sd));
      c = mix(c, goods, sh * 0.55);
    }
  } else if (t == t3.y) {
    if (r.y < 0.0) c = kind > 2.5 ? vec3(0.3, 0.3, 0.31) : kind > 0.5 ? vec3(0.42, 0.42, 0.44) : vec3(0.38, 0.27, 0.19);
    else { c = vec3(0.86); spot = exp(-dot(h.xz - vec2(sz.x * 0.5, sz.z * 0.4), h.xz - vec2(sz.x * 0.5, sz.z * 0.4)) * 0.35); }
  } else c = wallC * 0.82;
  float fall = exp(-h.z * (kind > 1.5 ? 0.06 : 0.16));
  vec3 lc = kind > 0.5 && kind < 2.5 ? vec3(0.92, 0.96, 1.0) : mix(vec3(1.0, 0.74, 0.46), vec3(1.0, 0.86, 0.66), fh1(sd * 9.7));
  vec3 day = c * fAmb * fall;
  vec3 night = c * lc * lk * (0.45 + 0.55 * fall + 1.5 * spot);
  return day + night;
}

// 벽 재질 무늬: 0 칠, 1 벽돌, 2 타일, 3 돌, 4 패널, 5 미장. H: 높이(오목한 줄눈) - 법선 계산용
vec3 fWall(int m, vec2 p, vec3 base, float sd, float fw, inout float H, inout float rough) {
  vec3 c = base;
  if (m >= 1 && m <= 4) {
    // 줄눈 있는 무늬: 벽돌, 타일, 돌, 패널. bs: 한 장 크기(m), jw: 줄눈 폭(m), sh: 줄마다 어긋남
    vec2 bs = m == 1 ? vec2(0.225, 0.075) : m == 2 ? vec2(0.24, 0.065) : m == 3 ? vec2(0.9, 0.42) : vec2(1.2, 0.6);
    float jw = m == 1 ? 0.0055 : m == 2 ? 0.006 : m == 3 ? 0.006 : 0.008;
    float sh = m == 1 || m == 2 ? 0.5 : m == 3 ? 0.37 : 0.0;
    vec2 q = p / bs;
    float row = floor(q.y);
    q.x += mod(row, 2.0) * sh;
    vec2 id = floor(q), f = fract(q);
    // 화면 점이 무늬보다 크면 평균 색으로 (반짝이는 물결무늬 막기)
    float aa = smoothstep(bs.y * 0.08, bs.y * 0.3, fw);
    float dj = min(min(f.x, 1.0 - f.x) * bs.x, min(f.y, 1.0 - f.y) * bs.y);
    float inB = smoothstep(jw - fw, jw + fw, dj);
    float v = fh2(id + sd * 31.0);
    vec3 bc = m == 1 ? base * (0.72 + 0.5 * v) * mix(vec3(1.0), vec3(0.9, 1.05, 1.12), step(0.86, fh2(id * 1.7 + sd))) : m == 2 ? base * (0.92 + 0.14 * v) : m == 3 ? base * (0.9 + 0.16 * v) * (0.94 + 0.12 * fnoise(p * 3.0)) : base * (0.95 + 0.08 * v);
    vec3 mort = m == 1 ? vec3(0.3, 0.28, 0.25) : m == 2 ? base * 0.75 + 0.15 : m == 3 ? base * 0.7 : base * 0.72;
    float jf = 2.0 * jw / bs.y + 2.0 * jw / bs.x; // 줄눈이 차지하는 비율 (평균 색용)
    vec3 avg = mix(base, mort, jf);
    c = mix(mix(mort, bc, inB), avg, aa);
    H = mix(inB, 0.5, aa);
    rough = m == 1 ? 0.92 : m == 2 ? 0.45 : m == 3 ? 0.85 : 0.55;
  } else {
    float n = fnoise(p * vec2(1.3, 0.9) + sd * 10.0) * 0.6 + fnoise(p * 7.0) * 0.4 * (1.0 - smoothstep(0.02, 0.08, fw));
    c = base * (0.93 + 0.1 * n);
    H = m == 5 ? fnoise(p * 23.0) * (1.0 - smoothstep(0.004, 0.02, fw)) * 0.3 : 0.0;
    rough = 0.9;
  }
  return c;
}
`;

// 메인: 재질 색(fAlb), 거칠기(fRough), 오목 높이(fH), 창틀 법선(fNT), 스스로 내는 빛(fEmit)
const FRAG_MAIN = /* glsl */`
vec3 fAlb; float fRough = 0.85; float fH = 0.0; vec3 fNT = vec3(0.0, 0.0, 1.0); float fNTk = 0.0; vec3 fEmit = vec3(0.0); float fGl = 0.0;
{
  int st = int(vF.x + 0.5);
  float sd = vF.y, fhh = vF.z, top = vF.w;
  float L = vS.x;
  bool shop = vS.y > 0.5;
  vec3 base = fUnpack(vS.z);
  float u = vM.x, y = vM.y;
  float fw = max(fwidth(u), fwidth(y)) * 0.6 + 1e-4;
  vec3 V = normalize(cameraPosition - vWP);
  vec3 Nw = vWN;
  vec3 Tw = vec3(Nw.z, 0.0, -Nw.x);
  vec3 vt = vec3(dot(V, Tw), V.y, max(dot(V, Nw), 0.03));
  vec3 Rw = reflect(-V, Nw);

  // 종류별 모양
  float bayW = 2.6, winF = 0.5, sill = 0.9, winH = 1.5, dep = 0.18, F0 = 0.05, roomD = 4.0, litP = 0.5, parH = 0.7, kind = 0.0;
  int mat = 0;
  vec3 frameC = vec3(0.85);
  float r1 = fh1(sd * 3.7), r2 = fh1(sd * 5.9), r3 = fh1(sd * 8.3);
  if (st == 0) { bayW = 1.5; winF = 1.0; sill = 0.0; winH = fhh; dep = 0.03; F0 = 0.22 + 0.2 * r1; roomD = 9.0; litP = 0.6; parH = 1.2; kind = 1.0; mat = 4; frameC = mix(vec3(0.12), vec3(0.55), r2); }
  else if (st == 1) { bayW = 3.0; winF = 0.62 + 0.2 * r1; sill = 0.85; winH = fhh - 1.55; dep = 0.24; F0 = 0.08; roomD = 7.0; litP = 0.55; parH = 1.0; kind = 1.0; mat = r2 < 0.5 ? 4 : 3; frameC = mix(vec3(0.15), vec3(0.6), r3); }
  else if (st == 2) { bayW = 3.3; winF = 0.78; sill = 0.15; winH = 2.15; dep = 0.32; F0 = 0.05; roomD = 5.0; litP = 0.5; parH = 1.3; mat = 0; frameC = vec3(0.9); }
  else if (st == 3) { bayW = 2.6; winF = 0.5 + 0.12 * r1; sill = 1.0; winH = 1.25; dep = 0.18; F0 = 0.05; roomD = 4.0; litP = 0.5; parH = 0.8; mat = r2 < 0.65 ? 2 : 1; frameC = r3 < 0.5 ? vec3(0.88) : vec3(0.3, 0.24, 0.2); }
  else if (st == 4) { bayW = 2.2; winF = 0.47; sill = 0.8; winH = 1.8; dep = 0.2; F0 = 0.04; roomD = 4.5; litP = 0.5; parH = 1.0; mat = 1; frameC = r3 < 0.6 ? vec3(0.9) : vec3(0.08); }
  else if (st == 5) { bayW = 2.6; winF = 0.46 + 0.1 * r1; sill = 0.9; winH = 1.45; dep = 0.16; F0 = 0.04; roomD = 4.0; litP = 0.5; parH = 0.6; mat = 5; frameC = r3 < 0.5 ? vec3(0.9) : vec3(0.36, 0.25, 0.16); }
  else if (st == 6) { bayW = 2.4; winF = 0.5; sill = 0.9; winH = fhh - 1.7; dep = 0.3; F0 = 0.05; roomD = 5.0; litP = 0.5; parH = 1.3; mat = 3; frameC = vec3(0.12); }
  else { bayW = 3.0; winF = 0.82; sill = 0.6; winH = fhh - 1.1; dep = 0.12; F0 = 0.07; roomD = 6.0; litP = 0.6; parH = 0.8; kind = 1.0; mat = r2 < 0.5 ? 4 : 2; frameC = mix(vec3(0.1), vec3(0.5), r3); }
  bayW *= 0.92 + 0.18 * r2;

  // 1층 높이
  float raise = vB.z; // 현관 계단으로 올린 1층 (뉴욕 주택)
  float gh = shop ? 4.5 : st == 3 ? 2.7 : (st == 0 || st == 1) ? max(fhh, 4.4) : fhh + raise;
  // 벽 재질
  float wH = 0.0, wR = 0.85;
  vec3 wallC = fWall(mat, vec2(u, y), base, sd, fw, wH, wR);
  // 아래쪽은 땅에 가까워 어둡고, 비 얼룩이 세로로 흘러요
  wallC *= mix(0.74, 1.0, smoothstep(0.0, 1.3 + 0.9 * fnoise(vec2(u * 0.9, sd * 3.0)), y)) * (1.0 - 0.09 * fnoise(vec2(u * 0.7, y * 0.06 + sd * 9.0)));
  if (st != 0) {
    float farK = 1.0 - smoothstep(0.05, 0.4, fw); // 멀면 잔무늬는 빼요
    // 건물마다 넓게 바랜 곳과 짙은 곳
    wallC *= 0.9 + 0.16 * fnoise(vec2(u * 0.11, y * 0.09) + sd * 7.0);
    // 지붕·난간에서 흘러내린 세로 빗물 자국 (위에서 3~9m)
    float sk = smoothstep(0.5, 0.9, fnoise(vec2(u * 1.7 + sd * 23.0, 0.5)));
    float drop = 3.0 + 6.0 * fnoise(vec2(u * 0.9, sd * 11.0));
    float fromTop = 1.0 - smoothstep(0.0, drop, top - y);
    wallC *= 1.0 - 0.16 * sk * fromTop * (0.6 + 0.4 * fnoise(vec2(u * 6.0, y * 0.5)) * farK);
    // 군데군데 얼룩 (작은 점)
    wallC *= 1.0 - 0.06 * smoothstep(0.62, 0.9, fnoise(vec2(u, y) * 2.3 + sd * 5.0)) * farK;
  }
  fAlb = wallC; fRough = wR; fH = wH;

  // 칸 나누기 (벽 길이에 맞춰 창이 잘리지 않게)
  float nb = vB.x > 0.5 ? vB.x : max(1.0, floor(L / bayW + 0.5));
  float bw = L / nb;
  float bi = clamp(floor(u / bw), 0.0, nb - 1.0);
  float fx = u - bi * bw;
  bool tiny = L < 1.4;

  // 맨 위 난간(파라펫)과 처마
  float lod = smoothstep(0.3, 0.8, fw); // 멀면 창을 평균 색으로
  vec3 glassAvg = mix(fBld, fSkyH, 0.5) * 0.35 + vec3(0.03);

  // 열린 칸(창·가게 유리·필로티)의 사각형과 종류
  vec2 wmin = vec2(0.0), wmax = vec2(0.0);
  vec2 p = vec2(0.0);
  float open = 0.0;      // 0 벽, 1 창
  float rk = kind;       // 방 종류
  float rdep = dep, rD = roomD, rH = fhh, rW = bw, rY0 = 0.0, rX0 = 0.0;
  float lit = 0.0, F0w = F0;
  float idF = 0.0;
  float mull = 0.0;      // 창살 개수(가로)
  float fasc = 0.0;
  if (y > top - parH) {
    // 파라펫 / 처마
    float k = (top - y) / parH;
    fAlb = (st == 4 || st == 6) ? mix(base * 1.25 + 0.05, wallC, step(0.55, k)) : wallC * 0.9;
    if (st == 4 || st == 6) { float sh = step(0.55, k) * (1.0 - smoothstep(0.55, 0.75, k)); fAlb *= 1.0 - 0.45 * sh; }
    if (st == 0) fAlb = base * 0.5;
  } else if (y < gh && !tiny) {
    // 1층
    if (shop) {
      float sbw = L / max(1.0, floor(L / 5.0 + 0.5));
      float sbi = floor(u / sbw), sx = u - sbi * sbw;
      float ss = fh2(vec2(sbi + L * 3.1, sd * 91.0));
      if (y > 3.3) {
        vec3 fc = ss < 0.25 ? vec3(0.08, 0.09, 0.1) : ss < 0.45 ? vec3(0.85) : ss < 0.6 ? vec3(0.07, 0.15, 0.3) : ss < 0.75 ? vec3(0.35, 0.22, 0.12) : ss < 0.88 ? vec3(0.45, 0.06, 0.05) : vec3(0.08, 0.3, 0.15);
        fAlb = fc; fRough = 0.45; fH = 0.0; fasc = 1.0;
        fAlb *= 1.0 - 0.5 * (1.0 - smoothstep(3.3, 3.42, y));
      } else {
        p = vec2(sx, y);
        wmin = vec2(0.32, 0.12); wmax = vec2(sbw - 0.32, 3.15);
        fAlb = mix(vec3(0.16, 0.16, 0.17), base * 0.7, step(0.5, ss));
        rk = 2.0; rdep = 0.12; rD = 7.0; rH = 3.3; rW = sbw - 0.64; rX0 = 0.32; rY0 = 0.0;
        lit = 1.0; F0w = 0.05; idF = sbi + 100.0;
        mull = sbw > 4.0 ? 2.0 : 1.0;
        open = 1.0;
      }
    } else if (st == 3) {
      // 필로티 주차장
      p = vec2(fx, y);
      wmin = vec2(0.28, -1.0); wmax = vec2(bw - 0.28, 2.45);
      rk = 3.0; rdep = 0.0; rD = 6.0; rH = 2.55; rW = bw - 0.56; rX0 = 0.28; rY0 = 0.0;
      lit = step(fh2(vec2(bi, sd * 50.0)), 0.6); F0w = 0.0; idF = bi + 300.0;
      open = 1.0;
      fAlb = base * 0.85;
    } else if (st == 0 || st == 1) {
      // 로비 유리
      p = vec2(u - floor(u / 1.6) * 1.6, y);
      wmin = vec2(0.05, 0.0); wmax = vec2(1.55, gh - 0.6);
      rk = 1.0; rdep = 0.25; rD = 10.0; rH = gh; rW = 1.5; rX0 = 0.05; rY0 = 0.0;
      lit = 1.0; F0w = 0.08; idF = 500.0;
      open = 1.0;
    } else {
      // 집 1층: 문 하나와 창 (조금 높게). 현관 계단이 있으면 그만큼 올려요
      p = vec2(fx, y);
      float door = vB.y > -1.5 ? vB.y : floor(fh2(vec2(L * 7.3, sd * 13.0)) * nb);
      if (y < raise) {
        // 계단 높이 아래: 반지하 벽 (조금 짙게)
        fAlb *= 0.84;
      } else if (bi == door && L > 3.5) {
        wmin = vec2(bw * 0.5 - 0.55, raise); wmax = vec2(bw * 0.5 + 0.55, raise + 2.75);
        rk = 0.0; rdep = 0.22; rD = 2.0; rH = 2.9; rW = 1.1; rX0 = wmin.x; rY0 = raise;
        lit = 0.0; F0w = 0.02; idF = 700.0;
        open = 2.0; // 문
        // 문틀(돌·흰 나무)과 위쪽 처마 장식
        vec3 sc = st == 4 ? mix(vec3(0.75, 0.72, 0.65), frameC, 0.5) : base * 1.12 + 0.04;
        float sur = fBox(p, vec2(wmin.x - 0.16, raise), vec2(wmax.x + 0.16, wmax.y + 0.12), fw) * (1.0 - fBox(p, wmin, wmax, fw));
        float hood = fBox(p, vec2(wmin.x - 0.3, wmax.y + 0.12), vec2(wmax.x + 0.3, wmax.y + 0.4), fw);
        float hoodSh = fBox(p, vec2(wmin.x - 0.3, wmax.y + 0.02), vec2(wmax.x + 0.3, wmax.y + 0.12), fw) * (1.0 - sur);
        fAlb = mix(fAlb, sc, max(sur, hood));
        fAlb *= 1.0 - 0.35 * hoodSh;
        fH = mix(fH, 0.8, max(sur, hood));
      } else {
        float ww = bw * winF;
        wmin = vec2((bw - ww) * 0.5, sill + 0.35 + raise); wmax = vec2((bw + ww) * 0.5, min(sill + 0.35 + raise + winH, gh - 0.35));
        rk = kind; lit = 0.0; idF = bi;
        open = 1.0;
      }
    }
  } else if (!tiny && y >= gh) {
    float fi = floor((y - gh) / fhh);
    float fy = y - gh - fi * fhh;
    p = vec2(fx, fy);
    if (st == 0) {
      // 커튼월: 칸마다 유리, 층 경계에 불투명 띠
      float span = 0.95;
      wmin = vec2(0.03, span); wmax = vec2(bw - 0.03, fhh - 0.03);
      fAlb = mix(base * 0.3, base * 0.5, r1) * 0.5;
      fRough = 0.15; fH = 0.0;
      float Fs = 0.3 + 0.7 * pow(1.0 - clamp(vt.z, 0.0, 1.0), 5.0);
      fEmit = fRefl(Rw, sd, y) * mix(vec3(1.0), base * 2.0, 0.5) * Fs * 0.9;
      fGl = 1.0;
      rH = fhh - span;
    } else {
      float ww = bw * winF;
      wmin = vec2((bw - ww) * 0.5, sill); wmax = vec2((bw + ww) * 0.5, sill + winH);
      rH = fhh;
      // 층 띠 (사무실·아파트) 와 돌 띠
      if (st == 1 || st == 2) fAlb *= 1.0 - 0.07 * (1.0 - smoothstep(0.0, 0.3, fy));
      if (st == 6) fAlb *= 1.0 + 0.12 * step(fy, 0.18);
      // 벽돌집: 창 위 돌 인방, 아래 창턱
      if (st == 4) {
        float lin = fBox(p, vec2(wmin.x - 0.08, wmax.y), vec2(wmax.x + 0.08, wmax.y + 0.22), fw);
        float sil = fBox(p, vec2(wmin.x - 0.06, wmin.y - 0.09), vec2(wmax.x + 0.06, wmin.y), fw);
        fAlb = mix(fAlb, vec3(0.62, 0.58, 0.5), max(lin, sil)); fH = mix(fH, 0.7, max(lin, sil));
      }
      // 미장집: 덧문 (유럽풍)
      if (st == 5 && r1 > 0.55) {
        float shw = (wmax.x - wmin.x) * 0.5;
        float sh = max(fBox(p, vec2(wmin.x - shw, wmin.y), vec2(wmin.x - 0.02, wmax.y), fw), fBox(p, vec2(wmax.x + 0.02, wmin.y), vec2(wmax.x + shw, wmax.y), fw));
        vec3 shc = mix(vec3(0.18, 0.32, 0.22), vec3(0.45, 0.25, 0.15), r2);
        fAlb = mix(fAlb, shc * (0.85 + 0.15 * step(0.5, fract(p.y / 0.12))), sh);
      }
      // 돌집: 창 둘레 돌테
      if (st == 6) {
        float sr = fBox(p, wmin - 0.16, wmax + 0.16, fw) * (1.0 - fBox(p, wmin, wmax, fw));
        fAlb = mix(fAlb, base * 1.15, sr);
      }
    }
    // 창 아래 빗물 얼룩
    float stain = fBox(p, vec2(wmin.x + 0.1, max(0.0, wmin.y - 1.4)), vec2(wmax.x - 0.1, wmin.y), fw) * smoothstep(wmin.y - 1.4, wmin.y, p.y);
    fAlb *= 1.0 - 0.1 * stain * fnoise(vec2(p.x * 9.0, 0.0));
    rk = kind; rdep = dep; rD = roomD; rW = bw; rX0 = 0.0; rY0 = 0.0;
    lit = 0.0; idF = bi + fi * 37.0;
    mull = st == 2 ? 2.0 : st == 0 ? 0.0 : (wmax.x - wmin.x > 1.4 ? 2.0 : 1.0);
    open = wmax.y < top - parH - gh - fi * fhh ? 1.0 : 0.0; // 파라펫에 닿는 창은 빼요
  }

  if (open > 0.0 && lod < 0.999) {
    float cov = fBox(p, wmin, wmax, fw);
    if (cov > 0.0) {
      // 유리 면까지 들어가기 (창틀 깊이만큼)
      vec2 off = -vt.xy / vt.z * rdep;
      vec2 g = p + off;
      vec3 col; vec3 emitW = vec3(0.0); float rough = 0.08; vec3 nT = vec3(0.0, 0.0, 1.0); float nTk = 0.0; float glk = 0.0;
      // 어느 면을 먼저 만나는지 (옆 벽·창턱·윗벽)
      float tX = 1e9, tY = 1e9;
      if (rdep > 0.001) {
        vec2 sl = off / rdep;
        if (g.x < wmin.x) tX = (p.x - wmin.x) / max(1e-4, -sl.x);
        if (g.x > wmax.x) tX = (wmax.x - p.x) / max(1e-4, sl.x);
        if (g.y < wmin.y) tY = (p.y - wmin.y) / max(1e-4, -sl.y);
        if (g.y > wmax.y) tY = (wmax.y - p.y) / max(1e-4, sl.y);
      }
      if (min(tX, tY) < rdep) {
        // 창틀 안쪽 면: 벽 색, 면 방향대로 빛을 받아요
        col = (open > 1.5 ? wallC : mix(wallC, frameC, 0.35)) * 0.85;
        rough = 0.8;
        nT = tX < tY ? vec3(g.x < wmin.x ? 1.0 : -1.0, 0.0, 0.0) : vec3(0.0, g.y < wmin.y ? 1.0 : -1.0, 0.0);
        nTk = 1.0;
      } else {
        // 유리 위 창틀·창살
        vec2 gl = g;
        bool house = st >= 2 && st <= 6 && rk < 1.5 && open < 1.5;
        float fT = house ? 0.075 : 0.055; // 창틀 두께
        float fr = 1.0 - fBox(gl, wmin + fT, wmax - fT, fw);
        if (house && !shop) {
          // 오르내리닫이 창: 가운데 가로 창틀(두 짝이 만나는 곳)과 건물마다 다른 창살 (6분할·2분할·통유리)
          float ww = wmax.x - wmin.x, wh = wmax.y - wmin.y;
          float my = wmin.y + wh * 0.53;
          fr = max(fr, 1.0 - smoothstep(0.035, 0.035 + fw, abs(gl.y - my)));
          float sk = fh1(sd * 4.9 + 0.3);
          float nx = sk < 0.38 ? 3.0 : sk < 0.68 ? 2.0 : 1.0, ny = sk < 0.38 ? 2.0 : 1.0;
          float inner = fBox(gl, wmin + fT, wmax - fT, fw);
          if (nx > 1.5) { float px = (gl.x - wmin.x - fT) / (ww - 2.0 * fT) * nx; fr = max(fr, inner * (1.0 - smoothstep(0.014, 0.014 + fw, abs(fract(px + 0.5) - 0.5) * (ww - 2.0 * fT) / nx))); }
          if (ny > 1.5) {
            float lo = gl.y < my ? wmin.y + fT : my, hi = gl.y < my ? my : wmax.y - fT;
            float py = (gl.y - lo) / max(0.1, hi - lo) * ny;
            fr = max(fr, inner * (1.0 - smoothstep(0.014, 0.014 + fw, abs(fract(py + 0.5) - 0.5) * (hi - lo) / ny)));
          }
        } else if (mull > 1.5) fr = max(fr, 1.0 - smoothstep(0.02, 0.02 + fw, abs(gl.x - (wmin.x + wmax.x) * 0.5)));
        if (st == 0) fr = max(fr, 1.0 - smoothstep(0.025, 0.025 + fw, abs(gl.y - (wmax.y - 0.6))) * step(0.5, fract(sd * 3.0)));
        if (open > 1.5) {
          // 문: 두 짝 나무문(판 무늬) + 위쪽 채광창
          vec3 dc = r2 < 0.3 ? vec3(0.03, 0.03, 0.035) : r2 < 0.55 ? vec3(0.16, 0.07, 0.04) : r2 < 0.75 ? vec3(0.04, 0.1, 0.07) : vec3(0.3, 0.06, 0.05);
          float tr = wmax.y - 0.48; // 채광창 아래
          if (gl.y > tr) {
            float glz = fBox(gl, vec2(wmin.x + 0.07, tr + 0.07), wmax - 0.07, fw);
            col = mix(frameC * 0.8, vec3(0.02), glz);
            float cosT = clamp(vt.z, 0.0, 1.0);
            emitW = (fRefl(Rw, sd, y) * (0.05 + 0.95 * pow(1.0 - cosT, 5.0)) + vec3(0.01)) * glz;
            rough = mix(0.45, 0.06, glz); glk = glz;
          } else {
            float mid = (wmin.x + wmax.x) * 0.5;
            float leafX = gl.x < mid ? gl.x - wmin.x : gl.x - mid; // 한 짝 안의 가로 위치
            float lw = (wmax.x - wmin.x) * 0.5;
            float pn = max(fBox(vec2(leafX, gl.y), vec2(0.1, wmin.y + 0.25), vec2(lw - 0.1, wmin.y + 1.0), fw), fBox(vec2(leafX, gl.y), vec2(0.1, wmin.y + 1.18), vec2(lw - 0.1, tr - 0.15), fw));
            float seam = 1.0 - smoothstep(0.008, 0.008 + fw, abs(gl.x - mid));
            col = dc * (1.0 - 0.35 * pn) * (1.0 - 0.6 * seam);
            col = mix(col, vec3(0.6, 0.5, 0.3), (1.0 - smoothstep(0.02, 0.02 + fw, length(gl - vec2(mid + 0.08, wmin.y + 1.05)))) * 0.9); // 손잡이
            rough = 0.45;
            emitW = vec3(0.0);
          }
          fr = 1.0 - fBox(gl, wmin + 0.06, wmax - 0.06, fw);
          fr = max(fr, 1.0 - smoothstep(0.03, 0.03 + fw, abs(gl.y - tr)));
        } else {
          // 방 안 + 비침
          float idw = idF + floor(L * 13.0) + floor(sd * 1000.0) * 0.37;
          float isLit = max(lit, step(fh2(vec2(idw, sd * 77.0 + idF)), litP * fLitP));
          vec3 ro = vec3(gl.x - rX0, gl.y - rY0, 0.0);
          vec3 rr = vec3(-vt.x, -vt.y, vt.z);
          float lk = lit > 0.5 && rk > 0.5 && rk < 2.5 ? fShop : fLit * isLit; // 가게·로비는 낮에도 불이 켜져 있어요
          vec3 inside = fRoom(ro, rr, vec3(rW, rH, rD), floor(idw) + sd, lk, rk);
          // 블라인드·커튼 (집)
          if (rk < 0.5) {
            float bl = fh2(vec2(idw * 1.3, 4.0));
            float cover = bl < 0.35 ? 0.0 : bl < 0.7 ? 0.35 : 0.75;
            float bArea = step(wmax.y - (wmax.y - wmin.y) * cover, gl.y);
            float cur = step(0.6, fh2(vec2(idw, 9.0))) * (1.0 - smoothstep(0.22, 0.24, min(gl.x - wmin.x, wmax.x - gl.x)));
            float cb = max(bArea, cur);
            vec3 cloth = mix(vec3(0.85, 0.82, 0.75), vec3(0.7, 0.62, 0.52), fh2(vec2(idw, 2.0)));
            inside = mix(inside, cloth * (fAmb * 2.6 + fLit * isLit * vec3(1.0, 0.8, 0.55) * 0.55), cb);
          }
          float cosT = clamp(vt.z, 0.0, 1.0);
          float F = F0w + (1.0 - F0w) * pow(1.0 - cosT, 5.0);
          vec3 refl = fRefl(Rw, sd, y) * (st == 0 ? mix(vec3(1.0), base * 2.2, 0.6) : vec3(1.0));
          emitW = mix(inside, refl, F);
          if (rk > 2.5) { emitW = inside; } // 필로티는 유리가 없어요
          col = vec3(0.02);
          rough = rk > 2.5 ? 0.9 : 0.06;
          glk = rk > 2.5 ? 0.0 : 1.0;
          // 창 위쪽은 처마 그늘
          emitW *= 0.75 + 0.25 * smoothstep(0.0, 0.35, wmax.y - gl.y);
        }
        col = mix(col, frameC * 0.8, fr);
        emitW *= 1.0 - fr;
        glk *= 1.0 - fr;
        rough = mix(rough, 0.45, fr);
      }
      // 아파트 발코니 난간 (바깥 면)
      if (st == 2 && y >= gh) {
        float rail = fBox(p, vec2(wmin.x, wmin.y), vec2(wmax.x, wmin.y + 1.0), fw);
        float bars = rail * (max(1.0 - smoothstep(0.012, 0.012 + fw, abs(fract(p.x / 0.12) - 0.5) * 0.12), 1.0 - smoothstep(0.03, 0.03 + fw, abs(p.y - wmin.y - 0.98))));
        col = mix(col, vec3(0.75), bars); emitW *= 1.0 - bars; rough = mix(rough, 0.4, bars);
      }
      fAlb = mix(fAlb, col, cov);
      fRough = mix(fRough, rough, cov);
      fEmit = mix(fEmit, emitW, cov);
      fH *= 1.0 - cov;
      fNT = nT; fNTk = nTk * cov;
      fGl = glk * cov;
    }
  }
  if (open > 0.0 && lod > 0.0) {
    // 멀리 있는 벽: 창과 벽의 평균
    float area = clamp((wmax.x - wmin.x) * (wmax.y - wmin.y) / max(0.5, (st == 0 ? bw * fhh : bw * fhh)), 0.0, 1.0);
    float idw = idF + floor(L * 13.0) + floor(sd * 1000.0) * 0.37;
    float isLit = max(lit, step(fh2(vec2(idw, sd * 77.0 + idF)), litP * fLitP));
    vec3 farE = (glassAvg + vec3(1.0, 0.8, 0.55) * fLit * isLit * 0.35) * area;
    fAlb = mix(fAlb, mix(fAlb, vec3(0.02), area), lod);
    fEmit = mix(fEmit, farE, lod);
    fGl = mix(fGl, area, lod);
  }
  if (fasc > 0.5) fEmit = fAlb * fLit * 0.25;
}
`;

export function facadeMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.0 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <fog_vertex>', '#include <fog_vertex>\n' + VERT_MAIN);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <map_fragment>', FRAG_MAIN + '\ndiffuseColor.rgb = fAlb;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = fRough;')
      .replace('#include <normal_fragment_maps>', /* glsl */`
        {
          // 줄눈 오목함 (화면 미분으로 법선 기울이기)
          vec3 pos = -vViewPosition;
          vec2 dH = vec2(dFdx(fH), dFdy(fH)) * 0.045;
          vec3 sX = normalize(dFdx(pos)), sY = normalize(dFdy(pos));
          vec3 R1 = cross(sY, normal), R2 = cross(normal, sX);
          float det = dot(sX, R1);
          vec3 grad = sign(det) * (dH.x * R1 + dH.y * R2);
          normal = normalize(abs(det) * normal - grad);
          // 창틀 안쪽 면
          if (fNTk > 0.001) {
            vec3 tV = normalize((viewMatrix * vec4(vWN.z, 0.0, -vWN.x, 0.0)).xyz);
            vec3 bV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
            vec3 nV = normalize(tV * fNT.x + bV * fNT.y + normal * fNT.z);
            normal = normalize(mix(normal, nV, fNTk));
          }
        }`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += fEmit;')
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n#if defined( RE_IndirectSpecular )\n  radiance *= 1.0 - fGl;\n#endif');
  };
  m.customProgramCacheKey = () => 'rv-facade-3';
  return m;
}
