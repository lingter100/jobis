# 중앙 자소서와 자동입력 자료 검토

관련: S15P31B103-135, ADR-0089, EXP-0094. 2026-10-31 구현 기준.

## 어떤 기능인가

자소서 원문을 회원별로 저장하고, 자동입력에 쓸 답변·파일이 지금도 같은 자료인지 확인한다. 예를 들어 사용자가 ‘성적증명서 A’를 골랐는데 다른 탭에서 파일을 B로 교체했다면, 확인 없이 B를 넣지 않고 다시 선택하도록 한다.

**자료 검토 API와 필드별 승인 API는 별개다.** 자료 확인 성공은 실제 지원 페이지의 입력 위치·분량·사이트 로그인 계정 확인과 다르다. `previewHash`를 실행 권한으로 사용하면 안 된다. 아래 승인 원장을 통해 선택한 필드의 자료만 PC에 전달한다. 웹/PC 공통 승인 화면과 현재 페이지 실행 요청 큐는 연결했고, 임시저장 연결은 후속이다.

## 중앙 자소서

기존 회원 세션 쿠키를 사용하며 쓰기에는 CSRF가 필요하다. 모든 응답은 개인 자료이고 캐시에 저장하지 않는다.

| 요청 | 동작 |
| --- | --- |
| `GET /api/v1/cover-letters` | 본인 문서 요약 목록. 답변 본문은 싣지 않는다 |
| `GET /api/v1/cover-letters/{id}` | 본인 문서의 문항·답변 원문과 revision |
| `POST /api/v1/cover-letters` | 클라이언트 UUID로 생성. revision=0 |
| `PATCH /api/v1/cover-letters/{id}` | 읽었던 revision과 일치할 때 수정 |
| `DELETE /api/v1/cover-letters/{id}?revision=...&expectedOwnerId=...` | 원문 즉시 제거. ID 재사용을 막는 삭제 표시만 유지 |

생성·수정 JSON:

```json
{
  "id": "00000000-0000-4000-8000-000000000001",
  "expectedOwnerId": "1",
  "revision": 0,
  "title": "합성 검증용 자소서",
  "jobPostingId": "synthetic:posting",
  "positionId": "synthetic:position",
  "items": [
    { "id": "00000000-0000-4000-8000-000000000002", "question": "문항 원문", "answer": "  답변 원문\n", "maxLength": 0 }
  ]
}
```

반환 문서는 `expectedOwnerId` 대신 실제 세션의 `ownerId`와 `createdAt`, `updatedAt`을 포함한다. ID·회원 ID는 문자열이다. 문항 ID는 문서 안에서 고유하며 답변 버전은 문서 revision으로 판별한다. 제목 300자, 문항 1~60개, 문항별 질문 10,000자·답변 50,000자, 문서 전체 질문+답변 250,000 UTF-16 단위, 활성 문서 최대 200개다. 원문은 trim·요약·문자 교체하지 않는다.

`maxLength`는 편집기의 참고값이며 지원 사이트의 검증된 분량 규칙이 아니다. 0은 미상이다. 저장은 빈 질문·답변도 허용한다. 실행 단계에서는 실제 문항과 길이 단위를 다시 확인해야 한다.

동일한 생성 UUID와 내용의 재전송은 같은 문서를 반환한다. 이미 수정한 문서에 오래된 생성/수정을 보내면 409다. 업데이트 응답을 잃었을 때 덮어쓰기 재시도보다 최신 문서 조회가 먼저다. 삭제 문서는 404이며 같은 ID로 다시 생성하지 못한다. 회원 탈퇴 시 삭제 표시까지 제거한다.

## 자료 목록과 재검토

`GET /api/v1/automation-material-previews/catalog?expectedOwnerId=1`은 `{ownerId, documents, files}`를 반환한다. documents는 자소서 요약, files는 기존 이력 첨부자료의 활성 목록이다. 요청 당시 화면의 회원 ID가 세션과 다르면 409 `ACCOUNT_CHANGED`다.

`POST /api/v1/automation-material-previews`:

```json
{
  "expectedOwnerId": "1",
  "postingId": "synthetic:posting",
  "positionId": "synthetic:position",
  "answers": [{"documentId": "00000000-0000-4000-8000-000000000001", "itemId": "00000000-0000-4000-8000-000000000002", "revision": 0}],
  "files": []
}
```

