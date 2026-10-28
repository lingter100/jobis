# 실제 지원 양식 관찰과 중앙 저장 인계

- 작성 이력: 김태민 / S15P31B103-158. ADR-0051.
- `application-form-observation.v1`은 이번 구현의 관찰·저장 계약이다.
- 2026-10-26 사용자가 158번에 한해 중앙 신규 테이블·저장/조회 API 구현을 명시 승인했다.
  `services/api/formobservation`, V5 추가, 전용 인증·배포 경로만 예외로 변경한다.

## 구현 범위

2026-10-27 확장(175, ADR-0056): 기존 Greenhouse 외에 토스 기본 공개 지원서를 추가했다.
토스 공고 `https://toss.im/career/job-detail?job_id={id}` 또는
`https://toss.im/career/apply/basic/{id}`를 기본 지원 URL로 정규화한다.
수집기는 공고의 실제 지원 링크가 같은 URL인지 먼저 확인한다. 그룹 공고·다른 분기는
`APPLICATION_BRANCH_UNSUPPORTED`이며 임의로 직무를 고르지 않는다.
`platform=toss`, `source_key=toss:{id}`는 출처 키이며 중앙 ID가 아니다.
새 익명 브라우저에서 초기 양식의 표시명·설명·필수 표시·입력 종류·HTML maxlength만 읽는다.
스크립트·전체 HTML·답변/쿠키는 저장하지 않으며 POST·입력·동의·제출은 없다.
복합 경력 위젯·동의·조건부 입력은 미확인으로 남긴다. 실측 범위는 EXP-0027.

기존 Greenhouse의 **실제 지원 페이지** `form#application-form`과 공식 Job Board API
`questions=true`를 함께 읽는다. 공개 공고 본문 `content`는 문항 입력으로 쓰지 않는다.
Greenhouse 대상은 `https://job-boards.greenhouse.io/{board}/jobs/{id}`뿐이다. 임의 호스트·인증·쿼리·
리다이렉트는 허용하지 않고 두 호스트의 robots를 먼저 확인한다. POST/입력/동의/지원은 없다.

