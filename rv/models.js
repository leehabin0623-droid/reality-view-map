// 사람, 가로수, 가로등 모델 (차 모양은 cars.js)
import * as THREE from '../vendor/three/three.module.js'; // 워커에서도 읽히게 (워커는 importmap 을 못 써요)
import { mergeGeometries } from '../vendor/three/addons/utils/BufferGeometryUtils.js';
import { carGeoms } from './cars.js?v=27';
import { tagGeoms } from './geom.js?v=27';

const shared = {};
const mats = {};
function m(key, make) { return mats[key] || (mats[key] = make()); }
// 차 도장: 색 바탕(살짝 금속) 위에 맑은 투명 코팅이 하늘과 건물을 또렷하게 비춰요. 유리는 짙고, 비스듬히 볼수록 많이 비쳐요
export const CAR_PAINT = { metalness: 0.12, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.035 };
export const CAR_GLASS = { metalness: 0.0, roughness: 0.04, clearcoat: 0.6, clearcoatRoughness: 0.02 };
let _blob = null, _blobM = null;
/** 차 밑 그림자 재질: 깊이는 안 쓰고 알파로 섞어요 (불투명 목록에서 그리도록 transparent 는 끔) */
export function shadowBlobMat() {
  return _blobM || (_blobM = new THREE.MeshBasicMaterial({
    color: '#000000', alphaMap: blobTex(), depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4
  }));
}
// 흰 무늬 = 진한 곳 (alphaMap 은 초록 채널을 써요)
function blobTex() {
  if (_blob) return _blob;
  const c = document.createElement('canvas'); c.width = 128; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 128, 64);
  // 판 크기는 차보다 사방 35cm 크고, 진한 곳은 차 바닥 크기만큼
  g.filter = 'blur(5px)'; g.fillStyle = 'rgb(190,190,190)';
  g.beginPath(); g.roundRect(11, 9, 106, 46, 12); g.fill();
  g.filter = 'blur(3px)'; g.fillStyle = 'rgba(255,255,255,0.5)';
  g.beginPath(); g.roundRect(18, 14, 92, 36, 8); g.fill();
  _blob = new THREE.CanvasTexture(c);
  return _blob;
}

export function makeCar(color = '#f4f5f6', player = false, type = (Math.random() * 3) | 0) {
  const p = carGeoms().near[type];
  const g = new THREE.Group();
  const paint = m('paint' + color, () => new THREE.MeshPhysicalMaterial({ color, ...CAR_PAINT }));
  const glassM = m('glass', () => new THREE.MeshPhysicalMaterial({ color: '#ffffff', vertexColors: true, ...CAR_GLASS }));
  const blobM = shadowBlobMat();
  const trimM = m('trim', () => new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.85 }));
  const headM = m('head', () => new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#eaf4ff', emissiveIntensity: 1.5 }));
  const tailM = m('tail', () => new THREE.MeshStandardMaterial({ color: '#7a0d10', emissive: '#ff1a1a', emissiveIntensity: 1.2 }));
  const b = new THREE.Mesh(p.body, paint); b.castShadow = true; g.add(b);
  g.add(new THREE.Mesh(p.glass, glassM));
  const t = new THREE.Mesh(p.trim, trimM); t.castShadow = true; g.add(t);
  const sh = new THREE.Mesh(p.blob, blobM); sh.renderOrder = 10;
  g.add(new THREE.Mesh(p.head, headM), new THREE.Mesh(p.tail, tailM), sh);
  g.userData = { headM, tailM };
  if (player) {
    // 바닥 표시(내 차 주변의 은은한 원)
    const ring = new THREE.Mesh(new THREE.RingGeometry(2.9, 3.3, 48), new THREE.MeshBasicMaterial({ color: '#3d8bff', transparent: true, opacity: 0.35, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.12; ring.scale.set(1.25, 0.85, 1);
    g.add(ring);
  }
  // 앞 방향이 +x 인 모델 → 길 진행 방향에 맞게 회전할 수 있도록 감싼다
  return g;
}

export function makePerson(color = '#2f7bff', ring = true) {
  const g = new THREE.Group();
  const skin = m('skin', () => new THREE.MeshStandardMaterial({ color: '#e7c3a2', roughness: 0.7 }));
  const shirt = m('shirt' + color, () => new THREE.MeshStandardMaterial({ color, roughness: 0.8 }));
  const pants = m('pants', () => new THREE.MeshStandardMaterial({ color: '#2b2f36', roughness: 0.9 }));
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.5, 6, 12), shirt); torso.position.y = 1.2; torso.castShadow = true; g.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), skin); head.position.y = 1.68; head.castShadow = true; g.add(head);
  const legs = [];
  for (const z of [-0.1, 0.1]) {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.7, 4, 8), pants);
    leg.geometry.translate(0, -0.42, 0); leg.position.set(0, 0.88, z); leg.castShadow = true; g.add(leg); legs.push(leg);
  }
  if (ring) {
    const rg = new THREE.Mesh(new THREE.RingGeometry(0.7, 0.85, 40), new THREE.MeshBasicMaterial({ color: '#14b37d', transparent: true, opacity: 0.5, depthWrite: false }));
    rg.rotation.x = -Math.PI / 2; rg.position.y = 0.13; g.add(rg);
  }
  g.userData.legs = legs;
  return g;
}

