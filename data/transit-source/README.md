# 강동역 이동시간 기준의 공개 원자료

원자료를 변환하거나 줄바꿈을 바꾸지 않고 보관한다. CSV는 typed reader로 읽고, 식별자(앞자리 0 포함)는 문자열로 보존한다. scripts/build-gangdong-travel-baseline.cjs로 재생성한다. 앱 실행 중에는 원자료를 내려받거나 AI/API를 호출하지 않는다.

## 출처·버전

- 서울교통공사 역간거리 및 소요시간 — https://data.seoul.go.kr/dataList/OA-12034/A/1/datasetView.do / 2024-08-10
- 서울교통공사 역주소 및 전화번호 — https://data.seoul.go.kr/dataList/OA-12035/A/1/datasetView.do / 2025-03-18
- 공공데이터 기반 수도권 전철 가공 그래프 — https://github.com/minseok852/subway-etl/tree/9bccc10ddd2d850585dceb01c2c42ee41785cda1 / 9bccc10ddd2d850585dceb01c2c42ee41785cda1

가공 그래프의 station_nodes.csv와 station_edges.csv를 각각 output_station_nodes.csv/output_station_edges.csv로 보존했다. 서울교통공사·행정안전부 공개자료의 출처표시를 유지한다. subway-etl 작성자가 안내한 공공누리 제1유형의 가공자료이며, 코드의 MIT 허가는 데이터 출처표시를 대신하지 않는다. 원자료의 무료/이용허락 제한 없음 또는 출처표시 조건을 따른다.

## 원자료 무결성

- official-station-times.csv: 45e83a8cad99f70445e386d1f817a3159be679b8f4cba6f83faa5fbc63b47ded
- official-station-address.csv: 442fe16d2c7e93c458d1cf31df173d42e24b910b9a9a710ffe4ab0d65b13d5d2
- output_station_nodes.csv: da3f0a265562e18b510b1634168acc5753cde522d2a3f53978e91ea7d46f3918
- output_station_edges.csv: 7a1f814d980cc6b78ec747a15a7f3b6a5a13c83e395c66bd854cf55c1b55d5d3

## 계산과 한계

수도권 철도 801노드/1900간선에서 강동역까지 역방향 최단경로를 계산한다. 원 가공 그래프의 환승 가중치에 포함된 심리적 선호 페널티 180초는 실제 경과시간이 아니므로 제거한다. 도보 접근(역 주변 10분/동·구시 대표역 15분), 첫 대기는 노선별 배차 가정의 절반을 더하고 5분 단위로 반올림한다. 구시 대표값은 해당 연결 역의 중간값이다. 엄격한 문전 경로 대신 러프 생활권 기준이며 추가 중복 여유는 넣지 않는다. 평일 월수금은 같은 기준을 공유하며 요일별 실측 통계가 아니다.

5·8호선 인접 구간 72쌍을 서울교통공사 표준 운행시간과 대조했다. 최대 차이는 120초이며, 원자료의 시점과 표준/시간표 집계 방식 차이를 포함한다. 이것이 전체 경로 또는 도보 시간의 정확도를 보장하지 않는다.

v1에서 659개 역 주변 + 176개 동 대표권역을 작성했다. 아래 v2 정책이 이를 대체한다. 지번주소에 역이 위치한 동을 대표역에 연결한 예상값이며 동 전체의 모든 주소를 보장하지 않는다. 버스·급행·실시간 지연·모든 동의 경계를 포함하지 않는다. 45분 초과 예상은 거리 X로 확정하지 않고 검토로 남긴다. 자세한 계산 가정·출처·버전은 생성 JSON에 저장한다.


## 사용자 지도 우선 정책 (v2)

2026-12-07 사용자가 첨부한 지도 강조 구간은 소요분 계산보다 우선하는 이동 PASS 기준이다. 역113/동61/대략생활권10개를 MAP_APPROVED로 분리하며 실측 분을 채우지 않는다. 지도 해시와 정확한 구간 목록은 scripts/gangdong-approved-areas.cjs 및 생성 JSON approvedMap에 보관한다. 천호동·송파구·다산 등 대략 입력을 지원한다. 지도 밖은 예상864개(역659/동175/구시30)를 사용하고, 초과 또는 위치 불명은 검토다. 서울툭별시 오기와 을지로 7가 표기는 생성 과정에서만 정규화하며 원 CSV는 보존한다.