근거: [공식 Job Board API](https://docs.greenhouse.io/job-board.html#retrieve-a-job).
공개 GET에 인증이 필요 없으며 questions가 실제 지원 양식 필드임을 명시한다.
그리팅 지원 페이지는 실제 브라우저로 확인했지만 robots의 `/ko/o/*/apply` 차단으로
자동 관찰 대상에서 제외했다. 로그인을 우회하거나 공고 본문으로 대신하지 않는다.

## 관찰 객체

타입 단일 기준은 `app/ai/form_observation.py`. `source_key`는 플랫폼·board·공고 ID를
결합한 출처 키이며 중앙 공고/직무/지원 작업 ID가 아니다. `central_binding=null`이다.

- 현재 양식 API 메타데이터, 실제 양식의 label/control 메타데이터, 문항 인용 문서만 보관한다.
  공고 본문·전체 HTML·스크립트·쿠키·지원자가 입력한 value/답변은 제외한다.
- `questions`는 질문 그룹이다. 파일/직접입력 대안은 하나의 `at_least_one` 그룹이다.
  이력서의 textarea를 별도 자소서 문항으로 승격하지 않는다.
- `page_match=matched`는 종류·표시명·필수 여부의 대조 결과다. 내용 의미 검수 승인이 아니다.
  숨김·누락·대안 미열람·불일치는 구분한다. long_text는 서술형 입력 종류이며 자소서 의미 분류나 생성 승인이 아니다.
  토스는 단일 DOM 표시 기준이며 API와의 이중 대조를 주장하지 않는다.
- HTML `maxlength`는 원래 UTF-16 한도를 보존한다. null은 무제한이 아니다.
  문장 수 안내는 label/description에 보존하고 임의 글자 수로 바꾸지 않는다.
- 근거는 Python Unicode code point 반열린 구간이다. 매번 해시·원문 slice를 검증한다.
- `form_revision`은 시각을 제외한 내용 해시, `observation_sha256`은 시각까지 포함한 인계 해시다.
  문항/순서/대상/범위/근거/제약 변경은 버전에 포함된다.
- 최초 공개 상태만 확인하므로 `coverage=initial_public_form_only`다.
  조건부/로그인 이후/파일 대안/동의/클라이언트 검증은 미확인으로 남긴다.
  전체 문항 없음·생성·제출·검수 승인은 항상 false다.

기존 `form-preflight.v1`로 전달하려면 중앙에서 출처 키와 application/posting/position/branch를
대조하고 필드 의미·선택 분기·현재 revision을 확인해야 한다. 관찰자가 FormContext 검수 플래그를
직접 생성하거나 중앙 ID를 추측하지 않는다. 기존 초안은 이 관찰로 수정/삭제하지 않는다.

## 중앙 저장 API

`services/api`에 별도 공개 양식 관찰 모듈과 **application_form_observation 추가 테이블**을 구현한다.
기존 공고/경험/자소서 행을 갱신하거나 삭제하는 동작은 없다.

1. 내부 서버 인증 후 `POST /internal/application-form-observations`로 관찰 객체 수신.
   `Authorization: Bearer <FORM_OBSERVATION_TOKEN>`으로 인증한다. 32자 미만이면 503으로 비활성화한다.
   Origin 헤더가 있는 브라우저 요청은 403이다. 기존 회원 세션·CSRF 체인은 변경하지 않는다.
2. 크기 2MB, 엄격한 스키마·출처·해시·인용 구간 검증. 현재 사용자 세션/개인 자료로 취급하지 않는다.
3. `Idempotency-Key=observation_sha256`에 유일 제약을 두고 원본 관찰 append-only 저장.
   같은 키·같은 객체는 같은 저장 ID. 기존 저장 내용이 다르면 409, 본문/헤더 해시가
   유효하지 않으면 400이다. 동시 중복은 DB 유일 키와 현재 행 잠금으로 대조한다.
4. 응답 예: `{"status":"stored","observationId":"<관찰 해시 64자리>","observationSha256":"<같은 해시>"}`.
5. `GET /internal/application-form-observations/{observationId}`도 같은 서버 인증.
   `{"observationId":"<관찰 해시>","observation":<저장한 관찰 객체>}` 재조회.
6. 출처 키를 중앙 공고/직무에 연결하는 별도 승인·현재 버전 승격은 후속이다.
   관찰 저장을 서비스 게시·문항 전체 확인·초안 생성 권한으로 간주하지 않는다.

필요한 추가 저장 필드는 관찰 ID, 출처 키, 양식 버전, 관찰 해시(유일), 관찰 시각,
원본 JSON, 저장 시각이다. 원본 JSON은 canonical 형식으로 저장하되 문자열 내용은 보존한다.
기존 공고·직무와의 연결, 보존 기간·삭제 정책·검수/현재 버전 승격은 후속으로 확정한다.
이번 API에는 수정·삭제·자동 게시 동작이 없다. 운영 토큰은 설정하지 않으며 운영 배포도 하지 않는다.

## 실행·실패·재전송

`services/ai`에서 실행한다. 원문이 포함된 관찰 파일과 인증 파일은 Git 밖에 둔다.

```sh
python -m app.ai.form_observe_cli --url https://job-boards.greenhouse.io/moloco/jobs/8002090003 --output /private/new-observation.json
python -m app.ai.form_observe_cli --observation /private/new-observation.json --central-config /private/central.json
```

central.json 형식은 `{"endpoint":"https://<중앙 호스트>/internal/application-form-observations","token":"<서버 인증>"}`.
설정은 선택이며 기본적으로 전송하지 않는다. 중앙 API에 전용 FORM_OBSERVATION_TOKEN을 추가했다.
Nginx의 전용 내부 API 경로는 HTTPS로 전달하며 API가 서버 인증을 검사한다. AI 공개 관찰 endpoint와
SQLite 저장은 추가하지 않았다. 원문 사이트에 서버 비밀을 보내지 않는다.
기존 출력 파일은 덮어쓰지 않는다. 실패 관찰은 고정 오류 코드로 남기며 원문/비밀 오류를 출력하지 않는다.

저장 소비자는 POST 성공만으로 완료하지 않고 GET 결과 전체와 해시를 대조한다.
미구현/인증 거부/409/재조회 불일치는 각각 구분한다. 타임아웃은 저장 여부 불명이며 자동 재시도하지 않는다.
재시도는 새로 수집하지 않고 `--observation`으로 같은 해시를 보낸다. 저장의 원자성은 중앙 구현 책임이다.
종료 코드: 0=중앙 저장·재조회 확인, 2=관찰만 완료 또는 외부 의존성 미완료, 1=입력/계약 오류.

모듈 합성 시험과 실제 중앙 저장 성공은 구분한다. 실측은 EXP-0018을 참고한다.
