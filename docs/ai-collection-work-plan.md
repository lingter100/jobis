# AI 공고 모델과 서비스 통합 작업 계획

- 기준: 2026-10-23, 김태민 / [S15P31B103-128](https://ssafy.atlassian.net/browse/S15P31B103-128).
- 근거: 윤홍준의 `공고분석모델_진행상황_20261023.md`, develop `2414952`, 우리 feature `339233c`, 기업정보 MR [!40](https://lab.ssafy.com/s15-final/S15P31B103/-/merge_requests/40), 팀 Jupyter v3 소스 읽기 확인.
- 이전 계획의 **김태민=공고 모델·학습 담당** 배정을 대체한다. 다른 팀원의 역할·Jira·브랜치를 재배정하지 않는다. 팀원 문서의 실행 명령은 이번 실행 지시가 아니다.
- 역할 결정은 [ADR-0037](adr/0037-posting-model-service-boundary.md), 125번 CPU 소비 경계는 [ADR-0038](adr/0038-v3-cpu-intake-provenance.md). 생산자 실행 기록·중앙 API 연결은 합의 후 통합한다.
- 2026-10-26 사용자 요청: 138번에서 김태민이 `infra/scheduler`와 필요한 개발 배포 연결의 공고 공급 운영을 맡는다. 기존 수집 함수를 재사용하며 파서·모델/GPU 구현과 공유 MySQL 작성자 전환은 제외한다. 개발 DB는 지역 행 번호가 추가되므로 129번에서 출처 키와 입력 snapshot을 대조한다. [ADR-0046](adr/0046-ec2-development-collection-operation.md), [운영 안내](../infra/scheduler/README.md).

- 2026-10-26 161번 사용자 요청: 김태민은 운영 오류 보완으로 `infra/scheduler`, AI runtime의 curl 의존성, 배포 AI 시간대 설정만 수정한다. `collector/**`, 모델·학습·GPU와 동료 서비스 기능은 수정하지 않는다. 차단·미설정·반복 empty는 근거를 남겨 후속 인계한다. [ADR-0050](adr/0050-collector-error-recovery.md).

## 1. 비교 결과와 중복 제외

2026-10-26 S15P31B103-158 사용자 승인 예외: 실제 지원 양식 관찰은 `app/ai/**`에서 진행한다.
중앙 API 부재를 확인한 뒤 사용자가 이번 기능의 중앙 구현도 김태민에게 승인했다.
신규 `services/api/.../formobservation/**`, V5 관찰 테이블·전용 서버 인증, 필요한 Nginx 경로와
비밀 설정만 추가한다. 기존 테이블·개인 자료·홍준 수집/모델·동료 화면은 변경하지 않는다.
관찰 저장과 중앙 공고/직무 연결·검수·초안 준비 완료는 구분한다. ADR-0051 참조.

2026-10-26 S15P31B103-171 사용자 요청으로 위 중앙 기능을 자동 요청·저장·조회까지 연결한다.
`formobservation` 신규 작업/회원 요청 모듈·V6 추가 테이블, `app/ai/form_check_worker.py`와
main의 시작/종료 연결, 개발 비밀 환경 설정을 수정한다. 실제 사용자 요청을 받기 위해 새
`apps/web/src/features/application-form`과 기존 문항 보기/초안 버튼의 최소 호출부만 연결한다.
기존 초안/경험 저장·모델/collector·개인 세션/제출 runner는 변경하지 않는다. ADR-0052 참조.

2026-10-26 S15P31B103-172: 모든 원격 브랜치에 runner·중앙 지원/직무 API 구현이 없음을 확인했다.
사용자가 중앙·runner 신규 구현도 김태민에게 명시 승인했다. `app/ai` 관찰 검증과
신규 `FormWorkspace*`·V7 세 테이블, `services/runner`, 전용 웹 연결 화면과 최소 배포 등록을 추가한다.
기존 모델/수집·개인 자료·동료 구현은 변경하지 않는다. 중앙 참조는 실제 카탈로그를 조회해 생성하고
합성 시험과 실제 LG 로그인 후 저장/조회 검증을 구분한다. ADR-0053과 session-form-binding 계약 참조.

| 영역 | 확인 상태 | 우리 처리 |
| --- | --- | --- |
| 수집·캡처·정규화 | 윤홍준 담당, 기존 코드 develop 반영 | 새 수집기·OCR·출처 확대 중복 제외. 실패 근거를 담당자에게 인계 |
| v3 스키마·프롬프트·후처리 | 서버 `extract_v3.py`, `posting-extract.v3`, `teacher-v3.1` 읽기 확인 | 모델 소스 대신 서비스 필드·검증 조건 계약 작성 |
| 분할·교사·학생 학습 | MD: eval 200 / pilot 30 / train 2,804, 32B→4B→2B→8B 계획. 서버 `run_teacher.py`, `train_sft.py` 확인 | 별도 분할 재생성·라벨 생성·LoRA·모델 비교 실행기 중복 제외 |
| 비교 도구 | MD의 `compare_labels.py`는 확인 시 서버 해당 경로 404 | 구현 완료로 계산하지 않음. 담당자가 실제 경로·Git commit 인계 |
| Git | v3 작업 브랜치는 확인 시 원격에 없음. 우리 기존 pilot은 원격 feature에 반영됨 | MD의 “pilot 서버에만 있음”과 현재 상태 구분. v3 Git 반영은 연결 선행 조건 |
| 기존 v2 pilot | 30건 agent 검수·8B/32B 실측·실패 기록 존재 | 재현 보존. 새 학습 자료·독립 사람 gold로 전용하지 않음 |
| 서비스 | 125번 CPU 변환·검증과 합성 회귀 구현, 실제 worker/저장 연결 전 | **결과 연결·추천·작성 전 실제 양식 확인·초안/첨삭·필드 매핑** 담당 |

MD의 수량·비율·pilot 실행 중 상태는 팀원 보고다. 이번에 corpus 전체·학습 상태·품질을 재검증하거나 GPU를 실행하지 않았다. 기존 32B 85.39%, 8B 80.90%는 agent 참조와의 필드 일치이며 독립 사람 정확도가 아니다. 두 모델의 문항 3개 누락은 유지한다. v3 형식 통과율과 같은 지표로 비교하지 않는다.

## 2. 파일 경계와 충돌

| 경로 | 담당·이번 처리 | 수정 원칙 |
| --- | --- | --- |
| `services/ai/collector/**`, `app/job_postings.py`, `app/images.py` | 윤홍준. 우리 기존 랠릿 수정·회귀만 인계 | 이후 원문·실패·기대값 전달, 수집기 중복 구현 제외 |
| `notebooks/posting_extract/**` (services/ai 아래) | 윤홍준 현행 모델 경로 | 우리 v2 래퍼는 `notebooks/pilot_20261022/`로 보존. 원래 develop 노트북 유지, README에 서버 v3와 다름을 표시 |
| `modeling/posting_extract/**`, `notebooks/pilot_20261022/**` | 김태민의 동결된 v2 재현 경로 | v3를 덮어쓰지 않음. v3 Git 경로는 모델 담당자가 인계 |
| `app/ai/**` (신규) | 김태민 서비스 변환·검증·추천/작성 | 학습·GPU 엔진 구현 제외 |
| `app/semantic.py`, `tests/ai/**`, `tests/fixtures/ai/**` | 김태민 검색 소비·서비스 계약 시험 | 수집 색인 생성 재구현 제외, 기존 `semantic.update` 호출 유지 |
| `app/main.py`, `pyproject.toml`, `uv.lock`, AI README | 공용 통합 | 기능은 전용 모듈, main은 작은 라우터 등록 변경. 중복 URL·앱 생성 금지 |
| `docs/agent-design.md`, `docs/contracts/ai.md`, 이 문서 | 김태민 제품·연결 기준 | 모델 내부는 담당 README. 양쪽 AI가 공통 설계를 통째로 재작성하지 않음 |
| `.env.example`, `infra/**`, Jenkins | 인프라 담당 | GPU 패키지를 EC2 CPU 의존성에 추가하지 않음 |
| `services/api/**`, DB DDL | 윤선민 | 식별자·개인 권한·revision·저장 계약 요청, 직접 테이블 변경 없음 |
| 웹 화면·runner | 기존 각 담당 | 우리는 AI 결과·상태 계약 제공. 로그인·브라우저 입력·첨부·제출은 runner |

**공용 파일 충돌 처리:** 우리 미병합 ADR-0019를 0036으로 이동해 기업정보 ADR과의 번호 충돌을 해소했다. 담당자가 !40을 병합한 뒤 회사 라우트·검색 동작과 양쪽 환경/README 항목을 보존해 우리 인계 [MR !41](https://lab.ssafy.com/s15-final/S15P31B103/-/merge_requests/41)을 develop에 병합했다. 이후 작업은 이 통합 develop에서 분기한다. 회사 기능·모델 담당 브랜치를 우리 작업에서 수정하지 않는다.

GPU manifest/labels/checkpoint·환경은 모델 담당 단일 작성자로 둔다. 우리는 읽기 확인과 별도 로컬 계약 fixture를 사용한다. 같은 출력 폴더 재생성·임의 커널 종료·학습 병행을 하지 않는다. GPU 배정 같은 단순 확인은 별도 Git 보고서로 만들지 않는다.

## 3. API·데이터 충돌

`posting-extract.v3`는 오프라인 산출물, `collection.v1`은 서비스 봉투 제안이다. endpoint 구현 상태가 아니다. [AI 계약](contracts/ai.md)의 v3 연결 절을 따른다.

| 확인한 차이 | 위험과 연결 규칙 |
| --- | --- |
| 문항의 scope/item_ref/required/min_length/applies_to 없음 | 지원 폼·직무 매핑 손실. 없는 사실은 unknown, 실제 양식 관찰을 별도 수신 |
| `complete + []`가 본문에서 문항을 못 찾은 경우도 표현 | 전체 지원 문항 없음으로 승격 금지. 실제 폼 확인 전 작성 준비 완료 아님 |
| `character/byte/word` 대 `characters/bytes/words` | 명시 변환. 공백·인코딩 미상 유지 |
| `locate()`가 첫 일치 사용, 공백 정규화 후 quote 교체 | 반복 문구를 다른 직무에 연결할 수 있음. 원출력·후처리 분리, 다중 일치 검수 |
| 텍스트 인용 실패도 이미지가 있으면 image/verified=false, known 유지 가능 | 형식 통과가 사실 검증 아님. 미검증 사실을 필수 조건·게시 확정값으로 쓰지 않음 |
| 재시작 done은 prompt/model 문자열·ID 기준. 10/23 재확인 소스는 status=ok만 포함하도록 보완됨 | 실패 행 재시도 누락 지적은 해소됨. 원문·설정 변경 식별은 여전히 별도 인계 필요; 소비자는 snapshot/model revision/schema/prompt/config 및 성공 상태 대조 |
| `sec_per_item`은 batch 시간/건수 | 순차 latency와 직접 비교 금지. 처리량·단건 p50/p95·동시성·cold/warm·VRAM 정의 분리 |
| source/posting/position/form question ID 수명 차이 | 중앙 ID·원문 snapshot·양식 revision 분리. 질문 순번만으로 동일성 판단 금지 |

기존 `/api/v1/job-postings`, `/search`, `/{posting_id}/similar`와 회사 조회는 유지한다. 신규 비동기 AI URL·인증·작업 원장은 아직 합의/구현 전이다. 공개 검색 API에 개인 이력 전문을 넣거나 인증 없는 생성 endpoint를 열지 않는다.

## 4. 우리 작업 순서

**2026-10-27 최신 순서:** 173 웹 연동 PC 실행 계약 → 172 LG 문항 자동 확인·중앙 저장·재조회 →
122 실제 문항 기반 초안 → 135 실제 매핑 소비 → 174 입력·임시 저장 대조. [ADR-0054](adr/0054-web-linked-local-application-runner.md)와
[전환 계획](local-app-transition.md)이 아래의 이전 우선순위를 대체한다. 172의 서버 구현은 보존하지만
사용자 수동 원격 조작을 제품의 자동 조회 완료로 보지 않는다. PC 셸 담당·팀원 모델/수집 작업은 재배정하지 않는다.

2026-10-26 사용자 요청으로 완료 구현과 미완료 실연결을 분리했다. 118(CPU 품질 판정),
121(CPU 추천 소비), 124(CPU 양식 사전검사), 129(v3 인계 검수/연결 준비)는 완료 범위다.
남은 실제 품질 채택은 156, 추천 실연결은 157, 실제 양식 연결은 158,
모델·중앙 원장 저장/조회는 159에서 추적한다. 아래 기존 번호는 구현 이력이며 전체 서비스 완료를 뜻하지 않는다.

당장 진행은 153 원문 조회 대기 분리와 138 정기 수집 운영 확인이다.
153은 `app/ai/posting_delivery.py`와 공용 `main.py`의 최소 연결, API 회귀 fixture만 변경한다.
홍준의 collector/job_postings/images/모델·GPU 파일과 웹·중앙 API는 변경하지 않는다.
원문 상태 추가 계약과 웹 후속은 [posting-delivery](contracts/posting-delivery.md), ADR-0048을 따른다.

| 순서 | 김태민 작업 / Jira | 완료 조건·의존성 |
| --- | --- | --- |
| P0 | **v3→서비스 변환·검증** / 125 | CPU 어댑터·합성 회귀 구현. 원문/버전/별도 receipt 누락은 격리. 실제 연결에는 생산자 Git commit·원문/모델/설정 해시·원장 인계 필요. GPU worker는 제외 |
| P0 연결 준비 | **v3 인계·실제 서비스 연결 검증** / 129 | [인계 자료 목록·규격](contracts/ai-handoff.md), CPU 파일 검사·일괄 검수·중복/상충 회귀 준비. 실제 생산자 자료와 중앙 API 인증/원장/저장 계약을 받은 뒤 실연결 검증. 준비 구현과 전체 완료를 구분 |
| P0 병행 준비 | **서비스 채택 기준·독립 검수** / 117·118·119 | 팀원 split의 누수·출처·신선도·이용 범위 점검. agent/교사 수정/독립 사람 gold 구분. 별도 200건 재분할·교사 생성 제외 |
| P0 기준 소비 | **수용 기준 집계·대조** / 118 | [문서별 채점표 CPU 소비](contracts/ai-acceptance.md) 구현. 실패/누락·빈 분모·그룹별 품질·지연/처리량/VRAM 구분. 기존 정책은 제안이며 독립 자료·SLO 동결·실제 모델 수용 판단은 남음 |
| P1 | **프로필 기반 추천** / 121 | [명시 조건 추천 CPU 소비](contracts/ai-recommendation.md) 구현: 기존 순위·지역/고용/직무 조건·마감·현재 입력·공개 승인 검사, 미상은 확인 필요. 중앙 인증/프로필·실제 검색 연결·사람 관련도 평가는 후속. ADR-0042의 내부 계약 제안이며 HTTP 계약 확정이 아님 |
| P2 | **작성 전 실제 문항·양식 버전** / 124 | [양식 CPU 사전검사](contracts/ai-form.md) 구현: 본문/실제 폼·소유/직무/분기·현재 버전·근거·필수/분량/첨부 확인, 부분 문항과 전체 준비 분리, 옛 초안 재확인. ADR-0043의 내부 계약 제안. 실제 관찰·중앙 API/runner 연결·사이트 검증은 후속이며 미확인은 needs_form |
| P3 | **경험 기반 초안·첨삭** / 122 | 확인 문항·권한 있는 경험으로 초안, 수정 이유·근거·분량 검사. P2와 개인 API 선행. 학습을 선행 조건으로 삼지 않음 |
| P4 | **지원 필드 매핑** / 123 | [CPU 필드 매핑](contracts/ai-field-mapping.md) 구현: 현재 양식/자료 버전·소유·해시·명시 연결을 검사하고 값/근거/누락/충돌 반환. 확인된 분량·첨부 조건 대조, 동의·서약 직접 확인. ADR-0044 내부 계약 제안이며 중앙 자료/runner 실연결·조작·제출은 별도 검증 |

P0 CPU 연결부는 [사용법](../services/ai/app/ai/README.md)대로 호출한다. 합성 fixture 검증과 실제 worker/중앙 저장 연결을 구분하며 v3 Git·실행 기록 인계 전 실연결 완료로 표시하지 않는다. P1은 DTO 고정 후 진행 가능하지만 우리 AI는 한 작업씩 완료·병합한다. P2는 초안보다 먼저 완료한다.

120의 공고 LoRA, 117의 별도 200건 재분할, 124의 추출 모델 재학습, 125의 별도 GPU worker는 **중복 제외**다. 120은 완료가 아니라 보류/중복 제외 백로그다. 다른 팀원 Jira는 대신 생성·완료·배정하지 않는다.

## 5. 완료 기준

- 사람이 모델 답을 보지 않고 원문에서 만든 정답만 독립 gold로 표시한다. 교사 출력 수정 200건은 teacher-assisted 검수다. 학생-교사 일치율만으로 서비스 정확도를 주장하지 않는다.
- v2 pilot은 개발용이다. v3 입력·규격이 다르면 동일 조건 비교로 표시하지 않는다. 문항 누락·자격/마감 오류·미검증 근거·실패도 평가 분모에 남긴다.
- 모델·GPU 작업의 단일 작성자는 기존 역할 배정을 따른다. 팀원 MD는 담당 범위를 재배정하지 않는다.
- 본인 Jira에 착수 전 Epic·SP·완료 조건·진행 중을 반영하고 예정 작업은 백로그에 둔다.
- 사용자 10/23 지시에 따라 검증→scope별 commit/push→develop MR→병합→개발 배포 확인까지 수행한다. master·팀원 MR은 병합하지 않고 원격 필수 검사는 우회하지 않는다.
- 이번에는 그동안 미병합된 설계·랠릿/검색 보완·pilot 재현을 함께 인계한다. 이후 P0~P4별 작은 MR로 진행한다. 문서·CPU 검사·실제 모델 품질·배포·전체 완성을 구분해 보고한다.
