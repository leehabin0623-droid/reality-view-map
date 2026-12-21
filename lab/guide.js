// 길 안내 시제품: 브이월드 실사 3D 위에 선명한 경로·화살표·횡단보도, 드론처럼 따라가는 카메라
import { decodeTile, clipLine } from '../rv/mvt.js';

const TILE_URL = 'https://tiles.openfreemap.org/planet/20261214_190122_pt/{z}/{x}/{y}.pbf';
const Z = 14;
const OSRM = 'https://routing.openstreetmap.de/routed-foot/route/v1/foot/';
const WALK = 1.3; // 걷는 속도 m/s

const q = new URLSearchParams(location.search);
const num = (k, d) => (q.has(k) ? +q.get(k) : d);
let START = [num('slng', 127.02760), num('slat', 37.49795)];
let END = [num('elng', 127.03150), num('elat', 37.49950)];

const $ = (id) => document.getElementById(id);
let C = window.Cesium;
const state = { route: null, playing: false, speed: 2, s: 0, last: 0, picking: false, voice: false, spoken: -1, heading: null, cam: null, tiles: new Map(), ents: [], roadsOn: true, roadEnts: [] };
window.guide = state;
state.follow = (snap) => followCam(snap);

/* ---------- 좌표 ---------- */
let O = START.slice();
const KX = () => 111320 * Math.cos(O[1] * Math.PI / 180), KY = 110540;
const toM = ([lng, lat]) => [(lng - O[0]) * KX(), (lat - O[1]) * KY];
const toLL = ([x, y]) => [O[0] + x / KX(), O[1] + y / KY];
const tileXY = (lng, lat) => {
  const n = 2 ** Z, r = lat * Math.PI / 180;
  return [Math.floor((lng + 180) / 360 * n), Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n)];
};
const tileLL = (x, y, px, py) => {
  const n = 2 ** Z, fx = x + px / 4096, fy = y + py / 4096;
  return [fx / n * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * fy / n))) * 180 / Math.PI];
};
const bearing = (a, b) => (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI + 360) % 360; // 미터 좌표, 북=0 시계방향
const angDiff = (a, b) => ((b - a + 540) % 360) - 180;

/* ---------- 지도 타일(도로·가게 이름) ---------- */
async function loadTiles(a, b) {
  const pad = 0.004;
  const [x0, y1] = tileXY(Math.min(a[0], b[0]) - pad, Math.min(a[1], b[1]) - pad);
  const [x1, y0] = tileXY(Math.max(a[0], b[0]) + pad, Math.max(a[1], b[1]) + pad);
  const jobs = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const k = x + '/' + y;
    if (state.tiles.has(k)) continue;
    const p = fetch(TILE_URL.replace('{z}', Z).replace('{x}', x).replace('{y}', y))
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((buf) => (buf ? parseTile(decodeTile(buf, new Set(['transportation', 'transportation_name', 'poi'])), x, y) : null))
      .catch(() => null);
    state.tiles.set(k, p);
    jobs.push(p);
  }
  await Promise.all(jobs);
  const all = { roads: [], pois: [], names: [] };
  for (const p of state.tiles.values()) {
    const t = await p;
    if (!t) continue;
    all.roads.push(...t.roads); all.pois.push(...t.pois); all.names.push(...t.names);
  }
  return all;
}

function parseTile(d, tx, ty) {
  const roads = [], pois = [], names = [];
  for (const f of d.transportation || []) {
    if (f.type !== 2) continue;
    const p = f.props;
    if (p.brunnel === 'tunnel' || /rail|transit|ferry|aerialway|pier/.test(p.class)) continue;
    for (const part of f.parts) for (const seg of clipLine(part, 4096)) {
      const pts = [];
      for (let i = 0; i < seg.length; i += 2) pts.push(tileLL(tx, ty, seg[i], seg[i + 1]));
      roads.push({ cls: p.class, sub: p.subclass, bridge: p.brunnel === 'bridge', pts });
    }
  }
  for (const f of d.poi || []) {
    const nm = f.props['name:ko'] || f.props.name;
    if (!nm || f.type !== 1 || !f.parts[0]) continue;
    const [px, py] = f.parts[0];
    if (px < 0 || py < 0 || px > 4096 || py > 4096) continue;
    const isSt = /subway|railway|station/.test((f.props.subclass || '') + f.props.class) && !/역$|출구|정류장/.test(nm);
    pois.push({ name: isSt ? nm + '역' : nm, cls: f.props.class, sub: f.props.subclass, rank: +f.props.rank || 50, ll: tileLL(tx, ty, px, py) });
  }
  for (const f of d.transportation_name || []) {
    const nm = f.props['name:ko'] || f.props.name;
    if (!nm || f.type !== 2) continue;
    for (const part of f.parts) for (const seg of clipLine(part, 4096)) {
      const pts = [];
      for (let i = 0; i < seg.length; i += 2) pts.push(tileLL(tx, ty, seg[i], seg[i + 1]));
      names.push({ name: nm, pts });
    }
  }
  return { roads, pois, names };
}

