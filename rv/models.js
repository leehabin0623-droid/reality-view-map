// 차, 사람, 가로수, 가로등 모델 (특정 차종을 따라 하지 않은 일반 전기 세단)
import * as THREE from 'three';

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

export function treeGeoms() {
  if (shared.tree) return shared.tree;
  const trunk = new THREE.CylinderGeometry(0.11, 0.16, 3.4, 5); trunk.translate(0, 1.7, 0);
  const crown = new THREE.IcosahedronGeometry(1.5, 1);
  const pos = crown.attributes.position;
  for (let i = 0; i < pos.count; i++) { // 잎 덩어리를 조금 울퉁불퉁하게
    const v = new THREE.Vector3().fromBufferAttribute(pos, i);
    const k = 1 + 0.18 * Math.sin(v.x * 3.1 + v.y * 1.7) * Math.cos(v.z * 2.3);
    pos.setXYZ(i, v.x * k, v.y * k * 1.15, v.z * k);
  }
  crown.computeVertexNormals();
  crown.translate(0, 4.6, 0);
  shared.tree = { trunk, crown };
  return shared.tree;
}

export function lampGeoms() {
  if (shared.lamp) return shared.lamp;
  const pole = new THREE.CylinderGeometry(0.07, 0.1, 8, 8); pole.translate(0, 4, 0);
  const arm = new THREE.BoxGeometry(0.08, 0.08, 1.6); arm.translate(0, 7.9, -0.75);
  const head = new THREE.BoxGeometry(0.28, 0.1, 0.6); head.translate(0, 7.85, -1.45);
  shared.lamp = { pole, arm, head };
  return shared.lamp;
}
