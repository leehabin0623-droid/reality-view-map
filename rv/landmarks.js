// 직접 모델링한 유명 랜드마크 (지도 데이터만으로는 모양이 안 나오는 곳)
import * as THREE from 'three';

export const LANDMARKS = [
  { name: '롯데월드타워', ll: [127.10250, 37.51258], r: 55, make: 'lotte' },
  { name: 'N서울타워', ll: [126.98823, 37.55117], r: 30, make: 'ntower' },
  { name: '63빌딩', ll: [126.94036, 37.51985], r: 55, make: 'b63', rot: -0.35 },
  { name: '숭례문', ll: [126.97535, 37.55995], r: 28, make: 'gate', opt: { w: 30, d: 12, arches: 1 } },
  { name: '광화문', ll: [126.97690, 37.57595], r: 40, make: 'gate', opt: { w: 34, d: 14, arches: 3 } },
  { name: '흥인지문', ll: [127.00955, 37.57110], r: 30, make: 'gate', opt: { w: 28, d: 12, arches: 1 }, rot: Math.PI / 2 }
];

const mats = {};
const mat = (k, f) => mats[k] || (mats[k] = f());
const std = (o) => new THREE.MeshStandardMaterial(o);
function mesh(g, m, cast = true) { const x = new THREE.Mesh(g, m); x.castShadow = cast; x.receiveShadow = true; return x; }

/* 롯데월드타워: 둥근 정사각형이 위로 갈수록 가늘어지는 유리 탑 + 꼭대기 격자 */
function lotte(M) {
  const g = new THREE.Group();
  const N = 64, SL = 48, H = 498;
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= SL; j++) {
    const t = j / SL, y = t * H;
    const half = 43 * (1 - 0.66 * Math.pow(t, 1.45));
    let per = 0, prev = null;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      const x = half * Math.sign(c) * Math.pow(Math.abs(c), 0.5), z = half * Math.sign(s) * Math.pow(Math.abs(s), 0.5);
      if (prev) per += Math.hypot(x - prev[0], z - prev[1]);
      prev = [x, z];
      pos.push(x, y, z); uv.push(per / 24, y / 26.4);
    }
  }
  for (let j = 0; j < SL; j++) for (let i = 0; i < N; i++) {
    const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx); geo.computeVertexNormals();
  const glass = mat('lotteGlass', () => {
    const m = M.facade[0].clone(); m.vertexColors = false; m.color = new THREE.Color('#e4edf4'); m.metalness = 0.65; m.roughness = 0.15; return m;
  });
  g.add(mesh(geo, glass));
  // 꼭대기 격자 (랜턴)
  const steel = mat('steel', () => std({ color: '#d9dee3', metalness: 0.8, roughness: 0.3 }));
  const topHalf = 43 * (1 - 0.66);
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const len = Math.hypot(topHalf * 0.75, 57);
    const post = mesh(new THREE.BoxGeometry(1.2, len, 1.2), steel);
    post.position.set((sx * topHalf * 0.75) / 2, H + 28, (sz * topHalf * 0.75) / 2);
    post.lookAt(0, H + 57 + 30, 0); post.rotateX(Math.PI / 2);
    g.add(post);
  }
  for (let k = 0; k < 5; k++) {
    const r = topHalf * 0.8 * (1 - k / 5);
    const ring = mesh(new THREE.TorusGeometry(r, 0.4, 4, 4), steel);
    ring.rotation.x = Math.PI / 2; ring.rotation.z = Math.PI / 4; ring.position.y = H + 4 + k * 11;
    g.add(ring);
  }
  const cap = mesh(new THREE.CylinderGeometry(0, topHalf, 1, 4, 1), steel); cap.position.y = H; cap.rotation.y = Math.PI / 4; g.add(cap);
  g.userData.top = 556;
  return g;
}

