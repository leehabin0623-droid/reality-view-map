// 차, 사람, 가로수, 가로등 모델 (특정 차종을 따라 하지 않은 일반 전기 세단)
import * as THREE from 'three';
import { mergeGeometries } from '../vendor/three/addons/utils/BufferGeometryUtils.js';

function profile(pts, depth, bevel = 0.06) {
  const s = new THREE.Shape();
  s.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 6 });
  g.translate(0, 0, -depth / 2);
  return g;
}

const BODY = [[2.32, 0.3], [2.38, 0.55], [2.28, 0.74], [1.9, 0.86], [0.95, 0.94], [-1.0, 0.98], [-2.05, 0.98], [-2.3, 0.86], [-2.36, 0.55], [-2.3, 0.3]];
const GLASS = [[1.0, 0.9], [0.15, 1.38], [-0.95, 1.42], [-1.75, 1.2], [-2.08, 0.96]];

const shared = {};
function carParts() {
  if (shared.car) return shared.car;
  const body = profile(BODY, 1.72);
  const glass = profile(GLASS, 1.52, 0.08);
  const tire = new THREE.CylinderGeometry(0.35, 0.35, 0.26, 24); tire.rotateX(Math.PI / 2);
  const rim = new THREE.CylinderGeometry(0.24, 0.24, 0.27, 18); rim.rotateX(Math.PI / 2);
  const bar = new THREE.BoxGeometry(0.05, 0.05, 1.5);
  shared.car = { body, glass, tire, rim, bar };
  return shared.car;
}

const mats = {};
function m(key, make) { return mats[key] || (mats[key] = make()); }

export function makeCar(color = '#f4f5f6', player = false) {
  const p = carParts();
  const g = new THREE.Group();
  const paint = m('paint' + color, () => new THREE.MeshPhysicalMaterial({ color, metalness: 0.35, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08 }));
  const glassM = m('glass', () => new THREE.MeshPhysicalMaterial({ color: '#0b0f14', metalness: 0.6, roughness: 0.08, clearcoat: 1 }));
  const tireM = m('tire', () => new THREE.MeshStandardMaterial({ color: '#16171a', roughness: 0.9 }));
  const rimM = m('rim', () => new THREE.MeshStandardMaterial({ color: '#8c9196', metalness: 0.8, roughness: 0.35 }));
  const headM = m('head', () => new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#eaf4ff', emissiveIntensity: 1.5 }));
  const tailM = m('tail', () => new THREE.MeshStandardMaterial({ color: '#7a0d10', emissive: '#ff1a1a', emissiveIntensity: 1.2 }));
  const b = new THREE.Mesh(p.body, paint); b.castShadow = true; g.add(b);
  const gl = new THREE.Mesh(p.glass, glassM); gl.castShadow = true; g.add(gl);
  for (const [x, z] of [[1.42, 0.8], [1.42, -0.8], [-1.45, 0.8], [-1.45, -0.8]]) {
    const t = new THREE.Mesh(p.tire, tireM); t.position.set(x, 0.35, z); t.castShadow = true; g.add(t);
    const r = new THREE.Mesh(p.rim, rimM); r.position.set(x, 0.35, z); g.add(r);
  }
  const hl = new THREE.Mesh(p.bar, headM); hl.position.set(2.33, 0.72, 0); g.add(hl);
  const tl = new THREE.Mesh(p.bar, tailM); tl.position.set(-2.38, 0.8, 0); g.add(tl);
  g.userData = { headM, tailM };
  if (player) {
    // 바닥 표시(테슬라 화면처럼 내 차 주변의 은은한 원)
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

/* 잎 카드로 만든 가로수: 잎 뭉치 그림을 붙인 판 여러 장을 둥글게 모아 부피감 있게 */
function rnd(seed) { let x = seed >>> 0 || 1; return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296); }
function crownCards(R, n, cy, rx, ry, size) {
  const pos = [], nor = [], uv = [], idx = [];
  const v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), q = new THREE.Quaternion();
  for (let k = 0; k < n; k++) {
    // 타원체 안 임의 위치 (바깥쪽에 더 많이)
    const u = R() * 2 - 1, th = R() * Math.PI * 2, r = Math.sqrt(1 - u * u), d = 0.45 + Math.sqrt(R()) * 0.55;
    const c = new THREE.Vector3(Math.cos(th) * r * rx * d, u * ry * d + cy, Math.sin(th) * r * rx * d);
    // 판 방향: 바깥을 보되 조금씩 흔들기
    const out = new THREE.Vector3(c.x / rx, (c.y - cy) / ry, c.z / rx).normalize();
    const nrm = out.clone().add(new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).multiplyScalar(1.2)).normalize();
    q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), nrm);
    const spin = new THREE.Quaternion().setFromAxisAngle(nrm, R() * Math.PI * 2);
    q.premultiply(spin);
    const s = size * (0.75 + R() * 0.5);
    a.set(s / 2, 0, 0).applyQuaternion(q); b.set(0, s / 2, 0).applyQuaternion(q);
    const base = pos.length / 3;
    for (const [i, j, uu, vv] of [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]]) {
      v.copy(c).addScaledVector(a, i).addScaledVector(b, j);
      pos.push(v.x, v.y, v.z);
      // 빛은 수관 전체가 둥근 덩어리처럼 받도록 (판 방향 대신 중심에서 바깥쪽)
      const nn = new THREE.Vector3(v.x / rx, (v.y - cy) / ry + 0.25, v.z / rx).normalize();
      nor.push(nn.x, nn.y, nn.z);
      uv.push(uu, vv);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}
