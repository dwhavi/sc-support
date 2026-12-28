# 5.0 기본 DB 재생성 (2026-12-29)

4.10.3 기본 DB + 5.0 임시 오버레이 구조를 끝내고, 기본 DB 자체를 5.0 LIVE 원본으로
다시 만든 기록이다. 사용자가 2026-12-29 07:23 KST에 재생성을 승인했다("진행해").

- 원본: StarCitizenWiki/scunpacked-data `5.0.0-LIVE.13486822`, 커밋 `e121b38935123723e4b6a74a29efd9213ac67a15`
- 결과: 함선 207 · 무기 181 · 실드 72 · 미사일 82 · 미사일 랙 153 · 파워플랜트 92 · 냉각기 84 · QD 63 · 레이더 79

## 왜 오버레이를 없앴나

5.0 값은 원래 4.10.3 기본 DB 위에 `fitting_inputs_alpha5.json` 오버레이로 얹혀 있었다.
그 구조는 기본 DB 바이트 해시를 고정해 두기 때문에, 기본 DB를 한 바이트라도 다시 만들면
오버레이가 스스로 꺼진다(테스트 `test_baseline_allows_display_timestamp_only`가 이걸 잡아냈다).
기본 DB가 5.0이 되면 오버레이가 담고 있던 값은 이미 기본 DB 안에 있으므로, 오버레이와
그 로더를 제거했다. 화면의 "5.0 입력" 표시도 함께 사라지고, 값은 기본 DB에서 바로 온다.

- 남긴 것: "5.0 패치 변경사항" 화면(`fitting_changes_alpha5.json`). 이 자료는 4.10.3 → 5.0
  비교 기록이라 다시 만들 수 없고(4.10.3 기본 DB 바이트가 필요), 화면은 이제 각 항목의
  **지금 기본 DB 값**과 5.0 원본값을 직접 비교해 `반영 / 일부 반영 / 미반영·보류`를 표시한다.
- 보조 자료(`catalog`, `equipment`, `personal`, `contracts`, `recipes`, `vehicles`, `refining`,
  `market`)는 원래부터 "기본 DB가 같거나 더 새 LIVE 빌드면 숨김" 규칙이었다. 이제 전부 숨는다.

## 검증값은 코드로 옮겼다

재생성만 하면 2026-12-26~27에 승인한 두 정정이 조용히 되돌아간다. 그래서 오버레이가 아니라
파이프라인 코드에 넣었다.

1. **Polaris S10 어뢰 랙 4개 = 7발** (`build_db.py` `RACK_MISSILES`).
   덤프는 여전히 `Count: 8`이지만 8번째 포트는 어뢰가 아니라 내부 튜브 부품이다.
   5.0 덤프 두 개와 VerseTools가 모두 7발로 일치한다. 근거: `tests/alpha5_polaris_rack_crosscheck.json`.
   이 정정이 없으면 풀피팅 어뢰가 44발에서 48발로 돌아간다.
2. **Razor EX 순정 시스템 6곳** (`apply_verified_stock.py`, 슬롯 보강 뒤에 실행).
   `ship_slots.json`은 2026-11-20 FleetYards 스냅샷이라 4.10.3 순정 부품이 남아 있고,
   `enrich_turret_slots.py`가 게임 파일에서 다시 채우면 또 4.10.3 값이 된다.
   근거: `tests/alpha5_razor_ex_crosscheck.json` (FleetYards LIVE 5.0.0-live.13468618).

### 남은 원본 충돌 (사용자 확인 필요)

Razor EX 순정 구성은 두 원본이 갈린다.

| 슬롯 | 게임 파일 덤프 (13486822) | FleetYards LIVE (13468618) — 현재 적용값 |
| --- | --- | --- |
| 냉각기 2 | IcePlunge | HeatSafe |
| 파워플랜트 | StarHeart | SonicLite |
| QD | LightFire | Drift |
| 레이더 | SNS-R6 | Pelerous |
| 실드 | Targa | Shimmer |

지금은 2026-12-26에 승인된 FleetYards 값을 유지한다. 그래서 `db.json`의 순정 집계
(`stockGen` 16핍)와 실제 장착 파워플랜트(SonicLite, 13핍)가 3핍 어긋난다.
`tests/test_power.cjs`에 이 한 척만 예외로 기록해 두었다. 게임 파일 쪽을 정답으로 삼으면
`apply_verified_stock.py`를 비우면 되고, 그때는 "5.0 순정 6슬롯" 표시도 함께 사라진다.

## 원본 쪽 이상값

- `AMRS_LaserCannon_S8_Turret` — 클래스는 S8인데 덤프의 `size`가 6이고 DPS가 19,071이다.
  어느 함선의 순정 장착도 아니라 피커에서 `(S8 터렛 전용)`으로만 구분해 두었다.
  원본 표기가 고쳐지면 그때 크기와 수치를 다시 본다.
- `BANU_EnergyRepeater_S2` — 태그·이름·아이템명이 모두 KLWE CF-227이고 피해 블록이 비어 있다.
  피커에 0 DPS 중복으로 남기지 않고 CF-227의 별칭으로만 남겼다(`weapon_variants.py`).

## 테스트

- Python 49개 통과(1개는 기존 선택 실행 skip), Node 20개 통과.
- `tests/source_stock.json`(원본 집계 고정본)과 `tests/source_differences.json`(모델·원본 차이
  목록)은 5.0 기준으로 다시 만들었다. 차이 항목은 139 → 142개이며, 늘어난 3개는 Razor EX
  순정 정정 때문이다. 나머지는 같은 함선·같은 항목의 값만 바뀌었다.
- `tests/radar_source.json`은 5.0 `items.json`에서 다시 만들었다.

## 재생성 방법

```bash
python3 sync_data.py                 # 5.0 LIVE 원본 고정
python3 build_db.py                  # 기본 DB (랙 정정 포함)
python3 reconcile_slots.py
python3 enrich_turret_slots.py
python3 apply_verified_stock.py      # Razor EX 순정 정정
python3 build_missions.py .update-source
python3 scripts/build_codex_extras.py .update-source
python3 scripts/build_personal.py
python3 -m unittest discover -s tests
```

`.github/workflows/data-update.yml`에도 `apply_verified_stock.py` 단계를 넣었다.
이 워크플로는 이제 브랜치에서 수동 실행해도 되도록, `main`이 그 브랜치의 분기점에서
움직이지 않았는지로 확인한다.
