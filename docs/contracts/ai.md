# AI 계약: 공개 공고 수집 v1 제안

> 2026-10-27: 개인별 고정 담당 없이 [업무를 선택](../team-work-allocation.md)한다. 공고 모델 생산과 서비스 변환·검증 소비의 기술 경계는 [통합 계획](../ai-collection-work-plan.md)과 아래 v3 규격을 따른다. 신규 HTTP API 구현·배포 완료를 의미하지 않는다.

- 작성일: 2026-10-22. 현재 작업자는 Jira에서 확인한다. 모델·수집·중앙 API·runner의 입출력은 작업 단위로 연결하며 특정인에게 소유권을 부여하지 않는다.
- 범위: `collection.navigate.v1`, `collection.extract.v1`. HTTP endpoint·GPU 연결·DB 저장이 구현됐다는 뜻은 아니다.
- 근거: [상세 설계](../ai-collection-design.md), [데이터·평가](../ai-collection-data-evaluation.md), [ADR-0028](../adr/0028-ai-assisted-posting-collection.md)·[0029](../adr/0029-collection-baseline-model-runtime.md).
- 예시: [examples.synthetic.json](../../services/ai/evaluation/collection/examples.synthetic.json). 직접 작성한 한국어 예시이며 실제 공고·검수 정답·모델 출력이 아니다.

## 1. 공통 요청 봉투

| 필드 | 규격 |
| --- | --- |
| `contract_version` | `collection.v1` |
| `request_id` / `task` | 재시도와 연결할 요청 ID, 위 두 작업 중 하나 |
| `source_id` / `posting_ref` / `position_ref` | 수집기 내부 식별자. 아직 공고 ID가 없으면 source와 discovery ref 사용. 직무가 미상이면 null |
| `visibility` | 첫 버전은 `public`만. 사용자 이력·지원서·쿠키·토큰은 입력 금지 |
| `snapshot` | `snapshot_id`, `content_sha256`, `normalizer_version`, `observed_at`(시간대 포함), `scope`, `completeness` |
| `documents` | 관찰 원문 `document_id`, `text`, `sha256`. 하나의 요청에 여러 구간을 묶을 수 있음 |
| `links` | `link_id`, 화면 문구, 관찰 href, 발견 문서/위치, 수집기가 정한 허용 읽기 목적. href는 모델이 수정하지 않음 |
| `observed_attributes` | 관찰된 폼 속성 등의 ID/값/근거. 텍스트에서 확인하지 못한 required·maxlength를 모델이 생성하지 않음 |
| `requested_fields` | 필요한 필드 목록. 첫 정확 추출 평가는 `questions`만 요청 가능 |
| `budget` | 읽기/깊이/시간 잔여량, 모델 입출력 상한. 수집기가 부여·차감 |
| `artifact_ref` | 지정된 모델·프롬프트·스키마 번들 버전. 결과에도 같은 버전 반환 |

`snapshot.content_sha256`는 `documents`, `links`, `observed_attributes`, `scope`, `completeness`, `unread_reasons`를 키로 하는 객체를 키 정렬·공백 없는 JSON(Python `ensure_ascii=False, sort_keys=True, separators=(",", ":")`)로 직렬화한 UTF-8 바이트의 SHA-256으로 제안한다. 예시는 이 규칙을 따른다. 읽기 범위/완전성 변화도 재처리 키에 포함한다. 문서 해시는 해당 `text` 그대로의 UTF-8 바이트다. 관찰 시각은 원문 게시 시각이 아니다. `complete`는 명시한 읽기 범위 안에서의 완전성이지 로그인 후 모든 폼을 확인했다는 의미가 아니다.

원문이 모델 한도를 넘으면 수집/전처리기가 섹션별 요청으로 나누고 부모 snapshot과 미읽은 구간을 남긴다. 여러 구간을 합치는 집계기가 전체 범위를 확인하기 전에는 모델 한 번의 빈 답을 `문항 없음`으로 확정하지 않는다.

