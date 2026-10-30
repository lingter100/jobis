# v3/v4 결과의 CPU 서비스 변환·검증

2026-10-30: [ADR-0084](../../../../docs/adr/0084-posting-work-conditions.md)에 따라 `posting-extract.v4`도 받는다. v4는 직무별 `salary/work_hours/severance` Fact와 `insurance/benefits/duties` Fact 목록을 추가한다. 중앙 조회는 기존 JSON을 그대로 읽고 `posting_table`이 확인된 현재 원문 근거만 표에 투영한다. v3는 변경 없이 지원하며 새 값을 추정하지 않는다. `adapt_v3` 함수명은 호환성을 유지하고 v4의 새 필드도 원출력/후처리 대조 및 감사 원본에 보존한다. 추천용 기존 `collection.v1` 필드 투영 범위는 변경하지 않는다.

## 저장 원문 우선 조회 (153번)

`posting_delivery.read_content`가 저장 원문과 `contentDelivery` 상태를 반환하고,
API 수명주기의 `RefreshWorker`가 기존 수집기를 요청 밖에서 호출한다.
정기 수집과 같은 잠금을 사용하며 GPU·추출 모델은 호출하지 않는다.
대기열 제한·pending 재조회·실패 상태·측정 명령은 [소비 계약](../../../../docs/contracts/posting-delivery.md)을 따른다.

## 명시 조건 추천 CPU 모듈 (121번)

`from app.ai.recommendation import recommend`로 `recommend(request, server_context, now=시간대_있는_datetime)`를 호출한다. [추천 계약](../../../../docs/contracts/ai-recommendation.md)·[ADR-0042](../../../../docs/adr/0042-explicit-condition-recommendation.md)를 따른다. 기존 검색 순위를 받아 지역·고용 형태·직무 조건과 마감·현재 입력·공개 승인 상태를 검사한다. 미상은 확인 필요이며 조건 일치를 지원 자격 충족으로 표시하지 않는다.

서버가 인증·조회한 context와 상태를 주입하는 내부 함수다. 신규 HTTP·중앙 DB·프로필 인증·실제 검색 연결을 구현한 것이 아니다. 수집/모델/색인은 변경하지 않고 GPU·모델을 호출하지 않는다. `python -m pytest tests/ai/test_recommendation.py -q`로 합성 회귀를 실행한다.

## v3 변환 진입점

S15P31B103-125 / [ADR-0038](../../../../docs/adr/0038-v3-cpu-intake-provenance.md).
`from app.ai.posting_intake import adapt_v3`로 불러와 `adapt_v3(record, request, receipt)`를 호출한다.
Python 3.11+, 기존 Pydantic만 사용한다. 파일·DB·HTTP·GPU 부작용이나 신규 endpoint는 없다.

`intake_contract`는 요청/실행 기록, `v3_payload`는 출력 형식, `text_grounding`은 인용 위치, `v3_projection`은 필드 변환, `posting_intake`는 전체 검증 순서와 반환 상태를 담당한다. 하위 변환 함수만 호출해 검증을 건너뛰지 말고 서비스에서는 `adapt_v3`를 진입점으로 쓴다.

## 입력과 신뢰 경계

