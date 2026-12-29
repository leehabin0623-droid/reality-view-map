// 2단계: 도로·인도를 고르면 열리는 리얼리티뷰 3D 화면
import * as THREE from 'three';
import { Sky } from './vendor/three/addons/objects/Sky.js';
import { Post } from './rv/post.js?v=27';
import { decodeTile } from './rv/mvt.js?v=27';
import { buildTile, recolorCrowns } from './rv/tile.js?v=27';
import { Y_ROAD } from './rv/streets.js?v=27';
import { Graph, Mover, bearingOf, angDiff } from './rv/nav.js?v=27';
import * as TX from './rv/textures.js?v=27';
import { makeCar, makePerson, seasonAt, parkedCarGeoms, CAR_PAINT, CAR_GLASS, shadowBlobMat } from './rv/models.js?v=27';
import { buildLandmarks, LANDMARKS } from './rv/landmarks.js?v=27';
import { matKeys, unpackTile } from './rv/tilecodec.js?v=27';
import { SignBoard } from './rv/signs.js?v=27';
import { facadeMaterial, setFacadeTime, regionOf } from './rv/facade.js?v=27';
import { makeEnv } from './rv/env.js?v=27';

const TOUCH = matchMedia('(pointer:coarse)').matches;

const Z = 14;
const C = 40075016.686;
const WANT = new Set(['building', 'transportation', 'transportation_name', 'landcover', 'landuse', 'park', 'water', 'poi']);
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
  day: { label: '낮', elev: 46, az: 160, turb: 5, ray: 1.3, mie: 0.004, g: 0.8, exp: 0.85, sun: 7, sunColor: '#fff2e2', hemi: 0.15, hemiC: ['#e6ebf0', '#6b6153'], env: 1.25, skyGain: 0.55, skySat: 0.8, fog: '#c9d2da', night: 0, cloud: [0.42, 0.55, 0.00016] },
  sunset: { label: '노을', elev: 6, az: 250, turb: 8, ray: 2.8, mie: 0.012, g: 0.92, exp: 0.62, sun: 4, sunColor: '#ffb27a', hemi: 0.15, hemiC: ['#f2c7a6', '#6b6153'], env: 1.0, fog: '#d7a98d', night: 0.35, cloud: [0.5, 0.5, 0.00014] },
  night: { label: '밤', elev: 35, az: 200, turb: 1, ray: 0.2, mie: 0.002, g: 0.7, exp: 0.95, sun: 0.6, sunColor: '#9fb4ff', hemi: 0.75, hemiC: ['#4a5a8a', '#2b2a30'], env: 0.3, fog: '#0b1224', night: 1, cloud: [0.3, 0.4, 0.00016] }
};
const TIME_ORDER = ['day', 'sunset', 'night'];
function defaultTime() { const h = new Date().getHours(); return h >= 6 && h < 17 ? 'day' : h >= 17 && h < 19 ? 'sunset' : 'night'; }

// post: 후처리(주변광 가림·색 보정) 사용, msaa: 계단 현상 줄이기, ao: 1 반 해상도 / 2 원래 해상도
const QUALITY = {
  high: { label: '고화질', ratio: 1.5, shadow: 2048, post: true, msaa: 4, ao: 1 },
  mid: { label: '보통', ratio: 1.25, shadow: 1024, post: true, msaa: 0, ao: 1 },
  low: { label: '절약', ratio: 1, shadow: 0, post: false, msaa: 0, ao: 0 }
};
const VIEWS = {
  street: { label: '거리 시점', dist: 9, pitch: 0.12 },
  sky: { label: '하늘 시점', dist: 230, pitch: 0.95 }
};
const MIN_DIST = 3, MAX_DIST = 900;
// 한국 안이면 브이월드 실사 건물(사진 입힌 진짜 건물 모양)을 써요
const KOREA_BOX = [124.5, 33.0, 131.95, 38.75];
const inKorea = ([lng, lat]) => lng >= KOREA_BOX[0] && lng <= KOREA_BOX[2] && lat >= KOREA_BOX[1] && lat <= KOREA_BOX[3];
// 한국·일본 골목은 인도 턱 없이 평평한 길로 그려요
const inJapan = ([lng, lat]) => lng >= 129.3 && lng <= 146 && lat >= 30.9 && lat <= 45.6;

/* ---------- 상태 ---------- */
let R = null; // 렌더러 등 한 번만 만드는 것들
/* 여는 속도 기록 (?perf=1 일 때만): window.rvPerf.log 에 단계별 시간(ms)을 남겨요 */
const PERF = /[?&]perf=1(&|$)/.test(location.search) ? { t0: performance.now(), log: [] } : null;
if (PERF) {
  window.rvPerf = PERF;
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) PERF.log.push({ name: 'longtask', ms: Math.round(e.duration), at: Math.round(e.startTime - PERF.t0) }); }).observe({ type: 'longtask' }); } catch (e) { /* 무시 */ }
}
function perf(name, t0, extra) { if (PERF) PERF.log.push({ name, ms: +(performance.now() - t0).toFixed(1), at: Math.round(t0 - PERF.t0), ...extra }); }
const S = {
  open: false, mode: 'car', sel: null, O: null, tiles: new Map(), graph: new Graph(), tileUrl: null,
  cam: { x: 0, z: 0, yaw: 0, pitch: 0.12, dist: 9 }, vel: [0, 0], anim: null, hold: false, vis: [0, 0],
  traffic: [], peds: [], timeKey: defaultTime(), quality: matchMedia('(pointer:coarse)').matches ? 'mid' : 'high',
  nameT: 0, roadName: '', miniT: 0, lampT: 0, loadT: 0, raf: 0, last: 0, shadowExt: 130,
  real: null, realOn: false
};
// 사진 입힌 브이월드 건물은 기본으로 끄고, 주소에 ?real=1 이 있을 때만 비교용으로 켜요
const REAL_TEST = new URLSearchParams(location.search).get('real') === '1';
S.realOn = REAL_TEST;

/* ---------- 좌표 ---------- */
function mercY(lat) { const r = (lat * Math.PI) / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2; }
function makeOrigin([lng, lat]) { const k = Math.cos((lat * Math.PI) / 180); return { X0: (lng + 180) / 360, Y0: mercY(lat), Ck: C * k }; }
function toLocal([lng, lat], O = S.O) { return [((lng + 180) / 360 - O.X0) * O.Ck, (mercY(lat) - O.Y0) * O.Ck]; }
function toLngLat([x, z]) {
  const O = S.O;
  const X = O.X0 + x / O.Ck, Y = O.Y0 + z / O.Ck;
  return [X * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - 2 * Y))) * 180) / Math.PI];
}
function tileOf([x, z], O = S.O) { const n = 2 ** Z; return [Math.floor((O.X0 + x / O.Ck) * n), Math.floor((O.Y0 + z / O.Ck) * n)]; }
function tileCenter(tx, ty, O = S.O) { const n = 2 ** Z; return [((tx + 0.5) / n - O.X0) * O.Ck, ((ty + 0.5) / n - O.Y0) * O.Ck]; }
function tileSize(O = S.O) { return O.Ck / 2 ** Z; }

/* ---------- 화면 만들기 ---------- */
function buildUI() {
  const el = document.createElement('div');
  el.id = 'rvx';
  el.hidden = true;
  el.innerHTML = `
    <canvas id="rvx-c" aria-label="리얼리티뷰 3D 화면. 끌어서 이동하고 두 손가락이나 휠로 확대해요"></canvas>
    <div class="rvx-top">
      <button id="rvx-back" type="button" aria-label="지도로 돌아가기">‹ 지도</button>
      <div class="rvx-road"><b id="rvx-name"></b><span id="rvx-sub"></span></div>
    </div>
    <div class="rvx-tools">
      <button id="rvx-north" type="button" title="북쪽이 위로" aria-label="북쪽 보기"><span id="rvx-needle">N</span></button>
      <button id="rvx-view" type="button" title="거리 높이 / 하늘에서 보기"></button>
      <button id="rvx-time" type="button" title="시간대 바꾸기"></button>
      <button id="rvx-season" type="button" title="계절 바꾸기 (나뭇잎)"></button>
      <button id="rvx-q" type="button" title="화질 바꾸기"></button>
      <button id="rvx-real" type="button" title="실제 건물 사진 / 그린 건물 바꾸기" hidden></button>
    </div>
    <div class="rvx-attr" id="rvx-attr" hidden>건물 외관: 브이월드(국토교통부) 3D 건물</div>
    <div class="rvx-zoom">
      <button id="rvx-in" type="button" aria-label="가까이">+</button>
      <button id="rvx-out" type="button" aria-label="멀리">−</button>
    </div>
    <div class="rvx-help" id="rvx-help"></div>
    <div class="rvx-mini" id="rvx-mini"></div>
    <div class="rvx-toast" id="rvx-toast" hidden></div>
    <div class="rvx-load" id="rvx-load"><div class="spin"></div><span id="rvx-load-t">주변을 3D로 만드는 중…</span></div>`;
  document.body.appendChild(el);

  $('rvx-help').innerHTML = TOUCH
    ? '탭하면 그쪽으로 이동 · 길게 누르면 계속 앞으로 · 한 손가락으로 끌어 이동 · 두 손가락으로 확대·회전·기울이기'
    : '좌클릭하면 그쪽으로 이동 · 길게 누르면 계속 앞으로 · 우클릭+끌기로 시점 바꾸기 · 휠로 확대';

  $('rvx-back').onclick = close;
  $('rvx-time').onclick = () => changeTime(TIME_ORDER[(TIME_ORDER.indexOf(S.timeKey) + 1) % 3]);
  $('rvx-season').onclick = () => {
    // 자동(오늘 날짜) → 봄 → 여름 → 가을 → 겨울 → 자동
    const i = SEASON_ORDER.indexOf(S.seasonPick);
    S.seasonPick = SEASON_ORDER[(i + 1) % SEASON_ORDER.length];
    try { if (S.seasonPick === 'auto') localStorage.removeItem('rv-season'); else localStorage.setItem('rv-season', S.seasonPick); } catch (e) { /* 무시 */ }
    setSeason(seasonNow());
    toast(S.seasonPick === 'auto' ? `계절: 오늘 날짜대로 (${SEASONS[S.O.season]})` : `계절: ${SEASONS[S.O.season]}`);
  };
  $('rvx-q').onclick = () => {
    const k = Object.keys(QUALITY);
    S.qUser = true;
    try { localStorage.setItem('rv-quality-user', '1'); } catch (e) { /* 무시 */ }
    setQuality(k[(k.indexOf(S.quality) + 1) % k.length]);
  };
  $('rvx-view').onclick = () => {
    const v = S.cam.dist > 60 ? VIEWS.street : VIEWS.sky;
    flyTo({ dist: v.dist, pitch: v.pitch });
  };
  $('rvx-north').onclick = () => flyTo({ yaw: 0 });
  $('rvx-real').onclick = () => {
    S.realOn = !S.realOn;
    applyReal();
    toast(S.realOn ? '실제 건물 외관을 보여 줘요 (브이월드)' : '직접 그린 건물로 바꿨어요');
  };
  $('rvx-in').onclick = () => flyTo({ dist: clamp(S.cam.dist * 0.6, MIN_DIST, MAX_DIST) }, 0.35);
  $('rvx-out').onclick = () => flyTo({ dist: clamp(S.cam.dist / 0.6, MIN_DIST, MAX_DIST) }, 0.35);
  setupControls($('rvx-c'));
  window.addEventListener('resize', () => S.open && resize());
}