/* ---------- 경로 찾기: OSRM(도보) → 안 되면 지도 타일로 직접 ---------- */
async function osrmRoute(a, b) {
  const url = `${OSRM}${a[0]},${a[1]};${b[0]},${b[1]}?overview=full&geometries=geojson&steps=true`;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 7000);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error('osrm ' + r.status);
    const j = await r.json();
    if (!j.routes || !j.routes[0]) throw new Error('no route');
    const R = j.routes[0];
    const steps = R.legs[0].steps.map((s) => ({ ll: s.maneuver.location, type: s.maneuver.type, mod: s.maneuver.modifier || '', name: s.name || '' }));
    return { pts: R.geometry.coordinates, steps, src: 'OSRM' };
  } finally { clearTimeout(t); }
}

const ROAD_COST = { motorway: 50, trunk: 3, primary: 1.4, secondary: 1.2, tertiary: 1.1, minor: 1, service: 1.1, track: 1.3, path: 1, raceway: 50, busway: 2 };
function localRoute(roads, a, b) {
  // 1m 격자로 꼭짓점 합치기 → 그래프 → A*
  const id = new Map(), P = [], adj = [];
  const node = (ll) => {
    const m = toM(ll), k = Math.round(m[0]) + ',' + Math.round(m[1]);
    let i = id.get(k);
    if (i === undefined) { i = P.length; id.set(k, i); P.push(m); adj.push([]); }
    return i;
  };
  for (const r of roads) {
    const w = ROAD_COST[r.cls] || 1.2;
    let prev = node(r.pts[0]);
    for (let i = 1; i < r.pts.length; i++) {
      const cur = node(r.pts[i]);
      if (cur === prev) continue;
      const d = Math.hypot(P[cur][0] - P[prev][0], P[cur][1] - P[prev][1]) * w;
      adj[prev].push([cur, d]); adj[cur].push([prev, d]);
      prev = cur;
    }
  }
  // 선 중간에 닿는 T자 교차로 이어 붙이기 (타일에서 꼭짓점이 빠진 곳)
  const segs = [], CELL = 20, grid = new Map();
  for (let u = 0; u < adj.length; u++) for (const [v] of adj[u]) if (u < v) segs.push([u, v]);
  const gk = (x, y) => Math.floor(x / CELL) + ',' + Math.floor(y / CELL);
  segs.forEach(([u, v], i) => {
    const a = P[u], b = P[v];
    for (let x = Math.min(a[0], b[0]) - 4; x <= Math.max(a[0], b[0]) + 4 + CELL; x += CELL)
      for (let y = Math.min(a[1], b[1]) - 4; y <= Math.max(a[1], b[1]) + 4 + CELL; y += CELL) {
        const k = gk(x, y); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i);
      }
  });
  const nNodes = P.length;
  for (let w = 0; w < nNodes; w++) {
    if (adj[w].length > 2) continue;
    const m = P[w];
    for (const i of new Set(grid.get(gk(m[0], m[1])) || [])) {
      const [u, v] = segs[i];
      if (u === w || v === w) continue;
      const a = P[u], b = P[v], dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1;
      const t = ((m[0] - a[0]) * dx + (m[1] - a[1]) * dy) / L;
      if (t <= 0.02 || t >= 0.98) continue;
      const d = Math.hypot(a[0] + dx * t - m[0], a[1] + dy * t - m[1]);
      if (d > 3) continue;
      const la = Math.sqrt(L) * t + d, lb = Math.sqrt(L) * (1 - t) + d;
      adj[w].push([u, la], [v, lb]); adj[u].push([w, la]); adj[v].push([w, lb]);
    }
  }
  const near = (ll) => {
    const m = toM(ll);
    let best = -1, bd = 1e9;
    for (let i = 0; i < P.length; i++) { const d = Math.hypot(P[i][0] - m[0], P[i][1] - m[1]); if (adj[i].length && d < bd) { bd = d; best = i; } }
    return best;
  };
  const s = near(a), t = near(b);
  if (s < 0 || t < 0) return null;
  const g = new Float64Array(P.length).fill(Infinity), from = new Int32Array(P.length).fill(-1);
  const h = (i) => Math.hypot(P[i][0] - P[t][0], P[i][1] - P[t][1]);
  const open = [[h(s), s]]; g[s] = 0;
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i;
    const [f, u] = open[bi]; open[bi] = open[open.length - 1]; open.pop();
    if (u === t) break;
    if (f - h(u) > g[u] + 1e-6) continue;
    for (const [v, d] of adj[u]) {
      const ng = g[u] + d;
      if (ng < g[v]) { g[v] = ng; from[v] = u; open.push([ng + h(v), v]); }
    }
  }
  if (from[t] < 0 && s !== t) return null;
  const path = [];
  for (let u = t; u >= 0; u = from[u]) path.push(toLL(P[u]));
  path.reverse();
  // 뾰족하게 갔다가 되돌아오는 꼭짓점 없애기
  let M = path.map(toM);
  for (let changed = true; changed && M.length > 2;) {
    changed = false;
    for (let i = 1; i + 1 < M.length; i++) {
      const d = Math.abs(angDiff(bearing(M[i - 1], M[i]), bearing(M[i], M[i + 1])));
      const l0 = Math.hypot(M[i][0] - M[i - 1][0], M[i][1] - M[i - 1][1]), l1 = Math.hypot(M[i + 1][0] - M[i][0], M[i + 1][1] - M[i][1]);
      if (d > 150 || (d > 110 && Math.min(l0, l1) < 12) || l0 < 0.5) { M.splice(i, 1); changed = true; break; }
    }
  }
  // 출발·도착을 가장 가까운 길 위 지점으로 (뒤로 갔다 오지 않게)
  const cum = [0];
  for (let i = 1; i < M.length; i++) cum.push(cum[i - 1] + Math.hypot(M[i][0] - M[i - 1][0], M[i][1] - M[i - 1][1]));
  const s0 = nearestS(M, cum, toM(a)), s1 = nearestS(M, cum, toM(b));
  const out = [pointAt(M, cum, s0)];
  for (let i = 0; i < M.length; i++) if (cum[i] > s0 + 0.5 && cum[i] < s1 - 0.5) out.push(M[i]);
  out.push(pointAt(M, cum, s1));
  const pts = [a, ...out.map(toLL), b].filter((p, i, arr) => i === 0 || Math.hypot(toM(p)[0] - toM(arr[i - 1])[0], toM(p)[1] - toM(arr[i - 1])[1]) > 0.5);
  return { pts, steps: null, src: '지도 타일' };
}

