/* 지하철 노선 색, 역·정류장 정보, 노선도, 실시간 도착 */
(() => {
  'use strict';

  const OVERPASS = 'https://overpass-api.de/api/interpreter';
  const cfg = window.RV_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const map = () => window.rvMap;
  const cleanName = (s) => String(s || '').replace(/\s*\(.*?\)\s*/g, '').replace(/역$/, '').trim();

  /* ---------- 한국 도시철도 데이터 (OpenStreetMap에서 미리 만든 파일) ---------- */
  // stations: [이름, 경도, 위도], lines: {name, short, color, route, v: [[역 번호...], ...]}
  let metro = null;
  let metroReady = null;
  const stationLines = new Map(); // 역 번호 -> Set(노선 번호)

  function loadMetro() {
    if (!metroReady) {
      metroReady = fetch('data/kr-metro.json').then((r) => r.json()).then((d) => {
        metro = d;
        d.lines.forEach((L, li) => L.v.forEach((seq) => seq.forEach((s) => {
          if (!stationLines.has(s)) stationLines.set(s, new Set());
          stationLines.get(s).add(li);
        })));
        return d;
      }).catch((e) => { console.warn('노선 데이터를 못 불러왔어요', e); metroReady = null; });
    }
    return metroReady;
  }

  const ll = (s) => [metro.stations[s][1], metro.stations[s][2]];

  function lineFeatures() {
    if (!metro) return { type: 'FeatureCollection', features: [] };
    const feats = [];
    metro.lines.forEach((L) => {
      const seen = new Set();
      for (const seq of L.v) {
        for (let i = 1; i < seq.length; i++) {
          const k = Math.min(seq[i - 1], seq[i]) + '-' + Math.max(seq[i - 1], seq[i]);
          if (seen.has(k)) continue;
          seen.add(k);
          feats.push({ type: 'Feature', properties: { color: L.color, train: L.route === 'train' ? 1 : 0 }, geometry: { type: 'LineString', coordinates: [ll(seq[i - 1]), ll(seq[i])] } });
        }
      }
    });
    return { type: 'FeatureCollection', features: feats };
  }

  function stationFeatures() {
    if (!metro) return { type: 'FeatureCollection', features: [] };
    return {
      type: 'FeatureCollection',
      features: metro.stations.map((s, i) => ({
        type: 'Feature',
        properties: { name: s[0], transfer: (stationLines.get(i)?.size || 0) > 1 ? 1 : 0 },
        geometry: { type: 'Point', coordinates: [s[1], s[2]] }
      }))
    };
  }

  /* ---------- 지도 레이어 ---------- */

  let networkMode = false;

  function addLayers(m) {
    if (m.getSource('rv-lines')) return;
    const before = m.getLayer('rv-tr-station') ? 'rv-tr-station' : undefined;
    const dark = document.documentElement.dataset.theme === 'dark';
    m.addSource('rv-lines', { type: 'geojson', data: lineFeatures() });
    m.addLayer({
      id: 'rv-net-dim', type: 'background', layout: { visibility: networkMode ? 'visible' : 'none' },
      paint: { 'background-color': dark ? '#0e1013' : '#ffffff', 'background-opacity': 0.75 }
    }, before);
    /* 노선은 역과 역을 잇는 선이라, 아주 크게 확대하면 실제 선로(지도 기본)와 어긋나므로 흐리게 함 */
    const fade = ['interpolate', ['linear'], ['zoom'], 14.5, 1, 16, 0.25];
    m.addLayer({
      id: 'rv-lines-casing', type: 'line', source: 'rv-lines',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': dark ? '#15181d' : '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 2.5, 13, 5.5, 16, 8], 'line-opacity': fade }
    }, before);
    m.addLayer({
      id: 'rv-lines', type: 'line', source: 'rv-lines',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.4, 13, 3.2, 16, 5], 'line-opacity': fade }
    }, before);
    m.addSource('rv-net-stations', { type: 'geojson', data: networkMode ? stationFeatures() : { type: 'FeatureCollection', features: [] } });
    m.addLayer({
      id: 'rv-net-station', type: 'circle', source: 'rv-net-stations',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, ['case', ['==', ['get', 'transfer'], 1], 2.5, 1.5], 13, ['case', ['==', ['get', 'transfer'], 1], 5, 3.5]],
        'circle-color': '#fff', 'circle-stroke-color': '#222',
        'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 9, 0.8, 13, ['case', ['==', ['get', 'transfer'], 1], 2, 1.2]]
      }
    });
    m.addLayer({
      id: 'rv-net-station-label', type: 'symbol', source: 'rv-net-stations', minzoom: 10.5,
      layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-anchor': 'left', 'text-offset': [0.7, 0], 'text-optional': true },
      paint: { 'text-color': dark ? '#eef1f5' : '#222', 'text-halo-color': dark ? '#15181d' : '#fff', 'text-halo-width': 1.4 }
    });
  }

  (window.rvOnStyle = window.rvOnStyle || []).push((m) => {
    addLayers(m);
    loadMetro().then(() => {
      const src = m.getSource('rv-lines');
      if (src) src.setData(lineFeatures());
      if (networkMode) m.getSource('rv-net-stations').setData(stationFeatures());
    });
  });

  /* ---------- 역 찾기 ---------- */

  function distM(a, b) {
    const R = 6371000, t = Math.PI / 180;
    const x = Math.sin((b[1] - a[1]) * t / 2) ** 2 + Math.cos(a[1] * t) * Math.cos(b[1] * t) * Math.sin((b[0] - a[0]) * t / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }

  /* 이름이 같은 가장 가까운 역 (없으면 400m 안의 가장 가까운 역) */
  function findStation(name, lngLat) {
    if (!metro) return -1;
    const target = cleanName(name);
    let best = -1, bestD = Infinity, near = -1, nearD = 400;
    metro.stations.forEach((s, i) => {
      const d = distM([s[1], s[2]], lngLat);
      if (s[0] === target && d < 2000 && d < bestD) { best = i; bestD = d; }
      if (d < nearD) { near = i; nearD = d; }
    });
    return best >= 0 ? best : near;
  }

  /* ---------- 패널 ---------- */

  const sheet = () => $('tsheet');
  let liveTimer = 0;

  function openSheet(html) {
    if (window.rvHideRoadSheet) window.rvHideRoadSheet();
    const s = sheet();
    s.querySelector('.tbody').innerHTML = html;
    s.hidden = false;
    s.querySelector('.tbody').scrollTop = 0;
    bindSheet();
  }
  function closeSheet() {
    const s = sheet();
    if (s) s.hidden = true;
    clearInterval(liveTimer);
  }
  window.rvCloseTransit = closeSheet;

  const badge = (L) => `<span class="lb" style="--c:${esc(L.color)}" title="${esc(L.name)}">${esc(L.name)}</span>`;

  async function showStation(name, lngLat) {
    await loadMetro();
    const si = findStation(name, lngLat);
    const lines = si >= 0 ? [...(stationLines.get(si) || [])].map((i) => metro.lines[i]) : [];
    const title = si >= 0 ? metro.stations[si][0] : cleanName(name);
    let html = `<div class="kind"><span class="chip sub">지하철역</span></div><h2>${esc(title)}역</h2>`;
    if (!lines.length) {
      html += '<div id="osmlines"><p class="muted">노선 정보를 찾는 중…</p></div>';
    } else {
      html += `<div class="badges">${lines.map(badge).join('')}</div><div id="live" class="live"></div>`;
      for (const L of lines) html += diagram(L, si);
    }
    html += `<div class="actions"><button type="button" class="primary" data-act="network">전체 노선도 보기</button></div>
      <p class="src">노선: © OpenStreetMap 기여자</p>`;
    openSheet(html);
    if (lines.length) startSubwayLive(title);
    else osmStationLines(name, lngLat);
  }

  /* 노선 하나의 일렬 노선도. 갈래가 여러 개면 이 역이 있는 가장 긴 갈래 */
  function diagram(L, si) {
    const seq = L.v.filter((v) => si < 0 || v.includes(si)).sort((a, b) => b.length - a.length)[0] || L.v[0];
    const here = seq.indexOf(si);
    const items = seq.map((s, j) => {
      const others = [...(stationLines.get(s) || [])].map((i) => metro.lines[i]).filter((o) => o !== L);
      return `<li class="${j === here ? 'here' : ''}"><button type="button" data-st="${s}">
        <span class="dot"></span><span class="nm">${esc(metro.stations[s][0])}</span>
        ${others.length ? `<span class="tr">${others.slice(0, 4).map((o) => `<i style="--c:${esc(o.color)}" title="${esc(o.name)}"></i>`).join('')}</span>` : ''}
      </button></li>`;
    }).join('');
    const ends = `${metro.stations[seq[0]][0]} ↔ ${metro.stations[seq[seq.length - 1]][0]}`;
    return `<section class="diag" style="--c:${esc(L.color)}">
      <h3>${badge(L)} <span class="muted">${esc(ends)} · ${seq.length}개 역</span></h3>
      <ol class="rail">${items}</ol></section>`;
  }

  function bindSheet() {
    const s = sheet();
    s.querySelectorAll('.rail').forEach((ol) => {
      const here = ol.querySelector('li.here');
      if (here) ol.scrollLeft = here.offsetLeft - ol.clientWidth / 2 + here.clientWidth / 2;
    });
    s.querySelectorAll('[data-st]').forEach((b) => b.addEventListener('click', () => {
      const i = Number(b.dataset.st);
      const p = ll(i);
      map().flyTo({ center: p, zoom: Math.max(map().getZoom(), 14.5) });
      showStation(metro.stations[i][0], p);
    }));
    s.querySelectorAll('[data-act=network]').forEach((b) => b.addEventListener('click', () => setNetwork(true)));
    s.querySelectorAll('[data-act=network-off]').forEach((b) => b.addEventListener('click', () => setNetwork(false)));
    s.querySelectorAll('[data-line]').forEach((b) => b.addEventListener('click', () => showLine(Number(b.dataset.line))));
  }

  /* 해외 등 미리 만든 데이터에 없는 역: OpenStreetMap에서 바로 조회 */
  async function osmStationLines(name, lngLat) {
    const box = $('osmlines');
    const q = `[out:json][timeout:25];
node(around:500,${lngLat[1]},${lngLat[0]})["railway"~"^(stop|station|halt)$"]->.s;
node(around:500,${lngLat[1]},${lngLat[0]})["public_transport"="stop_position"]->.p;
rel(bn.s)["type"="route"]["route"~"^(subway|light_rail|monorail|train|tram)$"]->.a;
rel(bn.p)["type"="route"]["route"~"^(subway|light_rail|monorail|train|tram)$"]->.b;
(.a;.b;);
out tags;`;
    try {
      const res = await fetch(OVERPASS, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q) });
      if (!res.ok) throw new Error(res.status);
      const d = await res.json();
      const seen = new Map();
      for (const e of d.elements) {
        const t = e.tags || {};
        const nm = t.ref || (t.name || '').split(/[:(]/)[0].trim();
        if (nm && !seen.has(nm)) seen.set(nm, { name: nm, color: /^#?[0-9a-f]{6}$/i.test(t.colour || '') ? (t.colour.startsWith('#') ? t.colour : '#' + t.colour) : '#5b6470' });
      }
      if (!box) return;
      box.innerHTML = seen.size
        ? `<div class="badges">${[...seen.values()].map(badge).join('')}</div><p class="muted small">노선도는 한국 도시철도만 제공돼요.</p>`
        : '<p class="muted">이 역의 노선 정보를 찾지 못했어요.</p>';
    } catch (e) {
      if (box) box.innerHTML = '<p class="muted">노선 정보를 불러오지 못했어요. 공개 지도 서버가 바쁠 수 있어요.</p>';
    }
  }

  /* ---------- 전체 노선도 ---------- */

  function setNetwork(on) {
    networkMode = on;
    const m = map();
    if (m.getLayer('rv-net-dim')) m.setLayoutProperty('rv-net-dim', 'visibility', on ? 'visible' : 'none');
    const st = m.getSource('rv-net-stations');
    if (st) st.setData(on ? stationFeatures() : { type: 'FeatureCollection', features: [] });
    if (!on) { closeSheet(); return; }
    loadMetro().then(() => {
      /* 지금 보이는 곳과 가장 가까운 도시권으로 맞춤 */
      const c = m.getCenter();
      const near = metro.lines.map((L, i) => {
        const pts = L.v.flat().map(ll);
        const d = Math.min(...pts.map((p) => distM(p, [c.lng, c.lat])));
        return { L, i, d, pts };
      }).filter((x) => x.d < 60000);
      const list = near.length ? near : metro.lines.map((L, i) => ({ L, i, pts: L.v.flat().map(ll) }));
      const all = list.flatMap((x) => x.pts).filter((p) => !near.length || distM(p, [c.lng, c.lat]) < 80000);
      const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
      m.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]],
        { padding: { top: 70, bottom: window.innerWidth < 700 ? Math.round(window.innerHeight * 0.45) : 40, left: window.innerWidth < 700 ? 20 : 470, right: 30 }, maxZoom: 13, duration: 900 });
      list.sort((a, b) => String(a.L.name).localeCompare(String(b.L.name), 'ko', { numeric: true }));
      openSheet(`<div class="kind"><span class="chip sub">전체 노선도</span></div>
        <h2>노선 ${list.length}개</h2>
        <p class="muted">노선을 누르면 역 목록이 나와요.</p>
        <div class="lines">${list.map(({ L, i }) => {
          const v = L.v.slice().sort((a, b) => b.length - a.length)[0];
          return `<button type="button" class="lineitem" data-line="${i}">${badge(L)}
            <span class="muted">${esc(metro.stations[v[0]][0])} ↔ ${esc(metro.stations[v[v.length - 1]][0])}</span></button>`;
        }).join('')}</div>
        <div class="actions"><button type="button" data-act="network-off">노선도 끄기</button></div>
        <p class="src">노선: © OpenStreetMap 기여자</p>`);
    });
  }

  function showLine(i) {
    const L = metro.lines[i];
    const pts = L.v.flat().map(ll);
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    map().fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]],
      { padding: { top: 70, bottom: window.innerWidth < 700 ? Math.round(window.innerHeight * 0.45) : 40, left: window.innerWidth < 700 ? 20 : 470, right: 30 }, maxZoom: 14, duration: 800 });
    openSheet(`<div class="kind"><span class="chip sub">노선</span></div>
      <h2>${esc(L.name)}</h2>
      ${L.v.slice().sort((a, b) => b.length - a.length).map((seq) => diagram({ ...L, v: [seq] }, -1).replace(/<section class="diag"/, '<section class="diag"')).join('')}
      <div class="actions"><button type="button" data-act="network">전체 노선도로</button><button type="button" data-act="network-off">노선도 끄기</button></div>`);
  }

  /* ---------- 버스 정류장 ---------- */

  async function showBusStop(name, lngLat) {
    openSheet(`<div class="kind"><span class="chip bus">버스 정류장</span></div>
      <h2>${esc(name || '이름 없는 정류장')}</h2>
      <div id="live" class="live"></div>
      <div id="busroutes"><p class="muted">정차하는 버스를 찾는 중…</p></div>
      <p class="src">노선: © OpenStreetMap 기여자</p>`);
    startBusLive(name, lngLat);
    const [lng, lat] = lngLat;
    const q = `[out:json][timeout:25];
(
  node(around:35,${lat},${lng})["highway"="bus_stop"];
  node(around:35,${lat},${lng})["public_transport"="platform"];
)->.s;
rel(bn.s)["type"="route"]["route"~"^(bus|trolleybus|minibus)$"];
out tags;`;
    try {
      const res = await fetch(OVERPASS, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q) });
      if (!res.ok) throw new Error(res.status);
      const data = await res.json();
      const seen = new Map();
      for (const el of data.elements) {
        const t = el.tags || {};
        const ref = t.ref || t.name;
        if (ref && !seen.has(ref)) seen.set(ref, t);
      }
      const list = [...seen.values()].sort((a, b) => String(a.ref || a.name).localeCompare(String(b.ref || b.name), 'ko', { numeric: true }));
      const box = $('busroutes');
      if (!box) return;
      box.innerHTML = list.length
        ? `<h3>정차하는 버스 ${list.length}개</h3><div class="buses">${list.map((t) =>
            `<span class="bb" style="--c:${esc(busColor(t))}" title="${esc(t.name || '')}">${esc(t.ref || t.name)}</span>`).join('')}</div>`
        : `<p class="muted">${cfg.proxy ? '지도 데이터에는 이 정류장의 노선이 없어요. 위 실시간 정보를 확인해 주세요.' : '이 정류장의 버스 노선이 지도 데이터에 없어요. 실시간 정보를 연결하면 표시돼요.'}</p>`;
    } catch (err) {
      const box = $('busroutes');
      if (box) box.innerHTML = '<p class="muted">버스 노선을 불러오지 못했어요. 공개 지도 서버가 바쁠 수 있어요.</p>';
    }
  }

  function busColor(t) {
    const c = t.colour || t.color;
    if (c && /^#?[0-9a-f]{6}$/i.test(c)) return c.startsWith('#') ? c : '#' + c;
    const ref = String(t.ref || '');
    if (/^N/.test(ref)) return '#263c96';
    if (/^9\d{3}$/.test(ref) || /^M/.test(ref)) return '#e60012';
    if (/^\d{4}$/.test(ref)) return '#53b332';
    if (/^\d{3}$/.test(ref)) return '#3d5bab';
    if (/^\d{1,2}$/.test(ref) || /[가-힣]/.test(ref)) return '#e3a600';
    return '#5b6470';
  }

  /* ---------- 실시간 (중계 서버가 설정됐을 때만) ---------- */

  function liveLoop(box, url, render) {
    clearInterval(liveTimer);
    if (!box) return;
    if (!cfg.proxy) { box.innerHTML = '<p class="muted small">실시간 도착 정보는 곧 연결돼요.</p>'; return; }
    const run = async () => {
      try {
        const res = await fetch(cfg.proxy + url);
        const data = await res.json();
        if (data.error) throw new Error(data.error);
        render(data.arrivals || []);
      } catch (e) {
        box.innerHTML = '<p class="muted small">실시간 정보를 불러오지 못했어요.</p>';
      }
    };
    run();
    liveTimer = setInterval(run, 30000);
  }

  function startSubwayLive(station) {
    const box = $('live');
    liveLoop(box, `/subway/arrival?station=${encodeURIComponent(station)}`, (list) => {
      if (!list.length) { box.innerHTML = '<p class="muted small">지금 들어오는 열차 정보가 없어요. (실시간은 수도권만)</p>'; return; }
      const color = (a) => (metro.lines.find((L) => L.name === a.lineName) || {}).color || '#7a8594';
      box.innerHTML = '<h3>실시간 도착</h3><ul class="arr">' + list.slice(0, 10).map((a) =>
        `<li><span class="lb" style="--c:${esc(color(a))}">${esc(a.lineName)}</span><span class="dir">${esc(a.direction)}</span><b>${esc(a.message)}</b></li>`).join('') + '</ul>';
    });
  }

  function startBusLive(name, lngLat) {
    const box = $('live');
    liveLoop(box, `/bus/arrival?lat=${lngLat[1]}&lng=${lngLat[0]}`, (list) => {
      box.innerHTML = list.length
        ? '<h3>실시간 도착</h3><ul class="arr">' + list.slice(0, 20).map((a) =>
            `<li><span class="bb" style="--c:${esc(busColor({ ref: a.route }))}">${esc(a.route)}</span><b>${esc(a.message)}</b>${a.second ? `<span class="dir">${esc(a.second)}</span>` : ''}</li>`).join('') + '</ul>'
        : '<p class="muted small">지금 들어오는 버스 정보가 없어요.</p>';
    });
  }

  /* ---------- 클릭 ---------- */

  (window.rvOnClick = window.rvOnClick || []).push((e) => {
    const m = map();
    const pt = e.point;
    const layers = ['rv-tr-station', 'rv-tr-station-label', 'rv-net-station', 'rv-net-station-label', 'rv-tr-bus', 'rv-tr-bus-label'].filter((id) => m.getLayer(id));
    const hits = m.queryRenderedFeatures([[pt.x - 10, pt.y - 10], [pt.x + 10, pt.y + 10]], { layers });
    if (!hits.length) return false;
    const f = hits.find((h) => h.layer.id.includes('station')) || hits[0];
    const p = f.properties;
    const pos = f.geometry.type === 'Point' ? f.geometry.coordinates : [e.lngLat.lng, e.lngLat.lat];
    const nm = p['name:ko'] || p.name;
    if (f.layer.id.includes('station')) showStation(nm, pos);
    else showBusStop(nm, pos);
    return true;
  });

  const c = $('tclose');
  if (c) c.addEventListener('click', () => { if (networkMode) setNetwork(false); else closeSheet(); });

  window.rvTransit = { showStation, setNetwork, loadMetro };
})();