파일 참조는 `{materialId, fileId, revision}`이다. 답변 60개·파일 20개 이내, 전체에서 하나 이상 선택한다. 참조 중복은 거부한다. 파일 경로나 자소서 원문을 요청에 넣어 교체할 수 없다. 중앙 API가 실제 원본을 읽는다. 공고/직무는 공고 제공 API의 현재 저장 내용에서 찾으며 브라우저가 준 URL을 신뢰하지 않는다.

파일은 삭제되지 않은 현재 자료와 현재 파일 ID가 모두 일치해야 한다. 다른 공고·직무에 지정된 자소서를 섞으면 422 `ANSWER_TARGET_MISMATCH`, 수정된 자료는 409 `MATERIAL_REVISION_CHANGED`다. 특정 공고에 지정하지 않은 일반 자소서는 후보로 선택할 수 있으나 실제 문항 의미가 맞는지는 후속 필드 검토가 필요하다.

응답의 답변은 원문·UTF-8 SHA256·길이를, 파일은 용도·파일 ID·이름·MIME·바이트 크기·SHA256을 포함한다. 저장 경로·쿠키·기기 비밀은 노출하지 않는다. 빈 질문/답변은 `ANSWER_INCOMPLETE`, 파일 용도 OTHER는 `FILE_PURPOSE_UNCONFIRMED`로 보류한다.

자료 종류에 `RESUME`(이력서), `CAREER_STATEMENT`(경력기술서)를 추가했다. 둘 다 PDF/JPG/PNG·10 MiB 제한과 기존 암호화·소유자·버전 정책을 따른다. 문서 작성 기능은 포함하지 않으며 사용자가 등록한 파일을 보관한다. 같은 PDF여도 서로 대신 입력하지 않는다. ‘이력서 또는 경력기술서’처럼 둘을 포함한 라벨은 자동 확정하지 않는다. V23은 종류 제약만 넓히며 기존 OTHER 자료를 재분류하지 않는다. 신규 종류를 생성한 뒤에는 이를 모르는 이전 API로 단독 롤백하면 읽기가 실패할 수 있으므로 API와 공통 화면을 함께 배포한다.

V27과 ADR-0106은 첨부용 자기소개서를 `COVER_LETTER`로 추가한다. 위 원본·형식·용량·권한 정책은 동일하며 `attachment_file.file_type`은 호환용 `OTHER`, 실제 용도 판정은 `career_material.category`를 사용한다. 자소서 편집기의 문항별 답변과 별개인 파일 원본이다. 이력서/경력기술서와 서로 대신 첨부하지 않으며 기존 OTHER 행을 자동 변경하지 않는다.

- `ready_for_field_review`: 중앙 자료 검토 조건 통과. 입력 위치 검토가 남아 있다.
- `needs_review`: 자료 보완 필요.
- `inputAuthorized=false`, `submissionAuthorized=false`: 항상 false.
- `previewHash`: `checkedAt`, `previewHash`를 제외한 응답을 기존 FormObservationValidator canonical 규칙(키 정렬 JSON, UTF-8 SHA256)으로 해시. 변조 탐지용 비교값이며 서명·토큰·승인 원장이 아니다.

기존 LG 전용 문항 실행기의 URL 허용 범위는 넓히지 않았다. 자료 검토는 다른 사이트의 공개 공고도 지원하지만 그 사이트의 자동입력까지 된다는 뜻은 아니다.

## 실제 관찰과 필드별 승인

회원용 경로는 기존 세션·CSRF, 기기용 경로는 기존 PC Bearer를 사용한다. 웹 세션만으로 기기 경로에 접근할 수 없고 기기 자격만으로 회원 승인을 만들 수 없다.

