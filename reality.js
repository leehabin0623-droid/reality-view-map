// 2단계: 도로·인도를 고르면 열리는 리얼리티뷰 3D 화면
import * as THREE from 'three';
import { Sky } from './vendor/three/addons/objects/Sky.js';
import { EffectComposer } from './vendor/three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from './vendor/three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from './vendor/three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from './vendor/three/addons/postprocessing/OutputPass.js';
import { decodeTile } from './rv/mvt.js';
import { buildTile } from './rv/tile.js';
import { Graph, Mover, bearingOf, angDiff } from './rv/nav.js';
import * as TX from './rv/textures.js';
import { makeCar, makePerson } from './rv/models.js';

const Z = 14;
const C = 40075016.686;
const WANT = new Set(['building', 'transportation', 'transportation_name', 'landcover', 'landuse', 'park', 'water']);
const TILE_FALLBACK = 'https://tiles.openfreemap.org/planet/20261214_190122_pt/{z}/{x}/{y}.pbf';
const $ = (id) => document.getElementById(id);

/* ---------- 좌측 통행 지역 (대략적인 범위) ---------- */
const LEFT_HAND = [
  [122, 24, 146, 46], [-11, 49.8, 2, 61], [112, -44, 154, -10], [166, -48, 179, -34], [68, 6, 90, 36], [60, 23, 75, 37],
  [97, 5, 106, 21], [95, -11, 116, 7], [116, -11, 141, 0], [113.8, 22.1, 114.5, 22.6], [16, -35, 33, -22], [79, 5.8, 82, 10], [88, 20.5, 92.7, 26.7]
];
const isLeftHand = ([lng, lat]) => LEFT_HAND.some(([a, b, c, d]) => lng >= a && lng <= c && lat >= b && lat <= d);

/* ---------- 시간대 ---------- */
const TIMES = {
  day: { label: '낮', elev: 55, az: 160, turb: 5, ray: 1.3, mie: 0.004, g: 0.8, exp: 0.85, sun: 7, sunColor: '#fff1dd', hemi: 0.6, env: 0.12, fog: '#c7d3de', night: 0 },
  sunset: { label: '노을', elev: 6, az: 250, turb: 8, ray: 2.8, mie: 0.012, g: 0.92, exp: 0.62, sun: 4, sunColor: '#ffb27a', hemi: 0.45, env: 0.1, fog: '#d7a98d', night: 0.35 },
  night: { label: '밤', elev: 35, az: 200, turb: 1, ray: 0.2, mie: 0.002, g: 0.7, exp: 0.9, sun: 0.6, sunColor: '#9fb4ff', hemi: 0.4, env: 0.3, fog: '#0b1224', night: 1 }
};
const TIME_ORDER = ['day', 'sunset', 'night'];
function defaultTime() { const h = new Date().getHours(); return h >= 6 && h < 17 ? 'day' : h >= 17 && h < 19 ? 'sunset' : 'night'; }

const QUALITY = {
  high: { label: '고화질', ratio: 2, shadow: 2048, bloom: true },
  mid: { label: '보통', ratio: 1.5, shadow: 1024, bloom: true },
  low: { label: '절약', ratio: 1, shadow: 0, bloom: false }
};
const VIEWS = [
  { label: '뒤에서', car: [15, 0.42], walk: [6.5, 0.36] },
  { label: '높이서', car: [42, 0.95], walk: [22, 0.9] },
  { label: '가까이', car: [8.5, 0.2], walk: [3.6, 0.18] }
];

/* ---------- 상태 ---------- */
let R = null; // 렌더러 등 한 번만 만드는 것들
const S = {
  open: false, mode: 'car', sel: null, O: null, tiles: new Map(), graph: new Graph(), tileUrl: null,
  player: null, model: null, vis: null, visYaw: 0, speed: 0, target: 40, playing: true,
  traffic: [], peds: [], timeKey: defaultTime(), quality: matchMedia('(pointer:coarse)').matches ? 'mid' : 'high', view: 0,
  orbit: 0, pitchAdj: 0, zoomAdj: 1, lastInput: 0, nameT: 0, roadName: '', miniT: 0, lampT: 0, loadT: 0, raf: 0, last: 0
};

/* ---------- 좌표 ---------- */
function mercY(lat) { const r = (lat * Math.PI) / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2; }
function makeOrigin([lng, lat]) { const k = Math.cos((lat * Math.PI) / 180); return { X0: (lng + 180) / 360, Y0: mercY(lat), Ck: C * k }; }
function toLocal([lng, lat]) { const O = S.O; return [((lng + 180) / 360 - O.X0) * O.Ck, (mercY(lat) - O.Y0) * O.Ck]; }
function toLngLat([x, z]) {
  const O = S.O;
  const X = O.X0 + x / O.Ck, Y = O.Y0 + z / O.Ck;
  return [X * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - 2 * Y))) * 180) / Math.PI];
}
function tileOf([x, z]) { const n = 2 ** Z; return [Math.floor((S.O.X0 + x / S.O.Ck) * n), Math.floor((S.O.Y0 + z / S.O.Ck) * n)]; }
function tileCenter(tx, ty) { const n = 2 ** Z; return [((tx + 0.5) / n - S.O.X0) * S.O.Ck, ((ty + 0.5) / n - S.O.Y0) * S.O.Ck]; }
function tileSize() { return S.O.Ck / 2 ** Z; }

