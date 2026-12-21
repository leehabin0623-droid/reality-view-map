/* 동 이름, 랜드마크, 역·정류장 표시 */
(() => {
  'use strict';

  const KO = ['coalesce', ['get', 'name:ko'], ['get', 'name'], ['get', 'name:latin']];
  const FONT = ['Noto Sans Regular'];
  const BOLD = ['Noto Sans Bold'];

  /* 대한민국 대략적인 경계: 이 안에서는 직접 만든 동 이름을 쓰고 지도 기본 동 이름은 숨김 */
  const KOREA = {
    type: 'Polygon',
    coordinates: [[[124.5, 33.0], [131.0, 33.0], [131.0, 38.65], [128.4, 38.65], [126.6, 37.78], [124.5, 37.9], [124.5, 33.0]]]
  };

  /* 랜드마크 종류: [OpenMapTiles poi class 목록, 색, 한글 분류] */
  const LANDMARKS = {
    park: { classes: ['park', 'garden', 'zoo', 'theme_park'], color: '#1e9e58', label: '공원' },
    culture: { classes: ['museum', 'art_gallery', 'theatre', 'castle', 'monument', 'attraction', 'library', 'cinema'], color: '#8e44ad', label: '문화·관광' },
    health: { classes: ['hospital'], color: '#e0393e', label: '병원' },
    stay: { classes: ['lodging'], color: '#e0569b', label: '숙박' },
    shop: { classes: ['shop', 'department_store', 'mall'], color: '#2b7de9', label: '쇼핑' },
    edu: { classes: ['college', 'stadium', 'town_hall'], color: '#6b7a8f', label: '시설' }
  };
  const LANDMARK_CLASSES = Object.values(LANDMARKS).flatMap((g) => g.classes);
  const colorExpr = ['match', ['get', 'class']];
  for (const g of Object.values(LANDMARKS)) colorExpr.push(g.classes, g.color);
  colorExpr.push('#6b7a8f');

  /* 큰 곳은 멀리서도, 작은 곳은 가까이서: rank가 낮을수록 중요 */
  const landmarkFilter = ['all',
    ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false],
    ['match', ['get', 'class'], LANDMARK_CLASSES, true, false],
    ['!', ['match', ['get', 'subclass'], ['clinic', 'convenience', 'supermarket', 'hairdresser', 'beauty', 'clothes', 'hostel', 'guest_house', 'motel', 'artwork', 'playground'], true, false]],
    ['case',
      ['==', ['get', 'class'], 'shop'], ['match', ['get', 'subclass'], ['department_store', 'mall'], true, false],
      true]
  ];

  const rankUnder = (n) => ['all', landmarkFilter, ['<=', ['coalesce', ['get', 'rank'], 99], n]];
  const landmarkByZoom = ['step', ['zoom'], rankUnder(3), 14, rankUnder(6), 15, rankUnder(15), 16, landmarkFilter];

  let placesData = null;
  async function loadPlaces() {
    if (placesData) return placesData;
    const res = await fetch('data/kr-places.json');
    const rows = await res.json();
    const T = { d: 'dong', g: 'gu', s: 'si', e: 'eup' };
    placesData = {
      type: 'FeatureCollection',
      features: rows.map(([n, t, x, y]) => ({ type: 'Feature', properties: { n, t: T[t] }, geometry: { type: 'Point', coordinates: [x, y] } }))
    };
    return placesData;
  }

  function firstSymbolId(map) {
    const l = map.getStyle().layers.find((x) => x.type === 'symbol');
    return l && l.id;
  }

  function apply(map, theme) {
    const dark = theme === 'dark';
    const src = window.rvVectorSource();
    const halo = dark ? '#15181d' : '#ffffff';
    const layers = map.getStyle().layers;

    /* 기본 스타일의 장소·역 아이콘은 우리 표시와 겹치니 걸러냄 */
    for (const l of layers) {
      if (l['source-layer'] === 'poi' && l.type === 'symbol') {
        const f = map.getFilter(l.id);
        map.setFilter(l.id, ['all', f || true,
          ['!', ['match', ['get', 'class'], [...LANDMARK_CLASSES, 'railway', 'bus'], true, false]]]);
      }
      if (l['source-layer'] === 'place' && l.type === 'symbol') {
        const f = map.getFilter(l.id);
        map.setFilter(l.id, ['all', f || true,
          ['any',
            ['!', ['match', ['get', 'class'], ['quarter', 'neighbourhood', 'suburb', 'borough', 'hamlet', 'village', 'town'], true, false]],
            ['!', ['within', KOREA]]]]);
      }
    }

    /* 동·구·시 이름 (한국) */
    loadPlaces().then((data) => {
      if (map.getSource('rv-kr-places')) return;
      map.addSource('rv-kr-places', { type: 'geojson', data });
      map.addLayer({
        id: 'rv-dong', type: 'symbol', source: 'rv-kr-places', minzoom: 12, maxzoom: 17,
        filter: ['match', ['get', 't'], ['dong', 'eup'], true, false],
        layout: {
          'text-field': ['get', 'n'], 'text-font': FONT,
          'text-size': ['interpolate', ['linear'], ['zoom'], 12, 11, 15, 13],
          'text-padding': 4, 'symbol-sort-key': 2
        },
        paint: { 'text-color': dark ? '#a9b2bd' : '#5d6670', 'text-halo-color': halo, 'text-halo-width': 1.4 }
      });
      map.addLayer({
        id: 'rv-gu', type: 'symbol', source: 'rv-kr-places', minzoom: 9.5, maxzoom: 14,
        filter: ['==', ['get', 't'], 'gu'],
        layout: {
          'text-field': ['get', 'n'], 'text-font': BOLD,
          'text-size': ['interpolate', ['linear'], ['zoom'], 10, 12, 13, 15], 'symbol-sort-key': 1
        },
        paint: { 'text-color': dark ? '#d4dae1' : '#3a4048', 'text-halo-color': halo, 'text-halo-width': 1.6 }
      });
    }).catch((e) => console.warn('동 이름 데이터를 못 불러왔어요', e));

    /* 랜드마크 */
    map.addLayer({
      id: 'rv-landmark-dot', type: 'circle', source: src, 'source-layer': 'poi', minzoom: 13,
      filter: landmarkByZoom,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 5, 17, 8],
        'circle-color': colorExpr, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5
      }
    });
    map.addLayer({
      id: 'rv-landmark', type: 'symbol', source: src, 'source-layer': 'poi', minzoom: 13,
      filter: landmarkByZoom,
      layout: {
        'text-field': KO, 'text-font': BOLD, 'text-size': 12.5,
        'text-anchor': 'left', 'text-offset': [0.9, 0], 'text-max-width': 8,
        'text-optional': true, 'symbol-sort-key': ['get', 'rank']
      },
      paint: { 'text-color': colorExpr, 'text-halo-color': halo, 'text-halo-width': 1.5 }
    });

    /* 버스 정류장: 확대 16부터 항상 표시 */
    map.addLayer({
      id: 'rv-tr-bus', type: 'circle', source: src, 'source-layer': 'poi', minzoom: 16,
      filter: ['==', ['get', 'class'], 'bus'],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 16, 5, 19, 8],
        'circle-color': '#1f6fe5', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2
      }
    });
    map.addLayer({
      id: 'rv-tr-bus-label', type: 'symbol', source: src, 'source-layer': 'poi', minzoom: 17,
      filter: ['==', ['get', 'class'], 'bus'],
      layout: {
        'text-field': KO, 'text-font': FONT, 'text-size': 11.5, 'text-anchor': 'top',
        'text-offset': [0, 0.8], 'text-optional': true, 'text-max-width': 7
      },
      paint: { 'text-color': '#1f5fbf', 'text-halo-color': halo, 'text-halo-width': 1.4 }
    });

    /* 지하철·기차역: 확대 12부터 항상 표시 (원은 겹쳐도 그림) */
    const stationFilter = ['all', ['==', ['get', 'class'], 'railway'],
      ['match', ['get', 'subclass'], ['station', 'subway', 'halt', 'tram_stop', 'light_rail'], true, false]];
    map.addLayer({
      id: 'rv-tr-station', type: 'circle', source: src, 'source-layer': 'poi', minzoom: 12,
      filter: stationFilter,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 4, 15, 7, 18, 9],
        'circle-color': '#ffffff', 'circle-stroke-color': dark ? '#dfe4ea' : '#2a2f36',
        'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 12, 1.5, 16, 2.5]
      }
    });
    map.addLayer({
      id: 'rv-tr-station-label', type: 'symbol', source: src, 'source-layer': 'poi', minzoom: 12.5,
      filter: stationFilter,
      layout: {
        'text-field': KO, 'text-font': BOLD,
        'text-size': ['interpolate', ['linear'], ['zoom'], 12.5, 11.5, 16, 14],
        'text-anchor': 'left', 'text-offset': [0.9, 0], 'text-optional': true,
        'symbol-sort-key': 0, 'text-max-width': 8
      },
      paint: { 'text-color': dark ? '#eef1f5' : '#1c2128', 'text-halo-color': halo, 'text-halo-width': 1.8 }
    });
  }

  (window.rvOnStyle = window.rvOnStyle || []).push(apply);
  window.rvLandmarks = LANDMARKS;
})();