/* ---------- 마우스·터치 조작 ---------- */
const ray = new THREE.Raycaster();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function groundHit(cx, cy) {
  applyCamera();
  const ndc = new THREE.Vector2((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, R.camera);
  const h = new THREE.Vector3();
  if (!ray.ray.intersectPlane(groundPlane, h)) return null;
  if (h.distanceTo(R.camera.position) > Math.max(400, S.cam.dist * 6)) return null;
  return h;
}
function fwd() { return [Math.sin(S.cam.yaw), -Math.cos(S.cam.yaw)]; }
function rgt() { return [Math.cos(S.cam.yaw), Math.sin(S.cam.yaw)]; }
function panScreen(dx, dy) { // 바닥을 못 잡을 때(수평에 가까운 시점) 쓰는 이동
  const k = Math.max(0.05, S.cam.dist * 0.0022);
  const f = fwd(), r = rgt();
  const m = 1 / Math.max(0.35, Math.sin(S.cam.pitch));
  S.cam.x += -r[0] * dx * k + f[0] * dy * k * m;
  S.cam.z += -r[1] * dx * k + f[1] * dy * k * m;
}
function zoomAt(cx, cy, factor) {
  const c = S.cam;
  const nd = clamp(c.dist * factor, MIN_DIST, MAX_DIST);
  if (nd === c.dist && factor < 1) { // 가장 가까이에서 더 들어가면 앞으로 걷기
    const f = fwd(); c.x += f[0] * 2.5; c.z += f[1] * 2.5; return;
  }
  const h = cx == null ? null : groundHit(cx, cy);
  const ratio = nd / c.dist;
  if (factor > 1 && c.pitch < 0.6) c.pitch = Math.min(0.6, c.pitch + (factor - 1) * 0.25); // 멀어질수록 조금씩 위에서 보기
  if (h) { c.x = h.x + (c.x - h.x) * ratio; c.z = h.z + (c.z - h.z) * ratio; }
  c.dist = nd;
}

function setupControls(cv) {
  const P = new Map();
  let mode = null, grab = null, g0 = null, lastMove = 0, down = null, holdTimer = 0;
  const now = () => performance.now();
  const gestureState = () => {
    const [a, b] = [...P.values()];
    return { d: Math.hypot(a.x - b.x, a.y - b.y), ang: Math.atan2(b.y - a.y, b.x - a.x), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, ady: a.y - a.py, bdy: b.y - b.py };
  };
  const stopHold = () => { clearTimeout(holdTimer); S.hold = false; };
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  cv.addEventListener('pointerdown', (e) => {
    cv.setPointerCapture(e.pointerId);
    P.set(e.pointerId, { x: e.clientX, y: e.clientY, px: e.clientX, py: e.clientY });
    S.vel = [0, 0];
    hideHelp();
    stopHold();
    if (P.size === 1) {
      // 우클릭(또는 Ctrl+클릭) = 시점 바꾸기, 좌클릭·한 손가락 = 앞으로 가기/끌어서 이동
      mode = e.button === 2 || e.ctrlKey ? 'rotate' : 'press';
      down = { x: e.clientX, y: e.clientY, t: now() };
      if (mode === 'press') {
        // 누르고 있으면 계속 앞으로 걷기
        holdTimer = setTimeout(() => { if (mode === 'press') { S.anim = null; S.hold = true; cv.classList.add('walking'); } }, 380);
      }
    } else if (P.size === 2) { stopHold(); mode = 'gesture'; g0 = gestureState(); }
  });
  cv.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' && !P.size) { showCursor(e.clientX, e.clientY); return; }
    const p = P.get(e.pointerId);
    if (!p) return;
    p.px = p.x; p.py = p.y; p.x = e.clientX; p.y = e.clientY;
    const dx = p.x - p.px, dy = p.y - p.py;
    const t = now(), dt = Math.max(0.008, (t - lastMove) / 1000); lastMove = t;
    if (mode === 'press' && Math.hypot(p.x - down.x, p.y - down.y) > 6) {
      stopHold(); cv.classList.remove('walking'); S.anim = null;
      mode = 'pan';
      const h = groundHit(down.x, down.y);
      grab = h ? [h.x, h.z] : null;
    }
    if (mode === 'pan' && P.size === 1) {
      const bx = S.cam.x, bz = S.cam.z;
      const h = grab && groundHit(p.x, p.y);
      if (h) { S.cam.x += grab[0] - h.x; S.cam.z += grab[1] - h.z; }
      else { panScreen(dx, dy); const h2 = groundHit(p.x, p.y); grab = h2 ? [h2.x, h2.z] : null; }
      S.vel = [(S.cam.x - bx) / dt, (S.cam.z - bz) / dt];
    } else if (mode === 'rotate' && P.size === 1) {
      S.anim = null;
      S.cam.yaw -= dx * 0.005;
      S.cam.pitch = clamp(S.cam.pitch + dy * 0.004, 0.02, 1.5);
    } else if (mode === 'gesture' && P.size === 2) {
      S.anim = null;
      const g = gestureState();
      const sameDir = Math.sign(g.ady) === Math.sign(g.bdy) && Math.abs(g.ady) > Math.abs(dx) && Math.abs(g.d - g0.d) < 6;
      if (sameDir) S.cam.pitch = clamp(S.cam.pitch + (g.my - g0.my) * 0.005, 0.02, 1.5);
      else {
        zoomAt(g.mx, g.my, g0.d / g.d);
        S.cam.yaw -= angDiff(g0.ang, g.ang);
        panScreen(g.mx - g0.mx, g.my - g0.my);
      }
      g0 = g;
    }
  });
  const up = (e) => {
    const wasPress = mode === 'press' && P.size === 1 && !S.hold && down && now() - down.t < 380;
    P.delete(e.pointerId);
    stopHold(); cv.classList.remove('walking');
    if (wasPress) walkToward(down.x, down.y);
    if (P.size === 1) { mode = 'pan'; const q = [...P.values()][0]; const h = groundHit(q.x, q.y); grab = h ? [h.x, h.z] : null; }
    if (P.size === 0) { mode = null; if (now() - lastMove > 80) S.vel = [0, 0]; }
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('pointerleave', () => { if (R && R.cursor) R.cursor.visible = false; });
  cv.addEventListener('wheel', (e) => {
    e.preventDefault(); S.anim = null; hideHelp();
    zoomAt(e.clientX, e.clientY, Math.exp(clamp(e.deltaY, -120, 120) * 0.0018));
  }, { passive: false });
  window.addEventListener('keydown', (e) => { if (S.open && e.key === 'Escape') close(); });
  window.addEventListener('blur', stopHold);
}

/** 클릭한 곳으로 걸어가기 (하늘·먼 곳을 누르면 그 방향으로 한 걸음) */
function walkToward(cx, cy) {
  const c = S.cam;
  const step = Math.max(12, c.dist * 1.5);
  const h = groundHit(cx, cy);
  let tx, tz;
  if (h) {
    const dx = h.x - c.x, dz = h.z - c.z, d = Math.hypot(dx, dz);
    const go = clamp(d, Math.max(10, c.dist * 1.2), Math.max(step * 3, 60));
    tx = c.x + (d ? dx / d : 0) * go; tz = c.z + (d ? dz / d : 0) * go;
  } else {
    const ndc = new THREE.Vector2((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, R.camera);
    const d = ray.ray.direction;
    const l = Math.hypot(d.x, d.z) || 1;
    tx = c.x + (d.x / l) * step; tz = c.z + (d.z / l) * step;
  }
  const dist = Math.hypot(tx - c.x, tz - c.z);
  // 걸어가는 방향으로 고개를 돌리기 (뒤쪽 클릭은 회전만 조금)
  const b = bearingOf(tx - c.x, tz - c.z);
  const turn = angDiff(c.yaw, b);
  flyTo({ x: tx, z: tz, yaw: Math.abs(turn) < 1.2 ? c.yaw + turn * 0.6 : c.yaw }, clamp(dist / Math.max(12, c.dist * 1.2), 0.45, 2.2));
  pulseCursor(tx, tz);
}

function showCursor(cx, cy) {
  if (!R.cursor) return;
  const h = groundHit(cx, cy);
  if (!h) { R.cursor.visible = false; return; }
  R.cursor.visible = true;
  R.cursor.position.set(h.x, 0.2, h.z);
  const s = clamp(h.distanceTo(R.camera.position) * 0.035, 0.6, 12);
  R.cursor.scale.set(s, s, s);
}
function pulseCursor(x, z) {
  if (!R.cursor) return;
  R.cursor.position.set(x, 0.2, z);
  R.cursor.visible = true;
  R.cursor.userData.pulse = 1;
}

function hideHelp() { const h = $('rvx-help'); if (h && !h.classList.contains('off')) setTimeout(() => h.classList.add('off'), 2500); }

function flyTo(to, dur = 0.8) {
  S.vel = [0, 0];
  S.anim = { from: { ...S.cam }, to: { ...S.cam, ...to }, t: 0, dur };
}


function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

function initRenderer() {
  const canvas = $('rvx-c');
  let pt = performance.now();
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: !!window.RV_TEST });
  perf('ctx', pt); pt = performance.now();
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.5, 4000);

  const sky = new Sky();
  sky.scale.setScalar(3000);
  sky.renderOrder = -20; // 하늘을 맨 먼저 (바닥은 깊이를 쓰지 않으니까)
  // 보이는 하늘: 원래 셰이더는 너무 밝고 파래서 색 보정을 거치면 청록빛이 돼요. 밝기와 채도를 조금 눌러요
  sky.material.uniforms.skyGain = { value: 1 };
  sky.material.uniforms.skySat = { value: 1 };
  sky.material.fragmentShader = sky.material.fragmentShader
    .replace('uniform float showSunDisc;', 'uniform float showSunDisc;\nuniform float skyGain;\nuniform float skySat;')
    .replace('gl_FragColor = vec4( texColor, 1.0 );', 'texColor = mix( vec3( dot( texColor, vec3( 0.2126, 0.7152, 0.0722 ) ) ), texColor, skySat ) * skyGain;\n\t\t\tgl_FragColor = vec4( texColor, 1.0 );');
  scene.add(sky);
  // 반사·주변광: 해 원반 없는 하늘 + 건물 띠 + 땅 (rv/env.js)
  const env = makeEnv();
  const pmrem = new THREE.PMREMGenerator(renderer);
  perf('sky+env', pt); pt = performance.now();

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
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000), new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.95, depthWrite: false }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; ground.renderOrder = -10;
  scene.add(ground);
  // 바닥은 깊이를 안 쓰고 그리니, 마지막에 깊이만 한 번 적어 둬요 (주변광 가림이 바닥과 벽이 만나는 곳을 알 수 있게)
  const groundDepth = new THREE.Mesh(ground.geometry, new THREE.MeshBasicMaterial({ colorWrite: false }));
  groundDepth.rotation.x = -Math.PI / 2; groundDepth.renderOrder = 50;
  scene.add(groundDepth);

  // 밤 가로등 불빛 (가까운 가로등에만)
  const lampLights = [];
  // 불빛 수가 바뀌면 모든 재질의 셰이더를 새로 만들어야 해요. 그래서 밤엔 늘 6개(남는 것은 세기 0), 낮엔 0개로 고정해요
  for (let i = 0; i < 6; i++) { const l = new THREE.PointLight('#ffc98a', 0, 40, 1.5); l.visible = false; scene.add(l); lampLights.push(l); }

  const po = (f) => ({ polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: f });
  // 바닥 높이(0)에 붙는 것들: 깊이를 쓰지 않고 정해진 순서대로 겹쳐 그려요. 차도는 15cm 낮게, 깊이를 써서 그 위에 그려요
  const gnd = { depthWrite: false };
  const asphaltTex = TX.asphalt();
  const lampMat = (hex) => new THREE.MeshBasicMaterial({ color: hex });
  const M = {
    // 건물 외벽: 창·재질·창 안쪽 방을 셰이더가 직접 그려요 (rv/facade.js)
    fac: facadeMaterial(),
    // 랜드마크 유리 (롯데월드타워 등)
    lmGlass: new THREE.MeshStandardMaterial({ map: TX.facade(0), emissiveMap: TX.facade(0, true), emissive: '#ffffff', emissiveIntensity: 0, color: '#e4edf4', roughness: 0.15, metalness: 0.65 }),
    roof: new THREE.MeshStandardMaterial({ map: TX.roof(), vertexColors: true, roughness: 0.92 }),
    mech: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.2 }),
    pad: new THREE.MeshStandardMaterial({ color: '#3d4a46', roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    beacon: new THREE.MeshStandardMaterial({ color: '#7a0000', emissive: '#ff2020', emissiveIntensity: 0.6 }),
    asphalt: new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.86, ...po(-1) }),
    flush: new THREE.MeshStandardMaterial({ map: asphaltTex, color: '#d4d4d4', roughness: 0.88, ...gnd }),
    sidewalk: new THREE.MeshStandardMaterial({ map: TX.pavers(), roughness: 0.9, ...gnd }),
    curbTop: new THREE.MeshStandardMaterial({ map: TX.granite(), roughness: 0.8, ...gnd }),
    curb: new THREE.MeshStandardMaterial({ map: TX.granite(), roughness: 0.8, side: THREE.DoubleSide }),
    tactile: new THREE.MeshStandardMaterial({ map: TX.tactile(), roughness: 0.7, ...gnd }),
    pit: new THREE.MeshStandardMaterial({ map: TX.pit(), roughness: 0.6, metalness: 0.3, ...gnd }),
    path: new THREE.MeshStandardMaterial({ map: TX.pavers(), color: '#efe6dc', roughness: 0.9, ...gnd }),
    plaza: new THREE.MeshStandardMaterial({ color: '#b16e5f', roughness: 0.9, ...gnd }),
    white: new THREE.MeshStandardMaterial({ color: '#f4f4f2', roughness: 0.55, ...po(-5) }),
    whiteFlush: new THREE.MeshStandardMaterial({ color: '#f0f0ee', roughness: 0.55, ...gnd }),
    yellow: new THREE.MeshStandardMaterial({ color: '#f1b92c', roughness: 0.55, ...po(-5) }),
    blue: new THREE.MeshStandardMaterial({ color: '#2a63c9', roughness: 0.55, ...po(-5) }),
    grass: new THREE.MeshStandardMaterial({ map: TX.grass(), roughness: 0.95, ...gnd }),
    wood: new THREE.MeshStandardMaterial({ map: TX.grass('#3e6a2a', 5), roughness: 0.95, ...gnd }),
    pitch: new THREE.MeshStandardMaterial({ map: TX.grass('#4b9a42', 9), roughness: 0.9, ...gnd }),
    sand: new THREE.MeshStandardMaterial({ color: '#d8c79c', roughness: 0.95, ...gnd }),
    track: new THREE.MeshStandardMaterial({ color: '#b4553f', roughness: 0.9, ...gnd }),
    water: new THREE.MeshStandardMaterial({ color: '#1d4a66', roughness: 0.12, metalness: 0.05, ...gnd }),
    rail: new THREE.MeshStandardMaterial({ color: '#6c665f', roughness: 0.95, ...gnd }),
    trunk: new THREE.MeshStandardMaterial({ color: '#5a4636', roughness: 0.9 }),
    leaf: new THREE.MeshStandardMaterial({ map: TX.leaves(), alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.82 }),
    leafEver: new THREE.MeshStandardMaterial({ alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.85 }),
    metal: new THREE.MeshStandardMaterial({ color: '#50555b', roughness: 0.45, metalness: 0.6 }),
    concrete: new THREE.MeshStandardMaterial({ color: '#9a9893', roughness: 0.85 }),
    wire: new THREE.LineBasicMaterial({ color: '#1b1c1e' }),
    lamp: new THREE.MeshStandardMaterial({ color: '#dfe3e6', emissive: '#ffd59a', emissiveIntensity: 0 }),
    // 신호등: 0번·1번 방향이 번갈아 켜져요
    sigPole: new THREE.MeshStandardMaterial({ color: '#7b8188', roughness: 0.5, metalness: 0.5 }),
    sigBody: new THREE.MeshStandardMaterial({ color: '#1e2226', roughness: 0.55, metalness: 0.2 }),
    sigOff: lampMat('#1a1d1f'),
    sigLamp: { r: [lampMat('#300'), lampMat('#300')], y: [lampMat('#320'), lampMat('#320')], g: [lampMat('#031'), lampMat('#031')] },
    pedLamp: { r: [lampMat('#300'), lampMat('#300')], g: [lampMat('#031'), lampMat('#031')] },
    carPaint: new THREE.MeshPhysicalMaterial({ color: '#ffffff', ...CAR_PAINT }),
    // 유리(창·라이트)와 바퀴·그릴·번호판은 모델에 칠한 정점 색을 써요
    carGlass: new THREE.MeshPhysicalMaterial({ color: '#ffffff', vertexColors: true, ...CAR_GLASS }),
    // 차 밑 그림자
    // (투명 목록이 아니라 불투명 목록에서 바닥 깊이판(renderOrder 50)보다 먼저 섞어 그려요. 차도는 y=0 보다 낮아서 투명 목록이면 가려져요)
    carShadow: shadowBlobMat(),
    carTire: new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.85 }),
    // 길가 소품(정점 색), 맨홀(찻길 위에 살짝 띄움), 현관 계단, 검은 쇠 난간
    prop: new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.55, metalness: 0.25 }),
    manhole: new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.5, metalness: 0.55, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    stoop: new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.85 }), // 계단(돌 색)과 검은 난간, 처마 돌림띠
    // 비상계단 (구멍 뚫린 무늬, 그림자도 무늬대로)
    fe: new THREE.MeshStandardMaterial({ map: TX.fireEscape(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.3 }),
    // 가을 낙엽 (바닥에 붙은 작은 잎, 나무마다 색)
    litter: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
  };

  perf('mats', pt); pt = performance.now();
  M.leafEver.map = M.leaf.map; // 늘푸른나무는 언제나 잎
  R_TEX.leaves = M.leaf.map;
  const cursor = new THREE.Mesh(new THREE.RingGeometry(0.75, 1, 40), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, depthWrite: false, fog: false }));
  cursor.rotation.x = -Math.PI / 2; cursor.renderOrder = 5; cursor.visible = false; cursor.userData.pulse = 0;
  scene.add(cursor);

  // 가게 간판 (카메라 근처 실제 가게 이름)
  const signs = new SignBoard();
  scene.add(signs.mesh);
  R = { cursor, renderer, scene, camera, sky, env, pmrem, hemi, sun, stars, ground, lampLights, M, signs, post: null, envRT: null };
  // 직접 그린 건물에 쓰는 재질 (실사 건물을 켜면 이것들을 숨겨요)
  R.bldMats = new Set([M.fac, M.roof, M.mech, M.pad, M.beacon, M.stoop, M.fe]);
  roadWear(M.asphalt); roadWear(M.flush);
  perf('rest', pt);
}