- `record`: 생산자 JSONL 한 행. `id`, `model`, `prompt_version`, `sampling={temperature,max_tokens}`, `status`, `error`, `finish_reason`, `raw` JSON 문자열, 후처리 `label`을 받는다. 소비하지 않는 실행 통계도 원본에 보존한다. `posting-extract.v3/v4`를 받으며 원출력과 후처리를 각각 검증한다.
- `request`: [intake_contract.py](intake_contract.py)의 `IntakeRequest`. `request_id/source_id/posting_ref/position_ref`, `visibility=public`, `snapshot`, `current_snapshot_id/current_content_sha256`, `expected_artifact`, `requested_fields`, `state`, 시간대 있는 `deadline_at` 또는 null. ID는 문자열이고 record의 숫자 ID만 문자열로 대조한다. 현재 상태는 신뢰한 호출자가 저장소에서 읽어 전달해야 한다.
- `snapshot`: `snapshot_id/content_sha256/normalizer_version/observed_at/scope/completeness`, `documents[{document_id,text,sha256}]`, `links[{link_id,document_id,href,purpose,allowed}]`, `observed_attributes`, `unread_reasons`, `images[{image_id,sha256}]`. scope는 posting/public_application_form뿐이다. 로그인 후 개인 양식 자료는 입력하지 않는다. 링크 허용·개인정보 제외는 호출자 책임이다. URL을 방문하거나 이미지 바이트를 읽지 않는다.
- `expected_artifact`: `schema_version/prompt_version/model_id`, `code_revision/model_revision`(40자리 Git SHA), `prompt_sha256/schema_sha256/config_sha256`. 후자의 다섯 항목이 미확인이라면 null로 표시하며 정상 후보로 통과하지 않는다.
- `receipt`: 모델 답과 별도로 실행기가 남긴 `receipt_version=posting-intake.v1`, `request_id/run_id/input_sha256/raw_sha256/label_sha256/artifact`. 실행 시점의 지정 artifact/원문을 별도 기록해야 한다. 답을 보고 맞춰 만든 receipt는 증거가 아니다. 함수는 호출자 인증·암호 서명을 검증하지 않는다. 이 형태를 생산자와 합의하고 권한 있는 작업 원장을 연결하기 전 외부 API로 노출하지 않는다.

`schema_sha256`는 실제 생산자 생성 스키마, `prompt_sha256`는 실제 사용한 프롬프트, `code_revision`은 추론+후처리 코드 commit을 가리킨다. `config_sha256`는 record.sampling 전체의 canonical JSON 해시다. 수치 표현(0과 0.0 포함)을 실행 기록과 동일하게 보존한다. 필수 temperature/max_tokens 외에 확인된 v3 선택 필드 repetition_penalty/top_p/banned_whitespace_tokens를 허용하고 삭제·정규화하지 않는다. 다른 필드는 계약 검토 전 거부한다([ADR-0041](../../../../docs/adr/0041-unbound-handoff-review.md)). 모델 revision은 표시명/파일 경로와 별도로 기록하며 로컬 가중치는 revision과의 대응을 실행 계층이 보장해야 한다.

## 해시와 반환값

문서/원출력 해시는 문자열 그대로 UTF-8 SHA-256이다. `canonical_sha256`는 `ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False` JSON의 UTF-8 SHA-256이다.

- `snapshot_sha256`: documents/links/observed_attributes/scope/completeness/unread_reasons 객체를 해시한다. 문서 해시도 재계산한다.
- `input_sha256`: source/posting/position ref, snapshot ID/content hash, normalizer version, observed_at, images, visibility를 결합한다. 이미지 내용 자체는 읽지 않으므로 이미지 해시의 진실은 수집 계층이 보장한다.
- receipt의 raw/label 해시를 재계산하고, request ID와 artifact/config도 대조한다.
- `idempotency_key`: adapter version + input hash + artifact + 정렬한 requested_fields. request ID는 재전송 키와 별개다. **키 반환은 중복 실행/저장 억제 구현이 아니다.** 저장소에서 원자적으로 적용해야 한다.

| 반환 | 의미 |
| --- | --- |
| `ok`, `candidate_valid=true` | 요청 필드의 구조·현재 입력·실행 버전·근거 위치 검증 통과. 의미 정답 판정 아님 |
| `needs_review`, payload=null | provenance 누락, 중복 인용, 이미지, 불완전 입력, 문항 범위/제약 미확인 등 |
| `failed`, payload=null | 해시·버전·스키마·원문 구간 오류, 잘린 출력, 생산자 실패, 옛 snapshot 등 |
| `cancelled`, payload=null | 취소·만료된 요청. 늦게 온 결과를 처리하지 않음 |

`publication_allowed=false`, `draft_ready=false`를 항상 반환한다. 반환한 issue의 code/path/severity로 원문을 노출하지 않고 상태를 표시할 수 있다. `audit`에는 원본 record/receipt·원본 해시·검수용 normalized_candidate가 있으므로 내부 비공개 검수 저장에만 쓴다. 검증 실패를 성공으로 재포장하지 않는다. request/record 각 2MB, receipt 16KB를 복제 전에 검사하고 취소는 record 처리 전에 중단한다. 이런 중단과 잘못된 JSON 타입의 원본 보존은 호출자 원장이 담당한다. 함수가 수신 크기 제한이나 저장소 역할을 하지는 않는다.

