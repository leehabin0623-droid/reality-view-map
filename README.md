# 리얼리티뷰 지도

테슬라 리얼리티뷰처럼, 전 세계 실제 도로와 인도를 실제 같은 3D로 보는 웹 지도입니다.

## 단계
1. 전 세계 지도와 도로·인도 선택 (지금)
2. 선택한 도로에서 3D 리얼리티뷰
3. 리얼리티뷰 길 안내
4. 동선 시뮬레이션
5. 지역별 데이트 코스 추천
6. 코스 동선 표시와 달려보기

## 실행
빌드가 필요 없습니다. 이 폴더를 아무 정적 웹 서버로 열면 됩니다. 예: `python3 -m http.server`

## 데이터와 라이브러리
- 지도 타일: [OpenFreeMap](https://openfreemap.org), 데이터 © [OpenStreetMap](https://www.openstreetmap.org/copyright) 기여자
- 검색: [Nominatim](https://nominatim.org) (OpenStreetMap)
- 지도 엔진: [MapLibre GL JS](https://maplibre.org) 5.24.1 (`vendor/`, BSD-3-Clause)

## 2단계: 리얼리티뷰 3D 화면

지도에서 도로나 인도를 고르고 "리얼리티뷰로 보기"를 누르면 열립니다.

- `reality.js`: 3D 화면, 카메라, 시간대(낮/노을/밤), 화질, 미니맵, 주변 차·보행자
- `rv/mvt.js`: OpenFreeMap 벡터 타일(z14) 해석
- `rv/tile.js`: 타일 → 건물, 도로, 차선, 인도, 가로수, 가로등, 녹지, 물 3D 변환
- `rv/nav.js`: 도로 그래프 위 이동과 갈림길 선택
- `rv/models.js`, `rv/textures.js`: 차·사람·나무 모델과 절차적 질감 (사진 없음)
- `vendor/three/`: three.js 0.187.0 (MIT)

조작(차 없이 자유 이동): 마우스로 끌면 이동, 오른쪽 버튼(또는 Ctrl)+끌기로 회전·기울이기, 휠로 확대, 더블클릭으로 다가가기, W A S D·방향키로 걷기. 터치는 한 손가락 이동, 두 손가락 확대·회전, 두 손가락 위아래로 기울이기, 두 번 탭으로 다가가기. 카메라는 건물 벽을 뚫지 않습니다. 미니맵을 누르면 그 위치로 이동합니다.
