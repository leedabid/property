# 아파트 찾기

조건을 고르면 서울·경기 아파트를 카카오맵 위에 점수로 보여 주는 웹앱입니다. 서버가 없고, 빌드 과정도 없습니다. 이 폴더를 그대로 올리면 동작합니다.

- 카카오 JavaScript 키는 코드에 넣지 않습니다. 앱을 처음 열 때 입력하고, 그 브라우저에만 저장됩니다.
- 카카오에서 받은 시설 개수와 검색 결과(장소 이름, 좌표)는 저장하지 않습니다. 직장은 사용자가 지도에서 누른 자리와 직접 적은 이름만 저장합니다.
- 개인 기록(관심 단지, 가격, 메모, 자금 계산에 적은 값)은 브라우저에만 저장됩니다.

## 파일

- `index.html`, `app.js`, `app.css`, `sw.js`: 앱
- `data/index.json`: 시·군·구와 동 목록, `data/search.json`: 검색용, `data/<코드>.json`: 시·군·구별 단지, `data/<코드>.b.json`: 동 경계
- `tools/match_more.py`: 한국부동산원 자료에 못 붙인 단지를 이웃 단지의 법정동으로 한 번 더 찾음. `--write` 없이 돌리면 정확도만 잼
- `tools/match_place.py`: 그래도 못 붙인 단지를 주변 장소의 주소로 알아낸 지번 위치, 이름, 동 수로 찾음. K-apt 단지 기본정보 파일을 함께 주면 새 아파트와 임대 단지도 찾음. `match_more.py` 다음에 더 찾는 곳이 없을 때까지(두 번쯤) 돌리고, 끝나면 `data/index.json`의 `ver`를 바꿈
- `tools/add_missing.py`: 지도에 아파트 건물만 있고 이름이 없어 빠진 단지를 한국부동산원 목록과 주변 장소의 주소로 찾아 넣음. `match_place.py` 다음에 실행하고, `--write` 없이 돌리면 이미 있는 단지를 가리고 다시 찾아 정확도를 잼
- `tools/households.py`: 한 단지가 A·B단지, 분양·임대, 동 번호별로 나뉘어 등록돼 세대수가 일부만 들어간 곳을 `tools/households.tsv`(한국부동산원)와 `tools/kapt.tsv`(K-apt, 임대 동 포함)대로 바로잡음. 자료를 다시 만들 때 `match_deals.py` 다음, 맨 마지막에 실행
- `tools/add_osm.py`: 나중에 OpenStreetMap 에 새로 그려진 단지를 더하고 자리나 지번이 틀린 단지를 고침. 목록은 `tools/osm_added.tsv`. `households.py` 다음, `nosale.py` 앞에 실행하고, `--write` 없이 돌리면 이미 있는 단지의 거리를 다시 재서 자료와 견줌
- `tools/nosale.py`: 단지 전체가 임대이거나 공무원 임대, 사택이라 매매로 살 수 없는 단지를 K-apt 단지 기본정보로 찾아 `data/nosale.json`에 적음. `households.py` 다음에 실행. 앱은 이 단지를 순위에서 빼고 이유를 보여 줌
- `tools/alias.py`: 실거래로 신고된 이름이 앱 이름과 많이 다른 단지(이름을 바꾼 곳, 마을 이름으로 불리는 곳)를 `data/alias.json`에 적고, 틀린 단지 이름을 바로잡음. `nosale.py` 다음에 실행. 앱은 이 이름으로도 찾고 단지 화면에 알려 줌
- `tools/`: 자료를 다시 만드는 스크립트
- `tests/`: 앱을 폰 크기 브라우저로 열어 끝까지 눌러 보는 시험. `git fetch origin prices && node tests/run.js` (Playwright 필요), 아무렇게나 눌러 보는 시험은 `node tests/monkey.js`. 카카오맵은 흉내 낸 것이라 실제 지도는 폰에서 확인해야 함

## 자료 다시 만들기

`tools/fetch.py`로 Overture Maps 자료를, AWS 공개 저장소에서 Copernicus DEM을 받은 뒤 `python tools/build_data.py <받은 폴더> data`를 실행합니다. 이어서 `python tools/build_dong.py <받은 폴더> data`로 동 경계를 만듭니다. `build_data.py`가 `data/`를 비우므로 순서를 지켜야 합니다.

