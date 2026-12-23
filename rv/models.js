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

function rnd(seed) { let x = seed >>> 0 || 1; return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296); }
/* 가지 치는 나무: 줄기에서 가지가 2~3개씩 갈라지며 3단계까지 뻗고,
   끝 가지마다 잎(겨울엔 잔가지) 카드를 달아요. o: 모양 값 */
function branchTree(R, o) {
  const wood = [], tips = [];
  const up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion();
  const seg = (a, b, r0, r1, sides) => {
    const d = new THREE.Vector3().subVectors(b, a), len = d.length();
    if (len < 0.01) return;
    const g = new THREE.CylinderGeometry(r1, r0, len, sides, 1, true);
    g.deleteAttribute('uv');
    g.translate(0, len / 2, 0);
    g.applyQuaternion(q.setFromUnitVectors(up, d.normalize()));
    g.translate(a.x, a.y, a.z);
    wood.push(g);
  };
  const jit = (k) => new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).multiplyScalar(k);
  const grow = (p, dir, len, rad, lvl) => {
    const sides = lvl === 0 ? 7 : lvl === 1 ? 5 : lvl === 2 ? 4 : 3;
    let end;
    if (lvl < 2) { // 굵은 가지는 두 마디로 살짝 굽게
      const mid = p.clone().addScaledVector(dir, len * 0.5).add(jit(len * 0.12));
      end = mid.clone().addScaledVector(dir, len * 0.5).add(jit(len * 0.12));
      seg(p, mid, rad, rad * 0.84, sides); seg(mid, end, rad * 0.84, rad * 0.7, sides);
    } else {
      end = p.clone().addScaledVector(dir, len).add(jit(len * 0.15));
      seg(p, end, rad, rad * 0.6, sides);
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
  const trunk = mergeGeometries(wood);
  trunk.computeBoundingSphere();
  return { trunk, crown };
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
  const street = { h0: 2.7, r0: 0.15, levels: 3, fork0: 3, fork3: 0.35, tilt: [0.55, 0.5, 0.6], lenK: 0.72, radK: 0.95, upward: 0.28, leafPerTip: 4, leafSize: 1.45, leader: true };
  const park = { h0: 2.0, r0: 0.2, levels: 3, fork0: 3, fork3: 0.45, tilt: [0.8, 0.62, 0.6], lenK: 0.78, radK: 0.95, upward: 0.14, leafPerTip: 5, leafSize: 1.6, leader: false };
  shared.tree = {
    street: [0, 1, 2].map((i) => branchTree(R, { ...street, h0: street.h0 * (0.9 + i * 0.1), fork0: 3 - (i === 2 ? 1 : 0) })),
    park: [0, 1].map((i) => branchTree(R, { ...park, h0: park.h0 * (0.9 + i * 0.25) })),
    pine: [conifer(R, 9, 2.4)]
  };
  return shared.tree;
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
