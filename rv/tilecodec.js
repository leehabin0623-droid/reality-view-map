// 타일 결과를 워커 → 화면으로 옮기기
// 워커에서 buildTile 이 만든 three 물체(Mesh·InstancedMesh·LineSegments)를 숫자 배열로 풀어 보내고(packTile),
// 화면 쪽에서 진짜 재질과 같이 쓰는 모양을 붙여 다시 세워요(unpackTile).
// 재질은 워커에서 이름(문자열)으로만 다뤄요 (matKeys). 같이 쓰는 모양은 이름표(userData.gk)만 보내요.
import * as THREE from '../vendor/three/three.module.js';
import { GEO } from './geom.js?v=27';
import { treeGeoms, lampGeoms, utilGeoms, signalGeoms, pedGeoms, parkedCarGeoms, propGeoms, stoopGeoms } from './models.js?v=27';
import { beaconGeo, bracketGeom } from './tile.js?v=27';

/** 재질 묶음 M 을 같은 모양의 "이름 나무"로 바꿔요: M.sigLamp.r[0] → 'sigLamp.r.0' */
export function matKeys(M, path = '') {
  if (M && M.isMaterial) return path;
  if (Array.isArray(M)) return M.map((v, i) => matKeys(v, path + (path ? '.' : '') + i));
  if (M && Object.getPrototypeOf(M) === Object.prototype) {
    const o = {};
    for (const [k, v] of Object.entries(M)) if (v && (v.isMaterial || Array.isArray(v) || Object.getPrototypeOf(v) === Object.prototype)) o[k] = matKeys(v, path + (path ? '.' : '') + k);
    return o;
  }
  return undefined;
}
function matByKey(M, key) {
  let o = M;
  for (const k of key.split('.')) o = o[k];
  return o;
}

// 같이 쓰는 모양 찾기 (없으면 그 모양 묶음을 만들어요: 같은 씨앗이라 워커와 똑같아요)
const MAKERS = { tree: treeGeoms, lamp: lampGeoms, util: utilGeoms, sig: signalGeoms, ped: pedGeoms, car: parkedCarGeoms, props: propGeoms, beacon: beaconGeo, bracket: bracketGeom };
function geomByKey(gk) {
  let g = GEO.get(gk);
  if (g) return g;
  const [root, a] = gk.split('.');
  if (root === 'stoop') stoopGeoms(isNaN(+a) ? a : +a);
  else if (MAKERS[root]) MAKERS[root]();
  g = GEO.get(gk);
  if (!g) throw new Error('모양을 찾지 못했어요: ' + gk);
  return g;
}

/* ---------- 워커 쪽: 풀어서 보내기 ---------- */
export function packTile(res) {
  const transfer = new Set();
  const take = (arr) => { transfer.add(arr.buffer); return arr; };
  const geo = (g) => {
    if (g.userData.gk) return { gk: g.userData.gk };
    const attrs = {};
    for (const [k, a] of Object.entries(g.attributes)) attrs[k] = [take(a.array), a.itemSize, a.normalized];
    const out = { attrs };
    if (g.index) out.index = take(g.index.array);
    if (!g.boundingSphere) g.computeBoundingSphere();
    const b = g.boundingSphere;
    out.bs = [b.center.x, b.center.y, b.center.z, b.radius];
    if (g.groups.length) out.groups = g.groups;
    return out;
  };
  const ids = new Map(); // 물체 → 번호
  const shared = new Map(); // instanceMatrix 를 함께 쓰는 물체끼리
  const objs = [];
  res.group.children.forEach((o, i) => {
    ids.set(o, i);
    if (o.matrixAutoUpdate) o.updateMatrix();
    const d = {
      t: o.isInstancedMesh ? 'I' : o.isLineSegments ? 'L' : 'M',
      g: geo(o.geometry), m: o.material,
      cast: o.castShadow, recv: o.receiveShadow, ro: o.renderOrder, vis: o.visible, fc: o.frustumCulled, mau: o.matrixAutoUpdate,
      ud: Object.keys(o.userData).length ? o.userData : undefined,
    };
    if (!o.matrix.equals(IDENTITY)) d.mx = o.matrix.toArray();
    if (o.isInstancedMesh) {
      d.n = o.count;
      const s = shared.get(o.instanceMatrix);
      if (s !== undefined) d.imOf = s; // 앞의 물체와 같은 위치 버퍼
      else { shared.set(o.instanceMatrix, i); d.im = take(o.instanceMatrix.array); }
      if (o.instanceColor) d.ic = take(o.instanceColor.array);
      const b = o.boundingSphere;
      if (b) d.bs = [b.center.x, b.center.y, b.center.z, b.radius];
    }
    objs.push(d);
  });
  const idx = (m) => ids.get(m);
  const msg = {
    objs,
    lines: res.lines, names: res.names, lamps: res.lamps, blds: res.blds, labels: res.labels, signs: res.signs,
    chunks: res.chunks.map((c) => ({ o: idx(c.mesh), x: c.x, z: c.z, r: c.r, kind: c.kind, cast: c.cast })),
    parked: res.parked.map((p) => ({ ...p, mesh: idx(p.mesh) })),
    crowns: res.crowns.map(idx), litter: res.litter.map(idx),
  };
  return { msg, transfer: [...transfer] };
}
const IDENTITY = new THREE.Matrix4();

