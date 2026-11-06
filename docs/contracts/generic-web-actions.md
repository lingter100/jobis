# 범용 지원서 행동 제안과 실행 승인 계약

상태: 214 구현 중. 기본 비활성. 실사이트·설치본 전체 검증 완료를 의미하지 않는다.
관련 결정: [ADR-0119](../adr/0119-generic-input-program-scope.md).

## 왜 제안과 실행을 나누는가

모델은 현재 화면에서 다음에 다룰 입력칸이나 버튼을 고른다. 그 선택만으로 회원 자료를 읽거나 외부 사이트에 저장할 권한은 생기지 않는다. 웹에서 사용자가 승인한 자료 범위, 현재 로그인한 회원, 연결한 PC, 공고와 직무가 모두 맞아야 중앙 API가 해당 자료 원문을 돌려준다. PC는 이 원문을 그대로 사용한다.

하나의 행동은 한 번만 실행할 수 있다. 같은 요청을 다시 보내서 사진·학력·경력 행을 두 번 만드는 일을 막기 위해 실행권과 실행 영수증을 따로 기록한다. 저장 요청이 전달됐다는 사실과 새 연결에서 저장된 값이 읽힌다는 사실도 분리한다.

## 연결과 기본 설정

- AI: `WEB_ACTION_ENABLED=false`. 기존 `MATERIAL_MATCH_ENDPOINT/MODEL/MODEL_REF`와 내부 서비스 인증을 재사용한다.
- 중앙: `WEB_ACTION_PROGRAM_ENABLED=false`. V32는 프로그램·행동 원장 두 표와 기기의 nullable `generic_action_seen_at`을 추가한다. 기존 자료 값은 수정하지 않는다.
- V33은 행동 원장에 승인 파일 집합 JSON과 동일 첨부 읽기 확인 여부를 추가한다. 파일 본문은 기존 비공개 저장소에 그대로 두고 원장에는 참조·원본 hash만 남긴다.
- PC는 기존 기기 상태 조회와 입력 작업 claim에서 `X-Jobis-Capabilities: generic-action.v1`을 보낸다. 인증된 최근 120초 광고만 웹 기기 목록의 `capabilities`에 나타난다. 헤더 없는 구 앱은 범용 작업을 claim하지 못한다.
- 기기 상태 조회: `GET /api/v1/pc-question-agent/devices/{device}`. 범용 작업 claim은 기존 `POST .../devices/{device}/input/jobs/claim`이다.
- 시간 제한은 PC 45초, 중앙 모델 게이트웨이 35초, AI 25초 순서다. 사이트 로그인 정보는 PC에만 둔다.

## 모델 제안

`POST /api/v1/pc-question-agent/devices/{device}/input/jobs/{job}/actions/suggest`

기존 기기 Bearer 인증을 사용하고 브라우저 Origin 요청은 거절한다. 요청은 `leaseToken`, `expectedOwnerId`, `siteSessionId`, HTTPS `pageOrigin`, `pageRevision`, 증가하는 `sequence`, 기존 관찰이 있는 경우 `anchorObservationId/Hash/PageRevision`, 그리고 `goal/history/elements`를 포함한다.

요소는 최대 256개, 한 요소의 선택지는 256개이고 관찰 JSON은 512KiB까지다. 80개 이상의 실제 크기 양식이 기존 60KB에서 막혀 PC·중앙·AI의 구조 제한을 맞췄다. 넘는 요소나 선택지를 몰래 잘라내지 않고 오류로 돌려준다. 입력 바이트 제한을 통과해도 모델 문맥 토큰 예산은 별도로 검사한다. 비밀번호·숨김 입력은 모델 대상으로 받지 않는다. 모델은 엄격한 JSON `{action, element_ref}`만 돌려주며 임의 JavaScript나 Playwright 코드를 반환하지 않는다. 현재 관찰에 없는 ref는 거절한다.

실제 DOM에 있는 파일 형식 `accept`, `multiple/disabled`, 수치·날짜의 `min/max/step`, `pattern/minLength`, 분량 `limits`, 선택 비활성 인덱스 `disabledOptions`도 optional로 전달한다. 없는 제약을 추측해서 채우지 않는다. 비활성 요소에는 실행권을 발급하지 않는다. 내부 AI HTTP 전송은 HTTP1.1을 명시한다. ASGI 서버와 h2c 업그레이드의 본문 유실 문제는 [TS-0069](../records/troubleshooting/0069-generic-action-http-body.md)에 기록한다.

허용 행동은 `click/fill/select/check/upload/done/needs_user_input`이다. 응답의 `inputAuthorized`와 `submissionAuthorized`는 항상 false다. 이 응답은 작업 제안이며 실행 승인이 아니다.

모델 관찰은 `web-action.model-observation.v3`로 통일한다. 중앙이 승인 프로그램에서 `target:{company,posting,position}`와 `materials` 설명을 주입하며, PC가 임의의 자료 목록을 모델에 넘기게 하지 않는다. 질문·분량·파일 MIME/용도·학력/경력 반복행 구분 label은 포함하고 원문·파일명·자료 UUID는 제외한다. 자료 식별은 모델에만 `r0/r1/...`로 치환한다. 자료 범위를 모르는 경우 materials:null, 실제 빈 자료 범위는 []로 구분한다. PC가 보낸 `executionState:{saveStatus,readbackStatus}`는 모델용 `execution_state`로 변환한다. nonempty element.value는 거절한다. 회사 metadata를 추가해도 기존 공고 대상 hash 모양은 바꾸지 않는다.

PC에 반환하는 `approvedMaterials`는 진단용 목록이다. 자료 원문 없이 실제 materialRef/hash·종류·label·질문·용도·회사/직무를 포함하여 미입력과 자료 부족을 구분할 수 있다. 이 목록은 실행권을 대신하지 않는다.

이 목록은 PC의 `actions/program` 조회부터 반환한다. 양식 관찰이나 모델 요청 전에 실패하더라도 승인된 파일 수를 정확히 보고하기 위해서다. PC는 이후 제안 응답의 목록과 같은 범위인지 대조하며, 회원·기기·lease·현재 자료 버전 검사는 그대로 적용한다. 목록을 받았다는 이유로 파일 다운로드나 입력을 허가하지 않는다.

## 웹에서 자료 범위 한 번 승인

`POST /api/v1/automation-input/jobs/{job}/action-program`