## 2. 결과 봉투와 필드 상태

결과는 `contract_version`, `request_id`, `task`, `snapshot_id`, `input_content_sha256`, `artifact_ref`, `outcome`, `payload`, `evidence`, `issues`를 반환한다. 실행기가 기록한 `finish_reason`, 입력/출력 토큰·시각·재시도 횟수는 모델 자가 신고와 분리한다.

`outcome`은 `ok | partial | needs_review | failed | cancelled`다. `ok`는 해당 요청 필드의 추출 완료이며 게시 승인이 아니다. 선택적 값이 명시되지 않은 정상 결과도 `ok`일 수 있다. 핵심 값의 충돌은 `needs_review`, 입력 읽기 실패는 `failed`다.

각 사실 필드는 `{value, state, evidence_ids}`다. `state`는 다음과 같다.

| 상태 | 의미·값 |
| --- | --- |
| `known` | 원문/관찰에 있음. value는 타입에 맞는 값, evidence_ids는 1개 이상 |
| `not_stated` | 읽은 범위에 미기재. value=null. 검색한 범위를 결과/이슈에 남김 |
| `unknown` | 자료나 범위가 부족해 판정 불가. value=null |
| `conflicting` | 근거가 충돌. value=null, 충돌하는 근거 둘 이상과 이슈 |
| `not_applicable` | 조건부 분기상 해당 없음이 확인됨. value=null, 분기 근거 필요 |

빈 문자열·0·false를 null 대용으로 쓰지 않는다. 명시적으로 필수가 아니면 `false+known`, 표시가 없으면 `null+not_stated`다. 명시적인 무제한은 원문 표현/별도 제약 상태로 보존하며 숫자 0으로 뭉개지 않는다.

근거 `evidence_id`는 요청의 `document_id`, `start`, `end`, `quote`를 가리킨다. `start/end`는 정규화된 문자열의 **Unicode code point 기준, 0부터 시작하는 반열린 구간**이며 `text[start:end] == quote`다. Python과 JS의 문자열 인덱스 단위 차이를 어댑터에서 처리한다. 폼 속성은 별도 `observed_attribute_id` 근거를 사용할 수 있지만 첫 예시는 텍스트만 사용한다.

## 3. 탐색 결과

`payload`는 `action`, `selected_link_ids`, `selected_region_ids`, `reason_code`를 포함한다.

- `action`: `read_candidates | stop | needs_auth | budget_exhausted | needs_review`.
- 선택 ID는 입력의 부분집합이며 임의 URL·셀렉터·스크립트·도구 인수를 받지 않는다.
- 수집기는 모델의 제안을 실행하기 전에 목적·도메인·리다이렉트·읽기 부작용·예산을 다시 검사한다. 폼 생성/임시 저장/제출 동작은 거부한다.
- 정답 경로가 여러 개면 라벨은 허용 ID 집합과 도달 조건을 가진다. 모델 이유 문장의 문장 일치도를 성공 조건으로 삼지 않는다.
- 이미 방문한 snapshot/링크를 반복 선택하면 예산을 차감하고 순환을 종료한다. 실패를 `stop+문항 없음`으로 바꾸지 않는다.

## 4. 추출 결과

| 필드군 | 최소 내용 |
| --- | --- |
| `company`, `title` | 원문 값과 선택적 정규화 값, 근거 |
| `positions` | 직무별 ref, 이름, 경력/신입·고용형태·지역·필수/우대 조건과 근거; 공통 조건 범위 |
| `schedule` | 원문 일정, 의미(`application_open/close/published` 등), 날짜/시간 정밀도, 시간대. 모르면 null |
| `apply_link` | 관찰 link_id. 새 URL 생성 금지 |
| `questions` | 아래 문항 구조와 확인 범위 |

요청하지 않은 필드군은 생략한다. 요청한 필드는 빈 값으로 숨기지 말고 상태를 반환한다. API의 공개 공고 DTO로 변환하는 일은 게시 어댑터이며 모델 출력이 곧바로 DB 행이 되지 않는다.

