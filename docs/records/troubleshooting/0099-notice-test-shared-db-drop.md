# TS-0099: 전체 실행에서만 실패하던 공지 통합 시험

- **상태:** 해결
- **날짜:** 2026-11-12
- **영역:** api
- **관련:** S15P31B103-214, 해결 커밋(브랜치 `bugfix/S15P31B103-214-notice-test-isolation`)

## 증상

`services/api`에서 `mvn -o test` 전체를 돌리면 `NoticeIntegrationTest` 9개가 모두 오류였다. 같은 시험만 따로 돌리면(`-Dtest=NoticeIntegrationTest`) 통과했다.

```
[ERROR] Tests run: 9, Failures: 0, Errors: 9, Skipped: 0 -- in com.jobis.api.notice.NoticeIntegrationTest
NoticeIntegrationTest.setUp:54->cleanDatabase:69 ? BadSqlGrammar StatementCallback; bad SQL grammar [DELETE FROM notice]
Caused by: org.h2.jdbc.JdbcSQLSyntaxErrorException: Table "notice" not found
[ERROR] Tests run: 874, Failures: 0, Errors: 9, Skipped: 0
```

## 환경

Windows 11, Maven 3.9.16(오프라인), H2 메모리 DB, develop f9e5e4c8. 전체 실행 225초.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | 다른 시험이 `notice` 테이블을 직접 지운다 | 시험 코드에서 `DROP`·`clean` 검색 | 틀림. 그런 코드는 없다 |
| 2 | 공지 시험 자체의 준비가 잘못됐다 | 단독 실행 | 틀림. 단독으로는 통과한다 |
| 3 | 스프링 컨텍스트가 닫힐 때 공유 DB의 테이블이 지워진다 | 시험 설정과 전체 실행 로그 확인 | 맞음. 시험 설정이 `ddl-auto: create-drop`이고 모든 컨텍스트가 같은 `jdbc:h2:mem:jobis`를 쓴다. 로그에 `Closing JPA EntityManagerFactory`가 13번 있고, 공지 시험 직전(멤버십 시험 구간)에도 있었다 |

## 근본 원인

시험용 `application.yml`이 `ddl-auto: create-drop`이었다. 시험마다 설정이 달라 스프링 컨텍스트가 여러 개 만들어지고 캐시되는데, 모두 이름이 같은 메모리 DB 하나를 함께 쓴다. 컨텍스트 하나가 닫히면 Hibernate가 엔티티 테이블을 모두 지우고, 캐시에 남아 있던 다른 컨텍스트로 도는 시험은 테이블이 없어 실패한다. 어떤 시험이 깨지는지는 실행 순서에 달려 있었고, 이번에는 공지 시험이었다.

## 해결

시험용 설정을 `ddl-auto: create`로 바꿨다. 컨텍스트가 시작할 때 테이블을 만드는 것은 그대로이고, 닫힐 때 지우지 않는다. 운영 설정(`validate`)은 바꾸지 않았다.

- 전: 874개 중 오류 9 (225초)
- 후: 874개 모두 통과 (239초)

## 재발 방지

- 설정 파일에 이유를 주석으로 남겼다.
- 한계: 여러 컨텍스트가 메모리 DB 하나를 함께 쓰는 구조는 그대로다. 컨텍스트가 새로 뜰 때 테이블을 다시 만들기 때문에, 시험이 다른 컨텍스트가 남긴 자료에 기대면 여전히 순서에 따라 깨질 수 있다.

## 배운 점

단독으로 통과하고 전체에서만 깨지는 시험은 그 시험이 아니라 공유 자원(여기서는 DB 수명 주기)을 먼저 본다.