/* ---------- 화면 쪽: 다시 세우기 ---------- */
export function unpackTile(msg, M) {
  const group = new THREE.Group();
  const objs = msg.objs.map((d) => {
    let g;
    if (d.g.gk) g = geomByKey(d.g.gk);
    else {
      g = new THREE.BufferGeometry();
      for (const [k, [arr, size, norm]] of Object.entries(d.g.attrs)) g.setAttribute(k, new THREE.BufferAttribute(arr, size, norm));
      if (d.g.index) g.setIndex(new THREE.BufferAttribute(d.g.index, 1));
      if (d.g.groups) for (const gr of d.g.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
      const b = d.g.bs;
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(b[0], b[1], b[2]), b[3]);
    }
    const mat = matByKey(M, d.m);
    let o;
    if (d.t === 'I') {
      o = new THREE.InstancedMesh(g, mat, 0); // 버퍼는 아래에서 받은 것으로
      o.count = d.n;
      o.instanceMatrix = d.imOf !== undefined ? null : new THREE.InstancedBufferAttribute(d.im, 16);
      if (d.ic) o.instanceColor = new THREE.InstancedBufferAttribute(d.ic, 3);
      if (d.bs) o.boundingSphere = new THREE.Sphere(new THREE.Vector3(d.bs[0], d.bs[1], d.bs[2]), d.bs[3]);
    } else if (d.t === 'L') o = new THREE.LineSegments(g, mat);
    else o = new THREE.Mesh(g, mat);
    o.castShadow = d.cast; o.receiveShadow = d.recv; o.renderOrder = d.ro; o.visible = d.vis; o.frustumCulled = d.fc;
    if (d.ud) Object.assign(o.userData, d.ud);
    if (d.mx) { o.matrix.fromArray(d.mx); o.matrix.decompose(o.position, o.quaternion, o.scale); }
    o.matrixAutoUpdate = d.mau;
    if (!d.mau) o.updateMatrix();
    group.add(o);
    return o;
  });
  // 위치 버퍼를 함께 쓰는 물체 (주차 차의 유리·바퀴·그림자는 차체와 같은 버퍼)
  msg.objs.forEach((d, i) => { if (d.t === 'I' && d.imOf !== undefined) objs[i].instanceMatrix = objs[d.imOf].instanceMatrix; });
  return {
    group,
    lines: msg.lines, names: msg.names, lamps: msg.lamps, blds: msg.blds, labels: msg.labels, signs: msg.signs,
    chunks: msg.chunks.map((c) => ({ mesh: objs[c.o], x: c.x, z: c.z, r: c.r, kind: c.kind, cast: c.cast })),
    parked: msg.parked.map((p) => ({ ...p, mesh: objs[p.mesh] })),
    crowns: msg.crowns.map((i) => objs[i]), litter: msg.litter.map((i) => objs[i]),
  };
}