`questions` 결과:

- `status`: `complete | none_confirmed | partial | requires_auth | unreadable`.
- `scope`: 공개 본문/공개 지원 섹션/선택 직무·분기 등 관찰 범위.
- `items`: `item_ref`(snapshot 내 식별자), `order`, `text`, `required`, `min_length`, `max_length`, `length_unit`, `count_spaces`, `applies_to`.
- `text`는 원문 문항, 제한/필수 규칙은 각자 사실 필드다. `length_unit`은 `characters | bytes | words | other` 또는 null이고, 바이트 인코딩이나 글자 계산 방식이 미상이면 별도 unknown 이슈를 남긴다.
- `none_confirmed`는 요청 범위를 완전히 읽고 없음이 확인된 경우에만 허용한다. 공개 본문에서 없었다는 사실을 전체 지원 절차의 문항 없음으로 확장하지 않는다.
- `item_ref`는 영구 질문 ID가 아니다. 저장 단계에서 이전 양식 버전과 매칭하되 문항 순서만으로 동일 질문을 판정하지 않는다.

## 5. 검증·오류·재처리

| 검사/오류 코드 | 처리 |
| --- | --- |
| `INVALID_OUTPUT` | 타입·필수 키·enum·최대 크기·중복 ID 위반. 최대 1회 형식 수정, 실패 보존 |
| `UNSUPPORTED_EVIDENCE` | 잘못된 원문 해시/문서/구간/인용, 관찰되지 않은 링크. 게시 금지 |
| `SEMANTIC_CONFLICT` | 날짜·문항 제한·직무별 값 충돌. 근거를 보존하고 확인 필요 |
| `INPUT_INCOMPLETE` / `OUTPUT_TRUNCATED` | 부분 자료/출력 한도 종료. 분할·재수집 대상으로 표시, 정상 빈 답 금지 |
| `AUTH_REQUIRED` / `SOURCE_BLOCKED` | 공개 수집 중단. 개인 runner 요청 대상과 공개 접근 장애 구분 |
| `TIMEOUT` / `RESOURCE_EXHAUSTED` | 실행기 판단으로 제한 재시도/축소. 모델이 보고한 사용량으로 판단하지 않음 |
| `STALE_SNAPSHOT` | 결과의 입력 버전과 저장소 현재 원문이 다름. 옛 결과 보관 후 새 버전 재처리 |
| `CANCELLED` | 호출자 취소/만료. 이후 도착한 결과 게시 금지 |

재전송 키는 `(task, source/posting/position, snapshot hash, normalizer version, model/prompt/schema artifact)` 조합이다. 요청 ID와 재전송 키를 구분한다. 실행기가 실제 모델 종료를 지원하지 않더라도 취소된 결과의 게시를 막고 사용한 자원은 기록한다. 시간 초과 후 결과가 늦게 도착해도 요청의 현재 상태를 확인한다.

모델 자기 확신 수치는 게시 판정으로 사용하지 않는다. 원문에 인용문이 존재한다는 자동 검사와 그 인용문이 값의 뜻을 뒷받침한다는 검수 평가를 구분한다. 개인정보·인증 자료는 이 공개 계약에 들어오면 거부한다.

## 6. 구현 전 확인할 계약 시험

정상 한국어 문항, 제한 미기재, bytes/characters 차이, 필수=false, 충돌, 원문 읽기 실패, 로그인 필요, 잘린 출력, 섹션 밖 근거, 같은 제목의 다직무, 관찰되지 않은 링크, 옛 버전 결과, 재시도 중복, 취소 후 늦은 결과를 시험한다. 직접 만든 예시는 계약 설명용이고 실제 한국 공고 성적은 별도 정답 세트로 평가한다.

2026-10-23의 125번에서 아래 v3 CPU 어댑터와 합성 계약 시험을 구현했다. 전체 collection.v1 HTTP handler·저장·실제 worker 통합은 후속 범위다. JSON 구문 확인이나 합성 자료의 CPU 시험을 모델 정확도로 보고하지 않는다. 추천·초안·첨삭·개인 양식 매핑 계약은 후속 버전에서 별도로 정의한다.