경계가 공개되지 않은 동은 단지를 나눈 규칙을 넓이로 바꾼 대략적인 범위이고, 앱에서 점선으로 그립니다.

## 실거래가 매일 받기

`.github/workflows/prices.yml`이 매일 새벽 3시 17분(한국 시각, 몇 시간 늦어질 수 있음)에 `tools/prices.py`로 국토교통부 실거래가를 받아 `prices` 브랜치에 올리고, 앱은 그 파일을 읽습니다. 저장소 비밀값 `DATA_GO_KR_KEY`에 공공데이터포털 일반 인증키가 필요합니다. 단지는 `data/link.json`의 지번으로 찾습니다.

`p/<코드>.json`에는 면적별 1년 거래 요약, `d/<코드>.json`에는 받아 둔 기간의 모든 거래가 있습니다. 옛 거래는 여러 날에 나눠 받아 3년치까지 채우고, 모든 구가 빈 달 없이 찬 만큼만 씁니다. 거래 하나는 `[계약일, 만원, 층, 직거래면 1, 전용㎡]`입니다. 앱은 면적마다 가장 최근 거래에서 90일 안에 있는 최근 거래(최대 5건)의 가운데값을 대표 가격으로 씁니다. 직거래는 뺍니다. 추천, 가격 조건, 비교 화면이 모두 이 값을 씁니다. 비교 화면은 전용 3㎡ 안쪽을 같은 넓이로 보고 견줍니다. 전용·공급, ㎡·평은 비교 화면과 단지의 실거래 탭에서 바꾸며 선택은 함께 기억합니다. 

## 새 버전 알리기

폰은 앱을 다시 열어도 뒤에 남은 옛 화면을 그대로 보여 줄 때가 많다. 그래서 앱으로 돌아올 때, 열고 6초 뒤, 켜 둔 동안 10분마다 서버의 `app.js` ETag 를 본다. 바뀌었으면 보던 자리에서 새로 열고, 누르거나 적던 중이면 "새 버전이 나왔어요" 단추를 띄운다. 지금 버전은 `sw.js`가 `app.js` 앞에 붙여 준다. 버전 번호를 손으로 고칠 필요는 없다.

## 공급면적 찾기

`.github/workflows/areas.yml`이 `tools/areas.py`로 국토교통부 건축물대장에서 실거래에 나온 전용면적마다 공급면적(전용 + 주거공용)을 찾아 `areas` 브랜치에 올립니다. 같은 인증키로 [건축물대장정보 서비스](https://www.data.go.kr/data/15134735/openapi.do) 활용신청이 필요합니다. 정부 서버가 느려(1분에 40건쯤) 며칠에 걸쳐 채웁니다. 못 찾은 단지는 화면에 "확인 전"으로 나오고, 평수 조건으로 고를 때만 전용면적의 1.33배로 어림합니다.

## 출처와 라이선스

- 단지, 역, 학교, 버스정류장, 공원, 도로, 행정구역: © OpenStreetMap 기여자, Overture Maps Foundation. `data/` 폴더의 자료는 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)을 따릅니다.
- 일부 학교와 단지 이름, 지번 위치를 찾는 데 쓴 주소: Overture Places (CDLA Permissive 2.0)
- 세대수, 준공연도: [한국부동산원 공동주택 단지 식별정보](https://www.data.go.kr/data/15106861/fileData.do) (2026-08-31 기준, 이용허락범위 제한 없음). 주소·이름·길 이름·주변 장소의 주소로 연결했고, 확실하지 않은 단지는 비워 둡니다. 지도에 이름이 없는 단지의 이름과 자리도 이 목록으로 찾았습니다.
- 일부 단지의 세대수, 준공연도: [국토교통부 공동주택 단지 기본 정보(K-apt)](https://www.data.go.kr/data/15073271/fileData.do) (2026-12-25 기준, 이용허락범위 제한 없음). 세대수와 준공연도는 한국부동산원 자료로 못 찾은 단지에만 씁니다. 매매로 살 수 없는 단지(분양형태가 임대, 사택 및 관사)도 이 자료로 가려냅니다.
- 경사(단지 안과 50m 둘레 길의 평균, `tools/slope.py`): Copernicus DEM GLO-30. © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.
- 실거래가: [국토교통부 아파트 매매 실거래가 상세 자료](https://www.data.go.kr/data/15126468/openapi.do). 해제된 계약은 뺍니다.
- 지도와 시설 개수: 카카오맵 API