// 아스팔트가 12m마다 똑같이 반복되지 않게: 넓게 바랜 곳과 짙은 곳, 군데군데 네모난 보수 자국
function roadWear(m) {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRW;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvRW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vRW;
float rwH(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float rwN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rwH(i), rwH(i + vec2(1, 0)), f.x), mix(rwH(i + vec2(0, 1)), rwH(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
{
  vec2 wp = vRW.xz;
  diffuseColor.rgb *= 0.88 + 0.22 * (rwN(wp * 0.035) * 0.6 + rwN(wp * 0.12 + 7.0) * 0.4);
  vec2 cq = wp / 7.0, cell = floor(cq), f = fract(cq);
  float hc = rwH(cell + 0.37);
  if (hc < 0.08) {
    vec2 a = vec2(0.1, 0.1) + 0.3 * vec2(rwH(cell + 3.1), rwH(cell + 5.7));
    vec2 b = a + vec2(0.25, 0.2) + vec2(0.35, 0.3) * vec2(rwH(cell + 1.3), rwH(cell + 8.9));
    vec2 w = fwidth(cq) * 0.8 + 1e-4;
    vec2 k = smoothstep(a - w, a + w, f) * (1.0 - smoothstep(b - w, b + w, f));
    float inP = k.x * k.y;
    // 새로 덮은 자리는 더 짙고, 오래된 자리는 밝게 바래 있어요. 가장자리는 실링 자국
    float edge = inP * (1.0 - smoothstep(0.0, 0.02, min(min(f.x - a.x, b.x - f.x), min(f.y - a.y, b.y - f.y))));
    diffuseColor.rgb *= mix(1.0, hc < 0.045 ? 0.7 : 1.1, inP) * (1.0 - 0.35 * edge);
  }
}`);
  };
}

function resize() {
  const { renderer, camera } = R;
  const w = innerWidth, h = innerHeight;
  const q = QUALITY[S.quality];
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, q.ratio));
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  if (R.post) R.post.setSize(w, h, renderer.getPixelRatio());
  if (S.real) S.real.resize();
}

function setQuality(k, auto = false) {
  S.quality = k;
  if (!auto) try { localStorage.setItem('rv-quality', k); } catch (e) { /* 무시 */ }
  const q = QUALITY[k];
  const { renderer, sun } = R;
  renderer.shadowMap.enabled = !!q.shadow;
  sun.castShadow = !!q.shadow;
  if (q.shadow) {
    sun.shadow.mapSize.set(q.shadow, q.shadow);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  }
  R.scene.traverse((o) => { if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach((m) => (m.needsUpdate = true)); } });
  if (S.real) S.real.setQuality(k);
  if (R.post) { R.post.dispose(); R.post = null; }
  if (q.post) {
    R.post = new Post(renderer, R.scene, R.camera, q);
    R.post.setLook(S.timeKey);
  }
  resize();
  syncButtons();
  // 보는 중에 화질을 바꾸면 새 셰이더를 미리 (멈추지 않게) 만드는 동안 그리기를 잠깐 쉬어요
  if (S.open && $('rvx-load').hidden) {
    const busy = Promise.all([compileFor(R.scene), R.post ? R.post.precompile() : null, compileShadowFor(R.scene)]).then(touchPrograms).catch(() => {});
    S.busy = busy;
    busy.then(() => { if (S.busy === busy) S.busy = null; });
  }
}

function setTime(k) {
  S.timeKey = k;
  const T = TIMES[k];
  const { renderer, scene, sky, sun, hemi, stars, M } = R;
  const phi = THREE.MathUtils.degToRad(90 - T.elev), th = THREE.MathUtils.degToRad(180 - T.az); // 나침반 방위(0=북) → three 좌표(북=-z)
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, phi, th);
  R.sunDir = sunDir;
  {
    const u = sky.material.uniforms;
    u.turbidity.value = T.turb; u.rayleigh.value = T.ray; u.mieCoefficient.value = T.mie; u.mieDirectionalG.value = T.g;
    u.sunPosition.value.copy(sunDir);
    // 뭉게구름: 덮는 정도·두께·크기
    u.cloudCoverage.value = T.cloud[0]; u.cloudDensity.value = T.cloud[1]; u.cloudScale.value = T.cloud[2]; u.cloudElevation.value = 0.55;
    u.skyGain.value = T.skyGain || 1; u.skySat.value = T.skySat || 1;
  }
  const night = T.night;
  sky.visible = k !== 'night';
  stars.visible = k === 'night';
  scene.background = k === 'night' ? new THREE.Color('#070d1d') : null;
  scene.fog = new THREE.Fog(T.fog, k === 'night' ? 120 : 260, k === 'night' ? 900 : 1500);
  renderer.toneMappingExposure = T.exp;
  sun.color.set(T.sunColor); sun.intensity = T.sun;
  hemi.intensity = T.hemi;
  hemi.color.set(T.hemiC[0]); hemi.groundColor.set(T.hemiC[1]);
  setFacadeTime(k);
  M.lmGlass.emissiveIntensity = night >= 1 ? 0.8 : night * 0.3;
  M.lamp.emissiveIntensity = night >= 1 ? 4 : 0;
  M.beacon.emissiveIntensity = night >= 1 ? 5 : 0.3;
  R.signs.mat.emissiveIntensity = signGlow();
  for (const l of S.lms || []) if (l.group.userData.glow) l.group.userData.glow.emissiveIntensity = night >= 1 ? 1.2 : 0;
  for (const l of R.lampLights) { l.visible = night >= 1; l.intensity = 0; } // 세기는 가까운 가로등을 찾으면 켜요 (step)
  // 반사용 환경
  if (R.envRT) R.envRT.dispose();
  if (k === 'night') {
    const es = new THREE.Scene(); es.background = new THREE.Color('#1a2238');
    R.envRT = R.pmrem.fromScene(es, 0.04);
  } else {
    R.env.set(k, sunDir);
    R.envRT = R.pmrem.fromScene(R.env.scene, 0.02);
  }
  scene.environment = R.envRT.texture;
  scene.environmentIntensity = T.env;
  if (S.real) S.real.setTime(k);
  if (R.post) R.post.setLook(k);
  syncButtons();
}

// 낮↔밤처럼 불빛 수가 바뀌는 전환: 바뀔 조명으로 쓸 셰이더를 먼저 (멈추지 않게) 만들어 두고 바꿔요
async function changeTime(k) {
  const lit = (key) => TIMES[key].night >= 1;
  if (S.open && R && lit(k) !== lit(S.timeKey)) {
    const sid = session.id, btn = $('rvx-time');
    btn.disabled = true;
    try {
      R.lampLights.forEach((l) => (l.visible = lit(k)));
      let p;
      try { p = Promise.all([compileFor(R.scene), compileShadowFor(R.scene)]); } finally { R.lampLights.forEach((l) => (l.visible = lit(S.timeKey))); }
      await p;
      touchPrograms();
    } catch (e) { /* 그냥 바꿔요 */ }
    btn.disabled = false;
    if (sid !== session.id) return;
  }
  setTime(k);
}

function signGlow() { return S.timeKey === 'night' ? 1.05 : S.timeKey === 'sunset' ? 0.45 : 0.16; }

function syncButtons() {
  $('rvx-time').textContent = TIMES[S.timeKey].label;
  $('rvx-q').textContent = QUALITY[S.quality].label;
  $('rvx-view').textContent = S.cam.dist > 60 ? VIEWS.street.label : VIEWS.sky.label;
}

function toast(msg, ms = 2200) {
  const t = $('rvx-toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.h);
  if (ms) toast.h = setTimeout(() => (t.hidden = true), ms);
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

// 같은 조각은 한 번만 받아요 (여는 동안 미리 받아 두기도 해요)
const FETCHED = new Map();
function fetchTileOnce(tx, ty) {
  const k = `${tx}/${ty}`;
  let p = FETCHED.get(k);
  if (!p) {
    p = fetchTile(tx, ty);
    FETCHED.set(k, p);
    p.catch(() => FETCHED.delete(k));
    if (FETCHED.size > 40) FETCHED.delete(FETCHED.keys().next().value);
  }
  return p;
}

/* ---------- 타일 만들기 일꾼 (Web Worker) ----------
   거리 만들기는 한 칸에 1~3초 걸려서, 화면을 그리는 쪽에서 하면 그동안 화면이 멈춰요.
   일꾼 2~3명이 따로 만들고, 여기서는 받은 것을 다시 세우기만 해요. 일꾼을 못 쓰면 예전처럼 여기서 만들어요 */
const POOL = { ws: [], load: [], cb: new Map(), seq: 0, ok: typeof Worker !== 'undefined', keys: null, fails: 0 };
function startPool() {
  if (!POOL.ok || POOL.ws.length) return;
  try {
    const n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 1));
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL('./rv/tileworker.js?v=27', import.meta.url), { type: 'module' });
      w.onmessage = (e) => {
        const d = e.data;
        if (d.ready) return;
        const job = POOL.cb.get(d.id);
        if (!job) return;
        POOL.cb.delete(d.id); POOL.load[i]--;
        if (d.error) job.reject(new Error(d.error)); else job.resolve(d);
      };
      w.onerror = (e) => {
        // 일꾼을 못 쓰는 브라우저: 남은 일은 여기서 만들어요
        console.warn('타일 일꾼을 쓸 수 없어요', e.message || e);
        POOL.ok = false;
        for (const [id, job] of POOL.cb) { POOL.cb.delete(id); job.reject(new Error('worker')); }
      };
      POOL.ws.push(w); POOL.load.push(0);
    }
  } catch (e) { POOL.ok = false; }
}
// 일꾼에게 재질 이름표(재질 나무의 모양)를 알려 줘요. 이름표는 코드 판(?v=)마다 같아서 저장해 두고,
// 다음에 열 때는 화면 준비(약 1초)를 기다리지 않고 바로 알려 줘요 → 일꾼이 그만큼 일찍 만들기 시작해요
// (새 판이 나와도 이름표는 거의 그대로라 지난 것을 먼저 써요. 다르면 poolCheckKeys 가 일꾼을 새로 띄우고 미리 만든 것도 버려요)
const MK_STORE = 'rv-matkeys';
function savedMatKeys() {
  try {
    const v = JSON.parse(localStorage.getItem(MK_STORE) || 'null');
    if (v && v.k) return v.k;
    // 예전 방식(판마다 따로)으로 저장한 것 중 가장 새 판
    let best = null;
    for (const k of Object.keys(localStorage)) {
      if (!k.startsWith('rv-matkeys:')) continue;
      const m = /[?&]v=(\d+)/.exec(k), n = m ? +m[1] : 0;
      if (!best || n > best.n) best = { n, k };
    }
    return best ? JSON.parse(localStorage.getItem(best.k)) : null;
  } catch (e) { return null; }
}
function poolInit(keys) {
  if (!POOL.ok || POOL.keys || !(keys || R)) return;
  POOL.keys = keys || matKeys(R.M);
  for (const w of POOL.ws) w.postMessage({ type: 'init', M: POOL.keys });
}
// 화면 준비가 끝난 뒤: 진짜 이름표와 맞춰 보고 저장해요 (다르면 일꾼을 새로 띄워요)
function poolCheckKeys() {
  const real = matKeys(R.M), js = JSON.stringify(real);
  try {
    localStorage.setItem(MK_STORE, JSON.stringify({ u: import.meta.url, k: real }));
    for (const k of Object.keys(localStorage)) if (k.startsWith('rv-matkeys:')) localStorage.removeItem(k); // 예전 방식으로 저장한 것
  } catch (e) { /* 무시 */ }
  if (!POOL.ok) return;
  if (!POOL.keys) { poolInit(real); return; }
  if (JSON.stringify(POOL.keys) === js) return;
  clearPre(); // 다른 이름표로 만든 조각은 못 써요
  for (const w of POOL.ws) w.terminate();
  for (const [, job] of POOL.cb) job.reject(new Error('keys'));
  POOL.cb.clear(); POOL.ws = []; POOL.load = []; POOL.keys = null;
  startPool(); poolInit(real);
}
// buf 가 없으면 일꾼이 직접 받아요 (src: 타일 주소, 또는 타일 목록 주소)
function buildInWorker(buf, t, src, O = S.O) {
  const job = {};
  const p = new Promise((resolve, reject) => {
    if (!POOL.ok || !POOL.ws.length) { reject(new Error('worker')); return; }
    let i = 0;
    for (let k = 1; k < POOL.ws.length; k++) if (POOL.load[k] < POOL.load[i]) i = k;
    const id = ++POOL.seq;
    POOL.cb.set(id, { resolve, reject, w: i });
    POOL.load[i]++;
    job.id = id; job.w = POOL.ws[i];
    // buf 는 복사해서 보내요 (일꾼이 실패하면 여기서 다시 쓰려고)
    POOL.ws[i].postMessage({ type: 'build', id, buf, ...src, want: [...WANT], z: Z, tx: t.tx, ty: t.ty, O });
  });
  p.job = job;
  return p;
}
// 처음 보이는 조각은 여는 즉시 일꾼에게 맡겨요 (받기·풀기·만들기를 일꾼이 해서, 화면 준비와 겹쳐 진행돼요)
const PRE = new Map();
let PRE_CTX = '', PRE_TIMER = 0;
function clearPre() {
  // 아직 만드는 중인 것은 일꾼에게 그만두라고 알려요 (다음 일이 밀리지 않게)
  for (const [, e] of PRE) if (!e.done && e.p.job && e.p.job.w) e.p.job.w.postMessage({ type: 'cancel', ids: [e.p.job.id] });
  PRE.clear(); PRE_CTX = '';
}
function prebuild(t, O = S.O, ctx = PRE_CTX) {
  if (!POOL.ok || !POOL.ws.length || PRE.has(t.key)) return;
  let tj = 'https://tiles.openfreemap.org/planet', tpl = S.tileUrl;
  try {
    const src = window.rvMap && window.rvMap.getStyle().sources.openmaptiles;
    if (src && src.url) tj = src.url;
    const live = !tpl && window.rvMap && window.rvMap.getSource('openmaptiles'); // 지도가 이미 받아 둔 타일 주소
    if (live && live.tiles && live.tiles[0]) tpl = live.tiles[0];
  } catch (e) { /* 기본 주소 */ }
  const url = tpl ? tpl.replace('{z}', Z).replace('{x}', t.tx).replace('{y}', t.ty) : null;
  const p = buildInWorker(null, t, { url, tj, fb: TILE_FALLBACK }, O);
  const e = { ctx, p, done: false, ok: false };
  p.then(() => { e.done = true; e.ok = true; }, () => { e.done = true; });
  PRE.set(t.key, e);
}
// 미리 만든 조각이 맞는지: 같은 자리(눌렀던 점)와 같은 계절
function ctxOf(sel, O) { return `${sel.lngLat[0].toFixed(7)},${sel.lngLat[1].toFixed(7)}|${O.season}`; }

/* 도로를 눌러 아래 카드가 뜨면(app.js) 그 자리의 첫 조각을 일꾼이 미리 만들기 시작해요.
   '리얼리티뷰로 보기'를 누를 때쯤이면 다 되어 있어서, 여는 동안 거리 만들기를 기다리지 않아요 */
function prepare(sel) {
  if (S.open || !sel || !sel.lngLat) return;
  startPool();
  if (!POOL.ok || !POOL.ws.length) return;
  poolInit(savedMatKeys()); // 이름표가 없으면 일꾼이 받기·풀기만 해 두고 기다려요
  const O = originFor(sel), ctx = ctxOf(sel, O);
  if (PRE_CTX !== ctx) { clearPre(); PRE_CTX = ctx; }
  for (const t of neededTiles([0, 0], 500, O)) prebuild(t, O, ctx);
  // 2분 안에 열지 않으면 버려요 (메모리)
  clearTimeout(PRE_TIMER);
  PRE_TIMER = setTimeout(() => { if (!S.open && PRE_CTX === ctx) clearPre(); }, 120000);
}

/* ---------- 셰이더 미리 만들기 ----------
   처음 그릴 때 셰이더를 만들면 그동안 화면이 멈춰요 (윈도우 크롬에서는 하나에 0.3~1초).
   compileAsync 로 미리, 여러 개를 동시에 만들어 두고 다 되면 화면에 넣어요.
   장면은 HDR 버퍼에 그리므로, 그때와 같은 조건(렌더 타깃이 있는 상태)으로 만들어요 */
function compileFor(obj) {
  const r = R.renderer, prev = r.getRenderTarget();
  if (R.post) r.setRenderTarget(R.post.rtScene);
  let p;
  try { p = r.compileAsync(obj, R.camera, R.scene); } finally { r.setRenderTarget(prev); }
  return p;
}

/* 그림자 지도용 깊이 셰이더도 미리 만들어요.
   three 의 그림자 패스는 물체마다 깊이 재질(MeshDepthMaterial)에 원래 재질의 무늬·투명 자르기·면 방향을 옮겨 그리는데,
   그 셰이더는 처음 그림자를 그릴 때 만들어져서 화면이 1~2초 멈춰요(하빈님 PC).
   같은 설정의 깊이 재질을 흉내 내 compileAsync 로 미리 만들어 두면, 그림자 패스가 같은 셰이더를 그대로 가져다 써요.
   그림자 패스와 같은 조건: 빈 장면(안개 없음), 렌더 타깃 있음(선형 색, 톤 매핑 없음), 장면의 조명 수 */
const SHADOW_SIDE = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };
const SHADOW = { seen: new Set(), keep: [], rt: null };
function compileShadowFor(obj) {
  const r = R.renderer;
  if (!r.shadowMap.enabled || !R.sun.castShadow) return null;
  const lit = [R.lampLights.filter((l) => l.visible).length, r.shadowMap.type].join();
  const box = new THREE.Group();
  obj.traverse((o) => {
    if (!o.castShadow || !o.material || !(o.isMesh || o.isLine || o.isPoints)) return;
    const a = o.geometry.attributes;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!m || o.customDepthMaterial) continue;
      const side = m.shadowSide !== null && m.shadowSide !== undefined ? m.shadowSide : SHADOW_SIDE[m.side];
      const at = m.alphaToCoverage ? 0.5 : m.alphaTest;
      const k = [lit, side, m.map ? m.map.channel : '-', m.alphaMap ? m.alphaMap.channel : '-', at > 0, m.displacementMap ? m.displacementMap.channel : '-', m.wireframe,
        o.isInstancedMesh ? (o.instanceColor ? 'ic' : 'i') : o.isMesh ? 'm' : o.isLine ? 'l' : 'p',
        ...['normal', 'uv1', 'uv2', 'uv3', 'tangent'].map((n) => (a[n] ? 1 : 0)), Object.keys(o.geometry.morphAttributes).length].join();
      if (SHADOW.seen.has(k)) continue;
      SHADOW.seen.add(k);
      // three 의 getDepthMaterial 과 똑같이 옮겨요
      const d = new THREE.MeshDepthMaterial();
      d.side = side; d.alphaMap = m.alphaMap; d.alphaTest = at; d.map = m.map;
      d.clipShadows = m.clipShadows; d.clippingPlanes = m.clippingPlanes; d.clipIntersection = m.clipIntersection;
      d.displacementMap = m.displacementMap; d.displacementScale = m.displacementScale; d.displacementBias = m.displacementBias;
      d.wireframe = m.wireframe;
      let p;
      if (o.isInstancedMesh) { p = new THREE.InstancedMesh(o.geometry, d, 0); p.instanceColor = o.instanceColor; }
      else p = o.isMesh ? new THREE.Mesh(o.geometry, d) : o.isLine ? new THREE.LineSegments(o.geometry, d) : new THREE.Points(o.geometry, d);
      box.add(p);
      SHADOW.keep.push(d); // 버리면 셰이더도 같이 지워질 수 있어서 붙잡아 둬요
    }
  });
  if (!box.children.length) return null;
  if (!SHADOW.rt) SHADOW.rt = new THREE.WebGLRenderTarget(1, 1);
  const prev = r.getRenderTarget(), fog = R.scene.fog;
  let p;
  try {
    r.setRenderTarget(SHADOW.rt); R.scene.fog = null;
    p = r.compileAsync(box, R.camera, R.scene);
  } finally { R.scene.fog = fog; r.setRenderTarget(prev); }
  return p;
}

/* 거리 셰이더도 조각이 오기 전에 미리 만들어요.
   조각에 나오는 (재질, 물체 종류, 모양 속성, 그림자) 조합을 기억해 두었다가(처음엔 아래 SEED_VARIANTS),
   열 때 같은 조합의 아주 작은 대역을 만들어 셰이더를 준비해요. 일꾼이 거리를 만드는 동안 함께 진행돼서,
   셰이더 캐시가 없는 첫 방문에도 조각이 도착하면 바로 넣을 수 있어요 */
const VAR_STORE = 'rv-variants-1';
const VATTR = ['normal', 'uv', 'uv1', 'uv2', 'uv3', 'tangent', 'color'];
const VAR = { set: null, keyOf: null };
function variantSet() {
  if (VAR.set) return VAR.set;
  VAR.set = new Set(SEED_VARIANTS);
  try { for (const v of JSON.parse(localStorage.getItem(VAR_STORE) || '[]')) VAR.set.add(v); } catch (e) { /* 무시 */ }
  return VAR.set;
}
function matKeyMap() {
  if (VAR.keyOf) return VAR.keyOf;
  const m = new Map();
  const walk = (v, p) => {
    if (!v) return;
    if (v.isMaterial) { m.set(v, p); return; }
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, p + (p ? '.' : '') + i));
    else if (Object.getPrototypeOf(v) === Object.prototype) for (const k in v) walk(v[k], p + (p ? '.' : '') + k);
  };
  walk(R.M, '');
  return (VAR.keyOf = m);
}
function recordVariants(group) {
  const set = variantSet(), keyOf = matKeyMap();
  let added = false;
  group.traverse((o) => {
    if (!o.material || Array.isArray(o.material)) return;
    const k = keyOf.get(o.material);
    const kind = o.isInstancedMesh ? (o.instanceColor ? 'Ic' : 'I') : o.isLine ? 'L' : o.isMesh ? 'M' : null;
    if (k === undefined || !kind) return;
    const a = o.geometry.attributes;
    const v = [k, kind, VATTR.map((n) => (a[n] ? a[n].itemSize : 0)).join(''), o.castShadow ? 1 : 0].join('|');
    if (!set.has(v)) { set.add(v); added = true; }
  });
  if (added) try { localStorage.setItem(VAR_STORE, JSON.stringify([...set].slice(-400))); } catch (e) { /* 무시 */ }
}
function variantProxies() {
  const g = new THREE.Group();
  for (const v of variantSet()) {
    const [k, kind, at, cast] = v.split('|');
    let mat = R.M;
    for (const p of k.split('.')) mat = mat && mat[p];
    if (!mat || !mat.isMaterial || !at) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(3), 3));
    VATTR.forEach((n, i) => { const sz = +at[i]; if (sz) geo.setAttribute(n, new THREE.Float32BufferAttribute(new Float32Array(sz), sz)); });
    let o;
    if (kind === 'I' || kind === 'Ic') {
      o = new THREE.InstancedMesh(geo, mat, 0);
      if (kind === 'Ic') o.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3), 3);
    } else o = kind === 'L' ? new THREE.LineSegments(geo, mat) : new THREE.Mesh(geo, mat);
    o.castShadow = cast === '1';
    g.add(o);
  }
  return g;
}
// 처음 쓰는 조합 목록 (미국·한국·일본·유럽 거리, 사계절에서 모았어요). 새 조합은 위에서 기억해요
const SEED_VARIANTS = [
  'asphalt|M|3200000|0', 'beacon|I|3200000|0', 'blue|M|3200000|0', 'carGlass|I|3000003|0', 'carPaint|Ic|3000000|1', 'carShadow|I|3200000|0',
  'carTire|I|3000003|0', 'concrete|I|3200000|1', 'curbTop|M|3200000|0', 'curb|M|3200000|0', 'fac|M|3200000|1', 'fe|M|3200000|1',
  'flush|M|3200000|0', 'grass|M|3200000|0', 'lamp|I|3200000|0', 'leafEver|Ic|3200000|1', 'leaf|Ic|3200000|1', 'litter|Ic|3000000|0',
  'manhole|I|3000003|0', 'mech|M|3200003|1', 'metal|I|3200000|0', 'metal|I|3200000|1', 'pad|M|3200000|0', 'path|M|3200000|0',
  'pedLamp.g.0|I|3200000|0', 'pedLamp.g.1|I|3200000|0', 'pedLamp.r.0|I|3200000|0', 'pedLamp.r.1|I|3200000|0', 'pitch|M|3200000|0', 'pit|M|3200000|0',
  'plaza|M|3200000|0', 'prop|I|3000003|1', 'rail|M|3200000|0', 'roof|M|3200003|1', 'sand|M|3200000|0', 'sidewalk|M|3200000|0',
  'sigBody|I|3200000|1', 'sigLamp.g.0|I|3200000|0', 'sigLamp.g.1|I|3200000|0', 'sigLamp.r.0|I|3200000|0', 'sigLamp.r.1|I|3200000|0', 'sigLamp.y.0|I|3200000|0',
  'sigLamp.y.1|I|3200000|0', 'sigOff|I|3200000|0', 'sigPole|I|3200000|1', 'stoop|Ic|3000003|0', 'stoop|Ic|3000003|1', 'stoop|I|3000003|1',
  'stoop|M|3200003|1', 'tactile|M|3200000|0', 'track|M|3200000|0', 'trunk|I|3000000|1', 'water|M|3200000|0', 'whiteFlush|M|3200000|0',
  'white|M|3200000|0', 'wire|L|0000000|0', 'wood|M|3200000|0', 'yellow|M|3200000|0',
];

// 다 만들어진 셰이더의 '처음 쓸 때 확인'(오류 기록·uniform 위치 읽기)을 미리 해 둬요.
// 이 확인은 그래픽 쪽과 한 번 주고받아야 해서, 첫 화면을 그리다가 하면 그동안 보낸 모양 데이터가 다 처리될 때까지 기다려요 (하빈님 PC 약 1초)
function touchPrograms() {
  for (const p of R.renderer.info.programs) {
    try { if (p.isReady()) p.getUniforms(); } catch (e) { /* 그릴 때 다시 */ }
  }
}

// 재질 텍스처를 그래픽 카드로 미리 올려 둬요 (처음 그릴 때 한꺼번에 올리면 멈춰요). 일꾼이 거리를 만드는 동안 조금씩
function texturesOf(root) {
  const out = new Set();
  const add = (m) => { for (const k of ['map', 'emissiveMap', 'alphaMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'bumpMap']) if (m[k] && m[k].isTexture) out.add(m[k]); };
  const walk = (v) => { if (!v) return; if (v.isMaterial) add(v); else if (Array.isArray(v)) v.forEach(walk); else if (Object.getPrototypeOf(v) === Object.prototype) Object.values(v).forEach(walk); };
  if (root && root.isObject3D) root.traverse((o) => o.material && walk(o.material)); else walk(root);
  return [...out];
}
async function preupload(texs, sid) {
  const r = R.renderer;
  for (const t of texs) {
    if (sid !== session.id) return;
    if (!r.properties.get(t).__webglTexture && t.image) { try { r.initTexture(t); } catch (e) { /* 그릴 때 다시 */ } }
    await new Promise((res) => setTimeout(res, 0));
  }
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

function neededTiles(p, radius, O = S.O) {
  const ts = tileSize(O);
  const [cx, cy] = tileOf(p, O);
  const out = [];
  for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) {
    const tx = cx + dx, ty = cy + dy;
    const [mx, mz] = tileCenter(tx, ty, O);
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
  const gone = () => sid !== session.id || !S.tiles.has(t.key);
  entry.promise = (async () => {
    try {
      let pt = performance.now();
      let res = null;
      const pre = PRE.get(t.key);
      if (pre) PRE.delete(t.key);
      if (pre && pre.ctx === S.ctx) {
        try {
          const msg = await pre.p;
          perf('worker', pt, { key: t.key, w: msg.ms, pre: 1 });
          if (gone()) return;
          pt = performance.now();
          res = unpackTile(msg, R.M);
          perf('unpack', pt, { key: t.key });
        } catch (err) {
          if (gone()) return;
          if (err && err.message !== 'keys' && err.message !== 'cancelled') console.warn('미리 맡긴 조각 실패, 다시 만들어요', (err && err.message) || err);
        }
      }
      let buf = null;
      if (!res) {
        pt = performance.now();
        buf = await fetchTileOnce(t.tx, t.ty);
        perf('fetch', pt, { key: t.key, kb: Math.round(buf.byteLength / 1024) });
        if (gone()) return;
      }
      if (!res && POOL.ok) {
        // 일꾼이 만들어요 (그동안 화면은 계속 움직여요)
        try {
          pt = performance.now();
          const msg = await buildInWorker(buf, t);
          perf('worker', pt, { key: t.key, w: msg.ms });
          if (gone()) return;
          pt = performance.now();
          res = unpackTile(msg, R.M);
          perf('unpack', pt, { key: t.key });
        } catch (err) {
          // 일꾼이 못 만들면 여기서 만들어요 (두 번 실패하면 일꾼을 더 쓰지 않아요)
          console.warn('타일 일꾼 실패, 화면 쪽에서 만들어요', (err && err.message) || err);
          if (++POOL.fails >= 2) POOL.ok = false;
          if (gone()) return;
        }
      }
      if (!res) {
        await new Promise((r) => setTimeout(r, 0));
        pt = performance.now();
        res = buildTile(decodeTile(buf, WANT), Z, t.tx, t.ty, S.O, R.M);
        perf('build', pt, { key: t.key });
      }
      if (gone()) { disposeGroup(res.group); return; }
      recordVariants(res.group);
      entry.labels = res.labels.map((l) => { const sp = makeLabel(l.name, l.cls); sp.position.set(l.x, l.y, l.z); res.group.add(sp); return sp; });
      tagBld(res.group);
      if (realShown()) setBldVis(res.group, false);
      // 셰이더를 미리 (멈추지 않게) 만들어 두고 나서 화면에 넣어요
      pt = performance.now();
      await Promise.all([compileFor(res.group), compileShadowFor(res.group)]);
      perf('compile', pt, { key: t.key });
      if (gone()) { disposeGroup(res.group); return; }
      touchPrograms();
      pt = performance.now();
      entry.group = res.group; entry.lamps = res.lamps; entry.chunks = res.chunks; entry.signs = res.signs; entry.parked = res.parked; entry.crowns = res.crowns; entry.litter = res.litter; S.nearDirty = true;
      S.signT = 0; S.signForce = true;
      R.scene.add(res.group);
      S.graph.addTile(t.key, res.lines, res.names, res.blds);
      S.chunkT = 0; // 새 칸의 보이기/숨기기를 바로 정해요
      perf('attach', pt, { key: t.key });
      entry.state = 'ready';
    } catch (err) {
      console.error(err);
      entry.state = 'error';
    }
  })();
  S.tiles.set(t.key, entry);
  return entry.promise;
}

/* ---------- 실사 건물 (브이월드) ---------- */
// 실사 건물이 실제로 화면에 올라온 뒤에만 그린 건물을 숨겨요 (불러오는 동안 빈 거리 방지)
function realShown() { return !!(S.real && S.realOn && S.real.st.tiles.visibleTiles.size > 0); }
function tagBld(g) { g.traverse((o) => { if (o.material && R.bldMats.has(o.material)) o.userData.bld = true; }); }
function setBldVis(g, v) { g.traverse((o) => { if (o.userData.bld) o.visible = v; }); }
function applyReal() {
  const on = realShown();
  S.realShown = on;
  for (const e of S.tiles.values()) if (e.group) setBldVis(e.group, !on);
  for (const l of S.lms || []) l.group.visible = !on;
  if (S.real) S.real.setVisible(S.realOn);
  const b = $('rvx-real');
  b.hidden = !S.real;
  b.textContent = S.realOn ? '실사 건물' : '그린 건물';
  b.classList.toggle('on', S.realOn);
  $('rvx-attr').hidden = !on;
}
async function startReal(sel, sid) {
  if (!inKorea(sel.lngLat)) return;
  try {
    const mod = await import('./rv/realbld.js?v=4');
    if (sid !== session.id || !S.open) return;
    S.real = mod.createRealBuildings({
      renderer: R.renderer, camera: R.camera, origin: sel.lngLat, O: S.O, timeKey: S.timeKey, quality: S.quality,
    });
    R.scene.add(S.real.group);
    applyReal();
  } catch (err) {
    console.warn('실사 건물을 불러오지 못했어요', err);
    S.real = null;
  }
}

function disposeGroup(g) {
  g.traverse((o) => {
    if (o.isSprite) { o.material.map.dispose(); o.material.dispose(); return; }
    if (o.userData.own) { o.material.map.dispose(); o.material.dispose(); }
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
      for (const c of e.parked || []) c.dead = true;
      S.nearDirty = true;
      S.graph.removeTile(key);
      S.tiles.delete(key);
      S.signForce = true;
    }
  }
}

function streamAround(p) {
  const rad = S.mode === 'car' ? 750 : 450;
  for (const t of neededTiles(p, rad)) loadTile(t);
  unloadFar(p);
}

/* ---------- 이름 표지판 ---------- */
const LABEL_COL = { attraction: '#e0569b', museum: '#8e44ad', castle: '#8e44ad', monument: '#8e44ad', stadium: '#1e9e58', theatre: '#8e44ad', art_gallery: '#8e44ad', college: '#6b7a8f', library: '#6b7a8f', lodging: '#e0569b', hospital: '#e0393e', town_hall: '#6b7a8f', grocery: '#2b7de9', landmark: '#ff7a1a' };
function makeLabel(text, cls) {
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  const fs = 44;
  g.font = `600 ${fs}px "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`;
  const w = Math.ceil(g.measureText(text).width) + 96, h = 80;
  c.width = w; c.height = h;
  g.font = `600 ${fs}px "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`;
  g.fillStyle = 'rgba(20,24,32,.78)';
  g.beginPath(); g.roundRect(0, 0, w, h, 40); g.fill();
  g.fillStyle = LABEL_COL[cls] || '#2f7bff';
  g.beginPath(); g.arc(40, h / 2, 14, 0, 7); g.fill();
  g.fillStyle = '#fff'; g.textBaseline = 'middle';
  g.fillText(text, 66, h / 2 + 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, sizeAttenuation: false, depthWrite: false, fog: false, transparent: true }));
  const sh = 0.032;
  sp.scale.set((sh * w) / h, sh, 1);
  sp.center.set(0.5, 0);
  sp.renderOrder = 10;
  sp.userData.base = sp.scale.clone();
  return sp;
}