웹 로그인·CSRF로 `{id, deviceId, expectedOwnerId, selection, previewHash, maxSteps}`를 보낸다. `selection/previewHash`는 기존 자료 미리보기 계약 그대로다. `maxSteps`는 1~200이다. 해당 공고·직무 자료인지, 원문과 파일 버전이 최신인지 다시 확인한다. 새 job과 program은 같은 트랜잭션에서 만든다. 새 앱의 최근 기능 광고가 없으면 `WEB_ACTION_DEVICE_UPGRADE_REQUIRED`다.

동일 ID·동일 승인 내용의 재요청은 기존 승인만 반환한다. 이미 실행 중이어도 새 실행권을 만들지 않는다. 다른 내용이면 충돌이다. 웹은 같은 경로 GET으로 상태를 보고 DELETE(`expectedOwnerId`)로 취소한다. 실행권 발급 전 취소는 cancelled, 실행권 발급 후 취소는 needs_review로 남긴다. 둘 다 장치의 진행 중 작업을 해제한다. 취소된 작업도 `executionMode: generic-action.v1`을 유지한다.

프로그램 응답은 `id/ownerId/deviceId/jobId/origin/expiresAt/materialScopeHash/allowedActions/maxSteps`와 `inputAuthorized:true`, `submissionAuthorized:false`, nullable 기존 관찰 anchor를 포함한다. 기기 조회에서는 이 불변 필드만 반환한다.

## 기기 실행 경로

아래 경로는 모두 `POST .../actions/{이름}`이다. `leaseToken/expectedOwnerId/programId`를 본문에 넣는다. 인증정보를 URL에 넣지 않는다.

| 이름 | 역할 |
| --- | --- |
| `program` | 현재 소유자·PC·작업 임대·공고·자료 범위를 다시 확인한다. |
| `resolve` | 최신 제안의 sequence/session/관찰 hash/revision/ref와 연결하여 승인 자료 원문을 찾는다. 원문 변경·기존 값 충돌·분량 초과는 중단한다. |
| `file` | resolve와 동일한 결합 정보 및 materialRef로 승인 파일 bytes를 받는다. |
| `authorize` | canonical plan hash를 검증하여 행동 실행권을 한 번 예약한다. 같은 sequence/operationId의 두 번째 실행권은 거절한다. |
| `request-authorize` | PC가 실제 쓰기 요청을 보류한 뒤 공통 검증기로 확인한 method/url/body hash를 실행권에 한 번 묶는다. |
| `receipt` | 로컬 실행 결과 영수증을 확인한다. 동일 operationId·동일 영수증 hash 재전송만 동일 응답이다. |
| `result` | 작업을 멈추고 부분 재조회 결과를 기존 작업에 연결한다. 전체 저장 성공으로 승격하지 않는다. |

`authorize`의 plan은 operationId/ownerId/jobId/siteSessionId/origin/pageUrl/pageRevision/action/operation/materialRef/sourceSha256로 구성된다. canonical hash는 객체 키를 재귀 정렬한 JSON UTF-8 SHA-256이다. 배열 순서는 유지한다. 모델이 선택한 자료의 본문을 수정하거나 다른 자료로 바꾸지 않는다.

첫 실행권의 `requests:[]`는 네트워크 쓰기를 허용하지 않는다. 실제 요청별 후속 승인이 필요하다. PC 공통 검증기는 현재 DOM 원문·숨김 값 보존, 승인 텍스트 또는 파일 bytes·크기·MIME·이름, 행동 효과를 먼저 확인한다. 알아볼 수 없는 payload나 최종 제출 의미가 불명확한 동작은 보내지 않는다.

`select`는 native `<select>`와 ARIA `role=combobox`를 대상으로 한다. 중앙이 선택할 승인 이력 원문 1개를 전달하고, PC가 연결된 검색 popup에서 원문과 정확히 같은 활성 옵션이 1개일 때만 선택한다. 모델이 검색어를 새로 만들거나 popup 밖의 비슷한 항목을 고르게 하지 않는다. native select는 중앙에서도 현재 옵션의 exact 1개 조건을 검사한다. 이미 다른 값이 있으면 충돌로 멈춘다. ARIA checkbox/radio의 click은 단순 버튼 클릭이 아니라 승인 값이 필요한 check로 처리한다.

### 여러 파일을 받는 한 첨부 칸

실제 DOM의 `multiple:true`인 파일 칸만 파일 집합을 고른다. 기존 내부 인증·모델 설정을 사용하는 `/internal/material-set-match/suggest`가 `material-set-match.v1` 설명 목록에서 `material_refs` 1~8개 또는 null을 반환한다. 다른 종류의 파일까지 자동으로 모두 붙이지 않으며, 목록이 40개를 넘거나 집합이 모호하면 확인 필요로 중단한다. 단일 파일 칸은 기존 1개 선택 계약을 유지한다.

중앙 `resolve`는 기존 primary 자료와 `files:[자료...]`를 함께 반환한다. primary는 배열 첫 자료와 동일하다. 모델의 선택 순서는 승인 목록 순서로 정규화한다. 각 파일은 승인 회사·직무 범위와 최신 자료 버전, 실제 accept, 개별 10MiB·최대 8개·총 80MiB 제한을 확인한다. 참조·hash·파일명 중복은 허용하지 않는다. PC는 원본 bytes·크기·MIME·이름을 다시 대조한다.

다중 첨부 `plan/receipt`에는 `fileMaterials:[{materialRef,sourceSha256}]`가 정확한 순서로 들어간다. `file` 조회는 이 집합의 구성원만 허용한다. 실제 upload 요청은 집합의 비어 있지 않은 부분집합만 전송할 수 있으므로 사이트가 파일별로 나눠 보내는 경우도 처리한다. 같은 행동에서 같은 파일의 두 번째 전송은 거절한다. 단일 요청은 기존 12MiB, 다중 multipart 요청은 82MiB까지 허용한다. 이 상한은 파일 형식·원본 검증을 대신하지 않는다.

입력칸의 현재 FileList bytes가 승인 집합과 전부 같으면 `alreadyMatched:true/existingFileHashes`를 보낸다. 중앙은 동일 집합임을 확인한 읽기 전용 실행권만 발급하고 모든 `request-authorize`를 거절한다. 영수증도 `alreadyMatched:true/writeAttempted:false/network.writeRequests:0`이어야 한다. 일부 파일만 같거나 기존 서버 첨부를 읽기 확인할 수 없으면 덮어쓰거나 재업로드하지 않는다.

