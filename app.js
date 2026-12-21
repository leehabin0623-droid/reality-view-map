/* 리얼리티뷰 지도 - 1단계: 전 세계 지도와 도로·인도 선택 */
(() => {
  'use strict';

  const STYLES = {
    light: 'https://tiles.openfreemap.org/styles/liberty',
    dark: 'https://tiles.openfreemap.org/styles/dark'
  };
  const PICK_MIN_ZOOM = 14.5;

  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;

  let theme = 'light';
  try { theme = localStorage.getItem('rv-theme') || 'light'; } catch (e) { /* 저장소 없음 */ }
  root.dataset.theme = theme;

  const map = new maplibregl.Map({
    container: 'map',
    style: STYLES[theme],
    center: [126.9784, 37.5665],
    zoom: 12,
    hash: 'map',
    maxPitch: 75,
    attributionControl: { compact: true }
  });
  window.rvMap = map;

  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
  const geo = new maplibregl.GeolocateControl({
    positionOptions: { enableHighAccuracy: true },
    trackUserLocation: false,
    fitBoundsOptions: { maxZoom: 17 }
  });
  geo.on('geolocate', (p) => { window.rvMyPos = [p.coords.longitude, p.coords.latitude]; });
  map.addControl(geo, 'bottom-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');

  /* ---------- 스타일 손보기: 한글 지명, 3D 건물, 선택 강조 ---------- */

  const vectorSourceId = () => {
    const s = map.getStyle().sources;
    return Object.keys(s).find((k) => s[k].type === 'vector');
  };

  function localizeLabels() {
    for (const layer of map.getStyle().layers) {
      if (layer.type !== 'symbol') continue;
      const tf = map.getLayoutProperty(layer.id, 'text-field');
      if (!tf || !JSON.stringify(tf).includes('name')) continue;
      map.setLayoutProperty(layer.id, 'text-field', [
        'coalesce', ['get', 'name:ko'], ['get', 'name'], ['get', 'name:latin']
      ]);
    }
  }

  function ensure3DBuildings() {
    const layers = map.getStyle().layers;
    if (layers.some((l) => l.type === 'fill-extrusion')) return;
    const src = vectorSourceId();
    if (!src) return;
    const firstSymbol = layers.find((l) => l.type === 'symbol');
    map.addLayer({
      id: 'rv-buildings-3d',
      type: 'fill-extrusion',
      source: src,
      'source-layer': 'building',
      minzoom: 14,
      paint: {
        'fill-extrusion-color': theme === 'dark' ? '#2a2f38' : '#e3e0da',
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': 0.85
      }
    }, firstSymbol && firstSymbol.id);
  }

  function addSelectionLayers() {
    if (map.getSource('rv-sel')) return;
    map.addSource('rv-sel', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({
      id: 'rv-sel-glow', type: 'line', source: 'rv-sel',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': 16, 'line-opacity': 0.25, 'line-blur': 4 }
    });
    map.addLayer({
      id: 'rv-sel-line', type: 'line', source: 'rv-sel',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': 6 }
    });
    map.addLayer({
      id: 'rv-sel-pin', type: 'circle', source: 'rv-sel',
      filter: ['==', ['geometry-type'], 'Point'],
      paint: { 'circle-radius': 7, 'circle-color': '#fff', 'circle-stroke-width': 4, 'circle-stroke-color': ['get', 'color'] }
    });
  }

  map.on('style.load', () => {
    localizeLabels();
    ensure3DBuildings();
    addSelectionLayers();
    if (selection) drawSelection(selection);
    for (const f of window.rvOnStyle || []) {
      try { f(map, theme); } catch (err) { console.error(err); }
    }
  });
  window.rvVectorSource = vectorSourceId;
  window.rvHideRoadSheet = () => clearSelection();

  /* ---------- 도로·인도 분류 ---------- */

  const CLASS_KO = {
    motorway: '고속도로', trunk: '간선도로', primary: '주요 도로', secondary: '보조 간선도로',
    tertiary: '지방도로', minor: '일반 도로', service: '진입로·서비스 도로', track: '비포장 길',
    raceway: '경주로', busway: '버스 전용도로', bus_guideway: '버스 전용도로',
    path: '보행로', pedestrian: '보행자 거리'
  };
  const SUB_KO = {
    footway: '인도·보행로', sidewalk: '인도', steps: '계단', cycleway: '자전거길',
    pedestrian: '보행자 거리', path: '산책로', bridleway: '승마로', crossing: '횡단보도',
    living_street: '생활도로', residential: '주택가 도로', unclassified: '일반 도로'
  };
  const SKIP = new Set(['rail', 'transit', 'ferry', 'aerialway', 'bus_guideway_rail']);
  const WALK_SUB = new Set(['footway', 'sidewalk', 'steps', 'pedestrian', 'path', 'crossing', 'bridleway']);

  const isWalk = (p) => p.class === 'path' || p.class === 'pedestrian' || WALK_SUB.has(p.subclass);

  /* ---------- 거리 계산 (화면 픽셀) ---------- */

  function distToSeg(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = dx * dx + dy * dy;
    let t = len ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len : 0;
    t = Math.max(0, Math.min(1, t));
    const x = a.x + t * dx, y = a.y + t * dy;
    return { d: Math.hypot(p.x - x, p.y - y), x, y };
  }

  function lines(geom) {
    if (geom.type === 'LineString') return [geom.coordinates];
    if (geom.type === 'MultiLineString') return geom.coordinates;
    return [];
  }

  function nearestOnGeometry(geom, pt) {
    let best = { d: Infinity };
    for (const line of lines(geom)) {
      for (let i = 1; i < line.length; i++) {
        const r = distToSeg(pt, map.project(line[i - 1]), map.project(line[i]));
        if (r.d < best.d) best = r;
      }
    }
    return best;
  }

  /* ---------- 선택 ---------- */

  let selection = null;

  function drawSelection(sel) {
    const src = map.getSource('rv-sel');
    if (!src) return;
    const color = sel.walk ? '#14b37d' : '#2f7bff';
    src.setData({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: { color }, geometry: sel.geometry },
        { type: 'Feature', properties: { color }, geometry: { type: 'Point', coordinates: sel.lngLat } }
      ]
    });
  }

  function clearSelection() {
    selection = null;
    window.rvSelection = null;
    const src = map.getSource('rv-sel');
    if (src) src.setData({ type: 'FeatureCollection', features: [] });
    $('sheet').hidden = true;
  }

  function findName(pt) {
    const src = vectorSourceId();
    if (!src) return '';
    let best = { d: 40, name: '' };
    const feats = map.querySourceFeatures(src, { sourceLayer: 'transportation_name' });
    for (const f of feats) {
      const p = f.properties;
      const name = p['name:ko'] || p.name;
      if (!name) continue;
      const r = nearestOnGeometry(f.geometry, pt);
      if (r.d < best.d) best = { d: r.d, name, ref: p.ref };
    }
    return best.name;
  }

  function pick(e) {
    for (const h of window.rvOnClick || []) {
      const r = h(e);
      if (r === 'keep') return;
      if (r) { clearSelection(); return; }
    }
    if (map.getZoom() < PICK_MIN_ZOOM) {
      toast('도로를 고르려면 조금 더 확대해 주세요');
      return;
    }
    const pt = e.point;
    const box = [[pt.x - 14, pt.y - 14], [pt.x + 14, pt.y + 14]];
    const feats = map.queryRenderedFeatures(box).filter((f) =>
      f.sourceLayer === 'transportation' && !SKIP.has(f.properties.class) &&
      (f.geometry.type === 'LineString' || f.geometry.type === 'MultiLineString'));
    if (!feats.length) { clearSelection(); return; }

    let best = null;
    for (const f of feats) {
      const r = nearestOnGeometry(f.geometry, pt);
      if (!best || r.d < best.r.d) best = { f, r };
    }
    const p = best.f.properties;
    const snapped = map.unproject([best.r.x, best.r.y]);
    const walk = isWalk(p);
    const name = findName(pt);

    selection = {
      walk,
      cls: p.class,
      subclass: p.subclass || '',
      name,
      oneway: p.oneway === 1,
      brunnel: p.brunnel || '',
      surface: p.surface || '',
      geometry: best.f.geometry,
      lngLat: [snapped.lng, snapped.lat]
    };
    window.rvSelection = selection;
    drawSelection(selection);
    showSheet(selection);
    $('hint').classList.add('off');
  }

  function showSheet(s) {
    const kind = $('kind');
    kind.textContent = s.walk ? '인도' : '차도';
    kind.className = s.walk ? 'walk' : '';
    $('cls').textContent = SUB_KO[s.subclass] || CLASS_KO[s.cls] || s.cls;
    $('name').textContent = s.walk
      ? (s.name ? `${s.name} 옆 ${SUB_KO[s.subclass] === '계단' ? '계단' : '보행로'}` : '이름 없는 보행로')
      : (s.name || '이름 없는 도로');
    const bits = [];
    if (s.oneway) bits.push('일방통행');
    if (s.brunnel === 'bridge') bits.push('다리');
    if (s.brunnel === 'tunnel') bits.push('터널');
    if (s.surface === 'unpaved') bits.push('비포장');
    bits.push(`${s.lngLat[1].toFixed(5)}, ${s.lngLat[0].toFixed(5)}`);
    $('meta').textContent = bits.join(' · ');
    $('rv').disabled = typeof window.openRealityView !== 'function';
    $('note').textContent = $('rv').disabled
      ? '리얼리티뷰 화면은 다음 단계에서 연결돼요. 지금은 도로 선택까지 동작해요.'
      : '';
    if (window.rvCloseTransit) window.rvCloseTransit();
    $('sheet').hidden = false;
  }

  map.on('click', pick);
  $('close').addEventListener('click', clearSelection);
  $('rv').addEventListener('click', () => {
    if (selection && typeof window.openRealityView === 'function') window.openRealityView(selection);
  });

  /* 손가락 위치에 맞춰 도로 위에서 커서 바꾸기 */
  map.on('mousemove', (e) => {
    if (map.getZoom() < PICK_MIN_ZOOM) { map.getCanvas().style.cursor = ''; return; }
    const pt = e.point;
    const hit = map.queryRenderedFeatures([[pt.x - 6, pt.y - 6], [pt.x + 6, pt.y + 6]])
      .some((f) => (f.sourceLayer === 'transportation' && !SKIP.has(f.properties.class)) ||
        (f.layer && f.layer.id.startsWith('rv-tr-')));
    map.getCanvas().style.cursor = hit ? 'pointer' : '';
  });

  /* ---------- 안내 문구 ---------- */

  let toastTimer = 0;
  function toast(msg) {
    const h = $('hint');
    h.textContent = msg;
    h.classList.remove('off');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      h.textContent = '도로나 인도를 누르면 리얼리티뷰로 볼 수 있어요';
      if (selection) h.classList.add('off');
    }, 2500);
  }

  /* ---------- 검색 (OpenStreetMap Nominatim) ---------- */

  const results = $('results');
  let searching = false;

  $('search').addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = $('q').value.trim();
    if (!q || searching) return;
    searching = true;
    results.hidden = false;
    results.innerHTML = '<li class="empty">찾는 중…</li>';
    try {
      const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&accept-language=ko&q=' + encodeURIComponent(q);
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(res.status);
      const items = await res.json();
      renderResults(items);
    } catch (err) {
      results.innerHTML = '<li class="empty">검색에 실패했어요. 잠시 후 다시 해 주세요.</li>';
    } finally {
      searching = false;
    }
  });

  function renderResults(items) {
    results.textContent = '';
    if (!items.length) {
      results.innerHTML = '<li class="empty">결과가 없어요</li>';
      return;
    }
    for (const it of items) {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      const t = document.createElement('b');
      t.textContent = it.name || it.display_name.split(',')[0];
      const s = document.createElement('small');
      s.textContent = it.display_name;
      b.append(t, s);
      b.addEventListener('click', () => {
        results.hidden = true;
        const bb = it.boundingbox && it.boundingbox.map(Number);
        if (bb && (bb[1] - bb[0]) > 0.01) {
          map.fitBounds([[bb[2], bb[0]], [bb[3], bb[1]]], { padding: 60, maxZoom: 16 });
        } else {
          map.flyTo({ center: [Number(it.lon), Number(it.lat)], zoom: 16.5 });
        }
      });
      li.append(b);
      results.append(li);
    }
  }

  $('q').addEventListener('focus', () => { if (results.children.length) results.hidden = false; });
  map.on('movestart', () => { results.hidden = true; });

  /* ---------- 테마와 3D ---------- */

  $('theme').addEventListener('click', () => {
    theme = theme === 'dark' ? 'light' : 'dark';
    root.dataset.theme = theme;
    try { localStorage.setItem('rv-theme', theme); } catch (e) { /* 무시 */ }
    map.setStyle(STYLES[theme]);
  });

  const tilt = $('tilt');
  const syncTilt = () => tilt.setAttribute('aria-pressed', String(map.getPitch() > 20));
  tilt.addEventListener('click', () => {
    const up = map.getPitch() <= 20;
    map.easeTo({ pitch: up ? 60 : 0, zoom: up ? Math.max(map.getZoom(), 16) : map.getZoom(), duration: 800 });
  });
  map.on('pitchend', syncTilt);
  map.on('load', syncTilt);
})();