## 변환과 한계

company/title/jobs/start/end/application_url/questions를 서비스 필드군으로 변환하고 요청하지 않은 군은 생략한다. 단, 반환할 필드만 골라 검증을 우회하지 않도록 원래 record 전체를 검증한다. 날짜에 23:59·시간대를 추가하지 않는다. apply_link는 유일하게 일치하는 허용 관찰 링크 ID다. 직무·문항 ref는 snapshot 내 순번으로 생성하며 중앙 영구 ID로 사용하지 않는다.

known 값·0·false를 보존하고, 문항의 누락된 required/min_length/applies_to는 unknown이다. 단위는 character→characters, byte→bytes, word→words로만 바꾼다. 0 분량 제한은 무제한으로 해석하지 않고 검수한다. 폼 revision·인코딩 등 제약이 없어 문항을 요청한 v3 결과는 항상 needs_review다. 공개 본문의 complete+[]도 전체 양식의 문항 없음이 아니다. 실제 양식 확인/초안 준비 판정은 124번 범위다.

원문의 유일한 exact/whitespace-normalized 인용 구간을 구분하고 반복 인용은 ambiguous로 남긴다. Unicode code point 반열린 구간을 쓰며 JS UTF-16 인덱스를 그대로 넣지 않는다. `verified`나 모델 자기 확신은 승인 근거가 아니다. 인용이 있는지와 해당 인용이 추출값의 뜻을 뒷받침하는지는 별도 검사다. 이미지 근거·후처리 근거 제거·known→unknown 변경도 보존하고 검수한다. `sec_per_item` 등은 `audit.producer_metrics`로 보존할 뿐 단건 latency로 재해석하지 않는다.

현재 확인한 서버 v3 출력에는 완전한 receipt가 없어 실제 worker→저장→조회 통합은 미완료다. 서버 스크립트·데이터·모델·GPU 환경을 이 구현에 맞춰 수정하지 않는다.

## CPU 회귀 실행

`services/ai`에서 `python -m pytest tests/ai/test_v3_intake.py -q`.
[합성 fixture](../../tests/fixtures/ai/v3_intake.synthetic.json)와 테스트 안의 receipt 생성은 계약 시험 전용이다. 실제 공고·모델 출력·독립 사람 gold가 아니며 정확도나 학습 준비 완료의 근거로 사용하지 않는다. 테스트는 네트워크 호출 차단과 신규 프로세스에서 GPU 모듈 미수입도 확인한다.

## 인계 폴더 일괄 검수 (129번)

`python -m app.ai.handoff_cli --bundle <폴더> --requests <별도원장.json> --report <새보고서.json>`으로 실제 파일 해시 검사 후 위 어댑터를 일괄 호출한다. 합성 시험만 `--allow-synthetic`을 붙인다. 입력·기존 보고서 덮어쓰기와 GPU·서비스 저장은 하지 않는다. 정상 검수 0, 검수 필요 2, 입력/실행 오류 1을 반환한다.

`handoff_bundle`은 자료 무결성, `handoff_review`는 별도 요청 목록과 재전송/상충 대조, `handoff_cli`는 로컬 읽기·새 보고서 작성을 담당한다. 한 배치 내 중복 검사는 중앙 DB의 원자적 중복 억제가 아니다. 원장이 최신인지·신뢰할 수 있는지는 호출자가 보장하고 실제 저장 시 재확인해야 한다.

팀원에게 받을 항목·FileRef/manifest/requests 형식·크기 제한·누락 처리·실행 절차는 [인계 계약](../../../../docs/contracts/ai-handoff.md)을 따른다. 보고서에는 원문이 있으므로 OS 접근 권한이 제한된 경로에 보존하고 Git에 올리지 않는다. 실제 인증/저장 연결은 아직 남아 있다.

