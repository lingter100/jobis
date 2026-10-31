# 중앙 자소서와 자동입력 자료 검토

관련: S15P31B103-135, ADR-0089, EXP-0094. 2026-10-31 구현 기준.

## 어떤 기능인가

자소서 원문을 회원별로 저장하고, 자동입력에 쓸 답변·파일이 지금도 같은 자료인지 확인한다. 예를 들어 사용자가 ‘성적증명서 A’를 골랐는데 다른 탭에서 파일을 B로 교체했다면, 확인 없이 B를 넣지 않고 다시 선택하도록 한다.

**이 API는 아직 사이트 입력 승인을 발급하지 않는다.** 자료 확인 성공은 실제 지원 페이지의 입력 위치·분량·사이트 로그인 계정 확인과 다르다. `previewHash`를 실행 권한으로 사용하면 안 된다.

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

- `ready_for_field_review`: 중앙 자료 검토 조건 통과. 입력 위치 검토가 남아 있다.
- `needs_review`: 자료 보완 필요.
- `inputAuthorized=false`, `submissionAuthorized=false`: 항상 false.
- `previewHash`: `checkedAt`, `previewHash`를 제외한 응답을 기존 FormObservationValidator canonical 규칙(키 정렬 JSON, UTF-8 SHA256)으로 해시. 변조 탐지용 비교값이며 서명·토큰·승인 원장이 아니다.

기존 LG 전용 문항 실행기의 URL 허용 범위는 넓히지 않았다. 자료 검토는 다른 사이트의 공개 공고도 지원하지만 그 사이트의 자동입력까지 된다는 뜻은 아니다.

## 다음 연결에서 반드시 유지할 조건

135는 자료·기기·지원 작업·관찰된 필드 버전의 승인 원장을 이어야 한다. 승인 철회·자료 수정·기기 해제·만료는 입력 직전 다시 대조한다. 174는 실제 PC의 로그인 계정·양식 상태·현재 입력값을 확인하고 원문·파일을 실행한다. 214의 모델 제안은 이 권한을 대신하지 않는다. 최종 제출은 금지한다.