| 요청 | 동작 |
| --- | --- |
| `POST /api/v1/pc-question-agent/devices/{device}/input/observations` | 연결된 PC가 읽은 텍스트·파일·단일 선택 입력칸 관찰 저장 |
| `GET /api/v1/automation-input/observations` | 본인의 만료 전 최근 관찰 20개 |
| `GET /api/v1/automation-input/observations/{id}` | 원래 기기·실제 URL·공고/직무·필드·관찰 해시 조회 |
| `POST /api/v1/automation-input/approvals` | 회원이 관찰된 칸과 자료 버전을 명시적으로 연결 |
| `GET /api/v1/automation-input/approvals` | 본인의 유효한 최근 승인 20개. 새로고침 후 조회/철회에 사용 |
| `GET /api/v1/automation-input/approvals/{id}` | 승인 내용·상태·만료 조회. 원문 전달 허가는 이 조회만으로 얻지 못함 |
| `DELETE /api/v1/automation-input/approvals/{id}?expectedOwnerId=...` | 승인 철회. 같은 생성 요청 재전송으로 부활하지 않음 |
| `POST /api/v1/pc-question-agent/devices/{device}/input/approvals/{id}/resolve` | 해당 PC·관찰·필드에 승인된 최신 원문/파일 정보만 전달 |
| 같은 경로의 `/file` | 같은 조건을 다시 확인한 뒤 해당 필드의 파일 바이트 전달 |

관찰은 `id, expectedOwnerId, postingId, positionId, pageUrl, siteSessionId, pageRevision, fields, controls?`다. 선택적 controls는 ADR-0098의 다음 버튼과 ADR-0101의 명시적 반복 이력 추가 참조이며 생략하면 빈 목록이다. fields의 각 항목은 `ref, kind(TEXT/FILE/SELECT/RADIO), label, required, maxLength, lengthUnit, filePurpose, accept, maxBytes, options`다. 텍스트 길이 단위는 `UTF16`, `CODE_POINT`, `UTF8_BYTE` 중 하나이며 미상이면 길이와 단위 둘 다 null이다. 파일 칸의 `filePurpose`가 미상/OTHER이면 승인을 막는다. 필드 ID는 PC에서 읽은 요소 참조이고 실행 코드나 선택자가 아니다.

관찰은 20분간 유효하고 필드 100개·전체 JSON 250,000 UTF-8 바이트 이내다. 재전송은 수명을 늘리지 않는다. 선택형이 있으면 `coverage=visible_supported_fields.v2`, 기존 TEXT/FILE만 있으면 `visible_text_and_file_fields`다. SELECT/RADIO의 options는 `{ref,label,disabled}`이며 내부 코드·현재 선택값은 중앙에 보내지 않는다. 활성 label과 profile 원문이 정확히 하나 일치해야 한다. 현재 페이지의 지원 가능한 입력칸만 뜻하며 전체 지원 단계·닫힌 Shadow DOM·checkbox·로그인 계정 신원 검증 완료를 뜻하지 않는다. `siteSessionId`는 PC가 보유한 관찰 세션 UUID이며 사이트 회원 ID가 아니다. URL은 중앙 공고의 지원 URL과 HTTPS 출처가 같아야 한다. 다른 출처로 넘어가는 지원 페이지는 아직 별도 검증이 필요하다.

승인 요청은 `id, expectedOwnerId, observationId, observationHash, previewHash, selection, bindings, navigationRef?`다. 선택적 navigationRef는 관찰된 유일한 NEXT 버튼 또는 사용자가 고른 ADD_ROW 버튼 하나를 가리킨다. 생략/null이면 이동·행 추가를 허용하지 않으며 두 동작을 함께 승인하지 않는다. selection은 앞의 자료 검토 요청이고 bindings는 `[{fieldRef, materialRef}]`다. `materialRef`는 `answer:{documentId}:{itemId}`, `file:{materialId}`, `profile:{rowId}:{fieldKey}`. 한 칸에 두 자료를 승인할 수 없다. 승인 수명은 최대 10분이며 관찰 만료보다 길지 않다. 자료 원문은 승인 표에 복사하지 않는다.

resolve/file 요청은 `{observationHash, siteSessionId, pageRevision, fieldRef}`다. 호출 때마다 연결된 기기·회원·철회/만료·공고 대상 해시·관찰 해시·자료 revision/해시·필드 용도/분량을 대조한다. 다른 파일 ID나 다운로드 URL을 받지 않는다. 하나라도 달라지면 403/409/422로 멈춘다. 회원 잠금 이후 원본을 읽어 같은 회원의 자료 수정과 순서를 맞춘다. 공고 API 조회는 DB 잠금 전에 수행한다.