실행 ID·원장이 없는 기존 자료는 `--requests` 대신 `--unbound`를 명시한다. manifest의 `binding=unbound`, `run_id=null`, 표본의 보관용 `sample_id`, `request_id=null`, `receipt=null`을 요구한다. snapshot의 중앙 ID·시각은 null, 완전성은 unknown으로 남긴다. 실행 당시 기록을 만들지 않으며 `adapt_v3`의 요청 객체도 합성하지 않는다. 기본 loader·일반 원장 경로에서는 이 묶음을 거부한다. 검수 전용 확장이며 중앙 API 규격 합의는 별도다.

이 경로는 `unbound_review`의 형식·Unicode 구간·후처리 검사를 수행한다. 정상 형식도 needs_review, 실패·잘림은 failed이며 결과의 모든 승인 플래그는 false다. 실패 행의 text_spans=[]는 라벨이 없어 검사 불가라는 뜻으로, 근거 검사 통과가 아니다. 입력·보고서 덮어쓰기 금지와 합성 자료 명시 규칙은 일반 CLI와 같다.

## 서비스 품질 수용 기준 (118번)

`python -m app.ai.acceptance_cli --assessment <채점표.json> --policy evaluation/collection/policy.json --report <새보고서.json>`으로 외부에서 채점한 문서별 결과를 집계·대조한다. 모델 답을 채점하거나 GPU를 실행하지 않는다. 배정된 전체 문서를 분모로 유지하고 출처/유형별 오류, 요청별 지연과 처리량, GPU 메모리 측정 종류를 구분한다.

현재 정책은 제안이며 운영 SLO 미정이다. 결과가 높아도 모델 채택·게시·학습을 승인하지 않는다. 입력 형식·분모·종료 코드·남은 실제 수용 조건은 [평가 소비 계약](../../../../docs/contracts/ai-acceptance.md)을 따른다. [합성 예제](../../tests/fixtures/ai/acceptance.synthetic.json)는 실제 품질 자료가 아니다.

## 작성 전 실제 양식 사전검사 (124번)

`from app.ai.form_preflight import assess_form`으로 불러와 `assess_form(request, context, now=aware_datetime)`을 호출한다. 입력 타입은 `form_contract.FormRequest/FormContext`다. [합성 fixture](../../tests/ai/form_fixtures.py)의 `case()`는 최소 호출 예제이며 실제 관찰·권한 증거로 사용하지 않는다.

현재 실제 폼의 공고/직무/분기·소유·revision/해시·문서/인용 구간을 대조하고, 문항의 의미 검수·필수/분량/첨부 제약을 소비한다. context는 인증·현재 저장소 조회·관찰 의미 검수를 마친 서버만 공급한다. caller의 `verified_field_refs`는 해당 양식 해시에 결합된 필드 전체 의미 검수이며 모델의 verified를 복사하는 칸이 아니다.

`eligible_question_refs`와 `form_ready_for_drafting`을 구분한다. 부분 확인에서는 확인 문항 참조를 반환해도 전체 준비 완료가 아니다. 본문의 빈 문항·로그인 필요·범위 미확인을 실제 폼 문항 없음으로 승격하지 않는다. 바뀐 revision/해시의 초안은 `needs_reconfirmation`이며 기존 답변을 삭제하거나 자동 매칭하지 않는다. 생성·학습·제출 권한은 항상 false다.

`services/ai`에서 `python -m pytest tests/ai/test_form_contract.py tests/ai/test_form_preflight.py -q`로 합성 CPU 회귀를 실행한다. 구현/미구현 경계와 상태는 [양식 소비 계약](../../../../docs/contracts/ai-form.md)과 [ADR-0043](../../../../docs/adr/0043-form-preflight-boundary.md)을 따른다. 수집기·모델·runner·중앙 API·실제 사이트 관찰을 구현한 것이 아니다.

## 지원 필드 매핑

