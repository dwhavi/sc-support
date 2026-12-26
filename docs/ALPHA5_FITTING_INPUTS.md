# 5.0 LIVE 피팅 입력 부분 반영

이 문서는 최초 반영 당시의 기록입니다. 현재 범위는 [5.0 LIVE 피팅 교차 검증](ALPHA5_FITTING_CROSSCHECK.md)을 참고하세요.

검토용 변경입니다. 기본 피팅 DB는 `4.10.3-LIVE.13165946`입니다. 그 위에 [고정 공개 5.0 스냅샷](https://github.com/voidput/sc-gamedata-dumps/releases/tag/5.0.205.33738) (`5.0.0-LIVE.13468618`, 커밋 `05acfaa2defcbd29b984939bed91d561bf0e68f5`)에서 입증된 입력만 불러옵니다. 미리보기에서 기존 피팅의 패치 안내를 펴면 혼합 버전 범위가 표시됩니다.

- **무기 78종:** 클래스·사이즈·단발 단일 투사체 모드·피해 유형·포탄 수치를 대조합니다. 77종은 기존 피팅의 캐패시터 식에 입력했을 때 이전 버전과 5.0 양쪽의 원본 지속 수치와 맞습니다. 나머지 1종은 양쪽 데이터에서 지속 수치와 버스트 수치가 같습니다. 기존 별칭도 입력이 같은지 확인합니다. Panther 버스트 545.6→1,470.5, 750 RPM 유지. Attrition-3 501.7→1,229.08. 열·재장전 제한의 값 또는 특수 모드가 불명확한 무기(예: Tarantula GT-870 S3 및 로켓)는 전체 레코드를 기존 상태로 둡니다. 도감의 5.0 원본 표는 해당 보류 항목에서 계속 별도로 볼 수 있습니다.
- **실드 65종:** HP, 재생, 재생 지연 및 흡수값. Bulwark 2,160→2,527 HP, 410→533 HP/s. FR-86 105,600→126,720 HP, 23,232→7,550.4 HP/s. 템플릿 및 내부 레코드 7개를 건너뜁니다. 원본 흡수 범위는 실제 전투에서의 피해 감소율이 아닙니다.
- **미사일 64종:** 폭발 피해 합계와 도감의 피해 유형별 합계만 변경합니다. Marksman I 650→1,592.5. 이전 잠금·시간·탄속 수치와 대표 발사체 선택 산식은 그대로입니다. 미사일 랙 용량은 변경하지 않습니다. 폴라리스 구 데이터 8발과 원본 포트 7개 차이는 실게임 장탄 수 확인 전까지 보류합니다.
- 기본 DB 파일·해시, 슬롯 ID·장착 규칙, 저장, 계산식·추천 알고리즘, 열·전력·추진, 발전기·쿨러·QD·레이더, 가격·재고, 현재 도감 카탈로그 구성은 바꾸지 않습니다. 함선 도감의 기존 스톡 집계는 기본 DB 출처로 따로 표시합니다. 여기에 적용되지 않은 값은 기본 DB를 유지합니다. 전체 5.0 피팅이나 인게임 실측 검증이 아닙니다.

## 검증 및 다시 만들기

런타임은 기본 DB 내용을 SHA-256으로 확인하고 각 클래스·사이즈와 허용 필드를 다시 검사합니다. 하나라도 불일치하거나, 데이터 파일이 없거나, 요청이 5초 안에 끝나지 않으면 기본 DB 전체를 그대로 사용합니다. 이후 정확한 5.0 기본 DB로 갱신되어도 이 혼합 입력은 자동 적용되지 않습니다. 원본 수치 변경 검사와 런타임 수정 대상 외 골격은 분리되어 있습니다.

```sh
python3 scripts/build_alpha5_fitting_inputs.py --source-dir /path/to/verified-public-json --audit-file /tmp/fitting-audit.json > /tmp/fitting_inputs_alpha5.json
cmp /tmp/fitting_inputs_alpha5.json public/fitting_inputs_alpha5.json
ALPHA5_PUBLIC_JSON=/path/to/verified-public-json python3 -m unittest discover -s tests
node tests/test_alpha5_fitting_inputs.cjs
```