/* ---------- 안내 문장 만들기 ---------- */
const TURN = {
  left: ['왼쪽으로 도세요', '↰'], right: ['오른쪽으로 도세요', '↱'],
  'slight left': ['왼쪽 길로 비스듬히 가세요', '↖'], 'slight right': ['오른쪽 길로 비스듬히 가세요', '↗'],
  'sharp left': ['왼쪽으로 크게 꺾으세요', '↰'], 'sharp right': ['오른쪽으로 크게 꺾으세요', '↱'],
  uturn: ['뒤로 돌아가세요', '↶'], straight: ['곧장 건너가세요', '↑']
};
const BIG_ROAD = /motorway|trunk|primary|secondary|tertiary/;

function landmarkNear(pois, ll, maxD = 45) {
  const m = toM(ll);
  let best = null, bs = 1e9;
  for (const p of pois) {
    const pm = toM(p.ll), d = Math.hypot(pm[0] - m[0], pm[1] - m[1]);
    if (d > maxD) continue;
    // 가까울수록, 잘 알려진 곳(지하철역, 은행, 카페, 편의점)일수록 좋게
    const known = /subway|railway|station/.test(p.sub + p.cls) ? -25 : /bank|cafe|fast_food|convenience|department_store|cinema|hospital|pharmacy/.test(p.sub + p.cls) ? -10 : 0;
    const sc = d + p.rank * 0.15 + known;
    if (sc < bs) { bs = sc; best = { ...p, d }; }
  }
  return best;
}

function roadNameNear(names, ll, maxD = 25) {
  const m = toM(ll);
  let best = null, bd = maxD;
  for (const n of names) for (let i = 0; i + 1 < n.pts.length; i++) {
    const a = toM(n.pts[i]), b = toM(n.pts[i + 1]);
    const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((m[0] - a[0]) * dx + (m[1] - a[1]) * dy) / L));
    const d = Math.hypot(a[0] + dx * t - m[0], a[1] + dy * t - m[1]);
    if (d < bd) { bd = d; best = n.name; }
  }
  return best;
}

/** 경로 모양에서 꺾이는 곳 찾기 (OSRM 단계가 없을 때) */
function turnsFromShape(M, cum) {
  const out = [];
  const at = (s) => pointAt(M, cum, s);
  for (let s = 12; s < cum[cum.length - 1] - 12; s += 3) {
    const a = bearing(at(s - 12), at(s)), b = bearing(at(s), at(s + 12));
    const d = angDiff(a, b);
    if (Math.abs(d) < 35) continue;
    // 가장 크게 꺾이는 지점 하나만
    let bestS = s, bestD = d;
    for (let u = s; u < s + 15 && u < cum[cum.length - 1] - 12; u += 1) {
      const dd = angDiff(bearing(at(u - 12), at(u)), bearing(at(u), at(u + 12)));
      if (Math.abs(dd) > Math.abs(bestD)) { bestD = dd; bestS = u; }
    }
    const mod = Math.abs(bestD) > 140 ? 'uturn' : Math.abs(bestD) > 110 ? (bestD > 0 ? 'sharp right' : 'sharp left') : Math.abs(bestD) > 50 ? (bestD > 0 ? 'right' : 'left') : (bestD > 0 ? 'slight right' : 'slight left');
    out.push({ s: bestS, mod, type: 'turn' });
    s = bestS + 20;
  }
  return out;
}

/** 경로가 큰 길을 가로지르는 곳 = 횡단보도 */
function crossings(M, cum, roads) {
  const out = [];
  const big = roads.filter((r) => BIG_ROAD.test(r.cls));
  for (let i = 0; i + 1 < M.length; i++) {
    const a = M[i], b = M[i + 1];
    for (const r of big) for (let j = 0; j + 1 < r.pts.length; j++) {
      const c = toM(r.pts[j]), d = toM(r.pts[j + 1]);
      const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
      if (Math.abs(den) < 1e-9) continue;
      const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
      const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
      if (t < 0 || t > 1 || u < 0 || u > 1) continue;
      // 길을 따라 걷는 게 아니라 가로지를 때만 (각도 45도 이상)
      const ang = Math.abs(angDiff(bearing(a, b), bearing(c, d)));
      if (ang < 45 || ang > 135) continue;
      const s = cum[i] + t * (cum[i + 1] - cum[i]);
      if (s < 8 || s > cum[cum.length - 1] - 5) continue;
      if (out.some((o) => Math.abs(o.s - s) < 25)) continue;
      out.push({ s, cls: r.cls, dir: bearing(a, b), width: /primary|trunk/.test(r.cls) ? 22 : /secondary/.test(r.cls) ? 16 : 12 });
    }
  }
  return out.sort((x, y) => x.s - y.s);
}