/* N서울타워: 흰 콘크리트 기둥 + 전망대 + 빨강·흰 안테나 */
function ntower() {
  const g = new THREE.Group();
  const conc = mat('concW', () => std({ color: '#f0eee8', roughness: 0.6 }));
  const glassB = mat('podGlass', () => std({ color: '#1c2a38', metalness: 0.6, roughness: 0.15, emissive: '#5fc9ff', emissiveIntensity: 0.0 }));
  const red = mat('red', () => std({ color: '#d7261e', roughness: 0.5 }));
  const base = mesh(new THREE.CylinderGeometry(22, 24, 9, 40), conc); base.position.y = 4.5; g.add(base);
  const shaft = mesh(new THREE.CylinderGeometry(4.2, 6.5, 140, 24), conc); shaft.position.y = 70; g.add(shaft);
  const p1 = mesh(new THREE.CylinderGeometry(15, 11, 5, 40), conc); p1.position.y = 137; g.add(p1);
  const p2 = mesh(new THREE.CylinderGeometry(14.5, 14.5, 12, 40), glassB); p2.position.y = 145.5; g.add(p2);
  const p3 = mesh(new THREE.CylinderGeometry(12, 15, 4, 40), conc); p3.position.y = 153.5; g.add(p3);
  const p4 = mesh(new THREE.CylinderGeometry(8, 9, 8, 32), conc); p4.position.y = 159.5; g.add(p4);
  for (let k = 0; k < 8; k++) {
    const h = 9, r0 = 2.2 - k * 0.2;
    const s = mesh(new THREE.CylinderGeometry(r0 - 0.2, r0, h, 16), k % 2 ? conc : red);
    s.position.y = 163.5 + k * h + h / 2; g.add(s);
  }
  g.userData.top = 236;
  g.userData.glow = glassB;
  return g;
}

