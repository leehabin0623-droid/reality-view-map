// 캔버스로 만드는 절차적 질감 (사진 없이 실제 느낌)
import * as THREE from 'three';

function canvas(w, h = w) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function rnd(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function tex(c, srgb = true, rep = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function noise(g, w, h, base, amp, n, r, seed) {
  const R = rnd(seed);
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) {
    const v = (R() - 0.5) * amp;
    g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
    const s = r * (0.4 + R());
    g.fillRect(R() * w, R() * h, s, s);
  }
}

export function asphalt() {
  const [c, g] = canvas(512);
  noise(g, 512, 512, '#5b5e62', 0.28, 26000, 2.2, 7);
  const R = rnd(3);
  for (let i = 0; i < 14; i++) { // 보수 자국
    g.fillStyle = `rgba(30,32,36,${0.08 + R() * 0.1})`;
    g.fillRect(R() * 512, R() * 512, 40 + R() * 160, 20 + R() * 90);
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
    // 간판
    g.fillStyle = col; g.fillRect(x + 2, 6, 60, 30);
    g.fillStyle = night ? 'rgba(255,255,255,.95)' : 'rgba(255,255,255,.9)';
    const n = 2 + ((R() * 3) | 0);
    for (let k = 0; k < n; k++) g.fillRect(x + 10 + k * (44 / n), 14, 44 / n - 4, 14); // 글자 덩어리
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
