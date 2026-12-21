// 아주 작은 Mapbox Vector Tile(protobuf) 해석기와 타일 경계 자르기 도구
const td = new TextDecoder();

class PB {
  constructor(b, s = 0, e = b.length) { this.b = b; this.p = s; this.e = e; }
  varint() { let r = 0, m = 1, c; do { c = this.b[this.p++]; r += (c & 0x7f) * m; m *= 128; } while (c >= 128); return r; }
  key() { const k = this.varint(); return [k >>> 3, k & 7]; }
  bytes() { const n = this.varint(); const s = this.p; this.p += n; return [s, s + n]; }
  skip(t) {
    if (t === 0) this.varint();
    else if (t === 1) this.p += 8;
    else if (t === 2) this.p += this.varint();
    else if (t === 5) this.p += 4;
    else throw new Error('pbf type ' + t);
  }
  packed() { const [s, e] = this.bytes(); const out = []; const q = new PB(this.b, s, e); while (q.p < e) out.push(q.varint()); return out; }
}

const zz = (n) => (n % 2 === 1 ? -(n + 1) / 2 : n / 2);

function readValue(b, s, e) {
  const q = new PB(b, s, e);
  const dv = new DataView(b.buffer, b.byteOffset);
  let v = null;
  while (q.p < e) {
    const [f, t] = q.key();
    if (f === 1) { const [a, z] = q.bytes(); v = td.decode(b.subarray(a, z)); }
    else if (f === 2) { v = dv.getFloat32(q.p, true); q.p += 4; }
    else if (f === 3) { v = dv.getFloat64(q.p, true); q.p += 8; }
    else if (f === 4 || f === 5) v = q.varint();
    else if (f === 6) v = zz(q.varint());
    else if (f === 7) v = !!q.varint();
    else q.skip(t);
  }
  return v;
}

/** 타일 → { layerName: [{type, props, parts:[[x,y,x,y...]]}] } (필요한 레이어만) */
export function decodeTile(buf, want) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const top = new PB(b);
  const out = {};
  while (top.p < top.e) {
    const [f, t] = top.key();
    if (f !== 3) { top.skip(t); continue; }
    const [ls, le] = top.bytes();
    const L = new PB(b, ls, le);
    let name = '', extent = 4096;
    const keys = [], vals = [], feats = [];
    while (L.p < le) {
      const [lf, lt] = L.key();
      if (lf === 1) { const [a, z] = L.bytes(); name = td.decode(b.subarray(a, z)); if (want && !want.has(name)) break; }
      else if (lf === 2) feats.push(L.bytes());
      else if (lf === 3) { const [a, z] = L.bytes(); keys.push(td.decode(b.subarray(a, z))); }
      else if (lf === 4) { const [a, z] = L.bytes(); vals.push(readValue(b, a, z)); }
      else if (lf === 5) extent = L.varint();
      else L.skip(lt);
    }
    if (want && !want.has(name)) continue;
    const list = [];
    for (const [fs, fe] of feats) {
      const F = new PB(b, fs, fe);
      let type = 0, tags = [], geom = [];
      while (F.p < fe) {
        const [ff, ft] = F.key();
        if (ff === 2) tags = F.packed();
        else if (ff === 3) type = F.varint();
        else if (ff === 4) geom = F.packed();
        else F.skip(ft);
      }
      const props = {};
      for (let i = 0; i + 1 < tags.length; i += 2) props[keys[tags[i]]] = vals[tags[i + 1]];
      list.push({ type, props, parts: decodeGeom(geom, extent) });
    }
    out[name] = list;
  }
  return out;
}

function decodeGeom(g, extent) {
  const sc = 4096 / extent;
  const parts = [];
  let x = 0, y = 0, i = 0, cur = null;
  while (i < g.length) {
    const c = g[i++], cmd = c & 7, cnt = c >> 3;
    if (cmd === 1 || cmd === 2) {
      for (let k = 0; k < cnt; k++) {
        x += zz(g[i++]); y += zz(g[i++]);
        if (cmd === 1) { cur = []; parts.push(cur); }
        cur.push(x * sc, y * sc);
      }
    }
  }
  return parts;
}