function rnd(seed) { let x = seed >>> 0 || 1; return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296); }
/* 가지 치는 나무: 줄기에서 가지가 2~3개씩 갈라지며 3단계까지 뻗고,
   끝 가지마다 잎(겨울엔 잔가지) 카드를 달아요. o: 모양 값 */
function branchTree(R, o) {
  const wood = [], lite = [], tips = [];
  const up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion();
  // lite: 멀리 있는 나무용 (굵은 가지 3단까지만). 잎은 같아요
  const seg = (a, b, r0, r1, sides, lvl) => {
    const d = new THREE.Vector3().subVectors(b, a), len = d.length();
    if (len < 0.01) return;
    const g = new THREE.CylinderGeometry(r1, r0, len, sides, 1, true);
    g.deleteAttribute('uv');
    g.translate(0, len / 2, 0);
    g.applyQuaternion(q.setFromUnitVectors(up, d.normalize()));
    g.translate(a.x, a.y, a.z);
    wood.push(g);
    if (lvl <= 2) lite.push(g);
  };
  const jit = (k) => new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).multiplyScalar(k);
  const grow = (p, dir, len, rad, lvl) => {
    const sides = lvl === 0 ? 7 : lvl === 1 ? 5 : lvl === 2 ? 4 : 3;
    let end;
    if (lvl < 2) { // 굵은 가지는 두 마디로 살짝 굽게
      const mid = p.clone().addScaledVector(dir, len * 0.5).add(jit(len * 0.12));
      end = mid.clone().addScaledVector(dir, len * 0.5).add(jit(len * 0.12));
      seg(p, mid, rad, rad * 0.84, sides, lvl); seg(mid, end, rad * 0.84, rad * 0.7, sides, lvl);
    } else {
      end = p.clone().addScaledVector(dir, len).add(jit(len * 0.15));
      seg(p, end, rad, rad * 0.6, sides, lvl);
    }
    if (lvl >= o.levels) { tips.push([end, dir, len]); return; }
    const n = lvl === 0 ? o.fork0 : R() < o.fork3 ? 3 : 2;
    const az0 = R() * Math.PI * 2;
    // dir 에 수직인 두 축
    const a = new THREE.Vector3().crossVectors(dir, Math.abs(dir.y) < 0.9 ? up : new THREE.Vector3(1, 0, 0)).normalize();
    const b = new THREE.Vector3().crossVectors(dir, a).normalize();
    for (let i = 0; i < n; i++) {
      const az = az0 + (i / n) * Math.PI * 2 + (R() - 0.5) * 0.9;
      const tilt = o.tilt[lvl] * (0.75 + R() * 0.5);
      const perp = a.clone().multiplyScalar(Math.cos(az)).addScaledVector(b, Math.sin(az));
      const nd = dir.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(perp, Math.sin(tilt));
      nd.y += o.upward; nd.normalize();
      grow(end, nd, len * o.lenK * (0.82 + R() * 0.36), rad * 0.7 * o.radK, lvl + 1);
    }
    if (lvl === 0 && o.leader) grow(end, up.clone().add(jit(0.3)).normalize(), len * 0.55, rad * 0.7, 1); // 위로 이어지는 원줄기
  };
  grow(new THREE.Vector3(0, 0, 0), up.clone().add(jit(0.12)).normalize(), o.h0, o.r0, 0);

  // 잎 카드: 가지 끝 둘레에 몇 장씩, 빛은 수관 전체가 둥근 덩어리처럼 받도록
  let cy = 0;
  for (const [e] of tips) cy += e.y;
  cy = cy / Math.max(1, tips.length) - 0.4;
  const pos = [], nor = [], uv = [], idx = [];
  const v = new THREE.Vector3(), ax = new THREE.Vector3(), ay = new THREE.Vector3();
  for (const [e, d, len] of tips) {
    for (let k = 0; k < o.leafPerTip; k++) {
      const c = e.clone().addScaledVector(d, -len * 0.2 * R()).add(jit(len * 0.9));
      const out = new THREE.Vector3(c.x, (c.y - cy) * 0.8, c.z).normalize();
      const nrm = out.clone().add(jit(1.4)).normalize();
      q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), nrm);
      q.premultiply(new THREE.Quaternion().setFromAxisAngle(nrm, R() * Math.PI * 2));
      const sz = o.leafSize * (0.75 + R() * 0.5);
      ax.set(sz / 2, 0, 0).applyQuaternion(q); ay.set(0, sz / 2, 0).applyQuaternion(q);
      const base = pos.length / 3;
      for (const [i, j, uu, vv] of [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]]) {
        v.copy(c).addScaledVector(ax, i).addScaledVector(ay, j);
        pos.push(v.x, v.y, v.z);
        const nn = new THREE.Vector3(v.x, (v.y - cy) * 0.9 + 0.6, v.z).normalize();
        nor.push(nn.x, nn.y, nn.z);
        uv.push(uu, vv);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const crown = new THREE.BufferGeometry();
  crown.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  crown.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  crown.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  crown.setIndex(idx);
  crown.computeBoundingSphere();
  const trunk = mergeGeometries(wood), trunkLite = mergeGeometries(lite);
  trunk.computeBoundingSphere(); trunkLite.computeBoundingSphere();
  return { trunk, trunkLite, crown };
}

