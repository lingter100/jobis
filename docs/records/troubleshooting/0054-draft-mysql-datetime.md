# TS-0054: MySQL 날짜 반환형 차이로 저장 준비 목록 실패

- **상태:** 해결
- **날짜:** 2026-10-31
- **영역:** api
- **관련:** S15P31B103-174, ADR-0103, EXP-0109

## 증상

H2 시험 57건은 통과했지만 실제 MySQL에서 PC가 저장 준비 목록을 읽을 때 클라이언트에 `AUTHENTICATION_REQUIRED` 401이 보였다. API 로그의 실제 원인은 `java.lang.ClassCastException: class java.time.LocalDateTime cannot be cast to class java.sql.Timestamp`였다. 기업 사이트 쓰기 전의 목록 단계에서 중단됐다.

## 환경

Windows, Java21, Spring Boot4.1.1, MySQL8.0.46, 격리된 합성 회원/기기/공고. `JOBIS_TEST_MATERIALS=1 JOBIS_TEST_DRAFT_SAVE=1 node tests/personal/cover-letter-browser.mjs`. 개인 자료와 실제 기업 사이트는 사용하지 않았다.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | PC 기기 인증이나 회원 상태 문제 | 기존 같은 기기의 관찰·입력 HTTP 시험과 보안 체인 확인 | 틀림. 기존 동작은 통과했고 새 목록 처리에 런타임 오류가 있었다 |
| 2 | 날짜 객체의 JDBC 형식 차이 | 서버 stack trace와 `queryForList` 반환값의 강제 형변환 확인 | 맞음. MySQL 날짜는 LocalDateTime, H2에서는 Timestamp라 H2가 문제를 드러내지 않았다 |

## 근본 원인

범용 Map 반환값의 날짜를 `Timestamp`라고 가정했다. 날짜의 의미는 같아도 드라이버가 돌려주는 Java 객체가 다를 수 있다. 예외 뒤 오류 경로가 인증 응답을 내보내 화면의 401만으로 원인을 추정하면 잘못된 인증 수정을 할 수 있다.

## 해결

`DraftApprovalService`의 입력 원본/대기 목록 쿼리를 ResultSet mapper로 바꾸어 `getTimestamp`로 읽는다. 시간대를 임의로 붙여 변환하지 않고 기존 중앙 JDBC 날짜 처리와 맞췄다. 인증/쿠키/보안 규칙은 바꾸지 않았다. 해결 코드 커밋은 `cfe34e2`다.

수정 뒤 실제 MySQL·HTTP·Chromium 연결 시험 22개 확인 항목을 통과했다. 웹 별도 승인, 원문 그대로 한 번 저장, 새 context 재조회, 중앙 영수증 표시, 시험 회원 탈퇴가 포함된다. 기업 API는 합성 응답이며 실제 LG 저장 증거가 아니다. 실패 로그 `test-runs/174-draft-http-20261031.log`, 서버 원인 `174-draft-api-server-20261031.log`, 성공 `174-draft-http-v2-20261031.log`는 Git 밖에 보존했다.

## 재발 방지

새 DB 경로는 H2 통과 뒤 실제 MySQL HTTP 시험을 실행한다. `draft-save-http.mjs`가 연결시험을 재현하며, `DraftApprovalIntegrationTest`는 소유권·기기·동시 소비·만료·원문 해시·철회 경계를 별도로 검증한다.

## 배운 점

작은 연습용 데이터베이스에서 잘 된다고 실제 데이터베이스에서도 같은 자료형을 준다는 뜻은 아니다. 이 오류는 비밀번호를 바꿔 해결할 문제가 아니었다. 화면 메시지와 서버 오류를 함께 확인하고, 실제 배포와 같은 DB에서 끝까지 연결해 봐야 한다.
