// 실제 건물 외관: 브이월드 3D 건물(LoD4, 사진 텍스처)을 리얼리티 뷰 안에 그리기
// - 브이월드 서버에서 바로 받아 화면에만 그려요 (저장·재배포하지 않음, 출처 표시)
// - 지구 중심 좌표(ECEF) → 위경도 → 우리 지도 좌표로 꼭짓점마다 바꿔서 도로와 딱 맞춰요
// - 우리 바닥은 평평하니까 건물마다 가장 낮은 곳을 바닥(y=0)에 내려놓아요
import * as THREE from 'three';
import { DRACOLoader } from '../vendor/three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from '../vendor/three/addons/loaders/KTX2Loader.js';
import { TilesRenderer } from '../vendor/3d-tiles-renderer/index.three.js';
import { GLTFExtensionsPlugin } from '../vendor/3d-tiles-renderer/index.three-plugins.js';

const URL_LOD4 = 'https://cdn.vworld.kr/TDServer/services/map4/TG9ENA.json';
const KOREA = [124.5, 33.0, 131.95, 38.75];
export const inKorea = ([lng, lat]) => lng >= KOREA[0] && lng <= KOREA[2] && lat >= KOREA[1] && lat <= KOREA[3];

// WGS84
const A = 6378137, F = 1 / 298.257223563, E2 = F * (2 - F), B = A * (1 - F), EP2 = (A * A - B * B) / (B * B);
const D2R = Math.PI / 180;

// 화질별: 얼마나 멀리까지 받을지(m), 얼마나 자세히(화면 오차 px), 메모리 한도
const QS = {
  high: { far: 900, err: 16, bytes: 1.0 * 2 ** 30 },
  mid: { far: 650, err: 24, bytes: 0.6 * 2 ** 30 },
  low: { far: 450, err: 36, bytes: 0.35 * 2 ** 30 }
};
// 시간대별 사진 밝기 (사진에는 이미 햇빛이 찍혀 있어서 조명 없이 색만 조절)
const TINT = { day: '#ffffff', sunset: '#f0cfb6', night: '#6a7392' };

/** 원점(위경도, 타원체 높이 h)에서 ECEF → 우리 좌표(x=동, y=위, z=남)로 가는 강체 변환 */
function ecefToLocal(lng, lat, h) {
  const l = lng * D2R, p = lat * D2R;
  const sl = Math.sin(l), cl = Math.cos(l), sp = Math.sin(p), cp = Math.cos(p);
  const N = A / Math.sqrt(1 - E2 * sp * sp);
  const P0 = [(N + h) * cp * cl, (N + h) * cp * sl, (N * (1 - E2) + h) * sp];
  const e = [-sl, cl, 0], n = [-sp * cl, -sp * sl, cp], u = [cp * cl, cp * sl, sp];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return new THREE.Matrix4().set(
    e[0], e[1], e[2], -dot(e, P0),
    u[0], u[1], u[2], -dot(u, P0),
    -n[0], -n[1], -n[2], dot(n, P0),
    0, 0, 0, 1
  );
}

