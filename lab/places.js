// 비교 시험에 쓰는 장소 (위도, 경도, 바라보는 방위)
window.RV_PLACES = {
  gangnam: { name: '강남역 (서울)', lat: 37.49795, lng: 127.02760, heading: 20 },
  shibuya: { name: '시부야 스크램블 (도쿄)', lat: 35.65952, lng: 139.70056, heading: 300 },
  times: { name: '타임스스퀘어 (뉴욕)', lat: 40.75800, lng: -73.98550, heading: 30 }
};
// 시점: 뒤로 떨어진 거리(m), 높이(m), 내려다보는 각(도)
window.RV_VIEWS = {
  street: { name: '거리 눈높이', back: 25, up: 4, pitch: -6 },
  tesla: { name: '차 위 뒤쪽', back: 70, up: 40, pitch: -28 },
  air: { name: '비스듬히 위', back: 300, up: 260, pitch: -40 }
};