`request-authorize`의 request는 `method/url/bodySha256/sizeBytes/contentType`, proof는 `verifier:generic-request.v1`, `effect:field_update|file_upload|navigation|draft_save`, `elementRef/sourceSha256/materialHashes/originalPreserved/finalSubmission/draftIntentVerified/proofSha256`이다. proof hash는 **`{request, proof: proofSha256을 제외한 proof}`**의 canonical SHA-256이다. 중앙은 같은 origin, 자료 범위, 현재 제안과 실행권, 명시적 임시저장 의도, 요청당 한 번 조건을 검증한다. 반환한 단일 grant는 원래 실행권 만료를 넘지 않는다. DB에는 URL 원문 대신 URL hash를 보관한다. 요청 body나 쿠키는 전송·저장하지 않는다.

## 재조회와 성공 표시

`result`는 각 행동의 중앙 영수증 ack를 먼저 받은 경우만 수락한다. optional `readback`은 `schemaVersion:generic-readback.v1`, `freshContext:true`, `writeRequests:0`, `status`, `fields`, `files`를 담는다. 각 항목은 operationId/materialRef/sourceSha256로 원장과 대조한다.

- 텍스트: `exact_match/missing/ambiguous/mismatch`, optional stateSha256.
- 파일: `bytes_match/display_match/missing/ambiguous/mismatch`와 `verificationLevel:bytes|display|none`.
- 파일 이름·화면 표시만 확인했다면 display_match다. 원본 bytes 일치로 바꾸지 않는다. 실제 다운로드 hash가 다르면 mismatch/bytes다.
- readback verified는 이번 실행권으로 입력한 모든 자료가 텍스트 exact_match 또는 파일 bytes_match일 때만 인정한다. 이것도 전체 지원서 완주나 지원 완료가 아니다.
- 다중 첨부는 같은 operationId 아래 각 materialRef를 따로 재조회한다. 2개 중 1개만 확인한 결과는 verified가 될 수 없다.

통신 응답을 놓친 경우 같은 영수증·같은 결과 hash의 재전송은 기존 ack만 반환한다. 이 읽기 재확인은 원래 기기·소유자·작업 lease hash를 확인한 뒤 이미 만료되거나 종료된 작업에도 가능하다. 새로운 실행권을 주거나 입력·첨부를 반복하지 않는다. 내용이 달라지면 충돌로 거절한다. 웹에는 중앙이 대조한 원문 없는 영수증 요약만 제공하며 오래된 결과에 receipts가 없으면 확인 수를 추측하지 않는다.

중앙 job은 needs_review, persisted:false를 유지하고 `job.result.readback`에 부분 결과를 제공한다. 최종 제출 권한은 어떤 경로에서도 발급하지 않는다. 전체 양식 항목 커버리지·실사이트·설치본 연결은 별도 검증해야 한다.

저장 전에 누락을 발견하면 optional `completion`을 함께 보낸다. `schemaVersion:generic-completion.v1`, `blocked`, `approvedFileCount`, `missingRequired`, `mismatchedApproved`, `pendingUploads`, `unresolvedFiles`로 구성한다. 각 목록의 label은 160자, 최대 256항목이며 값·파일명은 넣지 않는다. 승인 파일 수와 자료 참조를 중앙 범위와 대조한다. 필수 누락·승인 값 변경·업로드 대기·승인 파일의 매칭 미확인이 있으면 blocked:true여야 한다. 이 결과도 `job.result.completion`에 남겨 다음 실행이 이미 완료한 쓰기를 반복하지 않고 원인을 보여주게 한다.

`completion.coverage`는 지금까지 본 **필수·선택 입력칸 전체**를 누적한다. 예를 들어 대학원 전공이 사이트에서 선택 항목이어도, 그 칸을 건드리지 않은 채 필수 이름만 넣었다면 전체 이력 입력이 끝난 것이 아니다. 다음 단계로 이동했다고 앞 단계의 미처리 칸을 분모에서 빼지 않는다. 모델이 `done`을 반환한 경우와 오류로 멈춘 경우에도 가능한 마지막 관찰과 이 누적 기록을 보관한다.

- `schemaVersion: generic-coverage.v1`, `pagesObserved`, `observedFields`, `confirmedFields`, `unprocessedFields`, `ambiguousFields`, `unavailableFields`, `existingUnverifiedFields`, `inactiveFields`, `overflow`, `wholeFormComplete:false`, `items`다. 이전 PC가 `inactiveFields`를 생략하면 0이다. 상태별 개수의 합은 `observedFields`와 같아야 한다. 화면은 최대 200개, 관찰한 칸은 최대 51,200개다.
- 상세 항목에는 `fieldKey`·`pageKey` SHA256, `elementRef`, 160자 이내 이름, `kind:field|file`, 필수 여부와 상태를 넣는다. `operationId`·`materialRef`는 확인 근거가 있을 때만 넣는다. 원문 값, 계정·세션, 파일 경로를 보내지 않는다. 상세는 최대 256개이며 초과하면 `overflow:true`와 전체 개수를 함께 남긴다. 목록 밖의 칸을 완료로 추정하지 않는다.
- 같은 이름의 학교·경력 두 줄을 하나로 합치지 않는다. PC는 같은 DOM 노드임을 확인한 동안만 항목 식별자를 재사용한다. 재렌더링 등으로 동일성을 증명할 수 없으면 이전 확인 결과를 새 칸에 넘겨주지 않는다. 중앙도 중복 `fieldKey`를 거절한다.
- `confirmed`는 **그 칸의 화면 입력을 확인했다**는 뜻이다. 중앙은 같은 작업의 `verified` 행동 영수증과 자료 참조를 대조한다. 저장 또는 새 연결 재조회는 다른 증거이므로 이 개수만으로 저장·전체 완주를 표시하지 않는다.
- `unavailable`은 실제 자료 조회가 `WEB_ACTION_MATERIAL_MISSING`으로 끝난 경우에만 쓴다. 이 코드는 승인한 범위에 해당 종류의 자료가 없는 경우다. 자료는 있지만 분량 때문에 사용할 수 없으면 `WEB_ACTION_MATERIAL_CONSTRAINT_MISMATCH`, 모델이 연결을 확정하지 못하면 `WEB_ACTION_MATERIAL_UNCERTAIN`이다. 조회를 하지 않은 칸은 `unprocessed`, 동명 항목이나 연결이 불명확한 칸은 `ambiguous`, 원래 채워져 있으나 원문 일치를 확인하지 않은 칸은 `existing_unverified`다.