export function createRealBuildings({ renderer, camera, origin, O, timeKey = 'day', quality = 'high', onBaked }) {
  const base = new URL('../', import.meta.url).href;
  const tiles = new TilesRenderer(URL_LOD4);
  const draco = new DRACOLoader().setDecoderPath(base + 'vendor/three/addons/libs/draco/gltf/');
  const ktx = new KTX2Loader().setTranscoderPath(base + 'vendor/three/addons/libs/basis/').detectSupport(renderer);
  tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader: draco, ktxLoader: ktx }));
  tiles.loadSiblings = false;
  // 타일 고르기 전용 카메라: 화면 카메라와 같지만 멀리 보는 거리만 짧게 (너무 먼 건물까지 받지 않기)
  const tcam = new THREE.PerspectiveCamera();
  tiles.setCamera(tcam);
  let Q = QS[quality] || QS.high;
  function applyQuality(k) {
    Q = QS[k] || QS.high;
    tiles.errorTarget = Q.err;
    tiles.lruCache.maxBytesSize = Q.bytes;
    tiles.lruCache.minBytesSize = Q.bytes * 0.75;
  }
  applyQuality(quality);
  function syncCam() {
    tcam.position.copy(camera.position);
    tcam.quaternion.copy(camera.quaternion);
    tcam.fov = camera.fov; tcam.aspect = camera.aspect; tcam.near = camera.near; tcam.far = Q.far;
    tcam.updateProjectionMatrix();
    tcam.updateMatrixWorld(true);
  }
  syncCam();
  tiles.setResolutionFromRenderer(tcam, renderer);

  const st = { tiles, group: tiles.group, mats: new Set(), baked: 0, near: 0, hRef: 30, bases: [], tint: new THREE.Color(TINT[timeKey] || TINT.day), disposed: false };
  let G = ecefToLocal(origin[0], origin[1], st.hRef);
  let Ginv = G.clone().invert();
  const g = tiles.group;
  g.matrixAutoUpdate = false;
  g.matrix.copy(G);
  g.updateMatrixWorld(true);

  // 원점 근처 건물 바닥 높이가 모이면 기준 높이를 맞춰요 (타일 고르기·가리기 계산용)
  function retune() {
    if (st.bases.length < 8) return;
    const s = st.bases.slice().sort((a, b) => a - b);
    const med = s[s.length >> 1];
    if (Math.abs(med - st.hRef) < 6) return;
    st.hRef = med;
    G = ecefToLocal(origin[0], origin[1], st.hRef);
    Ginv = G.clone().invert();
    g.matrix.copy(G); g.updateMatrixWorld(true);
    tiles.forEachLoadedModel((scene) => { if (scene.userData.rvBaked) setInv(scene); });
  }
  function setInv(scene) {
    scene.matrix.copy(Ginv);
    scene.matrix.decompose(scene.position, scene.quaternion, scene.scale);
    scene.matrixWorldNeedsUpdate = true;
  }

  const mercY = (latR) => (1 - Math.log(Math.tan(latR) + 1 / Math.cos(latR)) / Math.PI) / 2;

  /** 꼭짓점을 우리 좌표로 바꾸고 건물마다 바닥에 내려놓기 */
  function bake(geom, M) {
    const pos = geom.attributes.position;
    const n = pos.count;
    const bid = geom.attributes._batchid || geom.attributes._BATCHID || null;
    const out = new Float32Array(n * 3);
    const hs = new Float64Array(n);
    const m = M.elements;
    const minH = new Map();
    let cx = 0, cz = 0;
    for (let i = 0; i < n; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const X = m[0] * x + m[4] * y + m[8] * z + m[12];
      const Y = m[1] * x + m[5] * y + m[9] * z + m[13];
      const Z = m[2] * x + m[6] * y + m[10] * z + m[14];
      const lon = Math.atan2(Y, X);
      const p = Math.hypot(X, Y);
      const th = Math.atan2(Z * A, p * B);
      const s = Math.sin(th), c = Math.cos(th);
      const lat = Math.atan2(Z + EP2 * B * s * s * s, p - E2 * A * c * c * c);
      const sl = Math.sin(lat);
      const N = A / Math.sqrt(1 - E2 * sl * sl);
      const h = p / Math.cos(lat) - N;
      const lx = ((lon / D2R + 180) / 360 - O.X0) * O.Ck;
      const lz = (mercY(lat) - O.Y0) * O.Ck;
      out[i * 3] = lx; out[i * 3 + 2] = lz;
      hs[i] = h;
      cx += lx; cz += lz;
      const b = bid ? bid.getX(i) : 0;
      const cur = minH.get(b);
      if (cur === undefined || h < cur) minH.set(b, h);
    }
    for (let i = 0; i < n; i++) {
      const b = bid ? bid.getX(i) : 0;
      out[i * 3 + 1] = hs[i] - minH.get(b) - 0.25; // 살짝 땅속으로
    }
    geom.setAttribute('position', new THREE.BufferAttribute(out, 3));
    geom.deleteAttribute('normal');
    if (bid) geom.deleteAttribute(geom.attributes._batchid ? '_batchid' : '_BATCHID');
    geom.computeBoundingBox();
    geom.computeBoundingSphere();
    // 기준 높이 맞추기용: 원점 가까운 건물 바닥 높이
    if (n && Math.hypot(cx / n, cz / n) < 400) for (const h of minH.values()) st.bases.length < 200 && st.bases.push(h);
    return n ? Math.hypot(cx / n, cz / n) : 1e9;
  }

  tiles.registerPlugin({
    name: 'RV_BAKE_PLUGIN',
    processTileModel(scene) {
      if (st.disposed) return;
      scene.updateMatrixWorld(true);
      const seen = new Set();
      let nearest = 1e9;
      const meshes = [];
      scene.traverse((o) => { if (o.isMesh) meshes.push(o); });
      for (const o of meshes) {
        if (seen.has(o.geometry)) o.geometry = o.geometry.clone();
        seen.add(o.geometry);
        nearest = Math.min(nearest, bake(o.geometry, o.matrixWorld));
        const old = o.material;
        const map = old && old.map ? old.map : null;
        if (map) { map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); }
        const mat = new THREE.MeshBasicMaterial({ map, color: st.tint, toneMapped: false });
        if (old && old.dispose) old.dispose();
        o.material = mat;
        st.mats.add(mat);
        o.castShadow = true;
        o.receiveShadow = false;
      }
      // 꼭짓점에 모든 변환을 넣었으니 노드 변환은 없애고, 장면은 G의 역행렬로 (G·G⁻¹ = 단위)
      scene.traverse((o) => {
        if (o === scene) return;
        o.position.set(0, 0, 0); o.quaternion.identity(); o.scale.set(1, 1, 1);
        o.matrix.identity(); o.matrixAutoUpdate = false;
      });
      scene.matrixAutoUpdate = false;
      setInv(scene);
      scene.userData.rvBaked = true;
      st.baked++;
      if (nearest < 700) st.near++;
      retune();
      if (onBaked) onBaked(st);
    }
  });
  // 타일이 없어지면 재질도 정리
  tiles.addEventListener('dispose-model', ({ scene }) => {
    scene.traverse((o) => { if (o.isMesh && o.material) { st.mats.delete(o.material); } });
  });

  return {
    st,
    group: g,
    update() { if (st.disposed) return; syncCam(); tiles.update(); },
    resize() { tiles.setResolutionFromRenderer(tcam, renderer); },
    setQuality(k) { applyQuality(k); },
    setTime(k) {
      st.tint.set(TINT[k] || TINT.day);
      for (const m of st.mats) m.color.copy(st.tint);
    },
    setVisible(v) { g.visible = v; },
    dispose() {
      st.disposed = true;
      if (g.parent) g.parent.remove(g);
      tiles.dispose();
      draco.dispose(); ktx.dispose();
      st.mats.clear();
    }
  };
}