function updateLabels() {
  const cp = R.camera.position;
  const maxD = Math.max(300, S.cam.dist * 2.2);
  for (const e of S.tiles.values()) for (const sp of e.labels || []) {
    const d = cp.distanceTo(sp.position);
    sp.visible = d < maxD;
    if (sp.visible) sp.material.opacity = clamp((maxD - d) / (maxD * 0.25), 0, 1);
  }
  for (const sp of S.lmLabels || []) {
    const d = cp.distanceTo(sp.position);
    sp.visible = d < 4000;
  }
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
    if (kind === 'car' && S.cam.dist < 6) {
      const q = n.m.position();
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (d < 9) v *= 0.3;
    }
    try { n.m.advance(v * dt); } catch (e) { /* 그래프 변경 중 */ }
    const q = n.m.position();
    if (Math.hypot(q[0] - p[0], q[1] - p[1]) > 420 || !S.graph.tiles.size) { R.scene.remove(n.pivot); list.splice(i, 1); continue; }
    const h = n.m.heading();
    n.pivot.position.set(q[0], kind === 'car' && !n.m.L.flush ? Y_ROAD : 0, q[1]);
    n.pivot.rotation.y = Math.PI / 2 - h;
    if (kind === 'walk') { n.phase += dt * 7; swing(n.model, n.phase); }
  }
}

