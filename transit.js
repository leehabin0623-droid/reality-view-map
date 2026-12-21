/* 지하철 노선 색, 역·정류장 정보, 노선도, 실시간 도착 */
(() => {
  'use strict';

  const OVERPASS = 'https://overpass-api.de/api/interpreter';
  const CELL = 0.2;            // 노선 데이터를 받는 격자 크기(도)
  const LINE_MIN_ZOOM = 10.5;  // 이보다 넓게 보면 노선을 새로 받지 않음
  const cfg = window.RV_CONFIG || {};

  /* 노선 색이 데이터에 없을 때 쓰는 한국 노선 기본 색 */
  const KR_COLORS = {
    '1': '#0052A4', '2': '#00A84D', '3': '#EF7C1C', '4': '#00A5DE', '5': '#996CAC',
    '6': '#CD7C2F', '7': '#747F00', '8': '#E6186C', '9': '#BDB092',
    '경의중앙': '#77C4A3', '경의·중앙': '#77C4A3', '공항': '#0090D2', '경춘': '#0C8E72',
    '수인분당': '#FABE00', '수인·분당': '#FABE00', '신분당': '#D4003B', '우이신설': '#B0CE18',
    '서해': '#81A914', '김포골드': '#A17800', '신림': '#6789CA', '경강': '#003DA5',
    'GTX-A': '#9A6292', 'A': '#9A6292', '의정부': '#FDA600', '에버라인': '#509F22', 'E': '#509F22'
  };

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const map = () => window.rvMap;

  /* ---------- 데이터 모음 ---------- */

  const rels = new Map();   // relation id -> {id, tags, stops:[node ids], ways:[way ids]}
  const ways = new Map();   // way id -> coords
  const nodes = new Map();  // node id -> {lat, lon, name}
  const loadedCells = new Set();
  const pendingCells = new Set();

  function relColor(t) {
    const c = t.colour || t.color;
    if (c && /^#?[0-9a-f]{3,8}$/i.test(c)) return c.startsWith('#') ? c : '#' + c;
    const ref = (t.ref || '').replace(/호선|선$/g, '');
    return KR_COLORS[ref] || KR_COLORS[(t.name || '').replace(/\s/g, '').match(/(\d+)호선/)?.[1]] || '#7a8594';
  }

  function lineKey(t) {
    return (t.network || '') + '|' + (t.ref || t.name || '').trim();
  }

  function lineName(t) {
    if (t.ref && /^\d+$/.test(t.ref)) return t.ref + '호선';
    if (t.ref) return t.ref.endsWith('선') ? t.ref : t.ref + (/[가-힣]$/.test(t.ref) ? '선' : '');
    return (t.name || '').split(/[:(]/)[0].trim();
  }

  const isWanted = (t) => t.type === 'route' &&
    (/^(subway|light_rail|monorail)$/.test(t.route) || (t.route === 'train' && (t.colour || t.color)));

  async function overpass(q) {
    const res = await fetch(OVERPASS, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'data=' + encodeURIComponent(q)
    });
    if (!res.ok) throw new Error('overpass ' + res.status);
    return res.json();
  }

  async function loadCell(cx, cy) {
    const key = cx + ',' + cy;
    if (loadedCells.has(key) || pendingCells.has(key)) return;
    pendingCells.add(key);
    const s = (cy * CELL).toFixed(3), w = (cx * CELL).toFixed(3);
    const n = ((cy + 1) * CELL).toFixed(3), e = ((cx + 1) * CELL).toFixed(3);
    const bb = `${s},${w},${n},${e}`;
    const q = `[out:json][timeout:60];
(
  rel["type"="route"]["route"~"^(subway|light_rail|monorail)$"](${bb});
  rel["type"="route"]["route"="train"]["colour"](${bb});
)->.r;
.r out body;
way(r.r)(${bb});
out geom;
node(r.r)["name"];
out;`;
    try {
      const data = await overpass(q);
      for (const el of data.elements) {
        if (el.type === 'relation' && isWanted(el.tags || {})) {
          if (!rels.has(el.id)) {
            rels.set(el.id, {
              id: el.id, tags: el.tags,
              stops: el.members.filter((m) => m.type === 'node' && /^stop/.test(m.role)).map((m) => m.ref),
              platforms: el.members.filter((m) => m.type === 'node' && /^platform/.test(m.role)).map((m) => m.ref),
              ways: el.members.filter((m) => m.type === 'way' && !/platform/.test(m.role)).map((m) => m.ref)
            });
          }
        } else if (el.type === 'way' && el.geometry) {
          ways.set(el.id, el.geometry.map((p) => [p.lon, p.lat]));
        } else if (el.type === 'node') {
          nodes.set(el.id, { lat: el.lat, lon: el.lon, name: (el.tags || {})['name:ko'] || (el.tags || {}).name });
        }
      }
      loadedCells.add(key);
      redrawLines();
    } catch (err) {
      console.warn('노선 데이터를 못 받았어요', err);
    } finally {
      pendingCells.delete(key);
    }
  }

  function loadView() {
    const m = map();
    if (!m || m.getZoom() < LINE_MIN_ZOOM) return;
    const b = m.getBounds();
    const x0 = Math.floor(b.getWest() / CELL), x1 = Math.floor(b.getEast() / CELL);
    const y0 = Math.floor(b.getSouth() / CELL), y1 = Math.floor(b.getNorth() / CELL);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 9) return;
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) loadCell(x, y);
  }

  /* ---------- 노선 그리기 ---------- */

  function lineFeatures() {
    const used = new Set();
    const feats = [];
    // 지하철을 기차보다 위에 오도록 순서 정렬
    const list = [...rels.values()].sort((a, b) => (a.tags.route === 'train') - (b.tags.route === 'train'));
    for (const r of list) {
      const color = relColor(r.tags);
      for (const wid of r.ways) {
        const key = wid + '|' + color;
        if (used.has(key) || !ways.has(wid)) continue;
        used.add(key);
        feats.push({ type: 'Feature', properties: { color, train: r.tags.route === 'train' ? 1 : 0 }, geometry: { type: 'LineString', coordinates: ways.get(wid) } });
      }
    }
    return { type: 'FeatureCollection', features: feats };
  }

  function stationFeatures() {
    const seen = new Map();
    for (const r of rels.values()) {
      for (const id of r.stops) {
        const n = nodes.get(id);
        if (!n || !n.name) continue;
        const k = cleanName(n.name);
        if (!seen.has(k)) seen.set(k, { n, lines: new Set() });
        seen.get(k).lines.add(lineKey(r.tags));
      }
    }
    return {
      type: 'FeatureCollection',
      features: [...seen.entries()].map(([k, v]) => ({
        type: 'Feature',
        properties: { name: k, transfer: v.lines.size > 1 ? 1 : 0 },
        geometry: { type: 'Point', coordinates: [v.n.lon, v.n.lat] }
      }))
    };
  }

  let redrawTimer = 0;
  function redrawLines() {
    clearTimeout(redrawTimer);
    redrawTimer = setTimeout(() => {
      const src = map() && map().getSource('rv-lines');
      if (src) src.setData(lineFeatures());
      const st = map() && map().getSource('rv-net-stations');
      if (st && networkMode) st.setData(stationFeatures());
    }, 150);
  }

  function addLayers(m) {
    if (m.getSource('rv-lines')) return;
    const before = m.getLayer('rv-tr-station') ? 'rv-tr-station' : undefined;
    m.addSource('rv-lines', { type: 'geojson', data: lineFeatures() });
    m.addLayer({
      id: 'rv-net-dim', type: 'background', layout: { visibility: networkMode ? 'visible' : 'none' },
      paint: { 'background-color': document.documentElement.dataset.theme === 'dark' ? '#0e1013' : '#ffffff', 'background-opacity': 0.72 }
    }, before);
    m.addLayer({
      id: 'rv-lines-casing', type: 'line', source: 'rv-lines',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': '#ffffff',
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2.5, 14, 6, 17, 9],
        'line-opacity': ['case', ['==', ['get', 'train'], 1], 0.6, 0.9]
      }
    }, before);
    m.addLayer({
      id: 'rv-lines', type: 'line', source: 'rv-lines',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.5, 14, 3.5, 17, 6],
        'line-opacity': ['case', ['==', ['get', 'train'], 1], 0.7, 0.95]
      }
    }, before);
    m.addSource('rv-net-stations', { type: 'geojson', data: networkMode ? stationFeatures() : { type: 'FeatureCollection', features: [] } });
    m.addLayer({
      id: 'rv-net-station', type: 'circle', source: 'rv-net-stations',
      paint: {
        'circle-radius': ['case', ['==', ['get', 'transfer'], 1], 5, 3.5],
        'circle-color': '#fff', 'circle-stroke-color': '#222', 'circle-stroke-width': ['case', ['==', ['get', 'transfer'], 1], 2, 1.2]
      }
    });
    m.addLayer({
      id: 'rv-net-station-label', type: 'symbol', source: 'rv-net-stations', minzoom: 10.5,
      layout: {
        'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 11,
        'text-anchor': 'left', 'text-offset': [0.7, 0], 'text-optional': true
      },
      paint: { 'text-color': '#222', 'text-halo-color': '#fff', 'text-halo-width': 1.4 }
    });
  }

  (window.rvOnStyle = window.rvOnStyle || []).push((m) => {
    addLayers(m);
    if (!m.__rvTransitBound) {
      m.__rvTransitBound = true;
      m.on('moveend', loadView);
      m.on('load', loadView);
    }
    loadView();
  });

  /* ---------- 역 이름 맞추기 ---------- */

  const cleanName = (s) => String(s || '').replace(/\s*\(.*?\)\s*/g, '').replace(/역$/, '').trim();

  function distM(a, b) {
    const R = 6371000, toR = Math.PI / 180;
    const dLat = (b[1] - a[1]) * toR, dLon = (b[0] - a[0]) * toR;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * toR) * Math.cos(b[1] * toR) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }

  /* 역에 서는 노선들: 이름이 같고 600m 안에 정차 지점이 있는 노선 */
  function linesAt(name, lngLat) {
    const target = cleanName(name);
    const byLine = new Map();
    for (const r of rels.values()) {
      for (const id of [...r.stops, ...r.platforms]) {
        const n = nodes.get(id);
        if (!n || cleanName(n.name) !== target) continue;
        if (distM([n.lon, n.lat], lngLat) > 600) continue;
        const k = lineKey(r.tags);
        const cur = byLine.get(k);
        if (!cur || r.stops.length > cur.stops.length) byLine.set(k, r);
        break;
      }
    }
    return [...byLine.values()];
  }

  function stopNames(r) {
    const out = [];
    for (const id of (r.stops.length ? r.stops : r.platforms)) {
      const n = nodes.get(id);
      if (!n || !n.name) continue;
      const nm = cleanName(n.name);
      if (out.length && out[out.length - 1].name === nm) continue;
      out.push({ name: nm, lngLat: [n.lon, n.lat] });
    }
    return out;
  }

  function transfersAt(name, except) {
    const set = new Map();
    for (const r of rels.values()) {
      const k = lineKey(r.tags);
      if (k === except || set.has(k)) continue;
      if (r.stops.some((id) => cleanName(nodes.get(id)?.name) === name)) set.set(k, r.tags);
    }
    return [...set.values()];
  }

  /* ---------- 패널 ---------- */

  const sheet = () => $('tsheet');
  function openSheet(html) {
    if (window.rvHideRoadSheet) window.rvHideRoadSheet();
    const s = sheet();
    s.querySelector('.tbody').innerHTML = html;
    s.hidden = false;
    s.querySelector('.tbody').scrollTop = 0;
  }
  function closeSheet() {
    const s = sheet();
    if (s) s.hidden = true;
    clearInterval(liveTimer);
  }
  window.rvCloseTransit = closeSheet;

  const badge = (t) => `<span class="lb" style="--c:${esc(relColor(t))}">${esc(lineName(t))}</span>`;

  let liveTimer = 0;

  function showStation(name, lngLat, tries = 0) {
    const lines = linesAt(name, lngLat);
    const loading = !lines.length && (pendingCells.size > 0 || tries === 0);
    let html = `<div class="kind"><span class="chip sub">지하철역</span></div>
      <h2>${esc(cleanName(name))}역</h2>`;
    if (!lines.length) {
      html += loading
        ? '<p class="muted">노선 정보를 불러오는 중…</p>'
        : '<p class="muted">이 역의 노선 정보를 찾지 못했어요. (OpenStreetMap 데이터 기준)</p>';
    } else {
      html += `<div class="badges">${lines.map((r) => badge(r.tags)).join('')}</div>`;
      html += '<div id="live" class="live"></div>';
      for (const r of lines) html += diagram(r, cleanName(name));
    }
    html += `<div class="actions"><button type="button" class="primary" data-act="network">전체 노선도 보기</button></div>
      <p class="src">노선: © OpenStreetMap 기여자</p>`;
    openSheet(html);
    bindSheet();
    if (lines.length) startLive(cleanName(name), lines);
    if (loading && tries < 6) {
      loadView();
      setTimeout(() => { if (!sheet().hidden) showStation(name, lngLat, tries + 1); }, 1500);
    }
  }

  function diagram(r, current) {
    const stops = stopNames(r);
    const i = stops.findIndex((s) => s.name === current);
    if (i < 0) return '';
    const color = esc(relColor(r.tags));
    const first = stops[0].name, last = stops[stops.length - 1].name;
    const items = stops.map((s, j) => {
      const tr = j === i ? [] : transfersAt(s.name, lineKey(r.tags));
      return `<li class="${j === i ? 'here' : ''}">
        <button type="button" data-stop="${esc(s.name)}" data-lng="${s.lngLat[0]}" data-lat="${s.lngLat[1]}">
          <span class="dot"></span><span class="nm">${esc(s.name)}</span>
          ${tr.length ? `<span class="tr">${tr.slice(0, 3).map((t) => `<i style="--c:${esc(relColor(t))}"></i>`).join('')}</span>` : ''}
        </button></li>`;
    }).join('');
    return `<section class="diag" style="--c:${color}">
      <h3>${badge(r.tags)} <span class="muted">${esc(first)} ↔ ${esc(last)} · ${stops.length}개 역</span></h3>
      <ol class="rail" data-here="${i}">${items}</ol>
    </section>`;
  }

  function bindSheet() {
    const s = sheet();
    s.querySelectorAll('.rail').forEach((ol) => {
      const here = ol.querySelector('li.here');
      if (here) ol.scrollLeft = here.offsetLeft - ol.clientWidth / 2 + here.clientWidth / 2;
    });
    s.querySelectorAll('[data-stop]').forEach((b) => b.addEventListener('click', () => {
      const ll = [Number(b.dataset.lng), Number(b.dataset.lat)];
      map().flyTo({ center: ll, zoom: Math.max(map().getZoom(), 15) });
      showStation(b.dataset.stop, ll);
    }));
    s.querySelectorAll('[data-act=network]').forEach((b) => b.addEventListener('click', () => setNetwork(true)));
    s.querySelectorAll('[data-act=network-off]').forEach((b) => b.addEventListener('click', () => setNetwork(false)));
  }

  /* ---------- 전체 노선도 ---------- */

  let networkMode = false;

  function setNetwork(on) {
    networkMode = on;
    const m = map();
    if (m.getLayer('rv-net-dim')) m.setLayoutProperty('rv-net-dim', 'visibility', on ? 'visible' : 'none');
    const st = m.getSource('rv-net-stations');
    if (st) st.setData(on ? stationFeatures() : { type: 'FeatureCollection', features: [] });
    if (!on) { closeSheet(); return; }

    const groups = new Map();
    for (const r of rels.values()) {
      const k = lineKey(r.tags);
      const cur = groups.get(k);
      if (!cur || r.stops.length > cur.stops.length) groups.set(k, r);
    }
    const list = [...groups.values()].filter((r) => r.stops.length > 1)
      .sort((a, b) => (a.tags.route === 'train') - (b.tags.route === 'train') ||
        String(lineName(a.tags)).localeCompare(String(lineName(b.tags)), 'ko', { numeric: true }));

    let minX = 180, minY = 90, maxX = -180, maxY = -90;
    for (const r of list) for (const id of r.stops) {
      const n = nodes.get(id);
      if (!n) continue;
      minX = Math.min(minX, n.lon); maxX = Math.max(maxX, n.lon);
      minY = Math.min(minY, n.lat); maxY = Math.max(maxY, n.lat);
    }
    if (list.length) m.fitBounds([[minX, minY], [maxX, maxY]], { padding: { top: 80, bottom: 260, left: 30, right: 30 }, maxZoom: 13 });

    openSheet(`<div class="kind"><span class="chip sub">전체 노선도</span></div>
      <h2>노선 ${list.length}개</h2>
      <p class="muted">지금 불러온 지역의 노선이에요. 지도를 옮기면 주변 노선이 더 불러와져요.</p>
      <div class="lines">${list.map((r) => {
        const st = stopNames(r);
        return `<button type="button" class="lineitem" data-line="${esc(r.id)}">${badge(r.tags)}
          <span class="muted">${esc(st[0]?.name || '')} ↔ ${esc(st[st.length - 1]?.name || '')}</span></button>`;
      }).join('') || '<p class="muted">아직 불러온 노선이 없어요. 도시를 확대해 보세요.</p>'}</div>
      <div class="actions"><button type="button" data-act="network-off">노선도 끄기</button></div>
      <p class="src">노선: © OpenStreetMap 기여자</p>`);
    bindSheet();
    sheet().querySelectorAll('[data-line]').forEach((b) => b.addEventListener('click', () => {
      const r = rels.get(Number(b.dataset.line));
      const st = stopNames(r);
      if (!st.length) return;
      const mid = st[Math.floor(st.length / 2)];
      sheet().querySelector('.tbody').insertAdjacentHTML('beforeend', '');
      openSheet(`<div class="kind"><span class="chip sub">노선</span></div>
        <h2>${esc(lineName(r.tags))}</h2>
        ${diagram(r, mid.name).replace('class="here"', '')}
        <div class="actions"><button type="button" data-act="network">전체 노선도로</button><button type="button" data-act="network-off">노선도 끄기</button></div>`);
      bindSheet();
    }));
  }

  /* ---------- 버스 정류장 ---------- */

  async function showBusStop(name, lngLat) {
    openSheet(`<div class="kind"><span class="chip bus">버스 정류장</span></div>
      <h2>${esc(name || '이름 없는 정류장')}</h2>
      <div id="live" class="live"></div>
      <div id="busroutes"><p class="muted">정차하는 버스를 찾는 중…</p></div>
      <p class="src">노선: © OpenStreetMap 기여자</p>`);
    bindSheet();
    startBusLive(name, lngLat);
    const [lng, lat] = lngLat;
    const q = `[out:json][timeout:25];
(
  node(around:35,${lat},${lng})["highway"="bus_stop"];
  node(around:35,${lat},${lng})["public_transport"="platform"]["bus"="yes"];
  way(around:35,${lat},${lng})["public_transport"="platform"];
)->.s;
rel(bn.s)["type"="route"]["route"~"^(bus|trolleybus|minibus)$"];
out tags;
rel(bw.s)["type"="route"]["route"~"^(bus|trolleybus|minibus)$"];
out tags;`;
    try {
      const data = await overpass(q);
      const seen = new Map();
      for (const el of data.elements) {
        const t = el.tags || {};
        const ref = t.ref || t.name;
        if (!ref || seen.has(ref)) continue;
        seen.set(ref, t);
      }
      const list = [...seen.values()].sort((a, b) => String(a.ref || a.name).localeCompare(String(b.ref || b.name), 'ko', { numeric: true }));
      const box = $('busroutes');
      if (!box) return;
      box.innerHTML = list.length
        ? `<h3>정차하는 버스 ${list.length}개</h3><div class="buses">${list.map((t) =>
            `<span class="bb" style="--c:${esc(busColor(t))}" title="${esc(t.name || '')}">${esc(t.ref || t.name)}</span>`).join('')}</div>`
        : '<p class="muted">이 정류장의 버스 노선이 지도 데이터에 없어요. 실시간 정보를 연결하면 표시돼요.</p>';
    } catch (err) {
      const box = $('busroutes');
      if (box) box.innerHTML = '<p class="muted">버스 노선을 불러오지 못했어요. 잠시 후 다시 눌러 주세요.</p>';
    }
  }

  function busColor(t) {
    const c = t.colour || t.color;
    if (c && /^#?[0-9a-f]{3,8}$/i.test(c)) return c.startsWith('#') ? c : '#' + c;
    const ref = String(t.ref || '');
    if (/^N/.test(ref)) return '#263c96';             // 심야
    if (/^\d{4}$/.test(ref) && ref[0] === '9') return '#e60012'; // 광역
    if (/^\d{4}$/.test(ref)) return '#53b332';        // 지선
    if (/^\d{3}$/.test(ref)) return '#3d5bab';        // 간선
    if (/^\d{2}$/.test(ref) || /[가-힣]/.test(ref)) return '#f2b70a'; // 순환·마을
    return '#5b6470';
  }

  /* ---------- 실시간 (중계 서버가 설정됐을 때만) ---------- */

  function startLive(station, lines) {
    clearInterval(liveTimer);
    const box = $('live');
    if (!box) return;
    if (!cfg.proxy) {
      box.innerHTML = '<p class="muted small">실시간 도착 정보는 준비 중이에요.</p>';
      return;
    }
    const run = async () => {
      try {
        const res = await fetch(`${cfg.proxy}/subway/arrival?station=${encodeURIComponent(station)}`);
        const data = await res.json();
        renderSubwayLive(data);
      } catch (e) {
        box.innerHTML = '<p class="muted small">실시간 정보를 불러오지 못했어요.</p>';
      }
    };
    run();
    liveTimer = setInterval(run, 30000);
  }

  function renderSubwayLive(data) {
    const box = $('live');
    if (!box) return;
    const list = (data && data.arrivals) || [];
    if (!list.length) { box.innerHTML = '<p class="muted small">지금 들어오는 열차 정보가 없어요.</p>'; return; }
    box.innerHTML = '<h3>실시간 도착</h3><ul class="arr">' + list.slice(0, 10).map((a) =>
      `<li><span class="lb" style="--c:${esc(KR_COLORS[a.line] || '#7a8594')}">${esc(a.lineName)}</span>
       <span class="dir">${esc(a.direction)}</span><b>${esc(a.message)}</b></li>`).join('') + '</ul>';
  }

  function startBusLive(name, lngLat) {
    clearInterval(liveTimer);
    const box = $('live');
    if (!box) return;
    if (!cfg.proxy) { box.innerHTML = '<p class="muted small">실시간 도착 정보는 준비 중이에요.</p>'; return; }
    const run = async () => {
      try {
        const res = await fetch(`${cfg.proxy}/bus/arrival?lat=${lngLat[1]}&lng=${lngLat[0]}&name=${encodeURIComponent(name || '')}`);
        const data = await res.json();
        const list = data.arrivals || [];
        box.innerHTML = list.length
          ? '<h3>실시간 도착</h3><ul class="arr">' + list.slice(0, 15).map((a) =>
              `<li><span class="bb" style="--c:${esc(busColor({ ref: a.route }))}">${esc(a.route)}</span>
               <b>${esc(a.message)}</b>${a.second ? `<span class="dir">${esc(a.second)}</span>` : ''}</li>`).join('') + '</ul>'
          : '<p class="muted small">지금 들어오는 버스 정보가 없어요.</p>';
      } catch (e) {
        box.innerHTML = '<p class="muted small">실시간 정보를 불러오지 못했어요.</p>';
      }
    };
    run();
    liveTimer = setInterval(run, 30000);
  }

  /* ---------- 클릭 ---------- */

  (window.rvOnClick = window.rvOnClick || []).push((e) => {
    const m = map();
    const pt = e.point;
    const box = [[pt.x - 10, pt.y - 10], [pt.x + 10, pt.y + 10]];
    const layers = ['rv-tr-station', 'rv-tr-station-label', 'rv-tr-bus', 'rv-tr-bus-label', 'rv-net-station'].filter((id) => m.getLayer(id));
    const hits = m.queryRenderedFeatures(box, { layers });
    if (!hits.length) return false;
    const f = hits.find((h) => h.layer.id.includes('station')) || hits[0];
    const p = f.properties;
    const ll = f.geometry.type === 'Point' ? f.geometry.coordinates : [e.lngLat.lng, e.lngLat.lat];
    if (f.layer.id.includes('station')) showStation(p['name:ko'] || p.name, ll);
    else showBusStop(p['name:ko'] || p.name, ll);
    return true;
  });

  document.addEventListener('DOMContentLoaded', () => {
    const c = $('tclose');
    if (c) c.addEventListener('click', () => { if (networkMode) setNetwork(false); else closeSheet(); });
  });
})();