/* ---------- 화면 만들기 ---------- */
function buildUI() {
  const el = document.createElement('div');
  el.id = 'rvx';
  el.hidden = true;
  el.innerHTML = `
    <canvas id="rvx-c" aria-label="리얼리티뷰 3D 화면"></canvas>
    <div class="rvx-top">
      <button id="rvx-back" type="button" aria-label="지도로 돌아가기">‹ 지도</button>
      <div class="rvx-road"><b id="rvx-name"></b><span id="rvx-sub"></span></div>
    </div>
    <div class="rvx-tools">
      <button id="rvx-time" type="button" title="시간대 바꾸기"></button>
      <button id="rvx-view" type="button" title="보는 위치 바꾸기"></button>
      <button id="rvx-q" type="button" title="화질 바꾸기"></button>
    </div>
    <div class="rvx-speed"><b id="rvx-kmh">0</b><span>km/h</span></div>
    <div class="rvx-ctrl">
      <button id="rvx-left" type="button" aria-label="다음 갈림길에서 왼쪽">◀<small>좌회전</small></button>
      <button id="rvx-minus" type="button" aria-label="느리게">−</button>
      <button id="rvx-play" type="button" aria-label="멈추기">❚❚</button>
      <button id="rvx-plus" type="button" aria-label="빠르게">+</button>
      <button id="rvx-right" type="button" aria-label="다음 갈림길에서 오른쪽">▶<small>우회전</small></button>
    </div>
    <div class="rvx-mini" id="rvx-mini"></div>
    <div class="rvx-toast" id="rvx-toast" hidden></div>
    <div class="rvx-load" id="rvx-load"><div class="spin"></div><span id="rvx-load-t">주변을 3D로 만드는 중…</span></div>`;
  document.body.appendChild(el);

  $('rvx-back').onclick = close;
  $('rvx-time').onclick = () => { setTime(TIME_ORDER[(TIME_ORDER.indexOf(S.timeKey) + 1) % 3]); };
  $('rvx-view').onclick = () => { S.view = (S.view + 1) % VIEWS.length; S.orbit = 0; S.pitchAdj = 0; S.zoomAdj = 1; syncButtons(); };
  $('rvx-q').onclick = () => { const k = Object.keys(QUALITY); setQuality(k[(k.indexOf(S.quality) + 1) % k.length]); };
  $('rvx-play').onclick = togglePlay;
  $('rvx-plus').onclick = () => changeSpeed(1);
  $('rvx-minus').onclick = () => changeSpeed(-1);
  $('rvx-left').onclick = () => queueTurn('left');
  $('rvx-right').onclick = () => queueTurn('right');

  const cv = $('rvx-c');
  const ptrs = new Map();
  let pinch = 0;
  cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]); S.lastInput = performance.now(); });
  cv.addEventListener('pointermove', (e) => {
    if (!ptrs.has(e.pointerId)) return;
    const prev = ptrs.get(e.pointerId);
    ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    S.lastInput = performance.now();
    if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) S.zoomAdj = clamp(S.zoomAdj * (pinch / d), 0.35, 4);
      pinch = d;
      return;
    }
    S.orbit -= (e.clientX - prev[0]) * 0.006;
    S.pitchAdj = clamp(S.pitchAdj + (e.clientY - prev[1]) * 0.004, -0.35, 0.8);
  });
  const up = (e) => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = 0; };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', (e) => { e.preventDefault(); S.zoomAdj = clamp(S.zoomAdj * Math.exp(e.deltaY * 0.001), 0.35, 4); S.lastInput = performance.now(); }, { passive: false });
  cv.addEventListener('dblclick', () => { S.orbit = 0; S.pitchAdj = 0; S.zoomAdj = 1; });

  window.addEventListener('keydown', (e) => {
    if (!S.open) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowLeft') queueTurn('left');
    else if (e.key === 'ArrowRight') queueTurn('right');
    else if (e.key === 'ArrowUp') changeSpeed(1);
    else if (e.key === 'ArrowDown') changeSpeed(-1);
    else if (e.key === ' ') togglePlay();
    else return;
    e.preventDefault();
  });
  window.addEventListener('resize', () => S.open && resize());
}

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

