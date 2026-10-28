# 작성 전 실제 양식의 CPU 사전검사

- 작성 이력: 김태민 / [S15P31B103-124](https://ssafy.atlassian.net/browse/S15P31B103-124).
- 결정: [ADR-0043](../adr/0043-form-preflight-boundary.md), 제품 흐름은 [작성 전 양식 확인](../jobis-workflow-redesign.md).
- `form-preflight.v1`은 내부 소비 계약 **제안**이다. 중앙 API·runner와 합의된 HTTP/DB 규격이 아니며 실제 사이트 탐색·저장·모델 호출은 없다.

## 호출과 신뢰 경계

`assess_form(request, context, *, now)`는 [form_preflight.py](../../services/ai/app/ai/form_preflight.py)의 순수 함수다. 타입·필수 필드는 [form_contract.py](../../services/ai/app/ai/form_contract.py)가 단일 기준이다. 숫자/문자열·bool을 자동 변환하지 않고 미합의 필드는 거부한다. 생성 답변·파일 본문·쿠키·토큰·입력된 개인정보는 넣지 않는다. 문서는 관찰자가 개인 입력값을 제거한 문항·필드 메타데이터다.

| 입력 | 값·책임 |
| --- | --- |
| request.application | 권한 있는 지원 작업의 application_ref/owner_id/posting_ref/position_ref/branch_ref. ref는 호출 계층 식별자이며 수집 ID나 중앙 ID 형식을 새로 확정하지 않음 |
| request.snapshot | 없으면 null. 있으면 아래 양식 확인본. 공개 본문 scope=posting도 받을 수 있지만 실제 폼으로 사용하지 않음 |
| request.draft_bindings | 소유권을 확인해 조회한 초안 참조와 form_revision/form_sha256/field_ref. 답변 내용은 받지 않음 |
| context | 인증된 주체·지원 작업 대상, **현재** 양식 revision/해시 쌍(null 쌍 허용), observation_accepted/coverage_verified, verified_field_refs/verified_evidence_refs |
| now | 테스트/서버가 제공한 timezone 있는 datetime. 미래 observed_at 거부. 모듈은 시간을 직접 읽지 않음 |

context는 사용자·모델의 자기 선언이 아니다. 서버가 승인된 관찰 출처, 현재 선택 분기의 전체 확인 여부, 각 필드의 종류·문항·적용·필수·분량/첨부 조건과 근거의 **의미 대응 전체**를 검증한 상태여야 한다. 목록의 ID만 맞추거나 인용이 존재한다는 사실만으로 의미 검수를 완료하지 않는다. 이 검수 상태는 current_form_sha256에 결합되어야 한다. 함수는 HTTP 인증·서명·원장 조회를 하지 않으며 외부에 그대로 노출하면 이 경계가 성립하지 않는다.

## 확인본과 근거

양식은 form_revision/content_sha256, 공고·직무·branch_ref, scope, public/private와 owner_id, observed_at, access, completeness/unread_reasons, documents/evidence/fields를 가진다. 인증 뒤 읽은 자료는 private이며 해당 사용자와 일치해야 한다. 실제 사이트 URL·탐색 단계·실행 기록의 소유/보관은 관찰 계층이 담당하고, 이 모듈에는 선택 분기와 확인 범위의 결론을 공급한다.

문서는 UTF-8 문자열 SHA-256을 가진다. 근거 start/end는 Python Unicode code point 반열린 구간이며 `text[start:end] == quote`여야 한다. JS UTF-16 오프셋을 그대로 보내지 않는다. 이미지 좌표·OCR·원시 DOM 속성은 지원하지 않는다. 추후 관찰자가 근거 있는 텍스트로 인계하거나 별도 계약을 합의해야 하며 임의 인용을 만들지 않는다.

`form_sha256(snapshot)`은 `{contract_version: "form-preflight.v1", snapshot: 자기 content_sha256만 제외한 전체 객체}`를 canonical 직렬화한다. `ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False`의 UTF-8 SHA-256이다. 소유·대상·시각·문서·근거·필드 순서/제약까지 결합하며 빠진 선택값도 스키마에 따라 명시적 null로 포함한다. 공고 수집의 snapshot/input 해시나 messages 해시와 다르다. 호출 시 현재 원장 해시와 대조한 뒤 문서·근거를 재검사한다.

요청 JSON은 최대 2MB, context는 500KB, 문서 32개, 근거 2,048개, 필드/초안 256개다. ID 중복·없는 근거·잘못된 구간·완료인데 미관찰 사유가 있는 모순은 거부한다. 확인된 빈 양식에도 관찰 문서가 필요하다. 입력값·검증 예외를 결과나 일반 로그에 내보내지 않는다.

## 필드 규칙

| 필드 | 보존·판정 |
| --- | --- |
| field_ref/kind/label/evidence_refs | 확인본 내 참조. kind=essay/profile/attachment/consent/other. 순서로 다른 버전의 문항을 자동 매칭하지 않음. other는 재분류 필요 |
| applies / required | state=known/not_stated/unknown/conflicting, value=bool 또는 null, evidence_refs. known만 값을 가지며 false는 미상과 다름. 미확인 필수 여부를 optional로 추정하지 않음 |
| length (essay만) | state=specified/unlimited/not_stated/unknown/conflicting. min/max/단위/공백/인코딩/계산 정의와 근거. 최소 누락은 null로 보존; 최대 누락은 자동 준비 불가. 명시 무제한만 unlimited |
| 길이 세부 | unit=characters/bytes/words. count_spaces·counting_rule은 실제 확인 값을 요구. bytes는 encoding도 필요. 0을 무제한으로 해석하지 않음. 답변 매핑 시 지원하는 계산은 [123번 계약](ai-field-mapping.md), 생성·첨삭 검증은 122번 후속 |
| attachment (attachment만) | state·extensions·max_bytes·근거. 값이나 검수가 빠지면 확인 필요. 0 bytes도 무제한으로 바꾸지 않음. 파일을 읽거나 업로드하지 않음 |
| consent | 관찰 내용이 확인돼도 USER_ACTION_REQUIRED 유지. 체크·서명·동의를 자동 승인하지 않음 |

필드와 근거가 모두 서버의 의미 검수 목록에 있어야 confirmed다. 해당 분기에 적용되지 않는 사실이 확인됐으면 not_applicable로 남기고 작성 대상에서 제외한다. 이를 새 분기의 문항 없음으로 확장하지 않는다.

## 반환과 다음 처리

| status | 의미 |
| --- | --- |
| ready | 현재 실제 폼 전체·필드 제약 확인, 작성 대상 서술 문항 있음 |
| no_questions | 현재 선택 분기의 실제 폼 전체·필드 의미 확인 결과 작성 대상 서술 문항 없음. 생성 생략 후 이력/첨부 준비로 연결 가능 |
| partial | 일부 범위만 확인했지만 확인된 서술 문항 있음 |
| needs_form | 미관찰·본문만 있음·현재 버전 미확인·대상 변경·접근 실패·확인된 문항 없는 부분 자료 |
| needs_auth | 인증 필요. 함수는 로그인하지 않음 |
| needs_review / needs_confirmation | 관찰 출처 미확인 / 필드 의미·분량·필수·첨부 등 확인 필요 |
| stale_form | 요청의 양식과 현재 원장 버전/해시가 다름. 새 확인본 조회 필요 |
| forbidden / failed | 지원 작업·개인 폼 소유 불일치 / 규격·해시·원문 구간·시각 오류 |

`fields`는 field_ref/kind/status/issues만 반환한다. 문항·개인 원문을 복제하지 않는다. `eligible_question_refs`는 현재 확인본에서 확인된 서술 문항 참조다. partial/needs_confirmation일 때도 개별 확인 문항을 사용할 수 있으나 전체 `form_ready_for_drafting`은 false다. 첨부 조건 등 다른 필드가 미확인이면 전체 준비 완료는 보수적으로 막는다. ready/no_questions만 이 플래그가 true다.

`generation_authorized`, `submission_allowed`, `training_allowed`는 항상 false다. 이 결과로 개인 경험 조회·생성 권한·제출 승인·접수 완료를 만들지 않는다. 생성 시 122번에서 자료 소유·버전·문항의 당시 제약을 다시 확인해야 한다.

`draft_checks`는 같은 form revision/해시이고 현재 eligible 문항에 연결된 경우만 current_form_binding이다. 나머지는 needs_reconfirmation이다. 문항 이름·순번이 같아도 옛 버전은 자동 재사용하지 않는다. current_form_binding도 answer_validated=false이며 답변 내용·분량·경험 근거를 검사한 결과가 아니다. stale/forbidden 등 중단 시에는 binding 검사를 진행하지 않는다. 기존 초안 수정·삭제·매칭은 하지 않는다.

## 검증과 남은 연결

합성 시험은 [form_fixtures.py](../../services/ai/tests/ai/form_fixtures.py), 계약·사전검사 회귀는 [test_form_contract.py](../../services/ai/tests/ai/test_form_contract.py)와 [test_form_preflight.py](../../services/ai/tests/ai/test_form_preflight.py)다. 실제 사이트 수집률·사용자 권한·모델 정확도·초안 품질 평가가 아니다. 학습·추론·재수집은 하지 않는다.

남은 연결: 중앙 application/form/field ID와 소유권·현재 버전 조회, collector/runner의 공개/인증 후 관찰 및 선택 분기·미관찰 범위·의미 확인 상태, 실제 한국 사이트 시험, 생성/저장 시 최신 버전 재확인. 현재 해시는 당시 기록과 원장 일치만 검사하므로 사이트가 이후 바뀌지 않았음을 보장하지 않는다. 갱신 주기·SLO는 임의로 확정하지 않는다. 124번 전체 완료와 이 CPU 모듈 완료를 구분한다.