종료 요청에는 `PC_[A-Z0-9_]+` 형식·100자 이내의 optional `errorCode`를 보낼 수 있다. 중앙은 오류 원문을 받지 않고 이 코드만 작업 상태와 결과에 보관한다. 웹은 이 누적 요약과 저장 전 누락 목록을 기존 작업 카드에 표시한다. 필수 항목만 없는지 검사했다는 이유나 모델의 종료 선언만으로 전체 완료를 표시하지 않는다.

`/actions/result`의 전체 본문은 2MiB 이내다. 한글 이름 160자를 가진 256개 누락 항목과 누적 관찰 상세만 합쳐도 기존 200,000바이트 제한을 넘을 수 있어 결과 경로의 한도를 분리했다. 각 목록·문자열·상태의 검증은 그대로 유지하며, 다른 행동 승인·파일 조회 요청은 기존 200,000바이트 제한을 사용한다. 자료 원문을 결과에 추가하거나 목록을 조용히 자르기 위한 변경이 아니다.

## 앱 종료 뒤 별도 읽기 재조회

앱이 입력한 직후 꺼졌다면 서버가 응답을 못 받았어도 사이트에는 값이 들어갔을 수 있다. 이때 똑같이 다시 입력하면 학력 행이나 첨부가 중복될 수 있다. 따라서 기존 작업을 재실행하는 대신, 웹의 **입력 없이 저장 상태 다시 확인**으로 새 연결에서 읽기만 요청한다. 이전 쓰기 승인이 만료됐어도 현재 소유자와 연결 PC를 확인하여 새 10분 읽기 권한을 발급한다. 입력·첨부·저장 권한을 살리는 것은 아니다.

- 웹 `POST /automation-input/jobs/{job}/action-rechecks`: `{id,expectedOwnerId}`. 같은 ID 재전송은 기존 재조회만 반환한다. `DELETE /.../action-rechecks/{id}?expectedOwnerId=...`는 읽기만 취소한다.
- 기기 `POST /pc-question-agent/devices/{device}/input/action-rechecks/claim`: 기존 프로그램·원본 자료 hash·행동별 식별자를 묶은 `snapshotHash/expected`와 읽기 lease를 받는다. 같은 경로의 `/{id}/check`와 `/{id}/result`가 현재 소유자·기기·만료·원래 기록 불변을 재검사한다.
- V34 별도 원장은 원래 action·receipt·job result를 덮어쓰지 않는다. 원문이나 파일 bytes를 새 원장에 저장하지 않는다. PC도 원래 보호 journal을 읽기만 하고 새 `generic-recheck-*` 기록을 사용한다.
- PC에 원래 기대값이 없는 항목은 추측하지 않는다. 중앙 예상 항목 전부가 텍스트 exact_match 또는 파일 bytes_match이고 PC가 명시적으로 verified를 보고한 경우에만 `readback_verified`다. 파일 표시만 일치하거나 일부만 확인하면 needs_review다.
- 웹은 별도 재조회 결과로 현재 설명을 정정하되 원래 중단 상태와 당시 기록은 보존한다. 재조회가 확인한 것은 이전 승인 자료의 현재 일치 여부다. 전체 양식 완성·최종 제출을 뜻하지 않는다. 다른 입력 작업이 시작되면 읽기 판정도 중단한다.
- 결과 응답 유실 시에는 같은 결과 hash만 다시 전달한다. 읽기 조회 자체나 이전 쓰기를 반복할 이유로 사용하지 않는다.

## 살아 있는 미저장 세션의 같은 작업 재개

관련 결정은 [ADR-0125](../adr/0125-live-session-same-job-resume.md)다. 기존 작업의 입력·첨부를 처음부터 반복하는 경로가 아니다. PC에 원래 브라우저가 살아 있고 원 승인도 유효할 때만 사용한다. 앱 재시작·종료된 화면 복구는 지원하지 않는다.

- 기기 인증 `POST /pc-question-agent/devices/{device}/input/jobs/{job}/actions/resume`. 본문은 `leaseToken`, `expectedOwnerId`, `programId`, `resumeId`, `siteSessionId`, `lastSequence`, `pageRevision`, `receiptsSha256`, `materialScopeHash`, `liveSession:true`, `submissionAuthorized:false`, `acknowledgements`, `verifiedOperations`다. 최대 1MiB이며 원문·로그인 정보는 넣지 않는다.
- `acknowledgements`는 `{operationId,receiptSha256}` 최대 200개다. operationId 순으로 정렬한 목록을 canonical SHA256하여 `receiptsSha256`로 보낸다. 중앙의 원래 verified 행동 receipt hash 목록과 정확히 같아야 한다.
- `verifiedOperations`는 `{operationId,materialRef,sourceSha256,stateSha256}` 최대 1,600개다. 같은 행동의 파일 묶음도 파일별 한 행이다. PC는 원래 보호 journal과 현재 동일 DOM 노드·값·파일 bytes를 읽어서 대조한다. 중앙은 이 읽기 증거가 ACK된 모든 자료와 1:1로 연결되는지 검증한다.
- 응답은 `{job,program,resume}`다. `job`은 같은 ID의 observing 상태와 새 leaseToken을, `program`은 기존 `/program`과 동일한 불변 범위·approvedMaterials를 담는다. `resume`은 id/jobId/programId/lastSequence/nextSequence/pageRevision/receiptsSha256/siteSessionId/submissionAuthorized:false다. 원 프로그램 만료·행동 예산은 늘리지 않는다.
- 같은 resumeId와 동일 본문은 원 토큰으로 재전송해도 같은 새 토큰을 반환한다. 본문 변경·다른 회원이나 기기·이미 대체되거나 만료된 새 임대는 거절한다. V35에 원 결과와 증거를 보존하고 기존 행동 원장은 바꾸지 않는다. 이전 sequence는 실행권을 다시 받을 수 없다.
- 실행 여부가 불확실한 issued/needs_review 행동, 현재 확인 못 하는 이전 값, 자료 버전 변경, 이미 저장을 요청한 상태는 재개하지 않는다. 실행 계획·요청 허가·결과가 모두 없는 prepared 자료 조회는 보존한 채 다음 sequence로 이어갈 수 있다. 웹의 재개 버튼이 전체 양식 완료나 저장 성공을 뜻하지 않는다.