대표 차단 코드: `INPUT_PAGE_CHANGED`, `INPUT_APPROVAL_INACTIVE`, `INPUT_DEVICE_MISMATCH`, `MATERIAL_REVISION_CHANGED`, `FILE_PURPOSE_MISMATCH`, `ANSWER_LENGTH_EXCEEDED`. 파일은 원본 크기·SHA256이 맞는지 PC에서도 다시 확인하며 평문 임시 파일로 저장하지 않는다.

PC의 `approved-input-page.mjs`는 모델 제안 `{action:fill|upload|select|check, fieldRef, materialRef}`만 처리한다. 요소가 바뀌거나 현재 입력값이 바뀌면 재관찰을 요구한다. 원문을 잘라 넣거나 기존 다른 답변/파일을 덮어쓰지 않는다. 사용자 마우스·키보드를 점유하지 않는 별도 headless 브라우저에서 사용한다. 현재 값 원문은 PC 메모리에서만 비교하고 중앙 관찰에는 보내지 않는다. 새로 입력한 파일도 DOM File의 실제 바이트 해시를 확인한다. `inputVerified=true, persisted=false`는 입력칸 검증만 성공했다는 뜻이다. 페이지 저장 성공으로 해석하면 안 된다.

공통 자동지원 화면의 ‘실제 문항과 자료 연결’에서 실제 관찰을 선택하고 원문/첨부를 확인해 승인·철회할 수 있다. 같은 문항 이름 또는 같은 용도의 유일한 자료만 규칙으로 제안한다. 이는 AI 의미 매칭 완료를 뜻하지 않는다. 답변이 여러 개면 임의로 고르지 않는다. 화면은 분량·파일 용도/형식/크기를 먼저 확인하고 서버가 다시 검증한다. 응답이 유실되면 동일 UUID/내용으로 재확인하며, 새로고침 후 중앙 승인 목록에서 철회할 수 있다.

현재 페이지의 관찰 요청과 승인 입력은 기존 PC 앱 작업 주기에 연결했다. [PC 작업 계약](pc-input-jobs.md)과 EXP-0095·0100~0103·0107에 웹 요청→PC 관찰→웹 승인/시작→입력 확인 영수증·새로고침 검증을 기록한다. 현재 같은 앱의 사이트 세션 복원, 수동 로그인 뒤 자동 복귀, 조건부 재관찰, 승인한 제한적 다음/이력 추가 버튼까지 연결했다. ADR-0102·0103의 LG 자기소개서 저장은 아래 별도 승인과 연결하고 EXP-0109에서 합성 HTTP로 검증했다. 일반 사이트 탐색·다양한 반복 UI·채용 서버 첨부/전체 이력 저장은 후속이다. 무인으로 모든 사이트를 처리할 수 있다고 표시하지 않는다.

## 별도 임시저장 승인 (174, ADR-0102·0103)

`lg-introduces.v1`은 LG의 한 공고·한 선택 직무 자기소개서 탭을 지원한다. `autoever-application.v1`은 현대오토에버의 확인한 추가 서술형·이력서·자기소개서 파일을 지원한다(ADR-0107). 기존 `input_verified`와 `persisted:false`는 입력 당시 기록으로 유지하고 별도 저장 결과와 구분한다. 사진·학력·증빙 전체 저장으로 표시하지 않는다.

| 요청 | 동작 |
| --- | --- |
| `GET /api/v1/pc-question-agent/devices/{device}/input/drafts` | 해당 PC의 완료된 입력 중 준비 후보와 승인/소비 상태 조회 |
| 같은 경로 `POST` | PC가 읽은 사이트 계정/대상/양식/기존 값 해시와 문항을 준비 |
| `GET /api/v1/automation-drafts` · `/{id}` | 회원 본인의 준비/승인/결과 조회 |
| `POST /api/v1/automation-drafts/{id}/approve` | 문항별 중앙 원본 참조와 현재 버전·해시·분량, 별도 `allowSave:true` 확인 |
| `DELETE /api/v1/automation-drafts/{id}?expectedOwnerId=...` | 미시작은 철회, 소비 후는 미확인으로 중단 |
| PC 경로 `/{id}/consume` | 승인 한 번 소비. 처음만 실행 토큰과 원문을 받음 |
| PC 경로 `/{id}/check` | 실행 전/후 동일 기기·자료/공고·승인 유효성 재검사 |
| PC 경로 `/{id}/result` | 원문 없는 재조회 영수증. 같은 결과 재전송만 허용 |

