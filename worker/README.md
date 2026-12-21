# 실시간 정보 중계 서버 (Cloudflare Worker)

지도 웹페이지가 버스·지하철 실시간 정보를 받을 때 거치는 작은 서버예요. API 키를 숨기고, https 페이지에서 http API를 부를 수 있게 해 줘요.

## 배포 (대시보드에서, 5분)
1. https://dash.cloudflare.com 로그인 → Workers & Pages → Create → Worker → 이름 `rv-proxy` → Deploy
2. Edit code를 눌러 기존 코드를 지우고 `worker.js` 내용을 붙여넣은 뒤 Deploy
3. Worker의 Settings → Variables and Secrets → Add
   - `SEOUL_SUBWAY_KEY` (Secret): 서울 열린데이터광장 실시간 지하철 인증키
   - `DATA_GO_KR_KEY` (Secret): 공공데이터포털 일반 인증키 (Decoding)
4. Worker 주소(예: `https://rv-proxy.이름.workers.dev`)를 저장소의 `config.js` `proxy`에 넣기

## 확인
- `https://rv-proxy.이름.workers.dev/subway/arrival?station=강남`
- `https://rv-proxy.이름.workers.dev/bus/arrival?lat=37.4979&lng=127.0276`
