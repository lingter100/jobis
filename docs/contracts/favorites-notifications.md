# 계정별 즐겨찾기와 마감 알림

- 관련: S15P31B103-149·150·151·152·186, [ADR-0057](../adr/0057-favorites-notifications.md).
- 기본 경로 `/api/v1`. 기존 로그인 세션과 쓰기 요청의 `X-XSRF-TOKEN`을 사용한다. 회원 ID를 요청에서 받지 않는다.
- 구현·시험 상태는 [EXP-0028](../records/experiments/0028-favorites-notifications-verification.md)에 기록한다. 로컬 검증과 원격 배포 완료는 별개다.

## 즐겨찾기

| 요청 | 응답·동작 |
| --- | --- |
| `GET /favorites` | `200 {items: Favorite[], total: number}`. 자신의 저장 목록, 생성일 내림차순 |
| `PUT /favorites/{postingId}` | 본문 없음. 공개 공고의 존재를 확인하고 저장, `200 Favorite`. 동시·반복 요청에도 한 행이며 최초 생성일 유지 |
| `DELETE /favorites/{postingId}` | 자신의 저장값 제거, `204`. 이미 없거나 원본 공고가 삭제돼도 성공 |

```json
{
  "postingId": "source-101",
  "postingAliases": ["source-101", "previous-source-101"],
  "title": "개발자 채용",
  "companyName": "시험기업",
  "deadlineAt": "2026-10-30T14:59:00Z",
  "createdAt": "2026-10-27T02:00:00Z",
  "availability": "AVAILABLE"
}
```

`availability`는 `AVAILABLE`, 완전한 공고 목록에서 사라진 `DELETED`, 공고 서버를 확인할 수 없는 `UNAVAILABLE`다. 마감 공고의 존재와 마감 여부는 구분하며 `deadlineAt`으로 마감을 표시한다. 공고 장애 시 저장된 제목·회사명·마감 스냅샷을 표시하고 확인 실패를 알린다. 수시채용·마감 미상은 `deadlineAt=null`이다.

공고 ID는 현재 공개 공고 API의 문자열 ID(최대 191자)다. 클라이언트가 회사명·제목·마감일을 덮어쓸 수 없다. 기존 브라우저 로컬 즐겨찾기는 계정 소유자가 불명확해 자동 업로드하지 않는다. 다른 계정으로 바뀌면 이전 화면 상태와 늦은 응답을 폐기한다.

공고가 묶이면서 대표 ID가 달라져도 공개 상세 API가 해석하는 직무 ID 별칭으로 기존 저장값을 찾는다. `postingId`는 실제 저장된 ID, `postingAliases`는 현재 공고의 대표 ID와 확인된 별칭이다. 새 등록은 대표 ID를 사용하고, 이미 별칭으로 저장된 행이 있으면 생성일과 저장 ID를 유지한다. 회원 행 잠금으로 별칭·대표 ID 동시 등록을 직렬화한다. 해제는 확인된 별칭의 본인 저장 행을 함께 제거하며, 공고 서버 장애 중에는 실제 저장 ID만 제거한다. 모호한 별칭은 추측해 연결하지 않는다.

없는 공고 등록은 `404 POSTING_NOT_FOUND`, 잘못된 ID는 `400 FAVORITE_REQUEST_FAILED`, 등록 중 공고 확인 실패는 `503 POSTING_CATALOG_UNAVAILABLE`, DB 저장·조회 실패는 `503 FAVORITE_STORAGE_UNAVAILABLE`다. 동시 해제로 저장 직후 행이 없으면 `409 FAVORITE_REQUEST_FAILED`를 반환하며 재조회한다. 실패를 저장 완료로 표시하지 않는다.

## 알림

| 요청 | 응답·동작 |
| --- | --- |
| `GET /notifications?limit=50&offset=0` | `200 {items: Notification[], unreadCount: number, total: number}`. 본인 알림 최신순. limit 1~100, offset 0 이상 |
| `PATCH /notifications/{id}/read` | 본문 없음. `200 Notification`. 본인 알림의 최초 읽음 시각을 저장하며 재요청 시 유지 |

```json
{
  "id": "79bc44f1-5715-4c04-b6cc-31ad37edb843",
  "type": "FAVORITE_DEADLINE",
  "title": "즐겨찾기 공고 마감 알림",
  "message": "시험기업 · 개발자 채용 공고의 마감이 다가옵니다. (마감: 2026-10-30 23:59 한국시간)",
  "createdAt": "2026-10-29T15:00:00Z",
  "readAt": null,
  "postingId": "source-101",
  "targetStatus": "AVAILABLE"
}
```