저장 준비는 `id, expectedOwnerId, inputJobId, adapterId, sectorId, before, questions`다. `before`는 `principalSha256, targetSha256, formSha256, state:draft, fields`이고 각 field는 `key:question-N, kind:TEXT, sha256`이다. questions는 같은 key와 원문 label/minLength/maxLength다. 답변 본문이나 로그인 정보는 준비 표에 넣지 않는다. 한 입력 작업당 준비는 하나, 준비 수명은10분과 원래 입력 작업 남은 수명 중 짧은 쪽이다. 재요청으로 늘리지 않는다.

웹 승인 요청은 `expectedOwnerId, preparationHash, previewHash, selection, bindings:[{key,materialRef}], allowSave:true`다. LG는 현재 연결한 중앙 답변만 받으며 files/profile은 빈 배열이다. 현대오토에버는 `RESUME`·`COVER_LETTER` 파일을 추가로 선택할 수 있고 profile은 빈 배열이다. 모든 준비 항목을 연결해야 하며 LF·UTF16 분량 규칙에 맞지 않으면 자르거나 고치지 않는다. 원문을 변경하면 다시 검토해야 한다.

현대오토에버는 `sectorId`가 현재 URL의 공고 번호와 같아야 한다. 텍스트 key는 `question-N`이고, 파일은 `file-resume|file-cover-letter`, `kind:FILE_REFERENCE`, `sha256`(서버 첨부 참조·이름·크기의 canonical hash), `size`다. 파일 questions에는 `kind, purpose, sourceSha256, referenceSha256, size`가 추가된다. 중앙이 선택 파일의 소유권·원본 SHA·크기·용도를 재검사한다. 불투명 파일 참조, 저장 요청 본문, 로그인 상태는 PC 메모리에만 남고 이 계약에 넣지 않는다.

발급 승인은 `{id,ownerId,adapterId,expiresAt,before,after}`와 canonical SHA-256이다. consume은 `{approvalHash}`를 받고 `{preparation,consumeToken,materials}`를 반환한다. check는 `{consumeToken}`이다. result는 토큰과 `status:saved_verified|saved_reference_verified|needs_review, reason, writeAttempted, fieldsVerified, approvalSha256, manifestSha256, submissionAuthorized:false`다. 중앙 DB에는 소비 토큰 해시만 남기고 결과 본문에서는 토큰을 제거한다. 성공하려면 모든 항목 해시가 기대 after와 일치해야 한다. FILE_REFERENCE가 있으면 성공 상태는 반드시 `saved_reference_verified`이며, 파일 전체 재다운로드 검증으로 승격하면 422다. 조회의 `scope:autoever_approved_fields`, `fileVerification:server_reference`로 범위를 표시한다.

PC는 새 context의 실제 서버 조회로 기존 값/계정/양식을 확인한 뒤 한 번만 저장하고 다시 새 context로 읽는다. 서버는 이 PC 보고를 검증하여 기록하며 외부 사이트를 독립 조회했다고 표시하지 않는다. 응답 유실 때 원문을 새로 만들어 재시도하지 않는다. 소비 응답이 없으면 중지, 결과 응답만 없으면 영수증만 재전송한다. 실행 중 필요한 원문/토큰은 동일 회원·기기의 OS 보호 저장소에 잠시 보관하고 결과 생성 때 원문을 제거한다. 종료·만료·계정 변경 시 원문을 실행하지 않는다.

## 의미 기반 자료 제안 (214, ADR-0099)

`POST /api/v1/automation-input/suggestions`는 로그인·CSRF가 필요한 제안 경로다. 요청은 `{expectedOwnerId, observationId, observationHash, previewHash, selection, fieldRefs}`이며 현재 관찰의 서로 다른 칸을 최대 8개 받는다. 응답은 같은 관찰/자료 해시와 `{fieldRef,materialRef,reason}` 목록, `modelRef`, `inputAuthorized=false`, `submissionAuthorized=false`다. 답변이 없거나 불확실하면 materialRef가 null이다. 제안을 받았다고 승인 기록이나 PC 작업을 생성하지 않는다.