function pointAt(M, cum, s) {
  s = Math.max(0, Math.min(cum[cum.length - 1], s));
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= s) lo = mid; else hi = mid; }
  const L = cum[hi] - cum[lo] || 1, t = (s - cum[lo]) / L;
  return [M[lo][0] + (M[hi][0] - M[lo][0]) * t, M[lo][1] + (M[hi][1] - M[lo][1]) * t];
}

function nearestS(M, cum, m) {
  let best = 0, bd = 1e9;
  for (let i = 0; i + 1 < M.length; i++) {
    const a = M[i], b = M[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((m[0] - a[0]) * dx + (m[1] - a[1]) * dy) / L));
    const d = Math.hypot(a[0] + dx * t - m[0], a[1] + dy * t - m[1]);
    if (d < bd) { bd = d; best = cum[i] + t * Math.sqrt(L); }
  }
  return best;
}

function buildGuide(raw, data) {
  O = raw.pts[0].slice();
  const M = raw.pts.map(toM);
  const cum = [0];
  for (let i = 1; i < M.length; i++) cum.push(cum[i - 1] + Math.hypot(M[i][0] - M[i - 1][0], M[i][1] - M[i - 1][1]));
  const total = cum[cum.length - 1];
  let turns;
  if (raw.steps) {
    turns = raw.steps
      .filter((st) => st.type !== 'depart' && st.type !== 'arrive')
      .filter((st) => !(/straight/.test(st.mod) && /continue|new name/.test(st.type)))
      .map((st) => ({ s: nearestS(M, cum, toM(st.ll)), mod: st.mod || 'straight', type: st.type, road: st.name }));
  } else turns = turnsFromShape(M, cum);
  // 오른쪽·왼쪽으로 크게 꺾었다 바로 다시 꺾는 곳 = 길 건너기 (지그재그)
  turns.sort((a, b) => a.s - b.s);
  const side = (m) => (/left/.test(m) ? -1 : /right/.test(m) ? 1 : 0);
  const zig = [];
  for (let i = 0; i + 1 < turns.length; i++) {
    const a = turns[i], b = turns[i + 1];
    if (b.s - a.s < 28 && side(a.mod) * side(b.mod) === -1 && !/slight/.test(a.mod + b.mod)) {
      zig.push({ s: (a.s + b.s) / 2, a: a.s, b: b.s });
      turns.splice(i, 2); i--;
    }
  }
  const xs = crossings(M, cum, data.roads).filter((x) => !zig.some((z) => Math.abs(z.s - x.s) < 25));
  for (const z of zig) {
    const f = pointAt(M, cum, z.b);
    xs.push({ s: z.s, dir: bearing(pointAt(M, cum, z.a), f), width: Math.max(10, Math.min(30, z.b - z.a)) });
  }
  xs.sort((a, b) => a.s - b.s);
  const used = new Set();
  const steps = [];
  const firstRoad = roadNameNear(data.names, toLL(pointAt(M, cum, 15)), 30);
  const startLm = landmarkNear(data.pois, raw.pts[0], 60);
  steps.push({ s: 0, icon: '🚶', text: (startLm ? `${startLm.name} 앞에서 ` : '') + `출발해요. ${firstRoad ? firstRoad + ' 쪽으로 ' : ''}앞으로 걸어가세요` });
  for (const t of turns) {
    if (t.s < 15 || t.s > total - 5) continue;
    const ll = toLL(pointAt(M, cum, t.s));
    const lm = landmarkNear(data.pois.filter((p) => !used.has(p.name)), ll);
    if (lm) used.add(lm.name);
    const [verb, icon] = TURN[t.mod] || TURN.straight;
    const road = t.road || roadNameNear(data.names, toLL(pointAt(M, cum, t.s + 20)), 20);
    const where = lm ? `${lm.name} ${lm.d < 15 ? '바로 앞' : '근처'}에서 ` : '';
    steps.push({ s: t.s, icon, mod: t.mod, text: `${where}${verb}${road ? ` (${road})` : ''}`, lm });
  }
  for (const x of xs) {
    if (steps.some((st) => Math.abs(st.s - x.s) < 12 && st.mod)) { // 꺾자마자 건너면 한 문장에 합치기
      const st = steps.find((st) => Math.abs(st.s - x.s) < 12 && st.mod);
      st.text += ', 이어서 횡단보도를 건너세요'; st.cross = x; continue;
    }
    const lm = landmarkNear(data.pois.filter((p) => !used.has(p.name)), toLL(pointAt(M, cum, x.s)), 35);
    if (lm) used.add(lm.name);
    steps.push({ s: Math.max(1, x.s - 4), icon: '🚸', text: `${lm ? lm.name + ' 앞 ' : ''}횡단보도로 길을 건너세요. 초록불을 기다리세요`, cross: x, lm });
  }
  const endLm = landmarkNear(data.pois, raw.pts[raw.pts.length - 1], 40);
  steps.push({ s: total, icon: '🏁', text: `도착했어요${endLm ? ` (${endLm.name} 근처)` : ''}` });
  steps.sort((a, b) => a.s - b.s);
  return { M, cum, total, steps, xs, src: raw.src, ll: raw.pts };
}