function swing(model, ph) {
  const legs = model.userData.legs; if (!legs) return;
  legs[0].rotation.z = Math.sin(ph) * 0.45; legs[1].rotation.z = -Math.sin(ph) * 0.45;
}

/* ---------- 열기/닫기 ---------- */
const R_TEX = {};
const SEASONS = { spring: '봄', summer: '여름', autumn: '가을', winter: '겨울' };
const SEASON_ORDER = ['auto', 'spring', 'summer', 'autumn', 'winter'];
// 고른 계절 (주소의 ?season= 이 먼저, 그다음 저장해 둔 것, 없으면 오늘 날짜대로)
S.seasonPick = (() => {
  const q = new URLSearchParams(location.search).get('season');
  if (q && SEASONS[q]) return q;
  try { const v = localStorage.getItem('rv-season'); if (v && SEASONS[v]) return v; } catch (e) { /* 무시 */ }
  return 'auto';
})();
function seasonNow() { return S.seasonPick === 'auto' ? seasonAt(S.sel.lngLat[1]) : S.seasonPick; }
// 연 자리의 기준점과 거리 만들기 설정 (일꾼에게 그대로 보내요). open 과 prepare 가 같은 값을 만들어야 미리 만든 조각을 써요
function originFor(sel) {
  const ll = sel.lngLat, kr = inKorea(ll), jp = inJapan(ll);
  const O = makeOrigin(ll);
  O.alley = kr || jp;
  O.region = regionOf(ll, kr, jp);
  O.leftHand = isLeftHand(ll);
  O.season = S.seasonPick === 'auto' ? seasonAt(ll[1]) : S.seasonPick; // 일꾼이 잎 색을 계절대로 칠하도록
  // 랜드마크 자리(지도 건물을 빼는 곳)도 맡기기 전에 정해요. 모형은 화면 준비 뒤에 만들어요 (buildLandmarks 와 같은 거리 기준)
  O.landmarks = LANDMARKS.map((L) => { const [x, z] = toLocal(L.ll, O); return { x, z, r: L.r }; }).filter((l) => Math.hypot(l.x, l.z) <= 5000);
  return O;
}
// 계절: 겨울엔 잎 대신 잔가지 그림. 이미 만든 나무도 잎 색을 다시 칠해요
function setSeason(k) {
  const M = R.M;
  const changed = S.O.season !== k;
  S.O.season = k;
  if (k === 'winter' && !R_TEX.twigs) R_TEX.twigs = TX.twigs();
  const map = k === 'winter' ? R_TEX.twigs : R_TEX.leaves;
  if (M.leaf.map !== map) { M.leaf.map = map; M.leaf.alphaTest = k === 'winter' ? 0.3 : 0.42; M.leaf.needsUpdate = true; }
  if (changed) {
    for (const e of S.tiles.values()) if (e.crowns) recolorCrowns(e.crowns, k);
    if (S.tiles.size) updateChunks(); // 가을 낙엽 켜고 끄기
  }
  const b = $('rvx-season');
  if (b) b.textContent = SEASONS[k];
}

