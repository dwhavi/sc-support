# 구매처 커버리지 점검 (2027-01-02)

"부품 구매처가 안 나오는 곳이 많다"는 요청으로 소스·매칭·표시를 다시 점검한 기록.
결론부터: **상점 데이터는 UEX·Cornerstone 두 곳이 사실상 전부이고, 남은 부품은 대부분 실제로 상점에서 팔지 않는다.**
그래서 이번 변경은 (1) 누락된 소스 경로 복구, (2) 다른 사이즈를 잘못 붙이던 매칭 수정, (3) "왜 없는지"를 적는 표시 추가다.
**없는 판매처를 만들어 넣지는 않았다.**

## 1. 왜 안 나왔나 — 원인 세 가지

### (1) Cornerstone 레이더 카테고리가 통째로 누락
Cornerstone UIF 는 2026-12 사이트 개편으로 품목 페이지 경로가 `/Ship…` 하나에서 카테고리별 경로
(`/ShipCoolers1/`, `/ShipWeapons1/`, `/Radars1/`, …)로 나뉘었다. `fetch_shops.py` 는 경로가 `/Ship` 으로
시작하는 페이지만 받아들였기 때문에 **레이더(`/Radars1/…`)가 전부 버려졌다**(`matchedCStone.radars = 0`).
반대로 다른 카테고리 페이지가 이름만 같으면 섞여 들어올 수 있었다(터렛 매칭에 `HackingChips1` 페이지가 잡힘).

수정: 풀별 카테고리 접두어 표(`CSTONE_PATH`)로 검사한다. 접두어만 보므로 `ShipMissiles` 와
`ShipMissileRacks`, `ShipCoolers1` 과 `ShipCoolers2` 같은 변형도 안전하다.

### (2) UEX 는 이미 포화 — 사이즈 필드가 틀린 품목만 남아 있었다
UEX 품목의 `uuid` 는 게임 엔티티 id이고, SC Wiki 의 `class_name → uuid` 표로 db.json 의 class 와 정확히 붙는다.
그 기준으로 다시 세어 보면 **UEX 가 매입가를 가진 부품은 이미 다 연결돼 있었다**(추가 여지 없음).
대신 UEX 의 `size` 필드가 일부 품목에서 틀려서(예: Charger S1 → `3`, FR-86 S3 → `2`, SNSR7 S1 → `''`)
이름+사이즈 매칭이 그 부품들을 놓쳤다.

수정: 매칭을 **uuid 우선**으로 바꾸고, 이름 매칭은 보조로 남겼다. 이름으로 넘어갈 때는
사이즈가 맞는 후보 → 가격 제보가 있는 후보 순으로 고르고, 사이즈가 어긋난 후보는
**db 에 같은 이름의 다른 사이즈 부품이 없을 때만** 채택한다(제보 사이즈 오류 보정).

### (3) 남은 부품은 대부분 안 파는 부품이다
Cornerstone 은 해당 품목 페이지에 "Not Sold directly or at all" 이라고 적는다(SnowBlind, Glacier,
Helios IP-20, FR-86, Umbra, NDB-26/28/30 …). SC Wiki 는 획득 경로를 따로 준다: 상점 제보가 없는 324개 중
**94개는 제작 청사진이 있고**(SnowBlind, Glacier, FR-76/86, Umbra, NDB 계열 등), 171개는 상점·제작·전리품
어느 경로도 기록이 없고, 59개는 위키 항목 자체가 없다.

수정: `shops.json` 에 `acq`(class → `{craft, loot, bp}`)를 추가하고, UI 가 "판매 여부 미확인" 대신
`제작 청사진으로 제작 (BP 이름)` / `전리품으로 획득` / `UEX·UIF 모두 판매처 제보 없음 · 제작/전리품 경로도 확인되지 않음`
으로 표시한다.

## 2. 커버리지 (2027-01-02 실행)

| 풀 | 부품 | 상점 행 있음(전) | 상점 행 있음(후) | 비고 |
|---|---:|---:|---:|---|
| coolers | 76 | 50 | 50 | |
| powerplants | 80 | 41 | 41 | Helios IP-10/20 등은 제보 없음 |
| qds | 58 | 44 | 44 | |
| shields | 64 | 41 | 41 | FR-76/86, Umbra 는 청사진 전용 |
| weapons | 153 | 92 | 88 | 다른 사이즈 차용 4건 제거 |
| racks | 78 | 24 | 24 | |
| missiles | 72 | 61 | 54 | 다른 사이즈 차용 7건 제거(템플릿 class) |
| turrets | 100 | 22 | 22 | 함선 전용 마운트가 대부분 |
| radars | 66 | 56 | **59** | SNSR7, BroadSpec-Max, Polaris 레이더 복구 |
| **합계** | **747** | **431** | **423** | 행 수 5,032 → 4,857 |

숫자가 줄어든 11건은 전부 **다른 사이즈 변종의 판매처를 빌려 쓰던 항목**이다
(`Argos IX Torpedo` 템플릿 7건, `Tarantula GT-870 Mk3` S7/S8(벵골), `GVSR Repeater` S10, `Revenant Gatling` S3).
S2 토피도의 상점을 S12 부품에 보여 주면 사러 갔다가 못 사는 정보라, 정확도를 택했다.

## 3. 확인된 "안 파는" 부품 예시

| 부품 | 상점 | 획득 경로 |
|---|---|---|
| SnowBlind (cooler S1) | 없음 | 청사진 `SnowBlind` 제작 |
| Glacier (cooler S1) | 없음 | 청사진 `Glacier` 제작 |
| Avalanche (cooler S2) | 없음 | 청사진 `Avalanche` 제작 |
| FR-76 / FR-86 (shield S2/S3) | 없음 | 청사진 제작 |
| Umbra (shield S2) | 없음 | 청사진 `Umbra` 제작 |
| NDB-28 / NDB-30 Repeater | 없음 | 청사진 제작 (+ 인게임 전리품으로 획득 가능하다는 위키 서술 있음) |
| Helios IP-20 (power S2) | 없음 | 기록 없음(위키도 제작·전리품 아님) |

## 4. 다시 만드는 법

```bash
python3 build_db.py        # 부품 DB 갱신(패치 반영)
python3 fetch_shops.py     # shops.json 재생성 (UEX → SC Wiki → Cornerstone 순)
python3 -m unittest discover -s tests -v
node tests/test_shop_labels.cjs
```

- Cornerstone 품목 페이지는 `/tmp/cstone_cache` 에 캐시된다(재실행 시 재사용).
- SC Wiki 가 죽어도 파이프라인은 계속된다. 이때 `acq` 가 비고 UI 는 예전 문구로 돌아간다.