function initRenderer() {
  const canvas = $('rvx-c');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: !!window.RV_TEST });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.5, 4000);

  const sky = new Sky();
  sky.scale.setScalar(3000);
  scene.add(sky);
  const envScene = new THREE.Scene();
  const envSky = new Sky(); envSky.scale.setScalar(1000); envScene.add(envSky);
  const pmrem = new THREE.PMREMGenerator(renderer);

  const hemi = new THREE.HemisphereLight('#dfe9f5', '#6b6153', 1);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#ffffff', 3);
  sun.shadow.camera.left = -130; sun.shadow.camera.right = 130; sun.shadow.camera.top = 130; sun.shadow.camera.bottom = -130;
  sun.shadow.camera.near = 10; sun.shadow.camera.far = 900;
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.5;
  scene.add(sun); scene.add(sun.target);

  // 밤 하늘의 별
  const starPos = [];
  for (let i = 0; i < 1500; i++) {
    const u = Math.random(), v = Math.random() * 0.9 + 0.05;
    const th = u * Math.PI * 2, ph = Math.acos(v);
    starPos.push(Math.sin(ph) * Math.cos(th) * 2500, Math.cos(ph) * 2500, Math.sin(ph) * Math.sin(th) * 2500);
  }
  const starGeo = new THREE.BufferGeometry(); starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: '#cfd8ff', size: 2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8 }));
  scene.add(stars);

  // 바닥
  const groundTex = TX.ground(); groundTex.repeat.set(4000, 4000);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000), new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.95 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
  scene.add(ground);

  // 밤 가로등 불빛 (가까운 가로등에만)
  const lampLights = [];
  for (let i = 0; i < 6; i++) { const l = new THREE.PointLight('#ffc98a', 0, 34, 1.6); scene.add(l); lampLights.push(l); }

  const po = (f) => ({ polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: f });
  const M = {
    facade: [0, 1, 2].map((i) => new THREE.MeshStandardMaterial({
      map: TX.facade(i), emissiveMap: TX.facade(i, true), emissive: '#ffffff', emissiveIntensity: 0, vertexColors: true,
      roughness: i === 0 ? 0.22 : 0.85, metalness: i === 0 ? 0.55 : 0.04
    })),
    roof: new THREE.MeshStandardMaterial({ map: TX.roof(), vertexColors: true, roughness: 0.92 }),
    asphalt: new THREE.MeshStandardMaterial({ map: TX.asphalt(), roughness: 0.86, ...po(-3) }),
    sidewalk: new THREE.MeshStandardMaterial({ map: TX.pavers(), roughness: 0.9, ...po(-2) }),
    path: new THREE.MeshStandardMaterial({ map: TX.pavers(), color: '#efe6dc', roughness: 0.9, ...po(-2) }),
    plaza: new THREE.MeshStandardMaterial({ color: '#b16e5f', roughness: 0.9, ...po(-2) }),
    white: new THREE.MeshStandardMaterial({ color: '#f4f4f2', roughness: 0.55, ...po(-5) }),
    yellow: new THREE.MeshStandardMaterial({ color: '#f1b92c', roughness: 0.55, ...po(-5) }),
    grass: new THREE.MeshStandardMaterial({ map: TX.grass(), roughness: 0.95, ...po(-1) }),
    wood: new THREE.MeshStandardMaterial({ map: TX.grass('#3e6a2a', 5), roughness: 0.95, ...po(-1) }),
    pitch: new THREE.MeshStandardMaterial({ map: TX.grass('#4b9a42', 9), roughness: 0.9, ...po(-1) }),
    sand: new THREE.MeshStandardMaterial({ color: '#d8c79c', roughness: 0.95, ...po(-1) }),
    track: new THREE.MeshStandardMaterial({ color: '#b4553f', roughness: 0.9, ...po(-1) }),
    water: new THREE.MeshStandardMaterial({ color: '#2b5873', roughness: 0.06, metalness: 0.35, ...po(-1) }),
    rail: new THREE.MeshStandardMaterial({ color: '#6c665f', roughness: 0.95, ...po(-1) }),
    trunk: new THREE.MeshStandardMaterial({ color: '#5a4434', roughness: 0.9 }),
    leaf: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85, flatShading: true }),
    metal: new THREE.MeshStandardMaterial({ color: '#50555b', roughness: 0.45, metalness: 0.6 }),
    lamp: new THREE.MeshStandardMaterial({ color: '#dfe3e6', emissive: '#ffd59a', emissiveIntensity: 0 })
  };
  for (const k of ['asphalt']) M[k].map.repeat.set(1, 1);

  R = { renderer, scene, camera, sky, envSky, envScene, pmrem, hemi, sun, stars, ground, lampLights, M, composer: null, bloom: null, envRT: null };
}