## v3 서비스 연결 경계 (2026-10-23)

서버 `extract_v3.py`의 `posting-extract.v3` / `teacher-v3.1`을 읽어 확인한 연결 제안이다. 생산자 소스와 샘플이 Git에 반영되고 담당자 간 필드를 맞추기 전에는 실연결 완료로 표시하지 않는다. 기존 v2 validator에 v3를 그대로 통과시키거나 v3 스키마를 우리 경로에서 재작성하지 않는다.

| 인계 항목 | 서비스 소비 규칙 |
| --- | --- |
| 출력·실행 버전 | schema version, prompt version/hash, 코드 commit, 모델 revision, 생성 설정 hash, 실행 ID 각각 보존. 모델 표시명만으로 동일 실험 판정 금지 |
| 원문 | source/posting/position ref, snapshot ID/hash, 문서/이미지 해시, 관찰 시각, scope/completeness 필요. 누락 시 격리 |
| 원출력·후처리 | raw JSON/오류·finish_reason과 후처리 label·downgrade 통계 분리. 모델 원래 진술을 덮어쓰지 않음 |
| 텍스트 근거 | unique exact / normalized match / ambiguous / not found 구분. 첫 일치 위치만 부여된 다중 일치는 검수 대상 |
| 이미지 근거 | verified=false 보존. 텍스트 불일치를 이미지로 전환해도 검증 완료가 아님. 핵심 조건·게시 확정값 사용 보류 |
| 문항 | v3에 없는 item_ref/required/min_length/applies_to/scope를 사실로 생성하지 않음. scope·양식 revision은 관찰 계층에서 수신. 순번은 영구 ID가 아님 |
| 빈 문항 | complete + []는 공개 원문 범위의 결과. 실제 폼 none_confirmed·초안 준비 완료로 자동 변환 금지 |
| 단위 | character→characters, byte→bytes, word→words 명시 변환. 인코딩·공백 포함 미상은 unknown 유지 |
| URL | 모델 문자열과 관찰 링크·허용 출처 대조. 임의 생성 URL 게시/방문 금지 |
| 상태 | 문법 통과·근거 검증·의미 검수·서비스 사용 가능 분리. 빈 jobs/실패/잘림/옛 snapshot/취소 후 늦은 결과는 정상 완료 불가 |
| 속도·자원 | batch throughput과 단건 latency, cold/warm, peak allocated/reserved 또는 장치 전체 사용량·샘플 간격 명시. batch 시간/건수를 순차 latency와 혼합하지 않음 |

CPU 구현은 [`services/ai/app/ai/`](../../services/ai/app/ai/README.md)의 `adapt_v3(record, request, receipt)`이며 시험은 `services/ai/tests/ai/test_v3_intake.py`다. 정확한 입력 필드·해시 규칙·사용법은 모듈 README와 [ADR-0038](../adr/0038-v3-cpu-intake-provenance.md)을 따른다. `posting-intake.v1`은 이 소비 어댑터의 버전이고 collection.v1 전체 API 구현이 아니다.

129번의 [인계 계약](ai-handoff.md)은 실제로 받을 코드·입력·출력·버전·실행 기록과 CPU 파일 검수 절차를 정한다. 별도 신뢰 요청 목록과 일괄 대조하고 재전송/상충/미도착 결과를 기록하지만 HTTP 인증·DB 저장·영구 중복 억제 구현은 아니다. 관련 결정은 [ADR-0039](../adr/0039-v3-handoff-preflight.md)다.

118번의 [평가 소비 계약](ai-acceptance.md)은 외부 채점표를 CPU로 집계해 추출 절대 기준과 대조한다. 모델 비교 실행기·채점기·채택 승인기가 아니며 제안 정책과 독립 사람 근거 없는 평가를 서비스 채택으로 승격하지 않는다. [ADR-0040](../adr/0040-service-quality-acceptance.md)을 따른다.