V35는 후속 전용 로컬 MySQL 검증에서 적용했다. 진행 중 작업·미확정 행동이 없는 상태에서 해당 시험 API만 갱신했으며, 14개 기존 자료·작업 테이블의 행 수와 내용 hash, 기존 마이그레이션 checksum이 모두 유지됐다. 이전 작업 6개·행동 기록 5개를 보존했고 새 재개 원장은 0행이다. 실제 설치본과 같은 작업 재개를 연결한 검증 및 실사이트 복구는 아직 별도이며, 이 준비 과정에서 새 지원 작업·모델 호출·사이트 쓰기는 하지 않았다.

이후 Windows 패키지 v8를 기존 시험 계정·기기로 실행해 종료 작업의 GET 조회와 `genericPause` 읽기를 확인했다. 작업 본문 hash는 전후 같았고, 이미 닫힌 v6 브라우저에 대해 `available:false`, `browserPreserved:false`, `resumeAuthorized:false`를 반환했다. 새 입력·재개·저장·모델 요청은 0이며 기존 로그인은 보존했다. 이 확인은 ‘닫힌 화면을 재개 가능하다고 거짓 안내하지 않는다’는 근거이지, 살아 있는 화면의 실제 재개 성공은 아니다. 로컬 증거는 `test-runs/214-generic-integration-20261104/package-auth-1793778121436/report.json`, 패키지 ASAR SHA256은 `a818b8518b543383cc47284eb908d1055eee0f107161462d731f2345d1ddd824`다. 격리 API 연결이며 배포 서비스·기업 양식 완주 검증을 대신하지 않는다.

### JSON 파일 전송의 원본 검증

PC 요청 검증기는 multipart/raw 이외에 명시적인 파일 객체의 canonical base64 또는 data URI JSON도 읽는다. 승인한 bytes·파일명·명시된 MIME·크기·선택 자료 hash를 대조하며, 파일 객체에 대상 필드 경로가 있으면 현재 input 이름과 같아야 한다. 일반 `name`·`data` 속성만으로 파일이라고 간주하지 않는다.

중앙 `request-authorize`도 `file_upload`의 multipart와 JSON 증명을 받는다. 해당 행동에서 선택한 파일 집합 안의 원본 hash만 허용하며, 같은 파일의 두 번째 전송을 거절한다. raw 전송은 파일 한 개로 한정해 요청 전체 body SHA256·바이트 수·Content-Type이 승인 원본의 hash·크기·등록 MIME과 모두 같은지 추가 대조한다. `application/octet-stream`은 등록 MIME도 그 값인 파일에만 허용하며 PDF·사진 MIME을 대신하는 와일드카드가 아니다. JSON 원문이나 파일 bytes를 중앙 승인 원장에 복제하지 않는다. 기존 요청 크기 상한도 유지하므로 큰 base64 묶음은 원본 파일 크기가 허용 범위여도 전송 크기 제한에 걸릴 수 있다.

최종 제출·불명확 저장 효과 검사는 그대로이고 URL 허용 목록도 추가하지 않았다. 중앙 H2/MockMvc 57건 중 추가 3건에서 JSON 집합 이탈·중복 전송과 raw hash·크기·MIME 불일치 차단을 확인했다. PC의 bytes 검증과 중앙의 증명 결합 검증을 나눠 기록하며, 코드와 합성 요청 회귀를 통과한 것이 실제 사이트의 전체 저장 완주를 증명하지는 않는다.

### Fairy의 파일 등록·전송·임시저장 증명

`fairy-step.v1`은 기존 PC의 Fairy 원문 보존·업로드 검증기를 범용 행동 lease에 연결한다. 자료 선택·기기/회원/작업 권한·최종 제출 금지·단발 전송은 그대로다. 일반적인 교차 출처 요청을 허용하는 계약이 아니며, 현재 지원 대상은 `kimm.fairy.im`의 동일 project·현재 step이다. 신규 표나 기존 자료 변경은 없다.

- 실제 요청의 `proof.protocol`에 adapter, `stage`, `pageUrl`, `fieldBindingSha256`을 포함하고 기존 `{request, proof}` 정규 해시에 결합한다. 중앙은 실행 승인 때 보존한 현재 page URL hash와 대조한다. 프로토콜 증명이 없는 요청에는 기존 same-origin 제한을 그대로 적용한다.
- `upload_metadata`는 기존 PC 검증기가 원본 파일명·MIME·크기·대상 필드의 multipart를 확인한 `app.fairy.im/api/project/uploadStorage/{project}` POST다. 중앙은 선택된 파일 한 개와 처음 발급하는 요청인지 확인한다. 이 단계는 파일 bytes 전송 완료가 아니다.
- PC는 redirect 없이 받은 정상 등록 응답을 제한된 크기로 읽고 파일 참조·원본 크기/이름·발급 URL을 대조한 뒤 `POST /actions/protocol-response`로 등록한다. 기존 lease/operation/sequence/session/관찰과 metadata 요청 proof hash, response/reference/source/field hash를 묶는다. 동일 등록은 멱등 ACK를 주고 바뀐 등록은 거절한다. PC는 이 ACK 뒤에만 응답을 페이지에 전달한다.
- `upload_bytes`는 등록된 발급 URL hash와 정확히 일치하는 PUT 한 번이다. 실제 body SHA·크기·MIME이 승인 원본과 같고 response/reference/field hash가 앞 단계와 같아야 한다. 등록 없는 전송·다른 원본·변경된 참조·중복 전송은 거절한다. 발급 URL은 bearer 성격이 있으므로 중앙 원장에는 URL hash만 남기며 로그·오류 응답·문서에 원문을 남기지 않는다. 공개 목적지·DNS·redirect 검사는 PC에서 계속 수행한다.
- `draft_save`는 현재 project/step의 `/forms` JSON POST와 명시적인 임시저장 동작만 연결한다. PC는 기존 `buildFairyDraftPlan`으로 `btnMode=tempSave`, 승인한 변경 외의 전체 form 보존, 파일 참조/수, principal을 검증한다. 중앙은 principal hash, 보존 부분의 before/after form hash 일치, 승인 페이지·자료 hash·단발 요청을 대조한다. 일반 `/forms` 쓰기나 최종 제출 권한을 만들지 않는다.

등록 응답은 인증된 PC가 검증한 증거를 중앙에 결합하는 것이며, 중앙이 플랫폼 응답 본문을 직접 읽었다는 뜻은 아니다. 파일 참조가 저장되고 화면에 표시된 것은 원본 파일 bytes 재다운로드 일치와 구분한다. CPU의 모의 API 계약 통과는 실제 지원서 입력·임시저장·새 연결 재조회 완주 증거를 대신하지 않는다.

## 검증 근거와 남은 범위