export function ringArea(r) {
  let a = 0;
  for (let i = 0, n = r.length / 2, j = n - 1; i < n; j = i++) a += r[j * 2] * r[i * 2 + 1] - r[i * 2] * r[j * 2 + 1];
  return a / 2;
}

/** 다각형 링 묶기: 첫 링 방향과 같은 방향이면 새 외곽선, 반대면 구멍 */
export function polygons(parts) {
  const polys = [];
  let sign = 0;
  for (const r of parts) {
    if (r.length < 6) continue;
    const a = ringArea(r);
    if (a === 0) continue;
    if (!sign) sign = Math.sign(a);
    if (Math.sign(a) === sign) polys.push([r]);
    else if (polys.length) polys[polys.length - 1].push(r);
  }
  return polys;
}

/** 선을 [0,E] 상자로 자르기 (Liang–Barsky) → 여러 조각 */
export function clipLine(pts, E = 4096) {
  const out = [];
  let cur = null;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const x0 = pts[i], y0 = pts[i + 1], x1 = pts[i + 2], y1 = pts[i + 3];
    const dx = x1 - x0, dy = y1 - y0;
    let t0 = 0, t1 = 1, ok = true;
    for (const [p, q] of [[-dx, x0], [dx, E - x0], [-dy, y0], [dy, E - y0]]) {
      if (p === 0) { if (q < 0) { ok = false; break; } }
      else {
        const r = q / p;
        if (p < 0) { if (r > t1) { ok = false; break; } if (r > t0) t0 = r; }
        else { if (r < t0) { ok = false; break; } if (r < t1) t1 = r; }
      }
    }
    if (!ok || t1 - t0 <= 0) { cur = null; continue; }
    const ax = x0 + dx * t0, ay = y0 + dy * t0, bx = x0 + dx * t1, by = y0 + dy * t1;
    if (!cur || t0 > 0) { cur = [ax, ay]; out.push(cur); }
    cur.push(bx, by);
    if (t1 < 1) cur = null;
  }
  return out.filter((l) => l.length >= 4);
}

/** 다각형 링을 [0,E] 상자로 자르기 (Sutherland–Hodgman) */
export function clipRing(r, E = 4096) {
  let pts = r;
  const edges = [
    (x, y) => x >= 0, (x, y) => x <= E, (x, y) => y >= 0, (x, y) => y <= E
  ];
  const cut = [
    (ax, ay, bx, by) => { const t = (0 - ax) / (bx - ax); return [0, ay + (by - ay) * t]; },
    (ax, ay, bx, by) => { const t = (E - ax) / (bx - ax); return [E, ay + (by - ay) * t]; },
    (ax, ay, bx, by) => { const t = (0 - ay) / (by - ay); return [ax + (bx - ax) * t, 0]; },
    (ax, ay, bx, by) => { const t = (E - ay) / (by - ay); return [ax + (bx - ax) * t, E]; }
  ];
  for (let e = 0; e < 4; e++) {
    const inside = edges[e];
    const n = pts.length / 2;
    if (!n) break;
    const res = [];
    for (let i = 0; i < n; i++) {
      const j = (i + n - 1) % n;
      const ax = pts[j * 2], ay = pts[j * 2 + 1], bx = pts[i * 2], by = pts[i * 2 + 1];
      const ia = inside(ax, ay), ib = inside(bx, by);
      if (ib) {
        if (!ia) res.push(...cut[e](ax, ay, bx, by));
        res.push(bx, by);
      } else if (ia) res.push(...cut[e](ax, ay, bx, by));
    }
    pts = res;
  }
  return pts;
}