let mapState = null, marker = null, miniHandler = null;

async function open(sel) {
  if (S.open) return;
  if (PERF) { PERF.t0 = performance.now(); PERF.log.length = 0; }
  let pt = performance.now();
  if (!document.getElementById('rvx')) buildUI();
  session.id++;
  const sid = session.id;
  S.open = true; S.sel = sel; S.mode = sel.walk ? 'walk' : 'car';
  S.O = originFor(sel);
  S.leftHand = S.O.leftHand;
  S.ctx = ctxOf(sel, S.O);
  clearTimeout(PRE_TIMER);
  // 1) 지도 조각부터 받기 시작해요 (아래 준비와 동시에 내려받도록). 카드가 뜰 때 미리 맡긴 것은 그대로 써요
  const first = neededTiles([0, 0], 500);
  startPool();
  if (PRE_CTX !== S.ctx) { clearPre(); PRE_CTX = S.ctx; } // 다른 곳에서 만든 조각은 기준점이 달라서 못 써요
  if (POOL.ok && POOL.ws.length) {
    poolInit(savedMatKeys()); // 저장된 이름표가 있으면 지금 바로 (없으면 화면 준비 뒤에)
    for (const t of first) prebuild(t);
  } else {
    for (const t of first) fetchTileOnce(t.tx, t.ty).catch(() => { /* loadTile 에서 다시 */ });
  }
  S.cam = { x: 0, z: 0, yaw: 0, pitch: 1.2, dist: 520 };
  S.vel = [0, 0]; S.anim = null; S.hold = false; S.vis = [0, 0];
  S.roadName = sel.name || '';
  S.graph = new Graph(); S.tiles = new Map();
  $('rvx').hidden = false;
  document.documentElement.classList.add('rvx-on');
  $('rvx-help').classList.remove('off');
  $('rvx-load').hidden = false; $('rvx-load-t').textContent = '주변을 3D로 만드는 중…';
  $('rvx-name').textContent = S.roadName || (sel.walk ? '보행로' : '이름 없는 도로');
  $('rvx-sub').textContent = sel.walk ? '인도에서 둘러보기' : '도로에서 둘러보기';
  // 불러오는 화면이 먼저 보이게 한 번 쉬어요
  await new Promise((r) => { requestAnimationFrame(() => setTimeout(r, 0)); setTimeout(r, 120); });
  if (sid !== session.id) return;
  if (!R) {
    pt = performance.now();
    initRenderer();
    perf('initRenderer', pt);
    // 직접 고른 화질만 기억해요 (자동으로 낮춘 화질은 다음에 다시 시도)
    try { S.qUser = localStorage.getItem('rv-quality-user') === '1'; const q = localStorage.getItem('rv-quality'); if (S.qUser && q && QUALITY[q]) S.quality = q; } catch (e) { /* 무시 */ }
  }
  poolCheckKeys();
  setSeason(seasonNow());
  // 가로수 자리: 미국·유럽은 흙과 테두리, 그 밖은 주철 덮개
  {
    const west = S.O.region === 'us' || S.O.region === 'eu';
    if (!R_TEX.pit) R_TEX.pit = R.M.pit.map;
    if (west && !R_TEX.soil) R_TEX.soil = TX.soilPit();
    const map = west ? R_TEX.soil : R_TEX.pit;
    if (R.M.pit.map !== map) { R.M.pit.map = map; R.M.pit.metalness = west ? 0 : 0.3; R.M.pit.roughness = west ? 0.95 : 0.6; R.M.pit.needsUpdate = true; }
  }
  // 직접 만든 랜드마크 (지도 건물 대신)
  pt = performance.now();
  S.lms = buildLandmarks(toLocal, R.M);
  S.O.landmarks = S.lms.map((l) => ({ x: l.x, z: l.z, r: l.r }));
  S.lmLabels = [];
  for (const l of S.lms) {
    R.scene.add(l.group);
    const sp = makeLabel(l.name, 'landmark'); sp.position.set(l.x, l.top + 12, l.z);
    R.scene.add(sp); S.lmLabels.push(sp);
  }
  perf('landmarks', pt);
  pt = performance.now(); setQuality(S.quality); perf('setQuality', pt);
  pt = performance.now(); setTime(S.timeKey); perf('setTime', pt);
  pt = performance.now(); attachMini(sel.lngLat); perf('attachMini', pt);
  applyCamera();
  nearPool();
  // 2) 셰이더 미리 만들기: 하늘·땅·후처리·주변 차와 사람 (여러 개를 동시에, 화면을 멈추지 않고)
  pt = performance.now();
  const vp = variantProxies();
  // 카드에서 미리 맡긴 조각이 벌써 다 되어 있으면, 그 조각에 쓰인 셰이더만 먼저 만들고(loadTile) 다른 종류는 내려앉은 뒤에 만들어요.
  // (브라우저가 막 업데이트되어 셰이더를 처음부터 다시 만들어야 할 때 기다리는 시간이 절반쯤으로 줄어요)
  const ready = first.every((t) => { const e = PRE.get(t.key); return e && e.ok && e.ctx === S.ctx; });
  const warm = Promise.all([compileFor(R.scene), R.post ? R.post.precompile() : null, compileFor(npcSamples()), ready ? null : compileFor(vp),
    compileShadowFor(R.scene), compileShadowFor(npcSamples()), ready ? null : compileShadowFor(vp)]).then(() => perf('warm', pt, { n: ready ? 0 : vp.children.length }));
  // 텍스처는 셰이더 준비가 끝난 뒤 올려요 (그래픽 쪽이 셰이더를 만드는 동안 올리면 그만큼 기다려요)
  warm.then(() => { if (sid !== session.id) return; touchPrograms(); preupload(texturesOf(R.M).concat(texturesOf(R.scene)), sid); });
  if (REAL_TEST) startReal(sel, session.id);
  S.last = performance.now();
  cancelAnimationFrame(S.raf);
  S.raf = requestAnimationFrame(loop);

  // 3) 첫 조각들 (일꾼이 만들고, 셰이더를 준비한 뒤 화면에 넣어요)
  let done = 0;
  await Promise.all([warm, ...first.map((t) => loadTile(t).then(() => { done++; if (sid === session.id) $('rvx-load-t').textContent = `주변을 3D로 만드는 중… ${done}/${first.length}`; }))]);
  if (sid !== session.id) return;
  if (!S.graph.tiles.size) { $('rvx-load-t').textContent = '이 근처 지도를 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.'; return; }
  // 고른 길 방향을 바라보며 시작
  const seg = S.graph.nearestSegment([0, 0], 40, (L) => !L.tunnel && (L.cls === sel.cls || !sel.cls)) || S.graph.nearestSegment([0, 0], 80, (L) => !L.tunnel);
  let land = VIEWS.street.dist;
  if (seg) {
    const a = seg.L.pts[seg.i], b = seg.L.pts[seg.i + 1];
    const dir = seg.L.oneway === -1 ? -1 : 1;
    S.cam.yaw = bearingOf((b[0] - a[0]) * dir, (b[1] - a[1]) * dir);
    S.cam.x = a[0] + (b[0] - a[0]) * seg.t; S.cam.z = a[1] + (b[1] - a[1]) * seg.t;
    if (sel.walk === false && seg.L.car) land = Math.max(VIEWS.street.dist, seg.L.hw * 1.2); // 차도라면 도로 가운데에서
  }
  // 그림자용 셰이더는 미리 만들 수 없어서, 덮개 뒤에서 한 번 그려 만들어 둬요
  pt = performance.now(); const p0 = PERF ? R.renderer.info.programs.length : 0;
  touchPrograms(); applyCamera(); render();
  perf('prerender', pt, PERF ? { names: R.renderer.info.programs.slice(p0).map((p) => p.name || p.cacheKey.slice(0, 60)) } : undefined);
  await new Promise((r) => setTimeout(r, 0));
  if (sid !== session.id) return;
  $('rvx-load').hidden = true;
  perf('firstTiles', PERF ? PERF.t0 : 0, { n: first.length });
  streamAround([S.cam.x, S.cam.z]);
  const yaw = S.cam.yaw; S.cam.yaw = yaw - 0.7; // 살짝 돌면서 내려앉기
  flyTo({ dist: land, pitch: VIEWS.street.pitch, yaw }, 2.8);
  // 미뤄 둔 셰이더 종류: 내려앉고 나서 만들어 둬요 (나중에 올 조각을 위해)
  if (ready) setTimeout(() => {
    if (sid !== session.id) return;
    const pv = performance.now();
    Promise.all([compileFor(vp), compileShadowFor(vp)]).then(() => { if (sid === session.id) { touchPrograms(); perf('warmLate', pv, { n: vp.children.length }); } });
  }, 3200);
}

