// 타일 만들기 일꾼 (Web Worker): 지도 조각을 받아(fetch) 풀고(decodeTile) 거리를 만들어(buildTile) 숫자 배열로 돌려보내요.
// 화면을 그리는 쪽은 그동안 멈추지 않아요. 돌려받은 것은 reality.js 가 rv/tilecodec.js 로 다시 세워요.
import { decodeTile } from './mvt.js?v=27';
import { buildTile } from './tile.js?v=27';
import { packTile } from './tilecodec.js?v=27';

let M = null; // 재질 이름 나무 (진짜 재질은 화면 쪽에만 있어요)
let gotM;
const mReady = new Promise((r) => (gotM = r));
const CANCEL = new Set(); // 화면 쪽이 그만두라고 한 일 (다른 도로를 눌렀을 때)

self.onmessage = (e) => {
  const d = e.data;
  if (d.type === 'init') {
    if (!M) { M = d.M; gotM(); }
  } else if (d.type === 'build') {
    run(d);
  } else if (d.type === 'cancel') {
    for (const id of d.ids) CANCEL.add(id);
  }
};
function cancelled(d) {
  if (!CANCEL.has(d.id)) return false;
  CANCEL.delete(d.id);
  self.postMessage({ id: d.id, error: 'cancelled' });
  return true;
}

// 타일 주소: 화면 쪽이 알려 주거나, 타일 목록(TileJSON)에서 한 번 찾아요
let TPL = null;
async function tileUrl(d) {
  if (d.url) return d.url;
  if (!TPL) TPL = fetch(d.tj).then((r) => r.json()).then((j) => j.tiles[0]).catch(() => d.fb);
  return (await TPL).replace('{z}', d.z).replace('{x}', d.tx).replace('{y}', d.ty);
}
async function getBuf(d) {
  if (d.buf) return d.buf;
  const res = await fetch(await tileUrl(d));
  if (!res.ok) throw new Error('타일 ' + res.status);
  let buf = new Uint8Array(await res.arrayBuffer());
  if (buf[0] === 0x1f && buf[1] === 0x8b && typeof DecompressionStream !== 'undefined') {
    const ds = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
    buf = new Uint8Array(await new Response(ds).arrayBuffer());
  }
  return buf;
}

async function run(d) {
  try {
    const t0 = performance.now();
    const buf = await getBuf(d);
    if (cancelled(d)) return;
    const tf = performance.now();
    const data = decodeTile(buf, new Set(d.want));
    const t1 = performance.now();
    if (!M) await mReady; // 이름표를 아직 못 받았으면 기다려요 (받기·풀기는 그 전에 해 둬요)
    await new Promise((r) => setTimeout(r, 0)); // 그사이 온 '그만두기'를 먼저 읽어요
    if (cancelled(d)) return;
    const tw = performance.now();
    const res = buildTile(data, d.z, d.tx, d.ty, d.O, M);
    const t2 = performance.now();
    const { msg, transfer } = packTile(res);
    msg.id = d.id;
    // 걸린 시간: 풀기, 만들기, 싸기, 받기, 이름표 기다리기
    msg.ms = [Math.round(t1 - tf), Math.round(t2 - tw), Math.round(performance.now() - t2), Math.round(tf - t0), Math.round(tw - t1)];
    self.postMessage(msg, transfer);
  } catch (err) {
    self.postMessage({ id: d.id, error: String((err && err.stack) || err) });
  }
}

self.postMessage({ ready: true });