중앙 계약은 H2/MockMvc 및 로컬 모의 HTTP 시험으로 원문 보존, 범위 변경 차단, 응답 유실 재요청, 단발 행동·네트워크 요청, 영수증 재전송, 취소·장치 해제, 재조회 hash 결합, 구 앱 차단을 확인한다. 추가로 별도 실제 MySQL DB에서 V1~V33 적용과 기존 회원·이력·답변·파일 API 저장, 기기 연결, 프로그램 승인을 확인했다([TS-0068](../records/troubleshooting/0068-generic-action-mysql-collation.md)). 기존 PC 관찰→기기 인증 중앙 API→AI 관찰 계약도 읽기 전용 진단으로 통과했다. 이 진단의 모델 호출·사이트 쓰기는 0건이며, 현재 모델을 붙인 전체 입력·임시저장·새 연결 재조회와 실제 설치본·채용 사이트 검증은 완료되지 않았다.

2026-11-04 후속에서는 같은 전용 DB의 자료를 보존하고 V34 읽기 재조회 원장을 적용했다. 현재 웹을 포함한 Windows 패키지에서 전용 합성 회원으로 실제 중앙 로그인·PC 연결·빈 작업 수신을 확인했고, 지원서 자동 입력 화면에서 합성 공고를 고른 뒤 저장 이력 3개·답변 2개·사진/PDF 2개를 실제 중앙 자료 미리보기로 확인했다(HTTP 200). 미리보기 이후 범위 승인 화면 확인 중 대기가 끝나 해당 패키지 시험의 전체 성공은 `false`로 보존했다. 마지막 DOM 상태가 없어 정확히 어느 조건에서 멈췄는지는 미확정이다. 신규 작업 생성·모델 호출·채용 사이트 쓰기는 모두 0이다. 근거는 로컬 `test-runs/214-generic-integration-20261104/package-auth-1793767790981/report.json`이며, 인증·미리보기의 부분 성공을 자동 입력 완주나 서비스 배포 성공으로 확대하지 않는다.

후속 읽기 진단은 같은 시험 프로필·기기를 유지했다. `package-auth-1793768780999/selection-ui-checkpoint.json`에서 위 자료 선택과 중앙 미리보기, 연결된 PC 선택, 명시적 동의 후 범위 승인 버튼 활성(`enabled:true`)까지 확인했다. 같은 디렉터리의 `report.json`에 기록한 실제 오류는 버튼이 아니라 `page.screenshot: Timeout 30000ms exceeded`다. 기능 확인과 화면 캡처 실패를 구분하고 첫 시험을 성공으로 덮어쓰지 않았다. 실제 범위 승인 버튼은 누르지 않아 새로운 지원 작업을 만들지 않았다. 따라서 사용자 진입 화면이 연결되어 있다는 증거와 모델·실행기가 해당 작업을 완주했다는 증거는 여전히 구분한다.
## 역할별 모델 출처 기록

행동을 고른 모델과 자료를 고른 모델이 다를 수 있다. 따라서 중앙은 실제 제공자 응답에서 확인한 식별자를 `job.result.modelTrace`에 보존한다. 각 항목은 `sequence`, `role:action|text_material|file_material|source_record`, `modelRef`, `outcome:provider_response|provider_error`, 안전한 `errorCode`로 구성한다. `source_record`는 반복 카드와 원본 이력 묶음의 호환성 판단이다. 답변·파일 원문, 로그인 정보, 요청 주소, 모델의 자유로운 오류 문장은 넣지 않는다.

예를 들어 행동 모델은 입력칸을 제대로 골랐지만 자료 모델의 연결이 불확실했다면, 두 모델의 출처를 따로 확인할 수 있다. `provider_response`는 제공자 응답을 받았다는 뜻이며 정답·입력 성공을 뜻하지 않는다. 토큰 사전검사 실패에도 선택된 모델 식별자가 전달되지만 실제 생성이 실행됐다는 뜻은 아니다. 제공자 연결 실패 등으로 출처를 확인하지 못하면 `modelRef:null`로 남기고 이전 모델이나 현재 설정으로 추측하지 않는다.

이 기록은 서버에서만 만들며 실행권·자료 범위·행동 영수증과 분리한다. 종료 결과를 받거나 같은 결과를 재전송해도 보존하고, 원래 영수증·ACK hash는 바꾸지 않는다. 최대 512개 이후에는 기존 항목을 유지하고 `modelTraceTruncated:true`로 누락을 명시한다. 기존 완료 작업을 소급 수정하거나 재실행하지 않는다. 모의 API 검증은 실제 앱·사이트 완주 증거를 대신하지 않는다.

## 반복 이력의 원본 묶음과 화면 묶음

원본 `application_profile`의 `rowId`는 학교 한 곳, 경력 한 건 등 사용자가 저장한 **한 이력 행**이다. 그 행의 학교·전공·입학일 또는 회사·부서·입사일은 같은 행에 속한다. 이름이 같다는 이유로 두 학교나 두 경력을 합치지 않는다. 승인 자료 선택의 `rowId/fieldKey/revision`, 원본 값, `previewHash`는 바꾸지 않는다.

- 중앙이 PC에 주는 `approvedMaterials`의 profile에는 `sourceRecordRef:profile:<row UUID>`, `sourceFieldKey`, `sourceGroupAlias:gN`을 추가한다. `/resolve` 원문 응답에도 앞의 두 필드를 넣는다. 기기 인증과 기존 자료 범위 검증을 통과한 PC만 이 식별자를 받는다.
- 모델에는 UUID와 원문 값을 보내지 않는다. 승인 전체 목록에서 원본 행이 처음 등장하는 순서로 `g0`, `g1` 등을 만들고 기존 label 끝에 ` [승인 이력 묶음 gN]`을 붙인다. 행동 모델과 자료 매칭 모델이 같은 그룹 표기를 사용한다. 이후 후보를 일부로 좁혀도 전체 승인에서 만든 그룹 별칭을 다시 매기지 않는다. 별칭은 이 승인 범위에서만 의미가 있으며 사이트 화면의 첫째·둘째 행을 뜻하지 않는다.
- PC가 실제 같은 DOM 컨테이너임을 증명한 묶음에는 `sourceScopeKey` SHA256을 사용한다. 첫 profile 행동의 plan·receipt에 이 키를 넣고 중앙이 ACK하면, 다음 필드의 `/resolve`와 plan에 `sourceBinding:{sourceRecordRef,sourceScopeKey,receipt:<첫 ACK 영수증>}`를 보낸다. 중앙은 같은 프로그램·브라우저 세션, 이전 sequence, verified 행동, 원 receipt hash, 선택한 원본 행과 현재 원본 hash를 확인한다. 단순히 PC가 그룹 이름을 보냈다는 이유로 자료를 연결하지 않는다.
- 첫 scope와 원본 행 관계는 기존 행동 원장의 `request_grants_json`에 `requests`와 별도 메타데이터로 보존한다. 후속 네트워크 요청 허가도 이를 덮지 않는다. 기존 ACK가 있는 scope에서 증거를 빼거나 다른 원본 행으로 바꾸면 거절한다. 새 표·기존 자료 변경은 없다.
- 연결된 scope에서는 profile 후보만 해당 원본 행으로 좁힌다. 답변·파일에는 학교나 경력 행에 대한 원본 소속 정보가 없으므로 이 증거로 임의 필터링하지 않는다. 같은 textarea에 답변이 적합할 가능성을 원천 배제하지 않는다. 실제 선택 결과가 profile일 때만 plan·receipt의 행 연결을 적용한다.

