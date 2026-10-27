# TS-0013: MySQL DATETIME 형식 차이로 PC 요청 실패

- **상태:** 해결
- **날짜:** 2026-10-27
- **영역:** api
- **관련:** S15P31B103-173, MR !102, EXP-0031, ADR-0062

## 증상

Jenkins #67 배포 뒤 PC 연결 승인은 성공했지만 문항 요청 POST가 401로 표시됐다.
API 로그의 실제 원인은 `ClassCastException: class java.time.LocalDateTime cannot be cast to class java.sql.Timestamp`였다.
`PcQuestionService.instant → view → enqueue`에서 발생했고 트랜잭션이 롤백됐다. 마지막 작업 조회는 `{}`였고 기존 관찰은 보존됐다.

## 환경

개발 MySQL, Java 21, Spring JDBC. API 합성 전체 회귀는 H2 MySQL mode를 사용했다.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | Jobis 로그인 만료 | 같은 웹의 기기 조회/승인과 양식 조회 200 | 틀림 |
| 2 | 새 작업의 DB 날짜 형식 차이 | 관련 예외·호출 위치만 로그에서 확인 | 맞음 |

## 근본 원인

JDBC `queryForList/getObject`의 DATETIME 값이 H2에서는 Timestamp, MySQL에서는 LocalDateTime이었다.
Timestamp로 단정한 캐스팅 때문에 실 DB에서 실패했다. 처리되지 않은 예외의 오류 dispatch가 기존 인증 경로에서
401로 표시돼 최초 UI 문구는 로그인 실패처럼 보였다. 그 기존 보안 설정은 이번 변경에 섞지 않았다.

## 해결

DB 값이 LocalDateTime이면 저장 계약의 UTC로 변환하고 Timestamp도 지원한다.
동일 마이크로초 만료 시각을 두 드라이버 형태로 검사하는 회귀를 추가했다.
별도 통합 리뷰에서 기존 브리지/관찰 저장과 PC의 잠금 순서도 회원→양식으로 맞추고
기존 브리지·PC 동시 요청 8회 반복 검증을 추가했다(58a0b7b).

## 재발 방지

H2 전체 회귀와 실제 MySQL·일반 웹·PC 연결 시험을 별도 완료 조건으로 유지한다.
검사 실패를 로그인 재요청으로 해결하려 하지 않고 서버 예외를 먼저 확인한다.
수정 배포 후 실제 요청·저장·조회 결과는 EXP-0031에 보완한다.

MR !103 / 5de209e 수정 후 Jenkins #68과 실제 MySQL 요청·관찰 저장·일반 웹 재조회가 성공했다.
공개 수집 10.7181초, 백그라운드 인증 수집 5.0607초(요청→저장). 기존 관찰은 모두 보존됐다.

## 배운 점

DB 호환 모드는 드라이버의 Java 반환 형식을 동일하게 만들지 않는다.
개발 배포 성공·상태 검사 통과만으로 사용자 기능의 실제 성공을 보고하지 않는다.