// 주변 차·사람 모델의 셰이더를 미리 만들려고 하나씩 만들어 보는 묶음 (화면에는 넣지 않아요)
let _npc = null;
function npcSamples() {
  if (_npc) return _npc;
  _npc = new THREE.Group();
  _npc.add(makeCar(CAR_COLORS[0]), makePerson(SHIRTS[0], false));
  return _npc;
}

function close() {
  if (!S.open) return;
  S.open = false;
  session.id++;
  cancelAnimationFrame(S.raf);
  for (const [, e] of S.tiles) if (e.group) { R.scene.remove(e.group); disposeGroup(e.group); }
  S.tiles.clear(); S.graph = new Graph();
  hideNearCars();
  clearNPC(S.traffic); clearNPC(S.peds);
  for (const l of S.lms || []) { R.scene.remove(l.group); l.group.traverse((o) => o.isMesh && o.geometry.dispose()); }
  for (const sp of S.lmLabels || []) { R.scene.remove(sp); sp.material.map.dispose(); sp.material.dispose(); }
  S.lms = []; S.lmLabels = [];
  if (S.real) { S.real.dispose(); S.real = null; }
  R.signs.clear();
  $('rvx-real').hidden = true; $('rvx-attr').hidden = true;
  detachMini();
  $('rvx').hidden = true;
  document.documentElement.classList.remove('rvx-on');
  // 다른 화면 안에 들어가 있으면 '닫기'를 알려 주기
  if (window.parent !== window) window.parent.postMessage({ type: 'rv-close' }, location.origin);
}

/* ---------- 미니맵 (기존 지도를 모서리로 옮겨 사용) ---------- */
function attachMini(lngLat) {
  const map = window.rvMap; if (!map) return;
  const el = $('map');
  mapState = { center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() };
  $('rvx-mini').appendChild(el);
  map.resize();
  map.jumpTo({ center: lngLat, zoom: 16, bearing: 0, pitch: 0 });
  if (!marker) {
    const m = document.createElement('div');
    m.className = 'rvx-marker';
    m.innerHTML = '<svg viewBox="0 0 40 40" width="40" height="40"><path d="M20 20 L8 2 A22 22 0 0 1 32 2 Z" fill="rgba(47,123,255,.35)"/><circle cx="20" cy="20" r="6" fill="#2f7bff" stroke="#fff" stroke-width="2.5"/></svg>';
    marker = new maplibregl.Marker({ element: m, rotationAlignment: 'map' });
  }
  marker.setLngLat(lngLat).addTo(map);
  if (!miniHandler) {
    miniHandler = (e) => {
      if (!S.open) return false;
      goTo([e.lngLat.lng, e.lngLat.lat]);
      return 'keep';
    };
    (window.rvOnClick = window.rvOnClick || []).unshift(miniHandler);
  }
}

function detachMini() {
  const map = window.rvMap; if (!map || !mapState) return;
  document.body.insertBefore($('map'), document.body.firstChild);
  if (marker) marker.remove();
  map.resize();
  map.jumpTo({ center: mapState.center, zoom: mapState.zoom, bearing: mapState.bearing, pitch: mapState.pitch });
  mapState = null;
}

async function goTo(lngLat) {
  const p = toLocal(lngLat);
  const sid = session.id;
  const far = Math.hypot(p[0] - S.cam.x, p[1] - S.cam.z) > 600;
  if (far) toast('그 위치를 불러오는 중…', 0);
  await Promise.all(neededTiles(p, 300).map(loadTile));
  if (sid !== session.id) return;
  if (far) { clearNPC(S.traffic); clearNPC(S.peds); toast('도착했어요', 1200); S.cam.x = p[0]; S.cam.z = p[1]; }
  else flyTo({ x: p[0], z: p[1] });
}

/* ---------- 카메라 ---------- */
function applyCamera() {
  const c = S.cam;
  const f = fwd();
  const tx = c.x, tz = c.z, ty = 1.5;
  const cp = Math.cos(c.pitch), sp = Math.sin(c.pitch);
  // 건물 벽을 뚫고 들어가지 않도록 카메라를 당기기
  let d = c.dist;
  const dx = -f[0] * cp, dy = sp, dz = -f[1] * cp;
  if (!S.graph.solidAt(tx, ty, tz)) {
    const stepL = Math.max(0.8, Math.min(c.dist, 400) / 200);
    for (let s = stepL; s <= Math.min(c.dist, 400); s += stepL) {
      if (S.graph.solidAt(tx + dx * s, ty + dy * s, tz + dz * s)) { d = Math.max(1.2, s - 1.2); break; }
    }
  }
  R.camera.position.set(tx + dx * d, ty + dy * d, tz + dz * d);
  R.camera.lookAt(tx, ty, tz);
  R.camera.updateMatrixWorld();
}

function updateCamera(dt) {
  const c = S.cam;
  if (S.anim) {
    const A = S.anim;
    A.t = Math.min(1, A.t + dt / A.dur);
    const e = A.t < 0.5 ? 2 * A.t * A.t : 1 - Math.pow(-2 * A.t + 2, 2) / 2;
    for (const k of ['x', 'z', 'pitch']) c[k] = A.from[k] + (A.to[k] - A.from[k]) * e;
    c.dist = Math.exp(Math.log(A.from.dist) + (Math.log(A.to.dist) - Math.log(A.from.dist)) * e);
    c.yaw = A.from.yaw + angDiff(A.from.yaw, A.to.yaw) * e;
    if (A.t >= 1) { S.anim = null; perf('flyEnd', PERF ? PERF.t0 : 0); }
  }
  // 손을 뗀 뒤 미끄러지듯 멈추기
  if (S.vel[0] || S.vel[1]) {
    c.x += S.vel[0] * dt; c.z += S.vel[1] * dt;
    const k = Math.exp(-dt * 5);
    S.vel = [S.vel[0] * k, S.vel[1] * k];
    if (Math.hypot(S.vel[0], S.vel[1]) < 0.2) S.vel = [0, 0];
  }
  // 누르고 있는 동안 앞으로 걷기
  if (S.hold) {
    const f = fwd(), sp = Math.max(5, c.dist * 0.9) * dt;
    c.x += f[0] * sp; c.z += f[1] * sp;
  }
  if (R.cursor && R.cursor.userData.pulse) {
    const u = R.cursor.userData;
    u.pulse = Math.max(0, u.pulse - dt * 1.6);
    const k = clamp(Math.hypot(R.cursor.position.x - c.x, R.cursor.position.z - c.z) * 0.02 + 0.8, 0.8, 8) * (1.6 - u.pulse * 0.6);
    R.cursor.scale.set(k, k, k);
    R.cursor.material.opacity = 0.85 * u.pulse;
    if (!u.pulse) { R.cursor.visible = false; R.cursor.material.opacity = 0.85; }
  }
  applyCamera();
}

/* ---------- 매 프레임 ---------- */
function loop(now) {
  if (!S.open) return;
  S.raf = requestAnimationFrame(loop);
  const ms = now - S.last;
  const dt = Math.min(0.1, ms / 1000 || 0.016);
  S.last = now;
  if (!$('rvx-load').hidden || S.busy) return; // 불러오는 화면이 덮고 있거나 셰이더를 준비하는 중: 그리지 않고 기다려요
  const pt = PERF ? performance.now() : 0, p0 = PERF ? R.renderer.info.programs.length : 0;
  step(dt);
  render();
  if (PERF) {
    const d = performance.now() - pt, p1 = R.renderer.info.programs.length;
    if (d > 25 || p1 !== p0 || ms > 60) perf('frame', pt, { progs: p1 - p0, gap: Math.round(ms), anim: !!S.anim, names: p1 > p0 ? R.renderer.info.programs.slice(p0).map((p) => p.name || p.cacheKey.slice(0, 40)) : undefined });
  }
  watchSpeed(ms);
}