새 TEXT 관찰에는 `controlType=INPUT|TEXTAREA|EDITOR`를 추가한다. 구버전 관찰에서 빠져 있으면 기존 수동 승인은 유지하되 모델 제안은 `OBSERVATION_REFRESH_REQUIRED`로 보류한다. 중앙은 승인과 같은 타입/분량/파일 용도·형식·크기 검사로 후보를 줄인다. 후보가 없거나 40개를 넘으면 모델 호출 없이 보류한다. 자료 설명·문항·분량·미디어 종류와 임시 참조만 전달하며 답변 본문, 파일 바이트/경로, 원래 회원/자료 ID는 전달하지 않는다. 모델 응답 후 소유권·관찰/자료 버전을 다시 대조한다.

AI 내부 경로는 `/internal/material-match/suggest`, 계약은 `material-match.v1`, 인증은 기존 `FORM_OBSERVATION_TOKEN`이다. `MATERIAL_MATCH_ENABLED=true`, `MATERIAL_MATCH_ENDPOINT`(서버 내부 loopback `/v1`), `MATERIAL_MATCH_MODEL`, 실제 체크포인트를 식별하는 `MATERIAL_MATCH_MODEL_REF`가 필요하다. 기본은 비활성이고 공개 모델 제공자를 호출하지 않는다. 단일 동시 요청·전체 25초·요청 300KB/모델 응답 32KB 제한이며 모델의 출력은 제공한 임시 참조 하나 또는 보류뿐이다. 모델 주소는 사용자 요청에서 받지 않는다.

`MATERIAL_MATCH_POLICY`의 기본은 `order_consensus`다(ADR-0100). 후보 순서를 최대 세 번 바꾸고 원래 자료 기준으로 같은 결과일 때만 제안한다. 불일치/한 번의 보류는 최종 보류이며, 일관된 오답까지 차단한다는 뜻은 아니다. `single`은 비교/롤백용이다. 응답 JSON 계약은 유지하고 내부 헤더 `X-Material-Model-Requests`에 실제 추론 요청 시도 수, `X-Material-Match-Policy`에 적용 정책을 기록한다. 이 헤더는 사용자용 정확도나 입력 승인으로 쓰지 않는다. 응답 시간 제한을 넘기거나 모델 오류가 나면 배치 일부를 성공 결과로 주지 않는다.

웹의 AI 제안 버튼은 미연결 칸에만 적용하고 기존 직접 선택을 덮어쓰지 않는다. 승인 확인 체크는 초기화한다. 원문/양식이 바뀌면 제안을 버리며, 모델 장애 시 직접 선택을 계속 사용할 수 있다. EXP-0104의 실제 모델 점수는 합성 자료 선택 시험이며 채용 사이트 전체 자동지원 성공률이 아니다.

## 후속 구현의 경계

135는 [지원용 반복 이력](application-profile.md)의 중앙 버전·행/항목별 원문 참조를 추가했다. 선택은 `profile:[{rowId,fieldKey,revision}]`이며 기존 요청에서 생략할 수 있다. `kind=profile`은 TEXT 또는 정확히 일치하는 SELECT/RADIO 칸에 연결한다. 기존 자소서/파일의 종류나 참조 형식은 바꾸지 않는다. 174는 사이트 계정 확인·반복/checkbox·다단계·임시저장/재조회를 이어야 한다. 중앙 조회 뒤 외부 사이트에 입력하는 사이의 짧은 시간까지 분산 트랜잭션으로 잠그는 구조는 아니다. 매 동작 직전 재검증·다운로드 후 재검증·PC 계정 전환/취소 감지로 중단하며, 이미 실행한 외부 동작은 재조회로 확인한다. 214의 모델 제안은 이 권한을 대신하지 않는다. 최종 제출 도구는 제공하지 않는다.

RADIO는 HTML name/form/tree와 동일 문항 그룹을 함께 확인한다(ADR-0093). 동의/숨김/이름 없는 제어는 보류한다. 체크 성공은 저장 성공이 아니며, 선택으로 새 문항이 나타나면 다음 칸 입력 전에 재관찰이 필요하다.
