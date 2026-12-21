/* 전체 노선도 그림 창: 지도는 그대로 두고 노선도만 따로 띄움 */
(() => {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const REGIONS = [
    { name: '부산·김해·양산 도시철도', test: (lo, la) => la < 35.55 && lo > 128.7 },
    { name: '대구 도시철도', test: (lo, la) => la > 35.65 && la < 36.15 && lo > 128.3 && lo < 129.0 },
    { name: '광주 도시철도', test: (lo, la) => la > 35.0 && la < 35.35 && lo > 126.6 && lo < 127.05 },
    { name: '대전 도시철도', test: (lo, la) => la > 36.15 && la < 36.55 && lo > 127.15 && lo < 127.6 }
  ];

  function distM(a, b) {
    const R = 6371000, t = Math.PI / 180;
    const x = Math.sin((b[1] - a[1]) * t / 2) ** 2 + Math.cos(a[1] * t) * Math.cos(b[1] * t) * Math.sin((b[0] - a[0]) * t / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }

  let el = null;

  function build() {
    el = document.createElement('div');
    el.id = 'netmap';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', '전체 노선도');
    el.innerHTML = `
      <header>
        <div><h2 id="nm-title">전체 노선도</h2><p id="nm-sub"></p></div>
        <button type="button" id="nm-close" aria-label="노선도 닫기">×</button>
      </header>
      <div class="nm-stage"><svg id="nm-svg" role="img" aria-label="노선도"></svg>
        <div class="nm-zoom">
          <button type="button" data-z="in" aria-label="확대">+</button>
          <button type="button" data-z="out" aria-label="축소">−</button>
          <button type="button" data-z="me" aria-label="현 위치로">◎</button>
          <button type="button" data-z="all" aria-label="전체 보기">⤢</button>
        </div>
      </div>
      <footer><div id="nm-legend" class="nm-legend"></div></footer>`;
    document.body.append(el);
    el.querySelector('#nm-close').addEventListener('click', close);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !el.hidden) close(); });
  }

  function close() { if (el) el.hidden = true; }

  /* ---------- 그리기 ---------- */

  let view = null;   // {x, y, w, h} 현재 viewBox
  let full = null;   // 전체 범위
  let svg = null;
  let here = null;   // 현 위치 좌표 (그림 단위)
  let state = null;

  function open(opts) {
    if (!el) build();
    state = opts;
    const { metro, stationLines, si } = opts;
    const center = si >= 0 ? [metro.stations[si][1], metro.stations[si][2]] : [126.98, 37.56];
    const region = REGIONS.find((r) => r.test(center[0], center[1]));

    /* 이 도시권 노선만 (현 위치에서 70km 안에 역이 있는 노선) */
    const lines = metro.lines.map((L, i) => ({ L, i }))
      .filter(({ L }) => L.v.some((seq) => seq.some((s) => distM([metro.stations[s][1], metro.stations[s][2]], center) < 70000)));
    const used = new Set(lines.flatMap(({ L }) => L.v.flat()));

    const lat0 = center[1] * Math.PI / 180;
    const P = (s) => [(metro.stations[s][1] - center[0]) * Math.cos(lat0) * 1000, -(metro.stations[s][2] - center[1]) * 1000];

    const xs = [], ys = [];
    used.forEach((s) => { const p = P(s); xs.push(p[0]); ys.push(p[1]); });
    const pad = 12;
    full = { x: Math.min(...xs) - pad, y: Math.min(...ys) - pad, w: Math.max(...xs) - Math.min(...xs) + pad * 2, h: Math.max(...ys) - Math.min(...ys) + pad * 2 };

    let html = '<g class="nm-lines">';
    for (const { L, i } of lines) {
      for (const seq of L.v) {
        const pts = seq.map((s) => P(s).map((v) => v.toFixed(2)).join(',')).join(' ');
        html += `<polyline data-line="${i}" points="${pts}" stroke="${esc(L.color)}" vector-effect="non-scaling-stroke"/>`;
      }
    }
    html += '</g><g class="nm-st">';
    const labels = [];
    used.forEach((s) => {
      const [x, y] = P(s);
      const n = stationLines.get(s)?.size || 0;
      const tr = n > 1;
      const lineIds = [...(stationLines.get(s) || [])].join(' ');
      html += `<circle data-st="${s}" data-lines="${lineIds}" class="${tr ? 'tr' : ''}" cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="1" vector-effect="non-scaling-stroke"/>`;
      labels.push(`<text data-st="${s}" data-lines="${lineIds}" class="${tr ? 'tr' : ''}" x="${x.toFixed(2)}" y="${y.toFixed(2)}">${esc(metro.stations[s][0])}</text>`);
    });
    html += '</g><g class="nm-lb">' + labels.join('') + '</g>';
    if (si >= 0) {
      here = P(si);
      html += `<g class="nm-here" transform="translate(${here[0].toFixed(2)},${here[1].toFixed(2)})">
        <circle class="pulse" r="1"/><circle class="dot" r="1" vector-effect="non-scaling-stroke"/>
        <g class="tag"><rect rx="1" ry="1"/><text>현 위치 · ${esc(metro.stations[si][0])}</text></g></g>`;
    } else here = null;

    svg = el.querySelector('#nm-svg');
    svg.innerHTML = html;

    el.querySelector('#nm-title').textContent = region ? region.name + ' 노선도' : '수도권 전철 노선도';
    el.querySelector('#nm-sub').textContent = si >= 0
      ? `${opts.label === '내 위치' ? '내 위치에서 가장 가까운 역' : '현 위치'}: ${metro.stations[si][0]}역 · 노선 ${lines.length}개`
      : `노선 ${lines.length}개`;

    el.querySelector('#nm-legend').innerHTML = lines
      .slice().sort((a, b) => String(a.L.name).localeCompare(String(b.L.name), 'ko', { numeric: true }))
      .map(({ L, i }) => `<button type="button" class="lb" data-hl="${i}" style="--c:${esc(L.color)}">${esc(L.name)}</button>`).join('');

    el.hidden = false;
    bind();
    /* 처음에는 현 위치를 가운데에 두고 도시권의 절반 정도가 보이게 */
    requestAnimationFrame(() => {
      if (here) zoomTo(here[0], here[1], Math.min(Math.max(full.w, full.h) * 0.3, 120));
      else setView({ ...full });
    });
  }

  function setView(v) {
    const r = svg.clientWidth / Math.max(1, svg.clientHeight);
    // 화면 비율에 맞춤
    if (v.w / v.h > r) { const nh = v.w / r; v.y -= (nh - v.h) / 2; v.h = nh; } else { const nw = v.h * r; v.x -= (nw - v.w) / 2; v.w = nw; }
    view = v;
    svg.setAttribute('viewBox', `${v.x} ${v.y} ${v.w} ${v.h}`);
    scaleMarks();
  }

  function zoomTo(cx, cy, w) {
    const r = svg.clientWidth / Math.max(1, svg.clientHeight);
    setView({ x: cx - w / 2, y: cy - w / r / 2, w, h: w / r });
  }

  /* 확대해도 점과 글자가 화면에서 같은 크기로 보이게 */
  function scaleMarks() {
    const k = view.w / Math.max(1, svg.clientWidth); // 화면 1px = 그림 k 단위
    svg.classList.toggle('all-labels', k < 0.3);
    svg.classList.toggle('no-labels', k > 0.75);
    svg.querySelectorAll('.nm-st circle').forEach((c) => c.setAttribute('r', (c.classList.contains('tr') ? 5.5 : 3.6) * k));
    const fs = 12 * k;
    svg.querySelector('.nm-lb').setAttribute('font-size', fs);
    svg.querySelectorAll('.nm-lb text').forEach((t) => {
      t.setAttribute('dx', 7 * k);
      t.setAttribute('dy', 4 * k);
    });
    const h = svg.querySelector('.nm-here');
    if (h) {
      h.querySelector('.dot').setAttribute('r', 8 * k);
      h.querySelector('.pulse').setAttribute('r', 18 * k);
      const tag = h.querySelector('.tag');
      const txt = tag.querySelector('text');
      txt.setAttribute('font-size', 13 * k);
      txt.setAttribute('x', 14 * k);
      txt.setAttribute('y', -14 * k);
      const w = (txt.textContent.length * 12.5 + 16) * k;
      const rect = tag.querySelector('rect');
      rect.setAttribute('x', 6 * k); rect.setAttribute('y', -30 * k);
      rect.setAttribute('width', w); rect.setAttribute('height', 22 * k);
      rect.setAttribute('rx', 6 * k);
    }
  }

  /* ---------- 확대·이동 ---------- */

  function bind() {
    if (svg.__bound) return;
    svg.__bound = true;
    const pts = new Map();
    let last = null, moved = 0;

    const toSvg = (cx, cy) => {
      const b = svg.getBoundingClientRect();
      return [view.x + (cx - b.left) / b.width * view.w, view.y + (cy - b.top) / b.height * view.h];
    };
    const zoomAt = (cx, cy, f) => {
      const [sx, sy] = toSvg(cx, cy);
      const w = Math.min(Math.max(view.w * f, 8), Math.max(full.w, full.h) * 2);
      const real = w / view.w;
      setView({ x: sx - (sx - view.x) * real, y: sy - (sy - view.y) * real, w, h: view.h * real });
    };

    svg.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(e.clientX, e.clientY, e.deltaY > 0 ? 1.18 : 1 / 1.18); }, { passive: false });
    svg.addEventListener('pointerdown', (e) => { svg.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; last = null; });
    svg.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      const prev = pts.get(e.pointerId);
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 1) {
        const b = svg.getBoundingClientRect();
        const dx = (e.clientX - prev[0]) / b.width * view.w, dy = (e.clientY - prev[1]) / b.height * view.h;
        moved += Math.abs(e.clientX - prev[0]) + Math.abs(e.clientY - prev[1]);
        setView({ x: view.x - dx, y: view.y - dy, w: view.w, h: view.h });
      } else if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (last) zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, last / d);
        last = d; moved += 10;
      }
    });
    const up = (e) => { pts.delete(e.pointerId); if (pts.size < 2) last = null; };
    svg.addEventListener('pointerup', (e) => {
      const wasTap = pts.size === 1 && moved < 6;
      up(e);
      if (!wasTap) return;
      const t = document.elementFromPoint(e.clientX, e.clientY);
      const st = t && t.closest && t.closest('[data-st]');
      if (st && state && state.onPick) { close(); state.onPick(Number(st.dataset.st)); }
    });
    svg.addEventListener('pointercancel', up);

    el.querySelectorAll('[data-z]').forEach((b) => b.addEventListener('click', () => {
      const r = svg.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      if (b.dataset.z === 'in') zoomAt(cx, cy, 1 / 1.5);
      if (b.dataset.z === 'out') zoomAt(cx, cy, 1.5);
      if (b.dataset.z === 'all') setView({ ...full });
      if (b.dataset.z === 'me' && here) zoomTo(here[0], here[1], Math.max(full.w, full.h) * 0.25);
    }));

    el.querySelector('#nm-legend').addEventListener('click', (e) => {
      const b = e.target.closest('[data-hl]');
      if (!b) return;
      const on = !b.classList.contains('on');
      el.querySelectorAll('[data-hl]').forEach((x) => x.classList.remove('on'));
      svg.querySelectorAll('.hl').forEach((x) => x.classList.remove('hl'));
      svg.classList.toggle('focus', on);
      if (!on) return;
      b.classList.add('on');
      const id = b.dataset.hl;
      svg.querySelectorAll(`polyline[data-line="${id}"]`).forEach((p) => p.classList.add('hl'));
      svg.querySelectorAll('[data-lines]').forEach((c) => { if (c.dataset.lines.split(' ').includes(id)) c.classList.add('hl'); });
    });

    new ResizeObserver(() => { if (view && !el.hidden) setView({ ...view }); }).observe(svg);
  }

  window.rvNetMap = { open, close };
})();