// 화면이 계속 느리면(초당 약 26장 미만) 화질을 한 단계 낮춰요. 직접 고른 화질은 그대로 둬요.
const SPEED = { buf: [], skip: 0 };
function watchSpeed(ms) {
  if (S.qUser || S.quality === 'low') return;
  // 탭이 가려졌거나 다른 창을 보고 있거나 멈췄던 프레임은 빼요
  if (S.anim || !$('rvx-load').hidden || !(ms > 0) || ms > 250 || document.hidden || !document.hasFocus()) { SPEED.buf.length = 0; return; }
  if (SPEED.skip > 0) { SPEED.skip--; return; }
  SPEED.buf.push(ms);
  if (SPEED.buf.length < 150) return;
  const a = SPEED.buf.slice().sort((x, y) => x - y);
  SPEED.buf.length = 0;
  if (a[a.length >> 1] < 38) return;
  const k = Object.keys(QUALITY);
  setQuality(k[k.indexOf(S.quality) + 1], true);
  SPEED.skip = 120;
  toast(`화면이 느려서 화질을 '${QUALITY[S.quality].label}'으로 낮췄어요`, 3500);
}

function step(dt) {
  S.dt = dt;
  updateCamera(dt);
  if (R.sky.visible) R.sky.material.uniforms.time.value += dt; // 구름이 천천히 흘러가요
  const c = S.cam;
  S.vis = [c.x, c.z];
  $('rvx-needle').style.transform = `rotate(${(-c.yaw * 180) / Math.PI}deg)`;

  S.loadT -= dt;
  if (S.loadT <= 0) { S.loadT = 0.8; streamAround(S.vis); }
  S.nameT -= dt;
  if (S.nameT <= 0) {
    S.nameT = 0.5;
    const nm = S.graph.nameAt(S.vis, 30);
    if (nm) S.roadName = nm;
    $('rvx-name').textContent = S.roadName || '이름 없는 길';
    syncButtons();
  }
  S.miniT -= dt;
  if (S.miniT <= 0 && window.rvMap) {
    S.miniT = 0.2;
    const ll = toLngLat(S.vis);
    marker && marker.setLngLat(ll).setRotation((c.yaw * 180) / Math.PI);
    window.rvMap.jumpTo({ center: ll, zoom: clamp(17.5 - Math.log2(Math.max(1, c.dist / 15)), 13, 17.5) });
  }
  updateLabels();
  // 주변 차·사람
  if (S.graph.tiles.size && !S.anim) {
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
      if (d < 120) all.push([d, l]);
    }
    all.sort((a, b) => a[0] - b[0]);
    R.lampLights.forEach((L, i) => {
      const l = all[i];
      if (l) { L.position.set(l[1][0], 6.8, l[1][1]); L.intensity = 45; } else L.intensity = 0;
    });
  }
  // 그림자 상자와 안개를 보는 높이에 맞추기
  const ext = clamp(c.dist * 1.4, 130, 600);
  if (Math.abs(ext - S.shadowExt) > 25) {
    S.shadowExt = ext;
    const sc = R.sun.shadow.camera;
    sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.far = 900 + ext;
    sc.updateProjectionMatrix();
    R.sun.shadow.normalBias = 0.5 * (ext / 130);
    R.sun.shadow.bias = -0.0004 * (ext / 130);
  }
  if (R.scene.fog) {
    const night = S.timeKey === 'night';
    R.scene.fog.near = (night ? 120 : 260) + c.dist;
    R.scene.fog.far = (night ? 900 : 1500) + c.dist * 1.5;
  }
  const sd = R.sunDir || new THREE.Vector3(0, 1, 0);
  R.sun.target.position.set(c.x, 0, c.z);
  R.sun.position.set(c.x + sd.x * 500, Math.max(60, sd.y * 500), c.z + sd.z * 500);
  updateSignals(performance.now() / 1000);
  S.signT -= dt;
  if (!(S.signT > 0)) {
    S.signT = 0.5;
    R.signs.update([...S.tiles.values()].filter((e) => e.signs).map((e) => e.signs), c.x, c.z, S.signForce);
    S.signForce = false;
  }
  S.chunkT -= dt;
  if (!(S.chunkT > 0)) { S.chunkT = 0.3; updateChunks(); }
  R.sky.position.copy(R.camera.position);
  R.stars.position.copy(R.camera.position);
  if (S.real && S.realOn) {
    S.real.update();
    const shown = realShown();
    if (shown !== S.realShown) { S.realShown = shown; applyReal(); }
  }
}

/* ---------- 나무·주차 차량 칸: 멀면 빼고, 가까울 때만 그림자 ---------- */
function updateChunks() {
  const c = S.cam, far = { tree: Math.max(650, c.dist * 3.5), car: Math.max(320, c.dist * 2), prop: Math.max(200, c.dist * 1.6), trim: 130, litter: S.O.season === 'autumn' ? Math.max(110, c.dist * 1.2) : -1 };
  const shadow = S.shadowExt + 120;
  far.treeNear = 60; // 이 안쪽 칸의 나무만 잔가지까지 (나머지는 굵은 가지만)
  for (const e of S.tiles.values()) for (const k of e.chunks || []) {
    const d = Math.max(0, Math.hypot(k.x - c.x, k.z - c.z) - k.r);
    k.mesh.visible = k.kind === 'treeFar' ? d >= far.treeNear && d < far.tree : d < far[k.kind];
    k.mesh.castShadow = k.cast && d < shadow;
  }
}

/* ---------- 신호등 (50초 주기, 0번·1번 방향 번갈아) ---------- */
const SIG_ON = { r: [2.4, 0.18, 0.12], y: [2.2, 1.25, 0.08], g: [0.1, 2.0, 1.15] };
const SIG_OFF = { r: [0.16, 0.03, 0.03], y: [0.15, 0.1, 0.02], g: [0.02, 0.13, 0.09] };
function updateSignals(t) {
  const M = R.M;
  const c = t % 50;
  const st = [c < 22 ? 'g' : c < 25 ? 'y' : 'r', c < 25 ? 'r' : c < 47 ? 'g' : 'y'];
  const k = TIMES[S.timeKey].night >= 1 ? 1.6 : 1;
  for (const a of [0, 1]) {
    for (const col of ['r', 'y', 'g']) {
      const v = st[a] === col ? SIG_ON[col] : SIG_OFF[col], s = st[a] === col ? k : 1;
      M.sigLamp[col][a].color.setRGB(v[0] * s, v[1] * s, v[2] * s);
    }
    // 보행 신호: 이 방향 차가 빨간불일 때 초록 (끝나기 5초 전부터 깜빡)
    const left = a === 0 ? 50 - c : 25 - c;
    const walk = st[a] === 'r' && left > 0.8 && (left > 5 || (t * 2) % 2 < 1.2);
    const g = walk ? SIG_ON.g : SIG_OFF.g, r = walk ? SIG_OFF.r : SIG_ON.r, s1 = walk ? k : 1, s2 = walk ? 1 : k;
    M.pedLamp.g[a].color.setRGB(g[0] * s1, g[1] * s1, g[2] * s1);
    M.pedLamp.r[a].color.setRGB(r[0] * s2, r[1] * s2, r[2] * s2);
  }
}

/* ---------- 가까운 주차 차는 자세한 모델로 ---------- */
// 멀리 있는 주차 차는 가벼운 모델을 칸마다 한꺼번에 그려요. 카메라에서 NEAR_CAR m 안의 차는
// 그 자리를 비우고(크기 0) 바퀴 휠하우스·휠·라이트·번호판이 있는 모델로 따로 그려요.
const NEAR_CAR = 70, NEAR_CAP = 160;
const NC = { m4: new THREE.Matrix4(), q: new THREE.Quaternion(), v: new THREE.Vector3(), one: new THREE.Vector3(1, 1, 1), up: new THREE.Vector3(0, 1, 0), zero: new THREE.Matrix4().makeScale(0, 0, 0), col: new THREE.Color() };
const carMatrix = (c) => NC.m4.compose(NC.v.set(c.x, c.y, c.z), NC.q.setFromAxisAngle(NC.up, c.yaw), NC.one);
function nearPool() {
  if (R.nearCars) return R.nearCars;
  R.nearCars = parkedCarGeoms().near.map((g) => {
    const body = new THREE.InstancedMesh(g.body, R.M.carPaint, NEAR_CAP);
    body.setColorAt(0, NC.col.set('#ffffff'));
    const parts = [body, new THREE.InstancedMesh(g.glassLit, R.M.carGlass, NEAR_CAP), new THREE.InstancedMesh(g.trim, R.M.carTire, NEAR_CAP), new THREE.InstancedMesh(g.blob, R.M.carShadow, NEAR_CAP)];
    parts[3].renderOrder = 10;
    for (const m of parts) {
      if (m !== body) m.instanceMatrix = body.instanceMatrix;
      m.frustumCulled = false; m.count = 0; m.visible = false; m.receiveShadow = true;
      R.scene.add(m);
    }
    body.castShadow = true; parts[2].castShadow = true;
    return parts;
  });
  return R.nearCars;
}
function hideNearCars() {
  for (const parts of R.nearCars || []) for (const m of parts) { m.count = 0; m.visible = false; }
  S.nearList = []; S.nearAt = null;
}
function updateNearCars() {
  const p = R.camera.position;
  if (!S.nearDirty && S.nearAt && p.distanceToSquared(S.nearAt) < 9) return;
  S.nearDirty = false;
  S.nearAt = (S.nearAt || new THREE.Vector3()).copy(p);
  const pool = nearPool(), touched = new Set();
  // 지난번에 비워 둔 자리를 되돌려 놓고
  for (const c of S.nearList || []) if (!c.dead) { c.mesh.setMatrixAt(c.i, carMatrix(c)); touched.add(c.mesh); }
  // 가까운 차를 가까운 순서로 골라요
  const near = [];
  for (const e of S.tiles.values()) for (const c of e.parked || []) {
    const d = (c.x - p.x) ** 2 + (c.y - p.y) ** 2 + (c.z - p.z) ** 2;
    if (d < NEAR_CAR * NEAR_CAR) { c.d = d; near.push(c); }
  }
  near.sort((a, b) => a.d - b.d);
  const n = pool.map(() => 0), shown = [];
  for (const c of near) {
    const t = c.t, body = pool[t][0];
    if (n[t] >= NEAR_CAP) continue;
    body.setMatrixAt(n[t], carMatrix(c)); body.setColorAt(n[t], NC.col.set(c.color)); n[t]++;
    c.mesh.setMatrixAt(c.i, NC.zero); touched.add(c.mesh); shown.push(c);
  }
  for (const m of touched) m.instanceMatrix.needsUpdate = true;
  pool.forEach((parts, t) => {
    for (const m of parts) { m.count = n[t]; m.visible = n[t] > 0; }
    parts[0].instanceMatrix.needsUpdate = true; parts[0].instanceColor.needsUpdate = true;
  });
  S.nearList = shown;
}

function render() {
  if (S.open) updateNearCars();
  if (R.post) R.post.render(S.dt || 0.016);
  else R.renderer.render(R.scene, R.camera);
}

window.openRealityView = open;
window.closeRealityView = close;
window.rvReality = { S, THREE, get R() { return R; }, step, render, toLocal, toLngLat, flyTo, QUALITY, setQuality, prepare, variants: () => [...variantSet()].sort() };
// 시트가 이미 열려 있으면 버튼을 켜 준다
const rvBtn = document.getElementById('rv');
if (rvBtn) { rvBtn.disabled = false; const note = document.getElementById('note'); if (note) note.textContent = ''; }

// 지도를 보는 동안 일꾼을 미리 띄워 둬요 (도로를 누르면 바로 거리를 만들기 시작하게)
if (!new URLSearchParams(location.search).get('rv')) {
  const boot = () => { if (!S.open) { startPool(); poolInit(savedMatKeys()); } };
  if ('requestIdleCallback' in window) requestIdleCallback(boot, { timeout: 5000 }); else setTimeout(boot, 2000);
}

// 다른 화면(길 안내 등)에서 바로 열기: index.html?rv=경도,위도&walk=1&cls=minor&name=…
{
  const q = new URLSearchParams(location.search);
  const rv = q.get('rv');
  if (rv) {
    const [lng, lat] = rv.split(',').map(Number);
    if (isFinite(lng) && isFinite(lat)) {
      const sel = { walk: q.get('walk') === '1', cls: q.get('cls') || '', subclass: '', name: q.get('name') || '', lngLat: [lng, lat], geometry: { type: 'Point', coordinates: [lng, lat] } };
      const go = () => {
        const map = window.rvMap;
        if (!map || !map.loaded()) { setTimeout(go, 200); return; }
        map.jumpTo({ center: [lng, lat], zoom: 17 });
        open(sel);
      };
      go();
    }
  }
}