/* ---------- 그리기 ---------- */
let viewer = null;
const CT = () => (C.ClassificationType ? C.ClassificationType.TERRAIN : undefined);
const cart = (ll, h = 0) => C.Cartesian3.fromDegrees(ll[0], ll[1], h);
function groundH(ll) {
  const h = viewer.scene.globe.getHeight(C.Cartographic.fromDegrees(ll[0], ll[1]));
  return h === undefined ? null : h;
}

function clearEnts(list) { for (const e of list) viewer.entities.remove(e); list.length = 0; }

/** 미터 좌표 다각형 → 땅에 붙은 면 */
function groundPoly(list, ring, color, z = 0) {
  list.push(viewer.entities.add({
    polygon: { hierarchy: ring.map((m) => cart(toLL(m))), material: color, classificationType: CT(), zIndex: z }
  }));
}

function ribbon(M, w) { // 선 → 너비 w 띠 다각형
  const L = [], R = [];
  for (let i = 0; i < M.length; i++) {
    const a = M[Math.max(0, i - 1)], b = M[Math.min(M.length - 1, i + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    const nx = -dy / l * w / 2, ny = dx / l * w / 2;
    L.push([M[i][0] + nx, M[i][1] + ny]); R.push([M[i][0] - nx, M[i][1] - ny]);
  }
  return [...L, ...R.reverse()];
}

function arrowShape(G, s) { // 꺾는 곳 화살표: 들어오는 12m + 나가는 12m, 끝에 화살촉
  const pts = [];
  for (let u = s - 12; u <= s + 12; u += 1.5) pts.push(pointAt(G.M, G.cum, u));
  const w = 2.4;
  const body = ribbon(pts.slice(0, -2), w);
  const tip = pts[pts.length - 1], base = pts[pts.length - 3];
  const dx = tip[0] - base[0], dy = tip[1] - base[1], l = Math.hypot(dx, dy) || 1;
  const nx = -dy / l, ny = dx / l;
  const head = [[base[0] + nx * 3, base[1] + ny * 3], [tip[0] + dx / l * 1.5, tip[1] + dy / l * 1.5], [base[0] - nx * 3, base[1] - ny * 3]];
  return { body, head };
}

function bubble(text, icon, color) {
  const cv = document.createElement('canvas');
  const ctx = cv.getContext('2d');
  const font = 'bold 30px "Malgun Gothic", "Apple SD Gothic Neo", sans-serif';
  ctx.font = font;
  const tw = Math.min(520, ctx.measureText(text).width);
  cv.width = tw + 96; cv.height = 78 + 22;
  ctx.font = font;
  ctx.fillStyle = color; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 4;
  const r = 20, W = cv.width - 4, H = 74;
  ctx.beginPath(); ctx.roundRect(2, 2, W, H, r); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cv.width / 2 - 14, H + 1); ctx.lineTo(cv.width / 2, H + 20); ctx.lineTo(cv.width / 2 + 14, H + 1); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle';
  ctx.font = 'bold 36px sans-serif'; ctx.fillText(icon, 18, 40);
  ctx.font = font; ctx.fillText(text, 70, 40, 520);
  return cv;
}

function drawRoute(G, data) {
  clearEnts(state.ents);
  // 경로: 흰 테두리 + 파란 띠
  groundPoly(state.ents, ribbon(G.M, 5.2), C.Color.WHITE.withAlpha(0.95), 2);
  groundPoly(state.ents, ribbon(G.M, 3.6), C.Color.fromCssColorString('#1f6bff').withAlpha(0.95), 3);
  // 진행 방향 작은 셰브론 (12m마다)
  for (let s = 6; s < G.total - 4; s += 12) {
    const p = pointAt(G.M, G.cum, s), f = pointAt(G.M, G.cum, s + 1.2), b = pointAt(G.M, G.cum, s - 1.2);
    const dx = f[0] - b[0], dy = f[1] - b[1], l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l, nx = -uy, ny = ux;
    groundPoly(state.ents, [[p[0] + ux * 1.1, p[1] + uy * 1.1], [p[0] - ux * 0.5 + nx * 1.3, p[1] - uy * 0.5 + ny * 1.3], [p[0] - ux * 0.1, p[1] - uy * 0.1], [p[0] - ux * 0.5 - nx * 1.3, p[1] - uy * 0.5 - ny * 1.3]], C.Color.WHITE.withAlpha(0.9), 4);
  }
  // 횡단보도 줄무늬
  for (const x of G.xs) {
    const c = pointAt(G.M, G.cum, x.s), f = pointAt(G.M, G.cum, x.s + 1);
    const dx = f[0] - c[0], dy = f[1] - c[1], l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l, nx = -uy, ny = ux;
    const half = x.width / 2;
    for (let u = -half; u < half; u += 1.0) {
      const a = [c[0] + ux * u, c[1] + uy * u], b = [c[0] + ux * (u + 0.5), c[1] + uy * (u + 0.5)];
      groundPoly(state.ents, [[a[0] + nx * 3, a[1] + ny * 3], [b[0] + nx * 3, b[1] + ny * 3], [b[0] - nx * 3, b[1] - ny * 3], [a[0] - nx * 3, a[1] - ny * 3]], C.Color.WHITE.withAlpha(0.92), 5);
    }
  }
  // 꺾는 곳: 노란 화살표 + 말풍선
  for (const st of G.steps) {
    const p = toLL(pointAt(G.M, G.cum, st.s));
    if (st.mod && st.s > 12 && st.s < G.total - 12) {
      const { body, head } = arrowShape(G, st.s);
      groundPoly(state.ents, body, C.Color.fromCssColorString('#ffd400'), 6);
      groundPoly(state.ents, head, C.Color.fromCssColorString('#ffd400'), 6);
    }
    const short = st.lm ? st.lm.name : st.icon === '🏁' ? '도착' : st.icon === '🚶' ? '출발' : st.cross ? '횡단보도' : '';
    if (!short) continue;
    const color = st.icon === '🏁' ? 'rgba(225,40,60,.95)' : st.icon === '🚶' ? 'rgba(20,150,90,.95)' : 'rgba(20,24,32,.88)';
    const h = groundH(p);
    st.bb = viewer.entities.add({
      position: cart(p, (h ?? 35) + 14),
      billboard: {
        image: bubble(short, st.icon, color), scale: 0.5, verticalOrigin: C.VerticalOrigin.BOTTOM,
        disableDepthTestDistance: Number.POSITIVE_INFINITY, heightReference: C.HeightReference ? C.HeightReference.RELATIVE_TO_GROUND : undefined
      }
    });
    if (st.bb.billboard.heightReference) st.bb.position = cart(p, 14);
    state.ents.push(st.bb);
  }
  // 나 (지금 위치) 표시
  const me = document.createElement('canvas'); me.width = me.height = 64;
  const g = me.getContext('2d');
  g.fillStyle = 'rgba(31,107,255,.25)'; g.beginPath(); g.arc(32, 32, 30, 0, 7); g.fill();
  g.fillStyle = '#fff'; g.beginPath(); g.arc(32, 32, 15, 0, 7); g.fill();
  g.fillStyle = '#1f6bff'; g.beginPath(); g.arc(32, 32, 11, 0, 7); g.fill();
  state.me = viewer.entities.add({
    position: new C.CallbackProperty(() => cart(toLL(pointAt(G.M, G.cum, state.s)), (state.meH ?? 35) + 1.5), false),
    billboard: { image: me, scale: 0.6, disableDepthTestDistance: Number.POSITIVE_INFINITY }
  });
  state.ents.push(state.me);
  drawRoads(G, data);
}

const ROAD_W = { motorway: 20, trunk: 22, primary: 22, secondary: 16, tertiary: 12, minor: 7, service: 4.5, track: 3, busway: 7, path: 2.2, pedestrian: 6 };
function drawRoads(G, data) {
  for (const p of state.roadEnts) viewer.scene.groundPrimitives.remove(p);
  state.roadEnts.length = 0;
  if (!state.roadsOn) return;
  // 차도·골목·보행로를 색깔별로 한 덩어리(GroundPrimitive)로 그려서 많아도 가볍게
  const groups = { car: [], alley: [], walk: [], line: [] };
  const col = { car: '#3b3e44', alley: '#55585e', walk: '#b9b2a6', line: '#f2c230' };
  const alpha = { car: 0.72, alley: 0.72, walk: 0.8, line: 0.9 };
  const lo = toM([Math.min(START[0], END[0]) - 0.006, Math.min(START[1], END[1]) - 0.005]);
  const hi = toM([Math.max(START[0], END[0]) + 0.006, Math.max(START[1], END[1]) + 0.005]);
  for (const r of data.roads) {
    const w = ROAD_W[r.cls];
    if (!w || r.bridge) continue;
    const M = r.pts.map(toM);
    if (!M.some((m) => m[0] > lo[0] && m[0] < hi[0] && m[1] > lo[1] && m[1] < hi[1])) continue;
    const kind = r.cls === 'path' || r.cls === 'pedestrian' ? 'walk' : (r.cls === 'minor' || r.cls === 'service' || r.cls === 'track') ? 'alley' : 'car';
    groups[kind].push(ribbon(M, w));
    if (w >= 12) groups.line.push(ribbon(M, 0.6));
  }
  for (const [k, rings] of Object.entries(groups).reverse()) {
    if (!rings.length) continue;
    const color = C.ColorGeometryInstanceAttribute.fromColor(C.Color.fromCssColorString(col[k]).withAlpha(alpha[k]));
    const instances = rings.map((ring) => new C.GeometryInstance({
      geometry: new C.PolygonGeometry({ polygonHierarchy: new C.PolygonHierarchy(ring.map((m) => cart(toLL(m)))) }),
      attributes: { color }
    }));
    const prim = new C.GroundPrimitive({
      geometryInstances: instances, classificationType: CT(), asynchronous: true,
      appearance: new C.PerInstanceColorAppearance({ flat: true, translucent: true })
    });
    // 아래에서부터 차도 → 골목 → 보행로 → 가운데선, 그 위에 경로와 화살표
    viewer.scene.groundPrimitives.add(prim);
    viewer.scene.groundPrimitives.lowerToBottom(prim); // 경로·화살표보다 아래에
    state.roadEnts.push(prim);
  }
}

/* ---------- 도로를 누르면 그 자리 도로 뷰 ---------- */
function nearestRoad(ll, maxD = 14) {
  const m = toM(ll);
  let best = null;
  for (const r of state.data.roads) {
    if (!ROAD_W[r.cls]) continue;
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const a = toM(r.pts[i]), b = toM(r.pts[i + 1]);
      const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((m[0] - a[0]) * dx + (m[1] - a[1]) * dy) / L));
      // 넓은 길은 길 폭 안을 누르면 바로 그 길
      const d = Math.hypot(a[0] + dx * t - m[0], a[1] + dy * t - m[1]) - ROAD_W[r.cls] / 2;
      if (d < maxD && (!best || d < best.d)) best = { d, r, p: [a[0] + dx * t, a[1] + dy * t] };
    }
  }
  return best;
}

