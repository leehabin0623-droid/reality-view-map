/*
 * 리얼리티뷰 지도 실시간 정보 중계 서버 (Cloudflare Worker)
 * 비밀값(Settings > Variables and Secrets):
 *   SEOUL_SUBWAY_KEY : 서울 열린데이터광장 실시간 지하철 인증키
 *   DATA_GO_KR_KEY   : 공공데이터포털 일반 인증키 (Decoding)
 */
const ALLOWED_ORIGINS = [
  'https://leehabin0623-droid.github.io',
  'http://localhost:8765',
  'http://127.0.0.1:8765'
];

const SUBWAY_IDS = {
  1001: '1', 1002: '2', 1003: '3', 1004: '4', 1005: '5', 1006: '6', 1007: '7', 1008: '8', 1009: '9',
  1061: '경의중앙', 1063: '경의중앙', 1065: '공항', 1067: '경춘', 1075: '수인분당', 1077: '신분당',
  1081: '경강', 1092: '우이신설', 1093: '서해', 1094: '신림', 1032: 'GTX-A'
};
const lineNameOf = (ref) => (/^\d$/.test(ref) ? ref + '호선' : ref + (ref.startsWith('GTX') ? '' : '선'));

export default {
  async fetch(req, env, ctx) {
    const origin = req.headers.get('Origin') || '';
    const cors = {
      'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Vary': 'Origin'
    };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const url = new URL(req.url);
    try {
      let body;
      if (url.pathname === '/subway/arrival') body = await subway(url, env);
      else if (url.pathname === '/bus/arrival') body = await bus(url, env);
      else return json({ error: 'not found' }, 404, cors);
      return json(body, 200, { ...cors, 'Cache-Control': 'public, max-age=15' });
    } catch (e) {
      return json({ error: String(e.message || e) }, 502, cors);
    }
  }
};

function json(obj, status, headers) {
  return new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers } });
}

async function getJson(u) {
  const r = await fetch(u, { cf: { cacheTtl: 15 } });
  const t = await r.text();
  try { return JSON.parse(t); } catch { throw new Error('upstream returned non-JSON: ' + t.slice(0, 120)); }
}

/* 서울 실시간 지하철 도착 */
async function subway(url, env) {
  const station = (url.searchParams.get('station') || '').replace(/역$/, '').trim();
  if (!station) throw new Error('station required');
  if (!env.SEOUL_SUBWAY_KEY) throw new Error('SEOUL_SUBWAY_KEY missing');
  const u = `http://swopenapi.seoul.go.kr/api/subway/${encodeURIComponent(env.SEOUL_SUBWAY_KEY)}/json/realtimeStationArrival/0/30/${encodeURIComponent(station)}`;
  const d = await getJson(u);
  const list = d.realtimeArrivalList || [];
  return {
    station,
    arrivals: list.map((a) => {
      const ref = SUBWAY_IDS[a.subwayId] || '';
      return {
        line: ref,
        lineName: ref ? lineNameOf(ref) : String(a.subwayId),
        direction: a.trainLineNm || '',
        message: a.arvlMsg2 || '',
        seconds: Number(a.barvlDt) || null
      };
    })
  };
}

/* 버스 도착: 서울은 서울시 API, 그 밖은 국토교통부 TAGO */
async function bus(url, env) {
  const lat = Number(url.searchParams.get('lat'));
  const lng = Number(url.searchParams.get('lng'));
  if (!isFinite(lat) || !isFinite(lng)) throw new Error('lat,lng required');
  if (!env.DATA_GO_KR_KEY) throw new Error('DATA_GO_KR_KEY missing');
  // Encoding 키(%가 들어 있음)를 넣어도 되도록 한 번 풀어서 다시 인코딩
  let raw = env.DATA_GO_KR_KEY.trim();
  if (raw.includes('%')) { try { raw = decodeURIComponent(raw); } catch (e) { /* 그대로 사용 */ } }
  const key = encodeURIComponent(raw);

  // 1) 서울
  try {
    const near = await getJson(`http://ws.bus.go.kr/api/rest/stationinfo/getStationByPos?serviceKey=${key}&tmX=${lng}&tmY=${lat}&radius=80&resultType=json`);
    const items = near?.msgBody?.itemList || [];
    if (items.length) {
      items.sort((a, b) => Number(a.dist) - Number(b.dist));
      const st = items[0];
      const arr = await getJson(`http://ws.bus.go.kr/api/rest/stationinfo/getStationByUid?serviceKey=${key}&arsId=${encodeURIComponent(st.arsId)}&resultType=json`);
      const list = arr?.msgBody?.itemList || [];
      return {
        source: 'seoul', stop: st.stationNm, arsId: st.arsId,
        arrivals: list.map((b) => ({ route: b.rtNm, message: b.arrmsg1, second: b.arrmsg2 }))
      };
    }
  } catch (e) { /* 서울 밖이면 아래로 */ }

  // 2) TAGO (전국 참여 도시)
  const base = 'https://apis.data.go.kr/1613000';
  const near = await getJson(`${base}/BusSttnInfoInqireService/getCrdntPrxmtSttnList?serviceKey=${key}&gpsLati=${lat}&gpsLong=${lng}&numOfRows=5&_type=json`);
  let stops = near?.response?.body?.items?.item || [];
  if (!Array.isArray(stops)) stops = [stops];
  if (!stops.length) return { source: 'tago', arrivals: [] };
  const st = stops[0];
  const arr = await getJson(`${base}/ArvlInfoInqireService/getSttnAcctoArvlPrearngeInfoList?serviceKey=${key}&cityCode=${st.citycode}&nodeId=${encodeURIComponent(st.nodeid)}&numOfRows=50&_type=json`);
  let list = arr?.response?.body?.items?.item || [];
  if (!Array.isArray(list)) list = [list];
  list.sort((a, b) => Number(a.arrtime) - Number(b.arrtime));
  return {
    source: 'tago', stop: st.nodenm,
    arrivals: list.map((b) => ({
      route: String(b.routeno),
      message: Number(b.arrtime) < 60 ? '곧 도착' : `${Math.round(Number(b.arrtime) / 60)}분 후`,
      second: b.arrprevstationcnt != null ? `${b.arrprevstationcnt}정거장 전` : ''
    }))
  };
}