이 변경은 원본 관계를 잃지 않도록 하는 제품 계약 보완이다. 그룹 표기가 모델 입력에 추가되므로 기존 학습·평가 결과가 그대로 적용된다고 주장하지 않는다. 실제 학교 검색·반복행 추가·저장·재조회 성공은 별도로 검증해야 한다. 중앙도 `coverage`에 미처리·모호·기존 값 미확인·필수 자료 부재·목록 초과가 있으면 `completion.blocked:false`를 거절한다. 선택 항목의 자료 부재가 명시적으로 확인된 경우는 일괄 실패로 바꾸지 않는다.

### 승인된 선택으로 비활성화된 항목

조건을 선택해 더 이상 작성하지 않는 칸은 `inactive`로 별도 기록한다. 예를 들어 선택 직후 직접 연결된 칸이 숨겨지거나 비활성화되고 필수 속성까지 해제된 경우다. 단순히 다음 화면으로 이동하거나 노드가 사라진 것, 필수 표시만 사라졌지만 여전히 입력할 수 있는 칸은 이 상태가 아니다. `inactiveFields`는 화면 입력 확인 수인 `confirmedFields`와 합치지 않는다.

- PC는 같은 페이지·프레임·연결된 노드의 `aria-controls` 관계를 읽어 인과를 확인한다. 먼저 발급된 `check`/`select`의 ACK receipt에 `afterStateSha256`와 `conditionalEffects:[{fieldKey,relation:'aria-controls',stateSha256,hidden,disabled,required:false}]`를 남긴다. 효과 기록은 최대 256개다.
- 비활성 coverage 항목에는 `triggerOperationId`, `conditionFieldKey`(선택한 칸의 coverage 키), `conditionStateSha256`(선택한 칸의 실행 후 hash), `conditionTargetStateSha256`(비활성 칸의 상태 hash), `conditionRelation:'aria-controls'`를 넣는다. 해당 칸 자체의 `operationId`나 `materialRef`는 넣지 않는다.
- 중앙은 같은 프로그램의 verified check/select, 현재 승인 profile 자료의 hash, 같은 페이지의 confirmed 선택 항목, 원 ACK 전체 hash와 두 상태 hash를 대조한다. 원 ACK에 없는 효과나 다른 자료·필드의 근거는 거절한다. 서버가 직접 브라우저 DOM을 읽어 인과를 증명했다는 뜻은 아니다.
- 비활성 기록만으로 임시저장·재조회·전체 지원서 완료 상태가 되지 않는다. `wholeFormComplete:false`와 기존 미처리·모호·충돌 차단은 그대로 유지한다.


### 반복 카드의 최초 원본 묶음 배정

관련 결정은 [ADR-0133](../adr/0133-source-record-allocation.md)다. 같은 이름의 학교·경력이 여러 개일 때 첫 필드만으로 원본을 임의 선택하지 않는다. 카드 전체와 공개 안내를 보고 원본 묶음의 호환성을 먼저 확인한 뒤, 기존 필드 매칭·원문 조회·실행권·ACK 경로를 그대로 사용한다.