/* 늘푸른 바늘잎나무 (소나무·전나무 느낌): 줄기 + 층층이 퍼진 잎 카드 */
function conifer(R, h, r) {
  const trunk = new THREE.CylinderGeometry(0.09, 0.2, h * 0.75, 6, 1, true);
  trunk.deleteAttribute('uv');
  trunk.translate(0, h * 0.375, 0);
  const pos = [], nor = [], uv = [], idx = [];
  const q = new THREE.Quaternion(), v = new THREE.Vector3(), ax = new THREE.Vector3(), ay = new THREE.Vector3();
  const tiers = 6;
  for (let t = 0; t < tiers; t++) {
    const y = h * (0.3 + 0.68 * (t / (tiers - 1)));
    const rad = r * (1 - t / tiers) + 0.3;
    const n = 5 + Math.round(rad * 2);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + R();
      const c = new THREE.Vector3(Math.cos(a) * rad * 0.55, y + (R() - 0.5) * 0.4, Math.sin(a) * rad * 0.55);
      const nrm = new THREE.Vector3(Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5).normalize();
      q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), nrm);
      const sz = rad * 1.1 + 0.6;
      ax.set(sz / 2, 0, 0).applyQuaternion(q); ay.set(0, sz / 2, 0).applyQuaternion(q);
      const base = pos.length / 3;
      for (const [i, j, uu, vv] of [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]]) {
        v.copy(c).addScaledVector(ax, i).addScaledVector(ay, j);
        pos.push(v.x, v.y, v.z);
        const nn = new THREE.Vector3(v.x, (v.y - h * 0.6) * 0.5 + 0.8, v.z).normalize();
        nor.push(nn.x, nn.y, nn.z);
        uv.push(uu, vv);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const crown = new THREE.BufferGeometry();
  crown.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  crown.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  crown.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  crown.setIndex(idx);
  crown.computeBoundingSphere();
  return { trunk, crown, evergreen: true };
}

