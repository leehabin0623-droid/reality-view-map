// 캔버스로 만드는 절차적 질감 (사진 없이 실제 느낌)
import * as THREE from '../vendor/three/three.module.js'; // 워커에서도 읽히게 (워커는 importmap 을 못 써요)

// willReadFrequently: 그래픽 카드가 아닌 메모리에 그리는 캔버스. 질감을 WebGL 로 올릴 때 2~4배 빨라요 (하빈님 PC에서 잼)
function canvas(w, h = w) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: true })]; }
function rnd(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function tex(c, srgb = true, rep = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

// 바탕색 위에 밝고 어두운 작은 네모 n개. 캔버스 명령으로 수만 번 그리면 느려서(하빈님 PC에서 질감 전체 약 1초)
// 픽셀에 직접 섞어요. 난수 순서·크기·겹침 비율(가장자리 부분 칠)이 캔버스와 같아서 무늬도 같아요
function noise(g, w, h, base, amp, n, r, seed) {
  const R = rnd(seed);
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  const img = g.getImageData(0, 0, w, h), d = img.data;
  for (let i = 0; i < n; i++) {
    const v = (R() - 0.5) * amp;
    const s = r * (0.4 + R());
    const x0 = R() * w, y0 = R() * h, x1 = Math.min(w, x0 + s), y1 = Math.min(h, y0 + s);
    const a = Math.round(Math.abs(v) * 255) / 255, t = v > 0 ? 255 : 0; // 캔버스처럼 알파는 8비트
    for (let y = Math.floor(y0); y < y1; y++) {
      const cy = Math.min(y + 1, y1) - Math.max(y, y0);
      for (let x = Math.floor(x0); x < x1; x++) {
        const k = a * cy * (Math.min(x + 1, x1) - Math.max(x, x0)), p = (y * w + x) * 4;
        d[p] += (t - d[p]) * k; d[p + 1] += (t - d[p + 1]) * k; d[p + 2] += (t - d[p + 2]) * k;
      }
    }
  }
  g.putImageData(img, 0, 0);
}

export function asphalt() { // 12m 마다 반복: 잔골재 + 은은한 얼룩 + 가는 균열
  const S = 1024;
  const [c, g] = canvas(S);
  g.fillStyle = '#6a6c6e'; g.fillRect(0, 0, S, S);
  const R = rnd(7);
  // 큰 얼룩 (부드럽게, 이어지도록 가장자리 너머까지 복사)
  const blob = (x, y, r, col) => {
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      const grd = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      grd.addColorStop(0, col); grd.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grd; g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    }
  };
  for (let i = 0; i < 26; i++) blob(R() * S, R() * S, 60 + R() * 180, R() < 0.5 ? 'rgba(25,27,30,0.10)' : 'rgba(255,255,255,0.05)');
  for (let i = 0; i < 6; i++) blob(R() * S, R() * S, 20 + R() * 40, 'rgba(10,10,12,0.16)'); // 기름 자국
  // 잔골재
  const img = g.getImageData(0, 0, S, S), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (R() - 0.5) * 38 + (R() < 0.04 ? 40 : 0) - (R() < 0.05 ? 30 : 0);
    d[i] = Math.max(0, Math.min(255, d[i] + n)); d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n)); d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n * 1.05));
  }
  g.putImageData(img, 0, 0);
  // 가는 균열
  g.strokeStyle = 'rgba(20,20,22,0.45)'; g.lineWidth = 1.4;
  for (let i = 0; i < 9; i++) {
    let x = R() * S, y = R() * S, a = R() * Math.PI * 2;
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 14; k++) { a += (R() - 0.5) * 1.1; x += Math.cos(a) * 9; y += Math.sin(a) * 9; g.lineTo(x, y); }
    g.stroke();
  }
  return tex(c);
}

export function pavers() { // 보도블록
  const [c, g] = canvas(512);
  noise(g, 512, 512, '#c2bab0', 0.12, 9000, 2, 11);
  const R = rnd(5);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) {
    const ox = (y % 2) * 64;
    const t = 0.92 + R() * 0.12;
    g.fillStyle = `rgba(${150 * t | 0},${140 * t | 0},${130 * t | 0},0.18)`;
    g.fillRect(x * 128 + ox, y * 64, 128, 64);
  }
  g.strokeStyle = 'rgba(80,72,64,0.45)'; g.lineWidth = 2;
  for (let y = 0; y <= 8; y++) {
    g.beginPath(); g.moveTo(0, y * 64); g.lineTo(512, y * 64); g.stroke();
    for (let x = 0; x <= 4; x++) { const ox = (y % 2) * 64 + x * 128; g.beginPath(); g.moveTo(ox, y * 64); g.lineTo(ox, y * 64 + 64); g.stroke(); }
  }
  return tex(c);
}