function resize() {
  const { renderer, camera } = R;
  const w = innerWidth, h = innerHeight;
  const q = QUALITY[S.quality];
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, q.ratio));
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  if (R.composer) { R.composer.setPixelRatio(renderer.getPixelRatio()); R.composer.setSize(w, h); }
}

function setQuality(k) {
  S.quality = k;
  try { localStorage.setItem('rv-quality', k); } catch (e) { /* 무시 */ }
  const q = QUALITY[k];
  const { renderer, sun } = R;
  renderer.shadowMap.enabled = !!q.shadow;
  sun.castShadow = !!q.shadow;
  if (q.shadow) {
    sun.shadow.mapSize.set(q.shadow, q.shadow);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  }
  R.scene.traverse((o) => { if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach((m) => (m.needsUpdate = true)); } });
  resize();
  updateBloom();
  syncButtons();
}

function updateBloom() {
  const want = QUALITY[S.quality].bloom && TIMES[S.timeKey].night > 0.3;
  if (want && !R.composer) {
    const c = new EffectComposer(R.renderer);
    c.addPass(new RenderPass(R.scene, R.camera));
    R.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.55, 0.5, 0.82);
    c.addPass(R.bloom);
    c.addPass(new OutputPass());
    R.composer = c;
    resize();
  } else if (!want && R.composer) {
    R.composer.dispose(); R.composer = null; R.bloom = null;
  }
  if (R.bloom) R.bloom.strength = S.timeKey === 'night' ? 0.6 : 0.3;
}

function setTime(k) {
  S.timeKey = k;
  const T = TIMES[k];
  const { renderer, scene, sky, envSky, sun, hemi, stars, M } = R;
  const phi = THREE.MathUtils.degToRad(90 - T.elev), th = THREE.MathUtils.degToRad(180 - T.az); // 나침반 방위(0=북) → three 좌표(북=-z)
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, phi, th);
  R.sunDir = sunDir;
  for (const s of [sky, envSky]) {
    const u = s.material.uniforms;
    u.turbidity.value = T.turb; u.rayleigh.value = T.ray; u.mieCoefficient.value = T.mie; u.mieDirectionalG.value = T.g;
    u.sunPosition.value.copy(sunDir);
  }
  const night = T.night;
  sky.visible = k !== 'night';
  stars.visible = k === 'night';
  scene.background = k === 'night' ? new THREE.Color('#070d1d') : null;
  scene.fog = new THREE.Fog(T.fog, k === 'night' ? 120 : 260, k === 'night' ? 900 : 1500);
  renderer.toneMappingExposure = T.exp;
  sun.color.set(T.sunColor); sun.intensity = T.sun;
  hemi.intensity = T.hemi;
  hemi.color.set(k === 'night' ? '#4a5a8a' : k === 'sunset' ? '#f2c7a6' : '#dfe9f5');
  hemi.groundColor.set(k === 'night' ? '#1a1a22' : '#6b6153');
  M.facade.forEach((m) => (m.emissiveIntensity = night >= 1 ? 0.8 : night * 0.3));
  M.lamp.emissiveIntensity = night >= 1 ? 4 : 0;
  for (const l of R.lampLights) l.intensity = night >= 1 ? 35 : 0;
  // 반사용 환경
  if (R.envRT) R.envRT.dispose();
  if (k === 'night') {
    const es = new THREE.Scene(); es.background = new THREE.Color('#1a2238');
    R.envRT = R.pmrem.fromScene(es, 0.04);
  } else R.envRT = R.pmrem.fromScene(R.envScene, 0.02);
  scene.environment = R.envRT.texture;
  scene.environmentIntensity = T.env;
  if (S.model && S.model.userData.headLight) {
    S.model.userData.headLight.intensity = night >= 1 ? 140 : 0;
  }
  updateBloom();
  syncButtons();
}

function syncButtons() {
  $('rvx-time').textContent = TIMES[S.timeKey].label;
  $('rvx-q').textContent = QUALITY[S.quality].label;
  $('rvx-view').textContent = VIEWS[S.view].label;
  $('rvx-play').textContent = S.playing ? '❚❚' : '▶';
  $('rvx-play').setAttribute('aria-label', S.playing ? '멈추기' : '출발');
}