`from app.ai.field_mapping import map_fields`로 호출한다. `map_fields(request, context, now=aware_datetime)`는 124번 양식 요청과 프로필/답변/첨부 자료, 명시 field_ref 연결을 소비한다. 입력은 [field_mapping_contract.py](field_mapping_contract.py), 상태·신뢰 경계는 [field-mapping.v1](../../../../docs/contracts/ai-field-mapping.md)과 [ADR-0044](../../../../docs/adr/0044-field-mapping-review-boundary.md)를 따른다.

context는 서버가 인증·현재 자료/폼 조회·의미 연결·사이트 계산 규칙을 검증해 공급한다. 값·첨부 참조·근거는 허용된 mapped 행에만 반환하며 오래된 자료·타인 자료는 전체 반환을 막는다. 0/false·원문 공백을 보존하고, 미확인/다수 후보/누락·동의는 별도 상태다. ready_for_review도 입력·제출 승인이나 접수 성공이 아니다. 개인 값이 있는 결과를 공용 로그에 남기지 않는다.

`services/ai`에서 `python -m pytest tests/ai/test_field_mapping_contract.py tests/ai/test_field_mapping.py -q`로 합성 회귀를 실행한다. [합성 호출 자료](../../tests/ai/mapping_fixtures.py)의 `mapping_case()`는 요청과 context 구조 예시이며 실제 권한 조회를 대신하지 않는다. 중앙 API·runner·실제 한국 사이트 연결, 파일 내용 검사·업로드·입력 재확인은 후속 작업이다. 모델 호출·학습·GPU·파일 읽기·저장은 하지 않는다.

## 실제 지원 양식 관찰·중앙 저장 (158번)

`python -m app.ai.form_observe_cli --url <지원 URL> --output <Git 밖 새 JSON>`으로
공개 실제 지원 양식을 확인한다. Greenhouse는 API+DOM을 대조하고 토스 기본 지원서는 익명 DOM을 읽는다.
토스는 job-detail?job_id 공고 URL도 허용하되 실제 기본 지원 링크의 일치를 먼저 확인한다.
다른 분기·그룹 공고는 실패로 남긴다. 공고 본문을 문항 입력으로 사용하지 않는다.
공개 초기 화면만 확인하므로 전체 문항 없음·생성·제출 승인은 하지 않는다.

중앙 연결은 `--observation <같은 JSON> --central-config <비공개 endpoint/token JSON>`으로 수행한다.
중앙 POST 뒤 전체 GET 재조회가 일치해야 종료 코드 0이다. 관찰만 완료하면 2이며 SQLite에 저장하지 않는다.
필드 대안·제약·오류·동시 재전송·설정은 [관찰 계약](../../../../docs/contracts/application-form-observation.md),
실제 결과는 [EXP-0018](../../../../docs/records/experiments/0018-application-form-observation.md)을 따른다.

## 인증·조건부 양식의 연결 소비 (172번)

`session_form_service.prepare_for_application`은 중앙 연결 소비자와 `session_form.bind_session_form`을
연결한다. `session_form_contract`가 입력 단일 기준이다. DOM 메타데이터 읽기 함수는
`form_dom_reader.js`이며 runner의 인증된 page에서 실행할 소스다. AI에서 로그인/쿠키를 받지 않는다.

`prepared`는 private snapshot을 만들었다는 의미이고 저장/검수 완료가 아니다.
172의 중앙 FormWorkspace가 내부 `/internal/session-form/prepare`를 호출한 뒤 소유권·revision을
재검사하고 private MySQL 관찰을 저장한다. runner는 별도 서비스이며 171 공개 자동 작업은 그대로다.
`form_binding_client`의 GET endpoint 제공자는 이번 구현 범위가 아니고 실제 경로로 사용하지 않는다.
[계약·인계 예시·남은 기능](../../../../docs/contracts/session-form-binding.md),
[ADR-0053](../../../../docs/adr/0053-authenticated-form-binding.md), EXP-0022을 참고한다.

합성 회귀는 `python -m pytest tests/ai/test_session_form.py tests/ai/test_form_binding_client.py
tests/ai/test_session_form_service.py -q`로 실행한다. 실제 Chromium 합성 로그인/조건부 폼 회귀는
`FORM_DOM_BROWSER_TEST=1 python -m pytest tests/ai/test_form_dom_reader.py -q`로 별도 실행한다.