export function grass(base = '#5f8f3e', seed = 21) {
  const [c, g] = canvas(512);
  noise(g, 512, 512, base, 0.3, 30000, 2.5, seed);
  const R = rnd(seed + 1);
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(${R() > 0.5 ? '255,240,180' : '20,40,10'},0.07)`;
    g.beginPath(); g.arc(R() * 512, R() * 512, 20 + R() * 70, 0, 7); g.fill();
  }
  return tex(c);
}

export function ground() {
  const [c, g] = canvas(512);
  noise(g, 512, 512, '#a9a69d', 0.18, 20000, 2.5, 31);
  return tex(c);
}

/* 건물 외벽: 8x8칸(가로 3m, 세로 3.3m 한 칸) */
const M = 64;
export const FACADE_W = 3, FACADE_H = 3.3, FACADE_N = 8;

function drawFacade(g, type, R, night) {
  if (night) { g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512); }
  else if (type === 0) { g.fillStyle = '#8b9aa8'; g.fillRect(0, 0, 512, 512); }
  else if (type === 1) { g.fillStyle = '#f1efe9'; g.fillRect(0, 0, 512, 512); }
  else { g.fillStyle = '#f2eee8'; g.fillRect(0, 0, 512, 512); }
  for (let fy = 0; fy < 8; fy++) for (let fx = 0; fx < 8; fx++) {
    const x = fx * M, y = fy * M;
    let r;
    if (type === 0) r = [x + 2, y + 2, M - 4, M - 12];
    else if (type === 1) r = [x + 4, y + 16, M - 8, 30];
    else r = [x + 14, y + 14, 36, 34];
    if (night) {
      const on = R() < (type === 1 ? 0.55 : 0.42);
      if (!on) continue;
      const w = 0.6 + R() * 0.4;
      g.fillStyle = R() < 0.75 ? `rgba(255,${200 + 40 * w | 0},${130 + 60 * w | 0},${w})` : `rgba(200,225,255,${w})`;
      g.fillRect(...r);
      continue;
    }
    const grd = g.createLinearGradient(x, y, x + M, y + M);
    if (type === 0) { grd.addColorStop(0, '#2a3e52'); grd.addColorStop(1, '#5f7993'); }
    else if (type === 1) { grd.addColorStop(0, '#5b6f80'); grd.addColorStop(1, '#93a6b5'); }
    else { grd.addColorStop(0, '#36414c'); grd.addColorStop(1, '#5c6874'); }
    g.fillStyle = grd; g.fillRect(...r);
    if (type === 0) { g.fillStyle = '#a5b0ba'; g.fillRect(x, y + M - 10, M, 8); g.fillRect(x, y, 2, M); }
    if (type === 1) { g.fillStyle = '#d4d6d6'; g.fillRect(x, y + 40, M, 6); g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(x + M / 2 - 1, y + 16, 2, 30); }
    if (type === 2) { g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x + 12, y + 48, 40, 3); }
  }
}

export function facade(type, night = false) {
  const [c, g] = canvas(512);
  drawFacade(g, type, rnd(100 + type * 7 + (night ? 1 : 0)), night);
  return tex(c);
}

export function roof() {
  const [c, g] = canvas(256);
  noise(g, 256, 256, '#9c9d9b', 0.2, 6000, 2, 41);
  return tex(c);
}

/* 1층 상가: 가로 8칸(24m) × 높이 1칸(4.5m), 간판 + 유리 진열창 */
const SIGN = ['#d7263d', '#1b998b', '#2e86de', '#f46036', '#6a4c93', '#e1bc29', '#2d3047', '#ff7f11', '#0f9d58', '#c2185b'];
export function shopfront(night = false) {
  const [c, g] = canvas(512, 128);
  const R = rnd(night ? 77 : 77);
  g.fillStyle = night ? '#000' : '#3b3f45'; g.fillRect(0, 0, 512, 128);
  for (let i = 0; i < 8; i++) {
    const x = i * 64;
    const col = SIGN[(R() * SIGN.length) | 0];
    // 간판 자리 (글자는 실제 가게 이름 간판이 따로 붙어요)
    g.fillStyle = col; g.fillRect(x + 2, 6, 60, 30);
    g.fillStyle = 'rgba(40,44,50,.55)'; g.fillRect(x + 2, 6, 60, 30);
    g.fillStyle = night ? 'rgba(255,255,255,.35)' : 'rgba(255,255,255,.18)';
    g.fillRect(x + 8, 18, 48, 6);
    // 진열창
    const lit = night ? (R() < 0.8 ? 1 : 0.15) : 0;
    const grd = g.createLinearGradient(0, 40, 0, 128);
    if (night) { grd.addColorStop(0, `rgba(255,236,200,${lit})`); grd.addColorStop(1, `rgba(255,210,150,${lit * 0.8})`); }
    else { grd.addColorStop(0, '#9fb3c4'); grd.addColorStop(1, '#4c5a66'); }
    g.fillStyle = grd; g.fillRect(x + 3, 42, 58, 84);
    if (!night) {
      g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(x + 8, 46, 10, 76);
      g.fillStyle = '#2a2d31'; g.fillRect(x + 31, 42, 2, 84); // 문틀
    } else if (!lit) { g.fillStyle = col; g.fillRect(x + 2, 6, 60, 30); }
  }
  if (night) { // 간판은 밤에 빛남
    for (let i = 0; i < 8; i++) { g.globalCompositeOperation = 'source-over'; }
  }
  return tex(c);
}

/* 잎 뭉치 (투명 바탕, 잎 카드용) */
/* 잎 카드 그림: 잔가지에 붙은 잎 여러 장. 색은 거의 회색으로 그리고 나무마다 계절 색을 곱해요 */
export function leaves() {
  const [c, g] = canvas(256);
  const R = rnd(909);
  g.clearRect(0, 0, 256, 256);
  const leaf = (x, y, a, s, l) => {
    g.save(); g.translate(x, y); g.rotate(a);
    g.fillStyle = `hsl(${40 + R() * 30},${2 + R() * 5}%,${l}%)`; // 거의 회색: 나무마다 계절 색을 곱해요
    g.beginPath(); g.ellipse(s * 0.5, 0, s * 0.5, s * 0.24, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = `hsla(70,10%,${l + 14}%,0.6)`; g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(s * 0.9, 0); g.stroke(); // 잎맥
    g.restore();
  };
  // 가운데에서 바깥으로 뻗은 잔가지 몇 개, 가지마다 잎이 어긋나게
  for (let k = 0; k < 9; k++) {
    const a0 = (k / 9) * Math.PI * 2 + R() * 0.5;
    let x = 128 + Math.cos(a0) * 10, y = 128 + Math.sin(a0) * 10, a = a0;
    g.strokeStyle = 'hsl(30,25%,22%)'; g.lineWidth = 2.2;
    for (let st = 0; st < 9; st++) {
      const nx = x + Math.cos(a) * 12, ny = y + Math.sin(a) * 12;
      g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
      x = nx; y = ny; a += (R() - 0.5) * 0.5;
      for (const side of [-1, 1]) leaf(x, y, a + side * (0.6 + R() * 0.5), 15 + R() * 12, 34 + R() * 34);
      if (Math.hypot(x - 128, y - 128) > 112) break;
    }
  }
  // 빈틈 채우기: 작은 잎 무리
  for (let i = 0; i < 260; i++) {
    const a = R() * Math.PI * 2, r = Math.pow(R(), 0.6) * 100;
    leaf(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, R() * 6.28, 10 + R() * 10, 30 + R() * 36);
  }
  const t = tex(c, true, false);
  t.premultiplyAlpha = false;
  return t;
}

/* 겨울 나무 카드: 잎 없이 잔가지만. 가늘고 촘촘하게 갈라져서 멀리서는 엷은 그물처럼 보여요 */
export function twigs() {
  const [c, g] = canvas(256);
  const R = rnd(4711);
  g.clearRect(0, 0, 256, 256);
  g.lineCap = 'round';
  const br = (x, y, a, len, w, d) => {
    // 살짝 굽은 두 마디
    const mx = x + Math.cos(a) * len * 0.5, my = y + Math.sin(a) * len * 0.5;
    const a2 = a + (R() - 0.5) * 0.5;
    const nx = mx + Math.cos(a2) * len * 0.5, ny = my + Math.sin(a2) * len * 0.5;
    g.strokeStyle = `hsl(${20 + R() * 15},${8 + R() * 8}%,${30 + R() * 16}%)`;
    g.lineWidth = w;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(mx, my, nx, ny); g.stroke();
    if (d <= 0 || w < 0.7) return;
    const n = 2 + (R() < 0.45 ? 1 : 0);
    for (let i = 0; i < n; i++) br(nx, ny, a2 + (R() - 0.5) * 1.2, len * (0.6 + R() * 0.2), w * 0.68, d - 1);
  };
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2 + R() * 0.5;
    br(128, 128, a, 26 + R() * 10, 3.2, 6);
  }
  const t = tex(c, true, false);
  t.premultiplyAlpha = false;
  return t;
}

/* 가로수 보호 덮개 (주철 격자) */
export function pit() {
  const [c, g] = canvas(128);
  g.fillStyle = '#3a3532'; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = '#25221f'; g.lineWidth = 3;
  for (let r = 14; r < 64; r += 9) { g.beginPath(); g.arc(64, 64, r, 0, Math.PI * 2); g.stroke(); }
  for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; g.beginPath(); g.moveTo(64 + Math.cos(a) * 12, 64 + Math.sin(a) * 12); g.lineTo(64 + Math.cos(a) * 90, 64 + Math.sin(a) * 90); g.stroke(); }
  g.fillStyle = '#2a1f17'; g.beginPath(); g.arc(64, 64, 11, 0, Math.PI * 2); g.fill(); // 흙
  g.strokeStyle = '#8d8a84'; g.lineWidth = 6; g.strokeRect(3, 3, 122, 122); // 화강석 테두리
  return tex(c, true, false);
}

/* 점자블록 (노란 점) */
export function tactile() {
  const [c, g] = canvas(64);
  g.fillStyle = '#e8b724'; g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#f5cd45';
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { g.beginPath(); g.arc(8 + x * 16, 8 + y * 16, 4.5, 0, Math.PI * 2); g.fill(); }
  g.strokeStyle = 'rgba(120,90,10,.35)'; g.lineWidth = 1; g.strokeRect(0.5, 0.5, 63, 63);
  return tex(c);
}

/* 연석 (화강석) */
export function granite() {
  const [c, g] = canvas(256, 64);
  noise(g, 256, 64, '#b9b7b1', 0.22, 4000, 1.6, 55);
  g.fillStyle = 'rgba(0,0,0,.25)';
  g.fillRect(0, 0, 3, 64); // 1m 마다 이음매
  return tex(c);
}

/* 비상계단 무늬 (검은 쇠): 위 띠는 난간, 가운데 띠는 철망 발판, 아래 띠는 계단. 가로로만 반복해요 */
export function fireEscape() {
  const [c, g] = canvas(256);
  g.clearRect(0, 0, 256, 256);
  g.fillStyle = '#2b2b2b'; g.strokeStyle = '#2b2b2b';
  // 난간 (v 0.7~0.98 → 위쪽 y 5~77)
  g.fillRect(0, 6, 256, 7); g.fillRect(0, 70, 256, 6); g.fillRect(0, 40, 256, 3);
  for (let x = 0; x < 256; x += 32) g.fillRect(x, 6, 5, 70);
  for (let x = 16; x < 256; x += 32) g.fillRect(x, 13, 2, 57);
  // 발판 (v 0.38~0.62 → y 97~159): 가로 살
  for (let y = 99; y < 158; y += 7) g.fillRect(0, y, 256, 3);
  for (let x = 0; x < 256; x += 64) g.fillRect(x, 97, 4, 62);
  // 계단 (v 0.04~0.3 → y 179~246): 양옆 옆판 + 디딤판
  g.fillRect(0, 180, 256, 9); g.fillRect(0, 236, 256, 9);
  for (let x = 0; x < 256; x += 32) g.fillRect(x, 180, 9, 65);
  const t = tex(c, true, false);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

/* 가로수 흙 자리 (뉴욕·유럽): 화강석 테두리 안에 흙과 나무 부스러기 */
export function soilPit() {
  const [c, g] = canvas(128);
  noise(g, 128, 128, '#3b2c22', 0.35, 2600, 1.6, 77);
  const R = rnd(78);
  for (let i = 0; i < 160; i++) { // 나무 부스러기·마른 잎
    g.fillStyle = `hsla(${20 + R() * 25},${30 + R() * 30}%,${18 + R() * 22}%,0.85)`;
    g.save(); g.translate(R() * 128, R() * 128); g.rotate(R() * 6.28); g.fillRect(-3, -1, 4 + R() * 5, 2 + R() * 1.5); g.restore();
  }
  g.fillStyle = '#2a1f17'; g.beginPath(); g.arc(64, 64, 13, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#8d8a84'; g.lineWidth = 7; g.strokeRect(3.5, 3.5, 121, 121); // 화강석 테두리
  return tex(c, true, false);
}