function toast(msg, ms = 2200) {
  const t = $('rvx-toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.h);
  if (ms) toast.h = setTimeout(() => (t.hidden = true), ms);
}

function togglePlay() { S.playing = !S.playing; syncButtons(); }
function changeSpeed(d) {
  if (S.mode === 'car') S.target = clamp(S.target + d * 10, 10, 110);
  else S.target = clamp(S.target + d * 2, 2, 20);
  if (!S.playing) { S.playing = true; syncButtons(); }
  toast(`목표 속도 ${S.target} km/h`, 1200);
}
function queueTurn(dir) {
  if (!S.player) return;
  if (S.player.turn === dir) { S.player.turn = null; toast('예약을 취소했어요', 1200); return; }
  S.player.turn = dir;
  toast(`다음 갈림길에서 ${dir === 'left' ? '왼쪽' : '오른쪽'}으로 갈게요`, 0);
  if (!S.playing) { S.playing = true; syncButtons(); }
}

/* ---------- 타일 불러오기 ---------- */
async function tileUrl() {
  if (S.tileUrl) return S.tileUrl;
  try {
    const src = window.rvMap && window.rvMap.getStyle().sources.openmaptiles;
    const url = (src && src.url) || 'https://tiles.openfreemap.org/planet';
    const j = await (await fetch(url)).json();
    S.tileUrl = j.tiles[0];
  } catch (e) { S.tileUrl = TILE_FALLBACK; }
  return S.tileUrl;
}

async function fetchTile(tx, ty) {
  const url = (await tileUrl()).replace('{z}', Z).replace('{x}', tx).replace('{y}', ty);
  const res = await fetch(url);
  if (!res.ok) throw new Error('타일 ' + res.status);
  let buf = new Uint8Array(await res.arrayBuffer());
  if (buf[0] === 0x1f && buf[1] === 0x8b && 'DecompressionStream' in window) {
    const ds = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
    buf = new Uint8Array(await new Response(ds).arrayBuffer());
  }
  return buf;
}

function neededTiles(p, radius) {
  const ts = tileSize();
  const [cx, cy] = tileOf(p);
  const out = [];
  for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) {
    const tx = cx + dx, ty = cy + dy;
    const [mx, mz] = tileCenter(tx, ty);
    // 타일 사각형까지의 거리
    const ddx = Math.max(0, Math.abs(p[0] - mx) - ts / 2), ddz = Math.max(0, Math.abs(p[1] - mz) - ts / 2);
    const d = Math.hypot(ddx, ddz);
    if (d <= radius) out.push({ key: `${tx}/${ty}`, tx, ty, d });
  }
  return out.sort((a, b) => a.d - b.d);
}

const session = { id: 0 };
function loadTile(t) {
  if (S.tiles.has(t.key)) return S.tiles.get(t.key).promise;
  const sid = session.id;
  const entry = { state: 'loading', group: null, lamps: [] };
  entry.promise = (async () => {
    try {
      const buf = await fetchTile(t.tx, t.ty);
      if (sid !== session.id) return;
      await new Promise((r) => setTimeout(r, 0));
      const data = decodeTile(buf, WANT);
      const res = buildTile(data, Z, t.tx, t.ty, S.O, R.M);
      if (sid !== session.id || !S.tiles.has(t.key)) { disposeGroup(res.group); return; }
      entry.group = res.group; entry.lamps = res.lamps;
      R.scene.add(res.group);
      S.graph.addTile(t.key, res.lines, res.names);
      entry.state = 'ready';
    } catch (err) {
      console.error(err);
      entry.state = 'error';
    }
  })();
  S.tiles.set(t.key, entry);
  return entry.promise;
}

function disposeGroup(g) {
  g.traverse((o) => {
    if (o.isInstancedMesh) o.dispose();
    else if (o.isMesh) o.geometry.dispose();
  });
}

function unloadFar(p) {
  const ts = tileSize();
  for (const [key, e] of S.tiles) {
    const [tx, ty] = key.split('/').map(Number);
    const [mx, mz] = tileCenter(tx, ty);
    if (Math.hypot(p[0] - mx, p[1] - mz) > ts * 1.9 && e.state !== 'loading') {
      if (e.group) { R.scene.remove(e.group); disposeGroup(e.group); }
      S.graph.removeTile(key);
      S.tiles.delete(key);
    }
  }
}

function streamAround(p) {
  const rad = S.mode === 'car' ? 750 : 450;
  for (const t of neededTiles(p, rad)) loadTile(t);
  unloadFar(p);
}

/* ---------- 주변 차와 사람 ---------- */
const CAR_COLORS = ['#1d1f22', '#f2f2f2', '#9aa0a6', '#3b4a5e', '#7b1f24', '#c9cdd1', '#2d3b2c', '#d9d4c8'];
const SHIRTS = ['#e4572e', '#2f7bff', '#f3c623', '#5c6bc0', '#26a69a', '#ec407a', '#8d6e63', '#455a64'];