function openRoadView(hit) {
  const ll = toLL(hit.p);
  const walk = hit.r.cls === 'path' || hit.r.cls === 'pedestrian';
  const name = roadNameNear(state.data.names, ll, 20) || '';
  const url = `../index.html?rv=${ll[0].toFixed(6)},${ll[1].toFixed(6)}&walk=${walk ? 1 : 0}&cls=${encodeURIComponent(hit.r.cls)}&name=${encodeURIComponent(name)}`;
  setPlaying(false);
  let box = $('g-rv');
  if (!box) {
    box = document.createElement('div'); box.id = 'g-rv';
    document.body.appendChild(box);
  }
  box.innerHTML = '';
  const f = document.createElement('iframe');
  f.src = url; f.allow = 'fullscreen';
  box.appendChild(f);
  box.hidden = false;
  document.body.classList.add('rvopen');
}
window.addEventListener('message', (e) => {
  if (e.origin !== location.origin || !e.data || e.data.type !== 'rv-close') return;
  const box = $('g-rv');
  if (box) { box.hidden = true; box.innerHTML = ''; }
  document.body.classList.remove('rvopen');
});

/* ---------- 화면 ---------- */
function toast(t) {
  const el = $('g-toast'); el.textContent = t; el.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 1800);
}
function fmtD(m) { return m >= 1000 ? (m / 1000).toFixed(1) + 'km' : Math.round(m / 5) * 5 + 'm'; }
function renderSteps(G) {
  const ul = $('g-steps'); ul.innerHTML = '';
  G.steps.forEach((st, i) => {
    const li = document.createElement('li');
    li.innerHTML = `<b>${st.icon}</b><span>${st.text}</span><i>${fmtD(st.s)}</i>`;
    li.onclick = () => { state.s = Math.max(0, st.s - 25); state.heading = null; if (!state.playing) followCam(true); };
    ul.appendChild(li);
  });
}

