# 5.0 LIVE 피팅 교차 검증

피팅의 기본 데이터는 `4.10.3-LIVE.13165946`입니다. 이번 변경은 전체 DB 교체가 아니라, `5.0.0-LIVE.13468618`을 대상으로 수치와 순정 부품을 확인해 반영한 범위 갱신입니다. 인게임 실측은 아닙니다.

| 범위 | 적용 | 보류 |
| --- | --- | --- |
| 함선 무기 | 총 **128종**. 이전 78종 + 에너지 10종 + 탄도 버스트 40종 | 탄도 40종의 지속 DPS는 이전 값 그대로. 두 원본의 주 수치가 다른 11종과 검증을 통과하지 못한 특수 무기·별칭도 기존 유지 |
| 실드·미사일 | 이전에 적용한 실드 65종 및 미사일 폭발 피해 64종을 그대로 유지 | 미사일 랙 용량·호환성, 가동 지연·탄속 등 적용 범위 밖의 값은 기존 유지 |
| Razor EX 기본 시스템 | 6슬롯: Shimmer, SonicLite, HeatSafe 2개, Drift, Pelerous | 크기·장착 범위·슬롯 ID는 기존 그대로. 미사일 순정 구성은 자료가 일치하지 않아 변경하지 않음 |
| 그 외 함선 | 기존 호환 규칙 및 순정 슬롯 유지 | 신형 함선·차량의 도감 정보는 피팅 지원과 별개. 신규 함선의 전력·하위 무장 체인 및 특수/고정 포트 호환 방식은 확정되지 않음 |

## 이전 값과 새 값 분리

- Tarantula GT-870 Mark 3: 버스트 DPS `455.4 → 983.67`, 발당 피해 `136.6 → 295.1`. 지속 DPS는 공개 덤프 `749.88`과 AETHER `455`가 달라 기존 피팅 입력 `337.8` 유지. 추천은 기존과 같은 계산식을 쓰므로 지속 성능도 5.0으로 바뀐 것으로 보지 않습니다.
- Dominance-3: `930 → 2,278.53` 버스트 DPS. 8개 펠릿의 전체 명중 피해이며, 기존과 같은 캐패시터 방식으로 양쪽 버전의 지속 수치가 맞는지 대조했습니다.
- Razor EX: 기존 슬롯 ID를 유지해 명시적으로 저장한 사용자 장착값을 그대로 유지합니다. 순정을 쓰는 부분만 교체됩니다. 현재 피팅에서 버스트 DPS `2,419.2`, 실드 `2,625 HP`, 발전 `13핍`을 확인했습니다. 탄도 지속 DPS는 기존 입력을 사용합니다. 현재 기본 DB의 기동·시그니처 등 다른 함선 수치는 5.0으로 재검증한 값이 아닙니다.
- 무기 선택표·장착 카드·스타도감과 피팅 요약에서 이전 지속 DPS를 구분합니다. 5.0 비교표는 항목 전체가 아닌 필드별 반영 상태를 보여 줍니다. 순정값 대조에서는 혼합 버전일 때 4.10.3 기준을 표기하고 검증 오차율을 표시하지 않습니다.

## 근거와 확인 한계

- [고정 5.0 LIVE 공개 덤프](https://github.com/voidput/sc-gamedata-dumps/releases/tag/5.0.205.33738): 적용에 쓰는 정확한 수치와 클래스·모드·사이즈·포트. 해시와 스키마를 확인합니다.
- [AETHER 빌드별 변경표](https://aether.mobiglass.me/ptu/5-0-changes/)와 [무기표](https://aether.mobiglass.me/weapons/): 별도 비교 자료. 무기표의 공개 반올림 정밀도 안에서 버스트 DPS, 발당 피해, RPM, 탄속, 사거리를 확인합니다. 에너지 무기는 지속값도 대조합니다. 발사 모드나 주 수치가 다르면 기존 피팅을 유지합니다(예: Echion Repeater). 근거 표의 수치가 이전과 동일해 보일 때 어느 쪽의 지속 산식이 정확한지 단정하지 않습니다.
- [FleetYards LIVE 버전 레지스트리](https://api.fleetyards.net/v1/sc-data/sources), [Razor EX 포트](https://api.fleetyards.net/v1/models/mrai-razor-ex/hardpoints/?scDataSource=live) 및 [AETHER Razor EX](https://aether.mobiglass.me/ships/misc-razor-ex/): 여섯 순정 시스템을 대조했습니다. AETHER의 Marksman I 표기와 덤프의 Spark I은 달라 어느 쪽도 순정값으로 새로 적용하지 않았습니다. FleetYards 입력에는 서로 다른 빌드 수치가 섞인 항목이 있어 전체 부품 DB를 대체하지 않습니다.
- [CIG 공식 출시 노트](https://robertsspaceindustries.com/en/comm-link/Patch-Notes/21486-Star-Citizen-Alpha-50)는 공식 배포 범위 확인용입니다. [Versefiles 무기표](https://versefiles.com/data/weapons)는 Tarantula 예시의 버스트 피해를 추가 확인하는 데만 사용했습니다.

고정 덤프와 비교 자료의 사용 범위는 각각 `tests/alpha5_weapon_crosscheck.json`과 `tests/alpha5_razor_ex_crosscheck.json`에 기록돼 있습니다. 피팅 기본 DB 해시 불일치 시 보정값을 사용하지 않습니다. 순정 슬롯 패치는 별도로 원본 슬롯 스냅샷의 해시, ID·이름·크기·이전 부품을 확인합니다. 검사 실패 시 순정 슬롯 스냅샷을 그대로 불러옵니다.

```sh
python3 scripts/build_alpha5_fitting_inputs.py --source-dir /path/to/verified-public-json --audit-file /tmp/fitting-audit.json > /tmp/input-overlay.json
cmp /tmp/input-overlay.json public/fitting_inputs_alpha5.json
python3 scripts/build_alpha5_fitting_changes.py --source-dir /path/to/verified-public-json > /tmp/change-table.json
cmp /tmp/change-table.json public/fitting_changes_alpha5.json
ALPHA5_PUBLIC_JSON=/path/to/verified-public-json python3 -m unittest discover -s tests
for f in tests/*.cjs; do node "$f" || break; done
```