- 신규 범위 승인에만 `sourceAllocationPolicy:{version:'source-record-allocation.v1',defaultOrder:'approved_display_order',constraintsFirst:true}`를 명시한다. 중앙은 현재 profile revision과 실제 저장 이력 표시순서 `sourceRecordOrder`를 함께 고정한다. 선택 배열·UUID·gN 순서로 대신하지 않는다. V36의 nullable `source_allocation_policy_json` 한 컬럼에만 저장하며, 기존 null 행은 새 기능을 광고하지 않는다. 기존 preview/선택 원본과 이미 받은 영수증은 변경하지 않는다.
- `/program`은 새 정책이 있을 때만 `sourceAllocationContract:'source-record-allocation.v1'`, 고정 정책과 `approvedMaterials[].sourceDisplayOrder`를 보낸다. 이 식별자와 순서는 인증된 PC용이다. 모델에는 가명 `gN`, 이력 종류·사용자 제목·필드명·공개 선택지와 원본의 일치 인덱스만 전달한다. 원본 값·UUID·파일 bytes는 보내지 않는다.
- `POST /actions/allocate-source`는 기존 기기·작업·lease·sequence·세션·관찰 hash·pageRevision·action과 `sourceScopeKey`, `sourceGroupObservation`을 받는다. 그룹에는 현재 관찰의 fieldRefs 2~64개, owner label, 직접 연결 descriptions, 안내 instructions(64개/개당1,000자/합계8,000자), instructionCoverage, repeatEvidence, orderConstraint를 넣는다. 중앙은 저장된 같은 관찰에서 필드·선택지를 재구성한다. PC가 원문 필드를 새로 만드는 계약이 아니다.
- 새 배정 요청은 `sourceGroupObservation.otherOccupiedGroups`를 반드시 명시한다. 같은 관찰에서 값이 있는 다른 반복 카드별 `{sourceScopeKey,fieldRefs}` 목록이며, 없으면 `[]`다. 선택 카드와 겹치는 범위·중복 참조·관찰에 없는 요소를 거절한다. 중앙은 기존 값/선택의 증거를 승인 원본과 대조해 다른 카드가 사용하는 이력을 후보에서 제외한다. 원문을 모델에 보내거나 다른 카드의 입력 ACK를 만드는 기능이 아니다. 미확인/충돌한 기존 카드를 표시순서로 덮어 해결하지 않는다(ADR-0135). 기존 같은 sequence 재전송은 원래 hash의 멱등 확인을 유지한다.
- 내부 AI `/internal/source-record/suggest`는 명시적으로 호환인 `compatible_refs` 전체, 정보가 부족한 `uncertain_refs`, 배정 **순서 지시**만 나타내는 `constraint_status`를 반환한다. 학위·종류 선택지와 필수 입력 조건은 호환 집합 판정에 사용하며 그 자체가 순서 지시는 아니다. `specified`는 최근순·시간순·학위순 같은 실제 순서 지시, `none_confirmed`는 안내를 완전히 관찰했고 순서 지시가 없는 경우, `uncertain`은 순서 판단에 필요한 안내가 부족하거나 모호한 경우다. 기존 텍스트 자료 모델 설정과 내부 인증을 재사용한다. 실제 토큰 검사에 출력 512토큰을 포함하며 초과·토크나이저 장애 시 생성하지 않는다. `null`/불확실을 성공이나 임의 첫 후보로 바꾸지 않는다.
- 호환 1개는 `model_unique`다. 여러 호환 후보는 명시 동등 순서(`stable_equivalent`) 또는 완전히 관찰된 안내에서 추가 제약 없음이 확인되고 사용자가 승인한 기본 표시순서(`approved_display_order`)일 때만 배정한다. 명시된 순서·학위 제약이 우선이며, 불완전 관찰이나 정렬에 필요한 정보 부족은 보류한다. 모델의 제약 판단은 서버가 DOM을 직접 검증했다는 뜻이 아니다.
- allocated 응답은 allocationId, sourceRecordRef/sourceGroupAlias, eligibleSourceRecordRefs, groupObservationSha256, materialScopeHash, siteSessionId/sourceScopeKey/sequence, expiresAt, selectionMode/constraintStatus를 포함한다. `inputAuthorized:false`, `submissionAuthorized:false`이며 실행권이 아니다. 후보가 객관적으로 없는 경우만 별도 `not_applicable`을 반환하고 모호함과 구분한다.
- 배정은 기존 prepared 행동 원장에 보존한다. 타 카드가 예약·ACK한 원본은 재배정하지 않는다. 같은 scope는 같은 원본을 유지한다. 이후 `/resolve`, 첫 profile plan과 receipt의 `sourceAllocationId`를 대조하고 실제 원본 hash/revision과 기존 단발 실행권을 다시 확인한다. ACK 뒤에는 기존 sourceBinding을 사용한다. 실행권·요청·결과가 없는 prepared 배정은 보존 후 같은 작업 재개가 가능하지만 이전 sequence의 실행권을 재발급하지 않는다.
- `completion.remainingSourceRecords`는 `{sourceRecordRef,sourceGroupAlias,status:'unassigned'|'assigned_unconfirmed',allocationId}` 최대 160개다. 중앙은 원장의 실제 호환 집합에서 verified 묶음을 뺀 집합과 정확히 대조한다. 남은 항목이 있는데 빈 배열/누락을 보내거나 blocked:false를 보내면 거절한다. 일반 미사용 승인 자료 전체를 이 분모에 넣지는 않는다. 묶음 첫 ACK는 그 묶음 전체 필드 입력 완료가 아니므로, 개별 필드 coverage와 저장·새 연결 재조회 검증은 별도로 남는다.

검증은 H2 기반 기존 프로그램 API 67건과 새 AI/기존 모델 설정의 모의 HTTP 계약 42건이다. 실제 모델 호출·새 지원 작업·외부 사이트 쓰기는 하지 않았다. 이 계약과 기본순서 정책이 기존 평가 결과에 소급 적용되거나 실제 반복 지원서 완주로 인정되는 것은 아니다.

### 결과 전송이 수락되지 않은 중단

확인 완료되지 않은 행동은 `/actions/result`에 넣었다는 이유만으로 ACK가 되지 않는다. 중앙은 `WEB_ACTION_RECEIPT_ACK_REQUIRED`로 거절하고 해당 원장의 `issued` 상태를 보존한다.

재개 후 새 결과가 수락되지 않고 실패 보고만 온 경우, 조회는 이전 `result_json`을 현재 결과처럼 재사용하지 않는다. 이전 값은 `previousResult`로 구분하고, 현재 결과에는 실제 verified 영수증과 미확정 행동을 따로 보여준다. 과거 completion/readback으로 새 실행을 완료 처리하지 않는다. 이는 표시용 조회 변경이며 원래 ACK hash·실행권·원문 결과를 수정하는 복구 작업이 아니다.

### 현재 관찰에 결합된 완료 목록

PC가 매 관찰마다 만드는 `history[0]`의 `verified_progress`는 상세 `fields`를 2,000자에 맞춰 줄여도 완료 항목 전체를 `confirmed_ref_mask`에 남긴다. 현재 `elements` 순서의 0/1 문자열이며 최대256자다. `snapshot_sha256`은 같은 순서의 `[ref,tag,role,name,context,type,stateSha256]` 배열을 UTF-8 JSON(공백 없음, 한글 그대로)으로 해시한 값이다. 문자열 메타데이터의 없음은 빈 문자열, 상태 해시의 없음은 null이다.

AI는 현재 요소 목록·해시·마스크 길이·실제 나열한 상태의 정합을 확인한 경우에만 완료 참조를 복원한다. 확인된 칸은 다시 fill/select/check/upload 대상으로 제안하지 않으며, 체크 항목의 상태를 바꾸는 click도 제외한다. 미선택 검색어·기존 미확인 값·다른 화면의 같은 참조·생략된 상세를 임의 완료 처리하지 않는다. 이 목록은 반복 제안을 줄이는 정보이며, 자료 원문 대조·단발 실행권·실제 영수증·저장·재조회 검사를 대신하지 않는다. 이전 형식은 실제 나열된 현재 완료 항목만 사용한다.

검색어 입력 확인은 `verified_query_ref_mask`로 별도 구분한다. PC가 승인 원문·ACK·같은 필드 identity·자료 revision/hash·현재 상태까지 확인한 query에만 비트를 넣으며, 동일 `snapshot_sha256`에 결합한다. AI는 현재 combobox의 fill만 제외하고 select와 옵션 클릭은 유지한다. 완료 마스크와 겹치거나 다른 상태의 참조면 적용하지 않는다. `selection_pending` 또는 기존 값 존재만으로 이 근거를 대신하지 않는다. PC도 동일 query 제안에 새 원장·입력·영수증을 만들지 않고, 같은 진행 상태에서 반복되면 제한 횟수 후 중단한다.