function updateCard(G) {
  const i = G.steps.findIndex((st) => st.s > state.s + 2);
  const next = G.steps[i < 0 ? G.steps.length - 1 : i];
  const d = Math.max(0, next.s - state.s);
  $('g-icon').textContent = next.icon;
  $('g-dist').textContent = d < 8 ? '지금' : fmtD(d) + ' 앞';
  $('g-text').textContent = next.text;
  const left = G.total - state.s;
  $('g-left').textContent = `도착까지 ${fmtD(left)} · 걸어서 약 ${Math.max(1, Math.round(left / WALK / 60))}분`;
  $('g-bar').style.width = (state.s / G.total * 100).toFixed(1) + '%';
  [...$('g-steps').children].forEach((li, k) => li.classList.toggle('on', k === (i < 0 ? G.steps.length - 1 : i)));
  if (state.voice && i !== state.spoken && d < 30 && state.playing) {
    state.spoken = i;
    try { const u = new SpeechSynthesisUtterance(next.text); u.lang = 'ko-KR'; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch (e) { /* 소리 없음 */ }
  }
}

/* ---------- 드론 카메라 ---------- */
function followCam(snap = false) {
  const G = state.route;
  if (!G) return;
  const here = pointAt(G.M, G.cum, state.s);
  // 앞으로 25m 방향을 부드럽게
  const want = bearing(pointAt(G.M, G.cum, state.s - 5), pointAt(G.M, G.cum, state.s + 25));
  if (state.heading === null || snap) state.heading = want;
  else state.heading = (state.heading + angDiff(state.heading, want) * 0.06 + 360) % 360;
  // 꺾는 곳에 가까우면 낮게, 곧은 길에서는 높게
  let near = 1e9;
  for (const st of G.steps) if (st.mod || st.cross) near = Math.min(near, Math.abs(st.s - state.s));
  const k = Math.min(1, Math.max(0, (near - 15) / 45)); // 0=꺾는 곳, 1=멀리
  const tgt = { up: 32 + 48 * k, back: 42 + 58 * k };
  if (!state.cam || snap) state.cam = tgt;
  else { state.cam.up += (tgt.up - state.cam.up) * 0.04; state.cam.back += (tgt.back - state.cam.back) * 0.04; }
  const ll = toLL(here);
  const gh = groundH(ll);
  // 아직 거친 지형만 불러왔을 때 엉뚱한 높이(음수 등)가 나와요 → 걸러내고, 크게 다르면 바로 맞추기
  if (gh !== null && gh > -5 && gh < 2000) state.meH = state.meH == null || snap || Math.abs(gh - state.meH) > 15 ? gh : state.meH + (gh - state.meH) * 0.1;
  const base = state.meH ?? 35;
  const hr = state.heading * Math.PI / 180;
  const ahead = 12; // 내 위치보다 조금 앞을 보기
  const camM = [here[0] - Math.sin(hr) * state.cam.back, here[1] - Math.cos(hr) * state.cam.back];
  const pitch = -Math.atan2(state.cam.up, state.cam.back + ahead);
  viewer.camera.setView({
    destination: cart(toLL(camM), base + state.cam.up),
    orientation: { heading: hr, pitch, roll: 0 }
  });
}

function tick(t) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.1, (t - (state.last || t)) / 1000);
  state.last = t;
  const G = state.route;
  if (!G || !viewer) return;
  if (state.playing) {
    state.s += WALK * state.speed * 4 * dt; // 시제품: 실제보다 4배 빠르게 × 배속
    if (state.s >= G.total) { state.s = G.total; setPlaying(false); }
    followCam();
  }
  updateCard(G);
}