function spawnAround(list, kind, count) {
  const p = S.vis;
  for (let i = list.length; i < count; i++) {
    const m = new Mover(S.graph, kind === 'car' ? 'car' : 'walk', { leftHand: S.leftHand, wander: 0.35 });
    const ang = Math.random() * Math.PI * 2, r = 60 + Math.random() * 260;
    const q = [p[0] + Math.cos(ang) * r, p[1] + Math.sin(ang) * r];
    const seg = S.graph.nearestSegment(q, 120, (L) => m.accept(L) && (kind === 'car' ? L.car && L.cls !== 'service' : true));
    if (!seg) break;
    const dir = kind === 'car' && seg.L.oneway ? seg.L.oneway : Math.random() < 0.5 ? 1 : -1;
    m.place(seg.L, seg.i, seg.t, dir);
    m.lane = Math.random() < 0.5 ? 0 : 1;
    const model = kind === 'car' ? makeCar(CAR_COLORS[(Math.random() * CAR_COLORS.length) | 0]) : makePerson(SHIRTS[(Math.random() * SHIRTS.length) | 0], false);
    const pivot = new THREE.Group(); pivot.add(model);
    R.scene.add(pivot);
    list.push({ m, pivot, model, speed: kind === 'car' ? (25 + Math.random() * 25) / 3.6 : (3.5 + Math.random() * 1.5) / 3.6, phase: Math.random() * 6 });
  }
}

function clearNPC(list) { for (const n of list) R.scene.remove(n.pivot); list.length = 0; }

function updateNPC(list, dt, kind) {
  const p = S.vis;
  for (let i = list.length - 1; i >= 0; i--) {
    const n = list[i];
    // 내 차 바로 앞에서는 속도를 줄여서 겹치지 않게
    let v = n.speed;
    if (kind === 'car' && S.mode === 'car') {
      const q = n.m.position();
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (d < 9) v *= 0.3;
    }
    try { n.m.advance(v * dt); } catch (e) { /* 그래프 변경 중 */ }
    const q = n.m.position();
    if (Math.hypot(q[0] - p[0], q[1] - p[1]) > 420 || !S.graph.tiles.size) { R.scene.remove(n.pivot); list.splice(i, 1); continue; }
    const h = n.m.heading();
    n.pivot.position.set(q[0], 0, q[1]);
    n.pivot.rotation.y = Math.PI / 2 - h;
    if (kind === 'walk') { n.phase += dt * 7; swing(n.model, n.phase); }
  }
}

function swing(model, ph) {
  const legs = model.userData.legs; if (!legs) return;
  legs[0].rotation.z = Math.sin(ph) * 0.45; legs[1].rotation.z = -Math.sin(ph) * 0.45;
}

/* ---------- 열기/닫기 ---------- */
let mapState = null, marker = null, miniHandler = null;

async function open(sel) {
  if (S.open) return;
  if (!document.getElementById('rvx')) buildUI();
  if (!R) {
    initRenderer();
    try { const q = localStorage.getItem('rv-quality'); if (q && QUALITY[q]) S.quality = q; } catch (e) { /* 무시 */ }
  }
  session.id++;
  S.open = true; S.sel = sel; S.mode = sel.walk ? 'walk' : 'car';
  S.O = makeOrigin(sel.lngLat);
  S.leftHand = isLeftHand(sel.lngLat);
  S.target = S.mode === 'car' ? 40 : 5; S.speed = 0; S.playing = true;
  S.orbit = 0; S.pitchAdj = 0; S.zoomAdj = 1; S.roadName = sel.name || '';
  S.graph = new Graph(); S.tiles = new Map();
  $('rvx').hidden = false;
  document.documentElement.classList.add('rvx-on');
  $('rvx-load').hidden = false; $('rvx-load-t').textContent = '주변을 3D로 만드는 중…';
  $('rvx-name').textContent = S.roadName || (S.mode === 'car' ? '이름 없는 도로' : '보행로');
  $('rvx-sub').textContent = S.mode === 'car' ? '차도 · 자동 주행' : '인도 · 걷기';
  $('rvx-left').querySelector('small').textContent = S.mode === 'car' ? '좌회전' : '왼쪽';
  $('rvx-right').querySelector('small').textContent = S.mode === 'car' ? '우회전' : '오른쪽';
  setQuality(S.quality);
  setTime(S.timeKey);
  attachMini(sel.lngLat);

  // 모델
  if (S.model) R.scene.remove(S.model);
  const inner = S.mode === 'car' ? makeCar('#f4f5f6', true) : makePerson('#2f7bff', true);
  const pivot = new THREE.Group(); pivot.add(inner);
  if (S.mode === 'car') {
    const hl = new THREE.SpotLight('#eef4ff', 0, 80, 0.5, 0.6, 1.4);
    hl.position.set(2.2, 0.8, 0); hl.target.position.set(25, 0, 0);
    inner.add(hl); inner.add(hl.target);
    pivot.userData.headLight = hl;
  }
  pivot.userData.inner = inner;
  S.model = pivot;
  R.scene.add(pivot);
  setTime(S.timeKey);

  S.vis = [0, 0];
  pivot.position.set(0, 0, 0);
  placeCamera(0, true);
  S.last = performance.now();
  cancelAnimationFrame(S.raf);
  S.raf = requestAnimationFrame(loop);

  const sid = session.id;
  const first = neededTiles([0, 0], 500);
  let done = 0;
  await Promise.all(first.map((t) => loadTile(t).then(() => { done++; if (sid === session.id) $('rvx-load-t').textContent = `주변을 3D로 만드는 중… ${done}/${first.length}`; })));
  if (sid !== session.id) return;
  if (!placePlayer([0, 0], sel)) {
    $('rvx-load-t').textContent = '이 근처 도로 정보를 불러오지 못했어요. 다른 길을 골라 주세요.';
    return;
  }
  $('rvx-load').hidden = true;
  streamAround(S.vis);
}

