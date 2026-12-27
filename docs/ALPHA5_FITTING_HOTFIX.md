# 5.0 LIVE 핫픽스: 피팅 버전과 Polaris 어뢰 랙

## 버전

[공식 LIVE 핫픽스 기록](https://robertsspaceindustries.com/spectrum/community/SC/forum/190048/thread/star-citizen-alpha-5-0-live-hotfix-central)에 따르면 12월 23일 클라이언트 빌드가 `13486822`로 바뀌었습니다. 일반 서버는 `13468618`이고, 일부 서버에서 새 빌드를 시험 중입니다. 최초 출시 빌드 `13459838`은 별도 표기합니다. 기본 피팅 DB는 여전히 `4.10.3-LIVE.13165946`입니다.

[5.0.205.33738](https://github.com/voidput/sc-gamedata-dumps/releases/tag/5.0.205.33738)과 [5.0.205.51942](https://github.com/voidput/sc-gamedata-dumps/releases/tag/5.0.205.51942)의 무기·함선 부품·함선·함선 탄약 탑재/발사대 묶음을 대조했습니다. 무기 및 부품 레코드, 순정 구성, 발사대와 폭발 피해 값은 같습니다. 추가로 나타난 보험·수리·서비스 정보 및 탄약 부피 필드는 이 비교에서 제외했습니다. 전체 피팅 DB를 최신으로 교체한 것이 아닙니다. 아래 명령은 두 묶음의 고정 manifest, SHA-256, 빌드, 스키마 및 피팅 관련 레코드 일치를 확인합니다.

```sh
python3 scripts/verify_alpha5_hotfix_fitting.py /path/to/5.0.205.33738 /path/to/5.0.205.51942
```

## Polaris: S10 어뢰 랙 4개, 각각 7발

두 덤프에서 Polaris의 기존 네 장착 지점에는 랙당 S10 어뢰 포트 7개가 있습니다. [VerseTools LIVE 데이터](https://versetools.games/live/versedb_data.json)는 같은 클래스·슬롯 각각에 장탄 수 7 및 대응하는 순정 어뢰 7발을 기록합니다. [FleetYards 포트](https://api.fleetyards.net/v1/models/polaris/hardpoints/?scDataSource=live)의 여덟 하위 항목도 확인했으며, 어뢰 포트 7개와 어뢰가 아닌 S1 `AttachedPart` 내부 발사관 1개입니다. [Erkul 랙 표](https://erkul.games/data?cat=missileracks)는 8을 표시하지만 어뢰 포트와 내부 부품을 구분하지 않습니다. [Polaris 도감](https://starcitizen.tools/Polaris) 설명도 총 28발과 일치합니다. 인게임 실측은 아닙니다.

이 네 클래스만 8→7로 바꿨습니다. S3 측면 발사대와 다른 랙, 사이즈·허용 부품·기존 슬롯 ID·저장 방식은 그대로입니다. 피팅 요약의 전체 미사일 수는 S10 어뢰뿐 아니라 나머지 랙도 합산합니다. `tests/alpha5_polaris_rack_crosscheck.json`에 클래스별 대조 근거를 남겼습니다.

## 바꾸지 않은 부분

- 이름이 같은 슬롯 2,523개 대조에서 기존 Razor EX 시스템 6개 외에는 안전한 추가 순정 교체가 없었습니다. Firebird 두 무장 슬롯에서 데이터 한쪽은 짐벌을, 다른 쪽은 하위 장착 무기를 표시해 슬롯 자체를 교체하지 않았습니다.
- Sledge/Strife 계열은 발당 피해가 맞아도 충전 포함 발사 속도가 도구마다 다릅니다. 일부 리피터는 원본과 별도 자료의 RPM/DPS가 서로 달라 그대로 두었습니다. 탄도 지속 DPS와 로켓, 지원되지 않는 무기 모드도 그대로입니다.
- M60 전력 후보를 별도 자료에서 찾았지만 독립 대조가 되지 않았고, HM6 Auxilia/MFC 등 신규 함선과 차량의 편집 가능한 슬롯 및 전력 모델은 여전히 미확정입니다. 도감 자료와 피팅 지원은 별개입니다.