신뢰한 호출자가 현재 요청 상태/원문 snapshot/지정 artifact를 전달하고 별도 실행 기록 receipt의 request·원문·raw/label·모델/코드/프롬프트/스키마/설정 해시를 대조한다. 없는 실행 정보를 사후 생성해 승인하지 않는다. receipt는 호출자 인증이나 암호 서명이 아니며 실제 producer와의 인계 규격은 합의 대기다. 이번에 읽은 서버 v3 기록만으로는 정상 후보에 필요한 provenance가 부족하다.

검증 결과는 `ok/needs_review/failed/cancelled` 중 하나다. `candidate_valid=true`는 구조·원문 구간·현재 입력과 실행 버전 검사 통과이며, 인용의 의미 정확도를 판정하지 않는다. `publication_allowed=false`, `draft_ready=false`는 항상 유지한다. 문제가 있는 결과의 payload는 null, 원본·검수용 변환 후보는 비공개 audit로 분리한다. 취소/크기 초과는 복제 전 중단하므로 호출자가 원출력을 보존해야 한다.

직무·문항 ref는 snapshot 내부 식별자이고 원래 v3에 없는 제약은 unknown이다. questions를 요청하면 실제 폼 revision·제약 인계 전까지 needs_review이며 complete/none_confirmed로 승격하지 않는다. 재전송 키를 반환하지만 저장소의 원자적 중복 억제는 구현하지 않는다. collector·학습·GPU worker·중앙 공고/직무/양식 ID·신규 HTTP endpoint·인증·DB 스키마는 수정하지 않았다. 합성 fixture 검사와 실제 v3 통합 검사를 구분한다.

## 오프라인 posting-extract.v2 연결 (2026-10-22, 재현 보관)

`services/ai/modeling/posting_extract/contract.py`는 교사 라벨 후보용 payload 검사다. collection.v1 서비스 endpoint나 전체 envelope 구현을 뜻하지 않는다. `Fact.value/state/evidence_ids`, 문항 `item_ref/order/text/required/min_length/max_length/length_unit/count_spaces/applies_to`, 문항 status/scope를 보존한다. 경력과 고용형태를 별개 필드로 둔다.

텍스트 근거는 문서 ID·Unicode code point start/end·정확한 quote다. 이미지 입력을 위해 `kind=image`, 타일 ID·픽셀 box·quote를 오프라인 확장했다. 이미지 좌표 유효성이 인식한 글자/의미의 정확도를 보증하지 않는다. 서비스에 연결할 때 검수한 OCR/관찰 자료로 근거를 변환하거나 이미지 근거 지원을 별도 버전으로 확정해야 한다. 이 변환은 아직 구현하지 않았다.

오프라인은 일정 원문과 정밀도를 보존한다. 정규화 날짜·관찰 링크/폼 속성·request_id·artifact_ref·현재 내용 버전 대조는 서비스 어댑터의 후속 책임이다. 동일한 상태 원칙을 쓰지만 두 스키마가 그대로 호환된다고 주장하지 않는다. 출력 형식 통과를 게시·학습 승인으로 전달하지 않는다.

2026-10-23 검증 보완(ADR-0035, S15P31B103-116): 실행 기록의 `strict_valid`는 Fact 상태·근거 위치·문항 범위 검증 통과, `usable_candidate`는 그 이후 각 직무에 최소 하나의 known 사실이 존재한다는 표시다. `jobs=[]` 또는 미상/충돌만 있는 직무가 있으면 `review_reasons`와 `status=needs_review`를 남기며 정상 후보 완료로 건너뛰지 않는다. 빈 known 문자열·빈 근거 ID/quote는 거부한다. 0·false 값은 그대로 허용한다. 원출력이나 좌표·상태를 자동 수정하지 않는다. 이 최소 내용 표시는 의미 정확도·문항 완전성·게시·학습 승인과 다르다. 검수 상태는 pending, 학습 적격성은 false로 남는다.