function placePlayer(p, sel) {
  const m = new Mover(S.graph, S.mode, {
    leftHand: S.leftHand,
    onJunction: () => { $('rvx-toast').hidden = true; }
  });
  const same = (L) => m.accept(L) && (!sel || L.cls === sel.cls);
  const seg = S.graph.nearestSegment(p, 30, same) || S.graph.nearestSegment(p, 120, (L) => m.accept(L));
  if (!seg) return false;
  const dir = S.mode === 'car' && seg.L.oneway ? seg.L.oneway : 1;
  m.place(seg.L, seg.i, seg.t, dir);
  S.player = m;
  S.vis = m.position();
  S.visYaw = m.heading();
  placeCamera(0, true);
  return true;
}

function close() {
  if (!S.open) return;
  S.open = false;
  session.id++;
  cancelAnimationFrame(S.raf);
  for (const [, e] of S.tiles) if (e.group) { R.scene.remove(e.group); disposeGroup(e.group); }
  S.tiles.clear(); S.graph = new Graph();
  clearNPC(S.traffic); clearNPC(S.peds);
  if (S.model) { R.scene.remove(S.model); S.model = null; }
  S.player = null;
  detachMini();
  $('rvx').hidden = true;
  document.documentElement.classList.remove('rvx-on');
}

/* ---------- 미니맵 (기존 지도를 모서리로 옮겨 사용) ---------- */
function attachMini(lngLat) {
  const map = window.rvMap; if (!map) return;
  const el = $('map');
  mapState = { center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(), next: el.nextSibling };
  $('rvx-mini').appendChild(el);
  map.resize();
  map.jumpTo({ center: lngLat, zoom: 16, bearing: 0, pitch: 0 });
  if (!marker) {
    const m = document.createElement('div');
    m.className = 'rvx-marker';
    m.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26"><path d="M12 2l7 18-7-4-7 4z" fill="#2f7bff" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    marker = new maplibregl.Marker({ element: m, rotationAlignment: 'map' });
  }
  marker.setLngLat(lngLat).addTo(map);
  if (!miniHandler) {
    miniHandler = (e) => {
      if (!S.open) return false;
      teleport([e.lngLat.lng, e.lngLat.lat]);
      return 'keep';
    };
    (window.rvOnClick = window.rvOnClick || []).unshift(miniHandler);
  }
}

function detachMini() {
  const map = window.rvMap; if (!map || !mapState) return;
  const el = $('map');
  document.body.insertBefore(el, document.body.firstChild);
  if (marker) marker.remove();
  map.resize();
  map.jumpTo({ center: mapState.center, zoom: mapState.zoom, bearing: mapState.bearing, pitch: mapState.pitch });
  mapState = null;
}

async function teleport(lngLat) {
  const p = toLocal(lngLat);
  const sid = session.id;
  toast('그 위치로 이동하는 중…', 0);
  await Promise.all(neededTiles(p, 300).map(loadTile));
  if (sid !== session.id) return;
  if (placePlayer(p, null)) { clearNPC(S.traffic); clearNPC(S.peds); toast('여기서 다시 출발해요', 1500); streamAround(S.vis); }
  else toast('그 근처에는 갈 수 있는 길이 없어요', 1800);
}

/* ---------- 매 프레임 ---------- */
function placeCamera(dt, snap) {
  const v = VIEWS[S.view][S.mode];
  const dist = v[0] * S.zoomAdj;
  const pitch = clamp(v[1] + S.pitchAdj, 0.06, 1.35);
  const yaw = S.visYaw + S.orbit;
  const fx = Math.sin(yaw), fz = -Math.cos(yaw);
  const [x, z] = S.vis;
  const tgt = new THREE.Vector3(x + fx * (S.mode === 'car' ? 5 : 2), S.mode === 'car' ? 1.2 : 1.3, z + fz * (S.mode === 'car' ? 5 : 2));
  const pos = new THREE.Vector3(x - fx * dist * Math.cos(pitch), (S.mode === 'car' ? 1.4 : 1.5) + dist * Math.sin(pitch), z - fz * dist * Math.cos(pitch));
  const cam = R.camera;
  if (snap) { cam.position.copy(pos); }
  else cam.position.lerp(pos, 1 - Math.exp(-dt * 6));
  cam.lookAt(tgt);
}