/** 나무 모양 묶음: street(길가) 3가지, park(공원) 2가지, pine(늘푸른) 1가지 */
export function treeGeoms() {
  if (shared.tree) return shared.tree;
  const R = rnd(4242);
  const street = { h0: 2.7, r0: 0.15, levels: 4, fork0: 3, fork3: 0.3, tilt: [0.55, 0.5, 0.55, 0.6], lenK: 0.74, radK: 0.95, upward: 0.26, leafPerTip: 3, leafSize: 1.25, leader: true };
  const park = { h0: 2.0, r0: 0.2, levels: 4, fork0: 3, fork3: 0.4, tilt: [0.8, 0.62, 0.6, 0.6], lenK: 0.78, radK: 0.95, upward: 0.14, leafPerTip: 3, leafSize: 1.35, leader: false };
  shared.tree = {
    street: [0, 1, 2].map((i) => branchTree(R, { ...street, h0: street.h0 * (0.9 + i * 0.1), fork0: 3 - (i === 2 ? 1 : 0) })),
    park: [0, 1].map((i) => branchTree(R, { ...park, h0: park.h0 * (0.9 + i * 0.25) })),
    pine: [conifer(R, 9, 2.4)]
  };
  return tagGeoms(shared.tree, 'tree');
}

/** 오늘 날짜와 반구로 계절 (잎 색·잎 유무) */
export function seasonAt(lat, date = new Date()) {
  if (Math.abs(lat) < 23) return 'summer';
  let m = date.getMonth(); // 0..11
  if (lat < 0) m = (m + 6) % 12;
  return m === 11 || m <= 1 ? 'winter' : m <= 3 ? 'spring' : m <= 8 ? 'summer' : 'autumn';
}

/* 신호등: 기둥 + 길 위로 뻗은 팔 + 가로형 신호등 (빨강·노랑·화살표·초록) */
export function signalGeoms() {
  if (shared.sig) return shared.sig;
  const pole = new THREE.CylinderGeometry(0.11, 0.13, 6.8, 8); pole.translate(0, 3.4, 0);
  const arm = new THREE.BoxGeometry(1, 0.14, 0.14); arm.translate(0.5, 6.35, 0);
  const head = new THREE.BoxGeometry(1.5, 0.44, 0.32); head.translate(0, 6.05, 0);
  const lamp = new THREE.CircleGeometry(0.135, 18); // 앞(+z)을 바라봄
  shared.sig = { pole, arm, head, lamp, lampX: [-0.54, -0.18, 0.18, 0.54], lampY: 6.05, lampZ: 0.165 };
  return tagGeoms(shared.sig, 'sig');
}
/* 보행 신호등: 낮은 기둥 + 세로 상자 (위 빨강, 아래 초록) */
export function pedGeoms() {
  if (shared.ped) return shared.ped;
  const pole = new THREE.CylinderGeometry(0.06, 0.07, 3.1, 8); pole.translate(0, 1.55, 0);
  const box = new THREE.BoxGeometry(0.38, 0.78, 0.22); box.translate(0, 2.75, 0);
  const lamp = new THREE.PlaneGeometry(0.27, 0.27);
  shared.ped = { pole, box, lamp, redY: 2.94, greenY: 2.56, lampZ: 0.112 };
  return tagGeoms(shared.ped, 'ped');
}
/* 주차된 차 (많이 그려야 해서 면 수를 줄인 모양) */
/** 주차 차: 차종별 가까운 모델(near)과 먼 모델(far) */
export function parkedCarGeoms() {
  if (!shared.car) shared.car = tagGeoms(carGeoms(), 'car');
  return shared.car;
}

/* 골목 전봇대: 콘크리트 기둥 + 위쪽 가로대 + 골목 쪽으로 뻗은 가로등 */
export function utilGeoms() {
  if (shared.util) return shared.util;
  const pole = new THREE.CylinderGeometry(0.15, 0.2, 10, 8); pole.translate(0, 5, 0);
  const cross = new THREE.BoxGeometry(1.9, 0.12, 0.12); cross.translate(0, 9.2, 0);
  cross.rotateY(Math.PI / 2);
  const arm = new THREE.BoxGeometry(0.06, 0.06, 1.1); arm.translate(0, 6.3, -0.55);
  const head = new THREE.BoxGeometry(0.24, 0.1, 0.42); head.translate(0, 6.25, -1.1);
  shared.util = { pole, rig: mergeGeometries([cross, arm]), head };
  return tagGeoms(shared.util, 'util');
}

export function lampGeoms() {
  if (shared.lamp) return shared.lamp;
  const pole = new THREE.CylinderGeometry(0.07, 0.1, 8, 8); pole.translate(0, 4, 0);
  const arm = new THREE.BoxGeometry(0.08, 0.08, 1.6); arm.translate(0, 7.9, -0.75);
  const head = new THREE.BoxGeometry(0.28, 0.1, 0.6); head.translate(0, 7.85, -1.45);
  shared.lamp = { pole, arm, head };
  return tagGeoms(shared.lamp, 'lamp');
}