function trunkGeo(R, h, r0, cy) {
  const parts = [];
  const main = new THREE.CylinderGeometry(r0 * 0.6, r0, h, 6, 1, true); main.translate(0, h / 2, 0); parts.push(main);
  for (let k = 0; k < 3; k++) { // 수관 안으로 뻗는 굵은 가지
    const len = 1.6 + R() * 1.2;
    const br = new THREE.CylinderGeometry(r0 * 0.25, r0 * 0.45, len, 4, 1, true);
    br.translate(0, len / 2, 0);
    br.rotateZ(0.5 + R() * 0.35); br.rotateY((k / 3) * Math.PI * 2 + R() * 0.8);
    br.translate(0, h * (0.82 + R() * 0.12), 0);
    parts.push(br);
  }
  return mergeGeometries(parts);
}
export function treeGeoms() {
  if (shared.tree) return shared.tree;
  const R = rnd(4242);
  // 0: 가로수(조금 높고 갸름), 1: 공원 나무(둥글고 넓게)
  shared.tree = [
    { trunk: trunkGeo(R, 3.6, 0.17, 5), crown: crownCards(R, 32, 5.6, 2.3, 2.1, 2.0) },
    { trunk: trunkGeo(R, 3.0, 0.2, 5), crown: crownCards(R, 34, 5.0, 2.9, 2.2, 2.3) },
  ];
  return shared.tree;
}

/* 신호등: 기둥 + 길 위로 뻗은 팔 + 가로형 신호등 (빨강·노랑·화살표·초록) */
export function signalGeoms() {
  if (shared.sig) return shared.sig;
  const pole = new THREE.CylinderGeometry(0.11, 0.13, 6.8, 8); pole.translate(0, 3.4, 0);
  const arm = new THREE.BoxGeometry(1, 0.14, 0.14); arm.translate(0.5, 6.35, 0);
  const head = new THREE.BoxGeometry(1.5, 0.44, 0.32); head.translate(0, 6.05, 0);
  const lamp = new THREE.CircleGeometry(0.135, 18); // 앞(+z)을 바라봄
  shared.sig = { pole, arm, head, lamp, lampX: [-0.54, -0.18, 0.18, 0.54], lampY: 6.05, lampZ: 0.165 };
  return shared.sig;
}
/* 보행 신호등: 낮은 기둥 + 세로 상자 (위 빨강, 아래 초록) */
export function pedGeoms() {
  if (shared.ped) return shared.ped;
  const pole = new THREE.CylinderGeometry(0.06, 0.07, 3.1, 8); pole.translate(0, 1.55, 0);
  const box = new THREE.BoxGeometry(0.38, 0.78, 0.22); box.translate(0, 2.75, 0);
  const lamp = new THREE.PlaneGeometry(0.27, 0.27);
  shared.ped = { pole, box, lamp, redY: 2.94, greenY: 2.56, lampZ: 0.112 };
  return shared.ped;
}
/* 주차된 차 (많이 그려야 해서 면 수를 줄인 모양) */
export function parkedCarGeoms() {
  if (shared.parked) return shared.parked;
  const lowProfile = (pts, depth) => {
    const sh = new THREE.Shape();
    sh.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) sh.lineTo(pts[i][0], pts[i][1]);
    sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 1 });
    g.translate(0, 0, -depth / 2);
    return g;
  };
  const body = lowProfile(BODY, 1.74), glass = lowProfile(GLASS, 1.54);
  const wheels = [];
  for (const [x, z] of [[1.42, 0.8], [1.42, -0.8], [-1.45, 0.8], [-1.45, -0.8]]) {
    const t = new THREE.CylinderGeometry(0.35, 0.35, 0.24, 8); t.rotateX(Math.PI / 2); t.translate(x, 0.35, z); wheels.push(t);
  }
  shared.parked = { body, glass, wheels: mergeGeometries(wheels) };
  return shared.parked;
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
  return shared.util;
}

export function lampGeoms() {
  if (shared.lamp) return shared.lamp;
  const pole = new THREE.CylinderGeometry(0.07, 0.1, 8, 8); pole.translate(0, 4, 0);
  const arm = new THREE.BoxGeometry(0.08, 0.08, 1.6); arm.translate(0, 7.9, -0.75);
  const head = new THREE.BoxGeometry(0.28, 0.1, 0.6); head.translate(0, 7.85, -1.45);
  shared.lamp = { pole, arm, head };
  return shared.lamp;
}