function setPlaying(on) {
  state.playing = on;
  $('g-play').textContent = on ? '⏸ 멈춤' : (state.route && state.s >= state.route.total - 1 ? '↺ 처음부터' : '▶ 따라가기');
  document.body.classList.toggle('playing', on);
}

async function plan(a, b) {
  $('g-text').textContent = '길을 찾는 중이에요…';
  $('g-icon').textContent = '⏳'; $('g-dist').textContent = '';
  START = a; END = b; O = a.slice();
  const data = await loadTiles(a, b);
  let raw = null;
  try { raw = await osrmRoute(a, b); } catch (e) { console.warn('OSRM 실패, 지도 타일로 직접 찾기', e); }
  if (!raw) raw = localRoute(data.roads, a, b);
  if (!raw) { $('g-text').textContent = '길을 찾지 못했어요. 다른 곳을 골라 보세요'; return; }
  const G = buildGuide(raw, data);
  state.route = G; state.data = data; state.s = 0; state.heading = null; state.spoken = -1;
  drawRoute(G, data);
  renderSteps(G);
  $('g-src').textContent = `경로: ${G.src} · ${fmtD(G.total)}`;
  followCam(true);
  setPlaying(false);
  let n = 0;
  const again = setInterval(() => { if (state.playing || state.touched || ++n > 8) { clearInterval(again); return; } followCam(true); }, 1200);
}

/* ---------- 시작 ---------- */
function boot() {
  viewer = window.ws3d && ws3d.viewer;
  C = window.Cesium;
  if (!viewer || !C) { setTimeout(boot, 500); return; }
  window.guide.viewer = viewer;
  $('g-play').onclick = () => {
    if (!state.route) return;
    if (!state.playing && state.s >= state.route.total - 1) { state.s = 0; state.spoken = -1; }
    state.heading = null;
    setPlaying(!state.playing);
  };
  document.querySelectorAll('[data-sp]').forEach((b) => (b.onclick = () => {
    state.speed = +b.dataset.sp;
    document.querySelectorAll('[data-sp]').forEach((x) => x.classList.toggle('on', x === b));
  }));
  $('g-voice').onclick = () => { state.voice = !state.voice; $('g-voice').classList.toggle('on', state.voice); $('g-voice').textContent = state.voice ? '🔊 음성' : '🔇 음성'; };
  $('g-roads').onclick = () => { state.roadsOn = !state.roadsOn; $('g-roads').classList.toggle('on', state.roadsOn); if (state.route) drawRoads(state.route, state.data); };
  $('g-dest').onclick = () => { state.picking = !state.picking; document.body.classList.toggle('picking', state.picking); setPlaying(false); };
  $('g-list').onclick = () => document.body.classList.toggle('showlist');
  // 지도를 직접 만지면 따라가기를 멈춰요
  viewer.scene.canvas.addEventListener('pointerdown', () => { state.touched = true; if (state.playing) setPlaying(false); });
  const H = new C.ScreenSpaceEventHandler(viewer.scene.canvas);
  H.setInputAction(async (e) => {
    const ray = viewer.camera.getPickRay(e.position);
    const p = ray && viewer.scene.globe.pick(ray, viewer.scene);
    if (!p) return;
    const c = C.Cartographic.fromCartesian(p);
    const ll = [C.Math.toDegrees(c.longitude), C.Math.toDegrees(c.latitude)];
    if (!state.picking) {
      if (!state.data) return;
      state.data = await loadTiles(ll, ll); // 경로 밖을 눌러도 그 근처 길 불러오기
      const hit = nearestRoad(ll);
      if (hit) openRoadView(hit);
      else toast('도로나 골목을 눌러 주세요');
      return;
    }
    state.picking = false; document.body.classList.remove('picking');
    plan(START, ll);
  }, C.ScreenSpaceEventType.LEFT_CLICK);
  requestAnimationFrame(tick);
  // 지형이 조금 불러와진 뒤 경로 그리기
  setTimeout(() => plan(START, END), 1500);
}
boot();