/* ---------- 길가 소품 (정점 색 하나의 재질로 그려요) ---------- */
const vcol = (g, hex) => {
  if (g.attributes.uv) g.deleteAttribute('uv');
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
};
const at = (g, x, y, z) => { g.translate(x, y, z); return g; };
// 두 점을 잇는 가는 쇠막대 (네모 기둥, 위아래 막지 않음)
function rod(a, b, t) {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const g = new THREE.CylinderGeometry(t, t, d.length(), 3, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return g;
}

/** 소화전(빨강·노랑), 쓰레기통(초록·회색), 주차 표지판, 볼라드, 맨홀. 앞(+z)이 찻길 쪽 */
export function propGeoms() {
  if (shared.props) return shared.props;
  const hydrant = (body) => {
    const cap = '#c4c8cc';
    const parts = [
      at(vcol(new THREE.CylinderGeometry(0.17, 0.19, 0.08, 8), body), 0, 0.04, 0),
      at(vcol(new THREE.CylinderGeometry(0.115, 0.125, 0.52, 8, 1, true), body), 0, 0.34, 0),
      at(vcol(new THREE.CylinderGeometry(0.145, 0.145, 0.07, 8), body), 0, 0.635, 0),
      at(vcol(new THREE.SphereGeometry(0.12, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2), body), 0, 0.665, 0),
      at(vcol(new THREE.CylinderGeometry(0.035, 0.035, 0.07, 5), cap), 0, 0.8, 0)
    ];
    for (const sx of [-1, 1]) { const n = vcol(new THREE.CylinderGeometry(0.05, 0.05, 0.12, 6), cap); n.rotateZ(Math.PI / 2); parts.push(at(n, sx * 0.15, 0.45, 0)); }
    const f = vcol(new THREE.CylinderGeometry(0.068, 0.068, 0.1, 6), cap); f.rotateX(Math.PI / 2); parts.push(at(f, 0, 0.47, 0.15));
    return mergeGeometries(parts);
  };
  const bin = (body) => mergeGeometries([
    at(vcol(new THREE.CylinderGeometry(0.29, 0.25, 0.82, 12, 1, true), body), 0, 0.41, 0),
    at(vcol(new THREE.CylinderGeometry(0.25, 0.25, 0.02, 12), body), 0, 0.01, 0),
    at(vcol(new THREE.CylinderGeometry(0.275, 0.275, 0.02, 12), '#2b2b2a'), 0, 0.72, 0), // 안에 담긴 쓰레기
    at(vcol(new THREE.TorusGeometry(0.29, 0.022, 4, 12).rotateX(Math.PI / 2), body), 0, 0.82, 0)
  ]);
  // 표지판은 길 방향(±z)을 봐요
  const sign = mergeGeometries([
    at(vcol(new THREE.CylinderGeometry(0.03, 0.03, 2.9, 6), '#80848a'), 0, 1.45, 0),
    at(vcol(new THREE.BoxGeometry(0.3, 0.42, 0.02), '#f1f1ee'), 0, 2.45, 0.04),
    at(vcol(new THREE.BoxGeometry(0.3, 0.08, 0.024), '#b3262a'), 0, 2.6, 0.04),
    at(vcol(new THREE.BoxGeometry(0.3, 0.3, 0.02), '#f1f1ee'), 0, 2.0, 0.04),
    at(vcol(new THREE.BoxGeometry(0.3, 0.07, 0.024), '#23703f'), 0, 2.1, 0.04)
  ]);
  const bollard = mergeGeometries([
    at(vcol(new THREE.CylinderGeometry(0.09, 0.1, 0.78, 8, 1, true), '#9ea3a8'), 0, 0.39, 0),
    at(vcol(new THREE.CylinderGeometry(0.096, 0.096, 0.07, 8, 1, true), '#e2b320'), 0, 0.66, 0),
    at(vcol(new THREE.SphereGeometry(0.09, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2), '#9ea3a8'), 0, 0.78, 0)
  ]);
  const man = mergeGeometries([
    vcol(new THREE.CircleGeometry(0.29, 14), '#3a3b3d'),
    vcol(new THREE.RingGeometry(0.29, 0.34, 14), '#55575a')
  ]);
  man.rotateX(-Math.PI / 2);
  // 자전거 거치대: 뒤집은 ㄷ자 쇠 파이프 (앞 +z 가 찻길 쪽, 파이프 면은 연석과 직각)
  const rk = [];
  const RW = 0.38, RH = 0.86;
  const arc = [];
  for (let i = 0; i <= 6; i++) { const a = Math.PI * (i / 6); arc.push([0, RH - 0.18 + Math.sin(a) * 0.18, -Math.cos(a) * RW]); }
  rk.push(rod([0, 0, -RW], arc[0], 0.03), rod(arc[6], [0, 0, RW], 0.03));
  for (let i = 0; i < 6; i++) rk.push(rod(arc[i], arc[i + 1], 0.03));
  const rack = mergeGeometries(rk.map((g) => { g.deleteAttribute('uv'); return vcol(g, '#2a2c2e'); }));
  // 화분: 사각 화분(짙은 회색·테라코타) + 둥근 잎 덤불
  const planter = (pot, leaf) => {
    const box = at(vcol(new THREE.BoxGeometry(0.62, 0.5, 0.5), pot), 0, 0.25, 0);
    const rim = at(vcol(new THREE.BoxGeometry(0.66, 0.05, 0.54), pot), 0, 0.5, 0);
    const bush = new THREE.IcosahedronGeometry(0.36, 1);
    bush.scale(1.0, 0.8, 0.85);
    const pos = bush.attributes.position;
    for (let i = 0; i < pos.count; i++) { const k = 0.85 + 0.3 * Math.abs(Math.sin(i * 12.9898) * 43758.5453 % 1); pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k, pos.getZ(i) * k); }
    bush.computeVertexNormals();
    return mergeGeometries([box.toNonIndexed(), rim.toNonIndexed(), at(vcol(bush, leaf), 0, 0.72, 0)]);
  };
  shared.props = { hyd: hydrant('#b3221b'), hydY: hydrant('#d6a21f'), bin: bin('#2f4d36'), binG: bin('#5a5f64'), sign, boll: bollard, man, rack, planter: planter('#3a3a3c', '#3d6b2e'), planterR: planter('#9a5236', '#4f7a34') };
  return tagGeoms(shared.props, 'props');
}