function loop(now) {
  if (!S.open) return;
  S.raf = requestAnimationFrame(loop);
  const dt = Math.min(0.1, (now - S.last) / 1000 || 0.016);
  S.last = now;
  step(dt, now);
  render();
}

function step(dt, now) {
  const P = S.player;
  if (P) {
    const tgt = S.playing ? S.target / 3.6 : 0;
    S.speed += (tgt - S.speed) * (1 - Math.exp(-dt * (tgt > S.speed ? 0.9 : 2.2)));
    if (S.speed < 0.02 && !S.playing) S.speed = 0;
    try { P.advance(S.speed * dt); } catch (e) { console.error(e); }
    const pos = P.position();
    const k = 1 - Math.exp(-dt * 7);
    S.vis = [S.vis[0] + (pos[0] - S.vis[0]) * k, S.vis[1] + (pos[1] - S.vis[1]) * k];
    S.visYaw += angDiff(S.visYaw, P.heading()) * (1 - Math.exp(-dt * 4));
    S.model.position.set(S.vis[0], 0, S.vis[1]);
    const inner = S.model.userData.inner;
    S.model.rotation.y = Math.PI / 2 - S.visYaw;
    if (S.mode === 'walk') {
      S.walkPh = (S.walkPh || 0) + dt * S.speed * 4.2;
      swing(inner, S.walkPh);
    }
    $('rvx-kmh').textContent = Math.round(S.speed * 3.6);

    // 사람이 화면을 돌린 뒤 3초가 지나면 천천히 원래 시점으로
    if (now - S.lastInput > 3000) S.orbit *= Math.exp(-dt * 1.2);

    S.loadT -= dt;
    if (S.loadT <= 0) { S.loadT = 1; streamAround(S.vis); }
    S.nameT -= dt;
    if (S.nameT <= 0) {
      S.nameT = 0.6;
      const nm = S.graph.nameAt(S.vis, S.mode === 'car' ? 14 : 22);
      if (nm && nm !== S.roadName) { S.roadName = nm; }
      const label = S.roadName || (S.mode === 'car' ? '이름 없는 도로' : '보행로');
      $('rvx-name').textContent = S.mode === 'walk' && P.L.car ? `${label} 옆 인도` : label;
    }
    S.miniT -= dt;
    if (S.miniT <= 0 && window.rvMap) {
      S.miniT = 0.25;
      const ll = toLngLat(S.vis);
      marker && marker.setLngLat(ll).setRotation((S.visYaw * 180) / Math.PI);
      window.rvMap.jumpTo({ center: ll });
    }
    // 주변 차·사람
    if (S.graph.tiles.size) {
      spawnAround(S.traffic, 'car', S.quality === 'low' ? 6 : 14);
      spawnAround(S.peds, 'walk', S.quality === 'low' ? 4 : 12);
    }
    updateNPC(S.traffic, dt, 'car');
    updateNPC(S.peds, dt, 'walk');
    // 밤: 가까운 가로등에 불빛 붙이기
    S.lampT -= dt;
    if (S.lampT <= 0 && S.timeKey === 'night') {
      S.lampT = 0.7;
      const all = [];
      for (const e of S.tiles.values()) for (const l of e.lamps) {
        const d = Math.hypot(l[0] - S.vis[0], l[1] - S.vis[1]);
        if (d < 90) all.push([d, l]);
      }
      all.sort((a, b) => a[0] - b[0]);
      R.lampLights.forEach((L, i) => {
        const l = all[i];
        if (l) { L.position.set(l[1][0], 7.4, l[1][1]); L.visible = true; } else L.visible = false;
      });
    }
  }
  placeCamera(dt, false);
  // 그림자 상자를 차 주변으로
  const sd = R.sunDir || new THREE.Vector3(0, 1, 0);
  R.sun.target.position.set(S.vis[0], 0, S.vis[1]);
  R.sun.position.set(S.vis[0] + sd.x * 400, Math.max(60, sd.y * 400), S.vis[1] + sd.z * 400);
  R.sky.position.copy(R.camera.position);
  R.stars.position.copy(R.camera.position);
}

function render() {
  if (R.composer) R.composer.render();
  else R.renderer.render(R.scene, R.camera);
}

window.openRealityView = open;
window.closeRealityView = close;
window.rvReality = { S, THREE, get R() { return R; }, step, render, toLocal, toLngLat };
// 시트가 이미 열려 있으면 버튼을 켜 준다
const rvBtn = document.getElementById('rv');
if (rvBtn) { rvBtn.disabled = false; const note = document.getElementById('note'); if (note) note.textContent = ''; }
