// 타일 만들기 일꾼 (Web Worker): 지도 조각을 풀고(decodeTile) 거리를 만들어(buildTile) 숫자 배열로 돌려보내요.
// 화면을 그리는 쪽은 그동안 멈추지 않아요. 돌려받은 것은 reality.js 가 rv/tilecodec.js 로 다시 세워요.
import { decodeTile } from './mvt.js?v=20';
import { buildTile } from './tile.js?v=20';
import { packTile } from './tilecodec.js?v=20';

let M = null; // 재질 이름 나무 (진짜 재질은 화면 쪽에만 있어요)
const waiting = [];

self.onmessage = (e) => {
  const d = e.data;
  if (d.type === 'init') {
    M = d.M;
    while (waiting.length) run(waiting.shift());
  } else if (d.type === 'build') {
    if (M) run(d); else waiting.push(d);
  }
};

function run(d) {
  try {
    const t0 = performance.now();
    const data = decodeTile(d.buf, new Set(d.want));
    const t1 = performance.now();
    const res = buildTile(data, d.z, d.tx, d.ty, d.O, M);
    const t2 = performance.now();
    const { msg, transfer } = packTile(res);
    msg.id = d.id;
    msg.ms = [Math.round(t1 - t0), Math.round(t2 - t1), Math.round(performance.now() - t2)];
    self.postMessage(msg, transfer);
  } catch (err) {
    self.postMessage({ id: d.id, error: String((err && err.stack) || err) });
  }
}

self.postMessage({ ready: true });