- 실제 연결한 이벤트는 즐겨찾기 공고의 마감이다. 기본 5분마다 로그인 여부와 무관하게 검사하고, 알림 조회 시에도 해당 계정의 누락을 보완한다.
- 확인된 마감 시각의 72시간(3일) 전부터 1건을 생성한다(`NOTIFICATION_WARNING_HOURS`, 2026-11-06 S15P31B103-322에서 24시간에서 변경). 재시작으로 그 구간을 놓쳤으면 마감 후에도 당시 즐겨찾기돼 있던 공고의 마감 안내를 생성한다. 마감된 뒤 새로 즐겨찾기한 공고는 생성하지 않는다.
- 회원·공고·마감 시각 조합을 DB 고유 키로 삼는다. 반복 실행·동시 실행·해제 후 재등록으로 같은 이벤트를 다시 만들지 않는다. 마감 시각이 변경되면 새 시각 기준으로 별도 이벤트를 만들며 기존 이력은 보존한다.
- 수시·마감 미상·삭제 공고는 생성하지 않는다. 전체 공개 목록을 읽지 못하면 새 알림을 만들지 않는다. 기존 알림과 읽음 상태는 유지한다.
- 2026-11-04: 문의 답변 알림 `INQUIRY_ANSWERED`를 추가했다(V25). 응답에 `inquiryId`가 있고 `postingId`·`targetStatus`는 `null`이다. 마감 알림은 `inquiryId`가 `null`이다. 화면은 문의 답변 알림을 고객센터의 해당 문의로 보낸다. 생성 규칙은 [API 계약의 문의 답변 알림](api.md#문의-답변-알림)을 따른다.
- 2026-11-11: 커뮤니티 댓글 알림 `COMMUNITY_COMMENT`를 추가했다(V52, S15P31B103-291). 응답에 `postId`(커뮤니티 글 ID)가 있고 `postingId`·`inquiryId`는 `null`이다. 다른 종류는 `postId`가 `null`이다. 생성 규칙은 [API 계약의 커뮤니티 댓글 알림](api.md#커뮤니티-댓글-알림)을 따른다.
  - 댓글 알림의 `targetStatus`는 글이 보이면 `AVAILABLE`(글 상세 `/community/view/?id={postId}`로 이동), 관리자 숨김·작성자 삭제면 `DELETED`("삭제되었거나 숨겨진 글이에요." 안내, 이동하지 않음)다.
- `targetStatus`(공고 알림): `AVAILABLE`은 공고 상세 이동, `CLOSED`는 마감 안내 후 상세 확인, `DELETED`는 삭제 안내, `UNAVAILABLE`은 확인 실패와 재시도다. 일괄 준비 중 화면으로 이동하지 않는다.
- 타인·없는 알림은 `404 NOTIFICATION_NOT_FOUND`, DB 실패는 `503 NOTIFICATION_STORE_UNAVAILABLE`, 잘못된 조회 범위는 `400 INVALID_REQUEST`다. 읽음 저장 실패 시 읽음 완료로 표시하지 않는다.
- 관심 공고 추천과 작업 결과 알림은 아직 이벤트 생산자 연결이 없다. 추천 결과의 확정·사용자 관계·멱등 이벤트 ID, 작업의 최종 결과·소유자·대상 문서 ID를 생산자와 맞춘 뒤 추가한다. 외부 메시지·이메일 발송은 없다.

## 저장과 운영

Flyway V8은 `job_posting_bookmark`, V9는 `notification`을 추가한다. 모든 개인 행은 `app_member`에 속하며 조회·변경 조건에 회원 ID를 사용한다. 공개 API의 문자열 ID를 사용하므로 미구현 중앙 `job_posting` 테이블과 외래 키를 맺지 않는다. 공고 원문·개인 지원서·채용 사이트 세션을 저장하지 않는다.

API는 고정 설정 `POSTING_CATALOG_URL`의 공개 목록을 `since=0001-01-01`로 읽는다. 기본 60일 필터를 공고 삭제로 오인하지 않도록 전체 이력을 요청한다. `items` 개수와 `total`이 일치해야 하며 중복·잘못된 ID는 실패 처리한다. 최대 64 MiB로 읽고 60초간 캐시한다. 헤더·압축 본문 읽기를 합쳐 10초로 제한하고 실패 후 5초간 재요청을 쉬어 장애가 연속 대기를 만들지 않게 한다. 오래된 캐시를 장애 시 최신 자료로 사용하지 않는다. 배포 기본 내부 주소는 `http://ai:24482`, 로컬 예제는 `http://localhost:8000`이다. 시간 제한 검증은 [TS-0010](../records/troubleshooting/0010-posting-catalog-read-timeout.md)에 기록한다.

환경 변수는 `.env.example`에 있다. `NOTIFICATION_ENABLED`는 정기 검사만 제어한다. 조회 시 누락 보완은 유지한다. 보관·삭제 주기는 이번 작업에서 새로 정하지 않으며 기존 회원 자료 정책을 따른다. 개인 즐겨찾기 수를 공개 인기 통계로 집계하지 않는다.
