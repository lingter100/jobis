# 요청 기반 실제 지원 양식 자동 확인

S15P31B103-171 / ADR-0052. 기존 [관찰 계약](application-form-observation.md)을 호출한다.
LLM·GPU를 쓰지 않는다. Greenhouse와 토스 기본 공개 양식을 지원한다(175, ADR-0056).

## 회원 API

`POST /api/v1/application-form-checks`는 기존 회원 세션 쿠키와 `/api/v1/auth/csrf`의 토큰이 필요하다.

```json
{"applicationUrl":"https://job-boards.greenhouse.io/moloco/jobs/8002090003","purpose":"check"}
```

`purpose`는 `check` 또는 `prepare_draft`. 후자는 초안 생성 전 문항 확인 요청이며 실제 초안을
생성하지 않는다. Greenhouse 정규 주소와 토스 `https://toss.im/career/job-detail?job_id={id}` /
`https://toss.im/career/apply/basic/{id}`를 지원한다. 토스는 두 주소를 동일 기본 지원 URL로
정규화하여 같은 작업으로 공유한다. 추가 query/fragment/인증 정보는 거절한다.
다른 플랫폼은 422 `FORM_PLATFORM_NOT_SUPPORTED`; 미설정은 503; 회원별 1시간 안의
신규 요청(출처·목적 조합) 10개 초과는 429. 실패 요청을 문항 없음으로 표시하지 않는다.

토스 공고의 실제 지원 링크가 기본 양식과 다르면 작업은 `APPLICATION_BRANCH_UNSUPPORTED`로
실패한다. 이 오류를 재시도하거나 그룹 공고를 특정 계열사로 임의 배정하지 않는다.
서술형 입력·첨부/기본 입력을 구분하며 초기 공개 화면의 항목 수를 전체 문항 수로 표시하지 않는다.

작업 중에는 202, 5분 안의 결과 재사용이면 200. 같은 회원·출처·목적은 같은 requestId를 반환한다.
공개 출처별 실제 수집 작업은 회원 간 공유하고 요청 ID·조회 권한은 분리한다.

```json
{
  "requestId":"<UUID>","purpose":"check","status":"queued","applicationUrl":"<지원 URL>",
  "attempts":0,"errorCode":null,"updatedAt":"<UTC>","refreshAfter":"<UTC>","fresh":false,
  "draftingAuthorized":false,"submissionAuthorized":false,"observation":null
}
```

`GET /api/v1/application-form-checks/{requestId}`는 소유자만 조회한다. 다른 회원은 404.
Cache-Control은 no-store. `status`는 queued/running/ready/failed. ready의 observation은
저장한 `application-form-observation.v1` 전체이며 시점·질문·근거·미확인 범위를 포함한다.
ready는 수집/저장 완료다. 전체 양식 확인·의미 검수·초안 생성 승인이 아니다.
조회는 새 작업을 만들지 않는다. fresh=false이면 새 POST로 갱신을 요청한다.
실패는 60초 동안 유지하며 그 이후 새 POST만 재예약한다. 같은 요청 ID는 최신 작업 상태를 조회한다.

UI는 문항 보기에서 check, AI 초안 버튼에서 prepare_draft를 요청한다. 상태를 2초 간격으로
최대 10분 조회하고 화면 이탈 시 조회만 멈춘다. 서버 작업은 계속되며 새 요청으로 다시 조회할 수 있다.
기존 작성 중 문항·답변을 자동 교체하지 않는다. 지원 URL이 없으면 직접 입력할 수 있다.

## 작업자와 저장

`application_form_check_job`: 공개 URL 해시·출처·상태·시도·임대·관찰 ID.
`application_form_check_request`: 회원 소유·목적·작업 연결. 기존 업무 테이블 수정은 없다.

내부 경로는 기존 전용 서버 인증을 사용한다.

- POST `/internal/application-form-observations/jobs/claim`: idle 또는 jobId/leaseToken/applicationUrl/attempt.
- POST `/internal/application-form-observations/jobs/{jobId}/complete`: 관찰 원본 JSON,
  `X-Form-Lease`, `Idempotency-Key=observation_sha256`. 중앙 저장·작업 ready를 같은 트랜잭션으로 처리한다.
- POST `/internal/application-form-observations/jobs/{jobId}/fail`: `{"code":"<허용 오류 코드>"}`, X-Form-Lease.

임대 180초·최대 3회, 만료된 시도 결과는 409. 일시 HTTP/네트워크 장애만 10/20초 재시도한다.
완료 응답 소실은 같은 관찰 바이트로 최대 3회 재전송하며 원문을 재수집하지 않는다.
작업자는 저장 관찰 GET도 대조한다. 서버 재시작 시 메모리 큐에 의존하지 않고 중앙 임대를 회수한다.

## 배포 설정

- 중앙 API 환경: `FORM_CHECK_ENABLED=true`, 158의 `FORM_OBSERVATION_TOKEN` 유지.
- AI 전용 환경: `FORM_CHECK_WORKER_ENABLED=1`, `FORM_CHECK_CENTRAL_ENDPOINT=https://<개발 호스트>/internal/application-form-observations`,
  같은 `FORM_OBSERVATION_TOKEN`. 브라우저/원문 사이트에 이 토큰을 전달하지 않는다.
- 기본 비활성. 기존 API/AI 배포 수명에 따라 작업자를 시작·종료한다. 추가 스케줄러 설치는 없다.
- 운영 설정은 변경하지 않는다. 무효 설정은 작업자 시작 실패이며 정상 작동으로 보고하지 않는다.

로그인 후 단계·직무/분기 선택·중앙 application/posting/position 바인딩·생성기는 후속이다.
공고 본문의 questions·모델 정확도와 실제 양식의 관찰 범위를 혼동하지 않는다.
