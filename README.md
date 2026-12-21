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
