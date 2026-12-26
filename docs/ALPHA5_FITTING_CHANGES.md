# 함선피팅에서 5.0 패치 변경사항 보기

이 문서는 최초 반영 당시의 기록입니다. 현재 범위는 [5.0 LIVE 피팅 교차 검증](ALPHA5_FITTING_CROSSCHECK.md)을 참고하세요.

함선피팅 → 피팅 요약의 **5.0 패치 변경사항**을 열면, 이전 4.10.3 피팅 수치와 고정된 5.0 LIVE 원본 수치(`13468618`)를 항목별로 나란히 볼 수 있습니다. 무장 슬롯과 시스템 컴포넌트 탭의 버튼으로 관련 분류부터 열 수도 있습니다. 분류와 사이즈, 반영 상태, 제품 이름·클래스·수치로 찾을 수 있습니다. 보기 전용이며 지금 피팅한 장비를 바꾸지 않습니다.

- 무기 154개, 실드 66개, 미사일 65개, 랙 9개, 총 294개 항목입니다. 이 중 이전과 5.0 원본 양쪽에서 숫자가 있는 변경 행은 896개입니다. 보류 행과 참고 행도 포함하며, 값이 없는 것은 숫자로 만들지 않습니다. 원본 빌드와 정확하게 매칭된 일부 수치만 대조하며 전체 패치 노트가 아닙니다.
- 이전 값은 현재 운영 중인 피팅의 4.10.3 기본 DB, 새 값은 [검증한 공개 5.0 JSON](https://github.com/voidput/sc-gamedata-dumps/releases/tag/5.0.205.33738)입니다. 함선별 실전 DPS나 호환성을 뜻하지 않습니다. 피팅에서 적용 중이라는 표시는 현재 불러온 장비 데이터의 출처와 값이 해당 변경 행과 일치할 때만 붙습니다. 향후 기본 DB가 바뀌면 이전 비교는 남고 현재 반영 상태는 미확인으로 표시됩니다.
- 예: Panther 545.6→1,470.5 DPS는 **반영**. Tarantula S3 455.4→983.67은 원본 비교이지만 **미반영**으로 현재 값은 455.4입니다. Polaris 랙은 이전 8발, 5.0에 명시된 하위 포트 7개이므로 같은 의미의 장탄 수로 확정하지 않습니다. 물리 흡수율의 변화량은 퍼센트 포인트입니다.
- 도감, 피팅 입력 데이터, 저장·장착 규칙, 가격 및 계산식을 이 화면에서 수정하지 않습니다. 이 화면의 비교 파일은 처음 열 때만 불러옵니다.

```sh
python3 scripts/build_alpha5_fitting_changes.py --source-dir /path/to/verified-public-json > /tmp/fitting_changes_alpha5.json
cmp /tmp/fitting_changes_alpha5.json public/fitting_changes_alpha5.json
ALPHA5_PUBLIC_JSON=/path/to/verified-public-json python3 -m unittest discover -s tests
node tests/test_alpha5_fitting_changes.cjs
```
