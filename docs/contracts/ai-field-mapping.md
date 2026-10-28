# 지원 양식 필드 매핑 CPU 계약

- 작성 이력: 김태민 / [S15P31B103-123](https://ssafy.atlassian.net/browse/S15P31B103-123).
- 결정: [ADR-0044](../adr/0044-field-mapping-review-boundary.md), 선행 검사: [form-preflight.v1](ai-form.md).
- `field-mapping.v1`은 내부 Python 계약 **제안**이다. 중앙 HTTP DTO·DB·runner 이벤트 규격 확정이 아니다.

## 호출과 소유 범위

`map_fields(request, context, *, now)`는 [field_mapping.py](../../services/ai/app/ai/field_mapping.py)의 순수 함수다. 타입·필수 필드는 [field_mapping_contract.py](../../services/ai/app/ai/field_mapping_contract.py)가 단일 기준이다. 실제 사용자 자료 조회·AI 생성·브라우저 입력·파일 읽기/업로드·제출은 하지 않는다. 기존 124번 사전검사를 재사용하며 원본 입력을 변경하지 않는다.

| 입력 | 의미 |
| --- | --- |
| request.form | 전체 `form-preflight.v1` 요청. 현재 지원 작업·공고/직무/분기·실제 양식 revision/hash·필드 및 근거 |
| request.materials | 소유 자료 목록. material_ref/owner_id/revision/kind/value/file/answer_binding/answer_application_ref/evidence_refs. 불필요한 필드도 명시적 null 필요 |
| request.bindings | field_ref → material_refs 목록. 라벨이나 순서로 추측하지 않으며 다수 후보는 자동 선택하지 않음 |
| context.form | 인증·현재 양식 조회·의미 검수 상태를 공급하는 기존 FormContext |
| context.materials | 이 지원 작업의 인증 주체가 조회·사용할 수 있는 **현재** 자료의 material_ref/revision/sha256. 삭제·권한 철회 자료 제외 |
| context.verified_bindings | 해당 현재 양식의 필드와 현재 자료 사이 의미가 확인된 field_ref/material_ref 쌍 |
| context.length_policies | 현재 양식 해시에 결합해 확인한 field_ref/mode/whitespace 계산 규칙 |
| now | 시간대 있는 datetime. 기존 관찰 미래 시각 검사에 사용 |

context는 독립적인 인증·저장소 조회·관찰 검수 결과여야 한다. 사용자나 모델이 보낸 `verified`·해시를 복사하면 안 된다. 자료의 근거·초안 허용 상태·첨부 메타데이터도 서버가 검증한 뒤 허용 목록에 넣는다. 이 함수는 인증·근거의 사실성·파일 바이트를 검증하는 서버가 아니다. verified_bindings와 계산 정책은 현재 form 해시 및 현재 자료 상태를 대상으로 재구성해야 하며 옛 검수를 재사용하지 않는다.

요청은 최대 4MB, context 1MB, 자료/필드 연결 각 256개, 필드당 후보 32개, 의미 확인 쌍 2,048개다. 기존 form의 2MB/500KB 제한도 적용한다. 알 수 없는 필드·중복 ID·없는 자료 참조·잘못된 타입은 거부하며 검증 예외의 개인 원문을 반환하거나 로그에 기록하지 않는다.

## 자료와 값 보존

| kind | 허용 값·조건 |
| --- | --- |
| profile | 문자열·정수·bool·null 중 한 값. 숫자 문자열의 앞자리 0, 정수 0, bool false 보존. 목록·중첩 객체·float 미지원 |
| answer | 문자열 원문 + answer_application_ref + DraftBinding(draft_ref=material_ref, form_revision/form_sha256/field_ref). 현재 지원 작업·양식·필드와 정확히 같아야 함 |
| file | value=null, file={file_ref,sha256,size_bytes,extension}. 경로·URL·파일 본문 없음. extension은 점 없는 영숫자 이름 |

각 자료에는 최소 하나의 evidence_ref가 필요하다. 이는 중앙 자료의 근거 참조이며 폼 텍스트 인용 구간과 다르다. 소유 서버가 실제 출처·자료 버전·내용 대응을 확인해야 하며 함수는 참조를 보존한다. `material_sha256`은 `{contract_version:"field-mapping.v1", material:전체 자료 객체}`의 canonical JSON UTF-8 SHA-256이다. `ensure_ascii=False, sort_keys=True, separators=(",",":"), allow_nan=False`; null과 배열 순서를 포함한다. `Material.model_dump()` 결과로 계산한다. 파일의 내용 해시와 자료 객체 해시는 서로 다르다.

반환 전에 **모든** 자료의 소유자·허용 목록·현재 revision·전체 해시를 검사한다. 사용하지 않은 타인 자료가 섞여도 전체 값을 반환하지 않는다. 해시만 맞아도 의미 연결이 확인되지 않으면 매핑하지 않는다. 답변 원문을 자르거나 공백·줄바꿈·이름·날짜 형식을 고치지 않는다. 빈 문자열·공백만 있는 문자열·null은 누락, 0/false는 실제 값이다.

## 분량·첨부와 사용자 동작

124번에서 의미·필수 여부·분기 적용·분량/첨부 조건이 확인된 필드만 매핑한다. profile→profile, answer→essay, file→attachment가 고정 대응이다. `other`나 미확인 필수 여부를 이름으로 추측하지 않는다. 알려진 비적용 필드는 not_applicable이다.

분량은 임의의 자연어 counting_rule을 실행하지 않는다. 신뢰한 호출 계층이 실제 사이트 규칙을 확인해 다음 mode/whitespace를 공급한다. 이는 자동 규칙 발견 기능이 아니다.

| 정책 | 정확한 계산 |
| --- | --- |
| unicode_code_points | Python `len(text)`; 이모지 한 code point는 1 |
| utf16_code_units | UTF-16 LE 바이트 수 / 2; 보조 평면 이모지는 2 |
| utf8_bytes | UTF-8 바이트 수. 폼 unit=bytes, encoding=utf-8 또는 UTF-8만 허용 |
| preserve | 원문의 모든 문자 포함; count_spaces=true와 일치해야 함 |
| exclude_ascii_space | U+0020만 계산에서 제외; 원문은 그대로 반환 |
| exclude_unicode_whitespace | Python `str.isspace()` 문자만 계산에서 제외; 원문은 그대로 반환 |

계산 정책의 단위·공백 조건과 폼 제한이 다르거나 정책이 없으면 needs_review다. 명시 unlimited만 계산 없이 허용한다. 최솟값·최댓값은 포함 경계다. 단어 수·grapheme·EUC-KR·사이트별 혼합 byte 계산·줄바꿈 변환·Unicode 정규화는 지원하지 않는다. 동일 모드로 표현할 수 없으면 정책을 공급하지 않고 검수 대상으로 남긴다. 이 함수의 통과는 내용 적합성·맞춤법·모든 사이트 입력 형식의 검증이 아니다.

첨부는 검증된 메타데이터의 확장자(대소문자 무시)와 0보다 큰 size_bytes, 폼 max_bytes를 대조한다. 확장자의 다른 표기(`.pdf`, MIME 등)를 추측해 변환하지 않는다. 실제 파일 접근 권한·바이트 해시·파일 형식·악성 내용 검사·업로드 성공 확인은 파일 서비스와 runner 책임이다.

동의·서약은 값이 true이고 자료 연결이 확인됐어도 needs_user_action이며 value=null이다. 선택 동의도 사용자가 직접 결정해야 한다. 이전 동의나 매핑 결과를 새 제출 승인으로 전환하지 않는다.

## 결과와 소비 규칙

| 상태 | 의미 |
| --- | --- |
| ready_for_review / mapping_complete=true | 현재 전체 양식의 대상 필드가 mapped/optional_empty/not_applicable로 해소됨. 검토 제안 준비 상태 |
| needs_review | 누락·충돌·동의 필요·미확인 규칙·부분 양식 등이 남음. 확인된 개별 필드만 제안 가능 |
| forbidden | 지원 작업/개인 폼/자료 소유 불일치 또는 자료 허용 철회. fields=[] |
| stale_material | 현재 자료 revision 또는 전체 해시 불일치. fields=[] |
| stale_form / needs_auth / needs_form / failed | 124번의 버전·접근·관찰 실패 또는 잘못된 매핑 계약. 조기 중단 시 fields=[] |

각 행은 field_ref/kind/status/issues/value/file/source/form_evidence_refs를 가진다. source는 material_ref/revision/sha256/evidence_refs이며 **mapped 행만** 값·첨부·출처를 반환한다. 분량 검사 행에는 measured_length도 있다. 상태는 mapped, missing(필수), optional_empty(선택), conflicting(다수 후보), needs_review, needs_user_action, not_applicable이다. 후보 값이 같아도 자동으로 하나를 고르지 않는다.

부분 관찰에서 확인된 행을 보여줄 수 있지만 mapping_complete는 false다. 최상위 issues와 모든 행의 issues를 함께 소비한다. `input_authorized`, `submission_allowed`, `training_allowed`는 항상 false다. 클라이언트는 이 결과를 실행 명령이나 HTML로 해석하면 안 된다. 결과에 개인 값이 포함되므로 요청자 전용 응답·비공개 저장만 사용하고 공용 로그·검색·Git에 기록하지 않는다.

## 검증과 후속 연결

[계약 회귀](../../services/ai/tests/ai/test_field_mapping_contract.py)와 [매핑 회귀](../../services/ai/tests/ai/test_field_mapping.py)는 직접 만든 합성 자료만 쓴다. 소유/변경/해시·누락/0/false·복수 후보·필드 의미·초안 연결·문자/byte 경계·첨부·동의·부분 관찰을 검사한다. 실제 한국 사이트의 매핑 정확도나 접수 성공률을 의미하지 않는다.

중앙 API 담당과 자료·파일·초안·현재 revision·사용 권한 조회 계약을 맞추고, runner 담당과 관찰 field_ref·현재 분기·의미 확인·사이트 계산 정책을 연결해야 한다. 입력 직전 권한과 현재 양식/자료를 다시 확인하고, 입력/첨부 뒤 실제 값을 다시 읽는 것은 runner 책임이다. 날짜·전화번호·선택지·복합 주소 등 사이트별 직렬화/선택 규격은 별도 합의하며 매핑이 임의로 만들지 않는다. 123번의 CPU 계약 구현과 실제 서비스 연결·입력·제출 완료를 구분한다.