/** 현관 계단(k칸, 한 칸 18cm)과 양옆 검은 쇠 난간을 한 덩어리로. 벽은 z = 0, 계단은 +z 쪽으로 나와요.
 *  정점 색: 계단은 흰색(인스턴스 색 = 돌 색), 난간은 검정 */
export function stoopGeoms(k) {
  shared.stoop = shared.stoop || {};
  if (shared.stoop[k]) return shared.stoop[k];
  const rise = 0.18, tread = 0.28, D0 = 0.9, W = 1.7, h = k * rise, Hr = 0.9;
  const parts = [];
  for (let j = 0; j < k; j++) {
    const hh = h - j * rise, d = D0 + j * tread;
    parts.push(at(vcol(new THREE.BoxGeometry(W, hh, d), '#ffffff'), 0, hh / 2, d / 2));
  }
  const rail = [];
  const zEnd = k > 1 ? D0 + (k - 1.5) * tread : D0;
  const yRail = (z) => (z <= D0 || k < 2 ? h + Hr : h + Hr - ((z - D0) / (zEnd - D0)) * (h - rise));
  for (const sx of [-1, 1]) {
    const x = sx * (W / 2 - 0.05);
    rail.push(rod([x, h + Hr, 0.03], [x, h + Hr, D0], 0.026));
    if (k > 1) rail.push(rod([x, h + Hr, D0], [x, rise + Hr, zEnd], 0.026));
    rail.push(rod([x, h, D0], [x, h + Hr + 0.04, D0], 0.034));
    rail.push(rod([x, rise, zEnd], [x, rise + Hr + 0.06, zEnd], 0.038));
    for (let z = 0.22; z < D0 - 0.1; z += 0.2) rail.push(rod([x, h, z], [x, h + Hr, z], 0.013));
    for (let j = 1; j < k; j++) {
      const z = D0 + (j - 0.5) * tread;
      if (z > zEnd - 0.05) continue;
      rail.push(rod([x, h - j * rise, z], [x, yRail(z), z], 0.013));
    }
  }
  for (const g of rail) parts.push(vcol(g, '#0d0d0d'));
  shared.stoop[k] = mergeGeometries(parts);
  return tagGeoms(shared.stoop[k], 'stoop.' + k);
}