/* 63빌딩: 금빛 유리, 위로 갈수록 좁아지는 단면 */
function b63() {
  const g = new THREE.Group();
  const gold = mat('gold', () => std({ color: '#d6a74a', metalness: 0.9, roughness: 0.16 }));
  const sh = (w, d) => { const s = new THREE.Shape(); s.moveTo(-w, -d); s.lineTo(w, -d); s.lineTo(w * 0.82, d); s.lineTo(-w * 0.82, d); s.closePath(); return s; };
  const parts = [[36, 15, 0, 190], [30, 13, 190, 225], [24, 11, 225, 249]];
  for (const [w, d, y0, y1] of parts) {
    const geo = new THREE.ExtrudeGeometry(sh(w, d), { depth: y1 - y0, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2); geo.translate(0, y0, 0);
    g.add(mesh(geo, gold));
  }
  const fins = mat('finDark', () => std({ color: '#5b4520', metalness: 0.7, roughness: 0.4 }));
  for (let k = -5; k <= 5; k++) {
    const f = mesh(new THREE.BoxGeometry(0.4, 188, 0.6), fins, false);
    f.position.set(k * 6.2, 95, -15.2); g.add(f);
  }
  g.userData.top = 249;
  return g;
}

/* 우진각 지붕 (처마 끝이 살짝 들린 기와지붕) */
function hipRoof(W, D, h, lift) {
  const L = Math.max(0.5, W - D);
  const P = {
    A: [-W, lift, -D], B: [W, lift, -D], C: [W, lift, D], Dd: [-W, lift, D],
    ab: [0, 0, -D], bc: [W, 0, 0], cd: [0, 0, D], da: [-W, 0, 0],
    r1: [-L, h, 0], r2: [L, h, 0]
  };
  const tris = [['A', 'ab', 'r1'], ['ab', 'r2', 'r1'], ['ab', 'B', 'r2'], ['B', 'bc', 'r2'], ['bc', 'C', 'r2'], ['C', 'cd', 'r2'], ['cd', 'r1', 'r2'], ['cd', 'Dd', 'r1'], ['Dd', 'da', 'r1'], ['da', 'A', 'r1']];
  const pos = [];
  for (const t of tris) for (const k of t) pos.push(...P[k]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

function gate(_, o = {}) {
  const g = new THREE.Group();
  const w = o.w || 30, d = o.d || 12, bh = 8;
  const stone = mat('stone', () => std({ color: '#a39b8d', roughness: 0.95 }));
  const dark = mat('archDark', () => std({ color: '#1d1a17', roughness: 1 }));
  const wood = mat('wood', () => std({ color: '#8c2b1e', roughness: 0.8 }));
  const green = mat('dancheong', () => std({ color: '#2f7a6b', roughness: 0.8 }));
  const tile = mat('giwa', () => std({ color: '#3a3e43', roughness: 0.85, side: THREE.DoubleSide }));
  const base = mesh(new THREE.BoxGeometry(w, bh, d), stone); base.position.y = bh / 2; g.add(base);
  const n = o.arches || 1;
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * 8;
    for (const z of [-d / 2 - 0.02, d / 2 + 0.02]) {
      const a = mesh(new THREE.BoxGeometry(5, 5.5, 0.1), dark, false); a.position.set(x, 2.75, z); g.add(a);
      const top = mesh(new THREE.CylinderGeometry(2.5, 2.5, 0.1, 16, 1, false, 0, Math.PI), dark, false);
      top.rotation.x = Math.PI / 2; top.rotation.z = -Math.PI / 2; top.position.set(x, 5.5, z); g.add(top);
    }
  }
  // 1층 누각
  const w1 = w * 0.78, d1 = d * 0.72, y1 = bh;
  for (let i = 0; i <= 5; i++) for (const zz of [-1, 1]) {
    const c = mesh(new THREE.CylinderGeometry(0.35, 0.35, 5, 10), wood);
    c.position.set(-w1 / 2 + (i * w1) / 5, y1 + 2.5, (zz * d1) / 2); g.add(c);
  }
  const wall1 = mesh(new THREE.BoxGeometry(w1 * 0.96, 4.2, d1 * 0.9), wood); wall1.position.y = y1 + 2.1; g.add(wall1);
  const band1 = mesh(new THREE.BoxGeometry(w1 + 0.4, 0.9, d1 + 0.4), green); band1.position.y = y1 + 5.2; g.add(band1);
  const r1 = mesh(hipRoof(w1 / 2 + 3.2, d1 / 2 + 3.2, 3.2, 0.9), tile); r1.position.y = y1 + 5.6; g.add(r1);
  // 2층 누각
  const w2 = w1 * 0.8, d2 = d1 * 0.75, y2 = y1 + 7.2;
  const wall2 = mesh(new THREE.BoxGeometry(w2, 3.6, d2), wood); wall2.position.y = y2 + 1.8; g.add(wall2);
  const band2 = mesh(new THREE.BoxGeometry(w2 + 0.4, 0.8, d2 + 0.4), green); band2.position.y = y2 + 3.8; g.add(band2);
  const r2 = mesh(hipRoof(w2 / 2 + 3, d2 / 2 + 3, 4.2, 1), tile); r2.position.y = y2 + 4.2; g.add(r2);
  g.userData.top = y2 + 8.4;
  return g;
}

const MAKERS = { lotte, ntower, b63, gate };

/** 원점 근처의 랜드마크 모델 만들기. toLocal: [lng,lat] → [x,z] */
export function buildLandmarks(toLocal, M, radius = 5000) {
  const out = [];
  for (const L of LANDMARKS) {
    const [x, z] = toLocal(L.ll);
    if (Math.hypot(x, z) > radius) continue;
    const g = MAKERS[L.make](M, L.opt);
    g.position.set(x, 0, z);
    if (L.rot) g.rotation.y = L.rot;
    out.push({ name: L.name, x, z, r: L.r, group: g, top: g.userData.top || 50 });
  }
  return out;
}
