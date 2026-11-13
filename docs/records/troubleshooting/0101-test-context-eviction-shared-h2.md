# TS-0101: 닫히는 테스트 컨텍스트가 공유 H2 표를 지워 통합 테스트 실패

- **상태:** 해결 (VS Code 전체 테스트와 `mvn clean verify` 917건 통과 확인)
- **날짜:** 2026-11-12
- **영역:** api
- **관련:** S15P31B103-319, 해결 커밋 `8e86a5c0`(작업 브랜치 `feature/S15P31B103-346-pii-encryption`), 이전 기록 [TS-0030](0030-password-reset-test-token-isolation.md). 같은 원인을 [TS-0099](0099-notice-test-shared-db-drop.md)가 같은 날 공지 통합 시험에서 따로 찾아 develop에 먼저 반영했다. 고친 설정(`ddl-auto: create`)은 같고, 병합할 때 설정 파일의 주석은 develop 것을 썼다. 이 기록의 번호는 develop의 TS-0087과 겹쳐 병합 때 0101로 바꿨다

## 증상

개인정보 암호화(S15P31B103-319) 작업 중 VS Code에서 `services/api` 전체 테스트를 실행하면 `AuthIntegrationTest`의 8개 테스트만 모두 실패했다. 각 테스트는 5ms 안팎으로 끝났고, 본문이 아니라 `@BeforeEach`의 DB 정리에서 멈췄다. 같은 패키지의 다른 통합 테스트는 통과했다.

```text
org.springframework.dao.InvalidDataAccessResourceUsageException: Could not prepare statement
  [Table "member_session" not found; SQL statement:
  select ms1_0.id,... from member_session ms1_0 [42102-240]]
	at jdk.proxy2/jdk.proxy2.$Proxy205.deleteAll(Unknown Source)
	at com.jobis.api.auth.AuthIntegrationTest.cleanDatabase(AuthIntegrationTest.java:41)
Caused by: org.h2.jdbc.JdbcSQLSyntaxErrorException: Table "member_session" not found
```

같은 코드를 CI와 같은 명령(`mvn -B -ntp clean verify`, Docker의 `maven:3.9-eclipse-temurin-21`)으로 실행하면 897개가 모두 통과했다.

## 환경

- Spring Boot 4.1.1, Java 21, H2 2.4.240(MySQL 모드), Maven Surefire 3.5.6
- 테스트 설정(`src/test/resources/application.yml`): `spring.datasource.url=jdbc:h2:mem:jobis`, `spring.jpa.hibernate.ddl-auto=create-drop`, Flyway 비활성
- 실패: Windows의 VS Code 테스트 실행기(전체 실행). 통과: Linux 컨테이너의 Surefire. 두 실행기는 테스트 클래스 실행 순서가 다르다.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | 로컬 `.env`에 추가한 `SIGNUP_EMAIL_VERIFICATION_REQUIRED=false` 때문이다 | `.vscode/launch.json`의 `envFile`은 API 실행에만 적용되고, 테스트 설정은 고정값을 쓴다 | 틀림 |
| 2 | 설정을 바꾼 전용 컨텍스트를 쓰는 새 통합 테스트를 추가해 컨텍스트 종류가 하나 늘어난 것이 원인이다 | 새 테스트가 기본 컨텍스트를 쓰도록 바꾼 뒤 다시 실행 | 틀림 (같은 실패가 그대로 남) |
| 3 | 캐시에서 밀려나 닫히는 컨텍스트가 공유 DB의 표를 지운다 | `mvn` 전체 로그에서 컨텍스트 시작·종료 줄을 순서대로 확인 | 맞음 (아래 근본 원인) |
| 4 | `ddl-auto`를 `create`로 바꾸면 닫힐 때 표를 지우지 않아 실행 순서와 관계없이 통과한다 | 설정을 바꾸고 VS Code 전체 테스트를 다시 실행 | 맞음 (통과) |

## 근본 원인

세 가지가 겹쳤다.

1. **같은 메모리 DB를 여러 컨텍스트가 나눠 쓴다.** 데이터소스 주소를 따로 주지 않은 통합 테스트는 모두 `jdbc:h2:mem:jobis`를 쓴다. 기본 컨텍스트 외에 `AccountIntegrationTest`, `GoogleAuthIntegrationTest`, `PasswordResetIntegrationTest`, `SignupEmailVerificationIntegrationTest`, `CommunityCommentNotificationIntegrationTest`, `AdminInquiryIntegrationTest`의 컨텍스트가 이 DB를 함께 쓴다(TS-0030에서 확인한 구조).
2. **컨텍스트 종류가 캐시 한도를 넘는다.** `@SpringBootTest` 설정이 서로 다른 컨텍스트가 36종류인데 Spring 테스트 컨텍스트 캐시의 기본 한도는 32개다. 넘으면 가장 오래 쓰지 않은 컨텍스트를 닫는다. `mvn` 로그에서 33번째 컨텍스트(`CommunityRateLimitIntegrationTest`)부터 새 컨텍스트가 시작할 때마다 `Closing JPA EntityManagerFactory`와 `HikariPool-2`, `-3`, `-4`, `-5`의 `Shutdown`이 차례로 찍혔다.
3. **닫히는 컨텍스트가 표를 지운다.** `ddl-auto: create-drop`은 컨텍스트가 닫힐 때 엔티티 표를 지운다. 네 번째로 닫힌 `HikariPool-5`는 `AdminInquiryIntegrationTest`의 컨텍스트이고 공유 DB를 쓴다. 이 컨텍스트가 닫히면 아직 캐시에 남아 있는 다른 컨텍스트가 쓰던 표도 함께 사라진다.

`mvn`의 실행 순서에서는 이 종료 뒤에 공유 DB를 쓰는 테스트가 더 없어서 드러나지 않았다. VS Code의 실행 순서에서는 표가 지워진 직후에 `AuthIntegrationTest`가 실행된 것으로 본다. VS Code 쪽 로그는 남기지 못해 이 부분은 오류 문구와 가설 4의 결과로 추정한 것이다. 이번 작업 전에는 VS Code에서도 전체가 통과했는데, 왜 이번부터 드러났는지(테스트 파일이 늘고 바뀌며 실행 순서가 달라졌는지)는 확인하지 못했다.

## 해결

테스트 설정의 `spring.jpa.hibernate.ddl-auto`를 `create-drop`에서 `create`로 바꿨다. 컨텍스트가 시작할 때 표를 다시 만드는 것은 그대로이고, 닫힐 때 지우는 동작만 없앴다. 메모리 DB라 전체 실행이 끝나면 통째로 사라진다. 운영 설정(`src/main/resources/application.yml`의 `validate`)과 `ddl-auto=none`을 직접 지정한 테스트는 바뀌지 않는다.

가설 2에서 바꾼 새 통합 테스트(`PersonalDataKeyRotationIntegrationTest`)는 기본 컨텍스트를 쓰는 형태로 그대로 두었다. 컨텍스트 종류를 늘리지 않기 위해서다.

## 재발 방지

- 테스트 설정 파일의 `ddl-auto` 위에 `create`를 쓰는 이유를 주석으로 남겼다.
- 새 통합 테스트는 가능하면 기본 컨텍스트(`@SpringBootTest` + `@AutoConfigureMockMvc`, 추가 속성 없음)를 쓴다. 속성·`@Import`·`@MockitoBean`이 다르면 컨텍스트가 하나 더 생긴다.
- 통합 테스트를 추가·변경한 작업은 영역 테스트만이 아니라 전체 테스트를 CI와 같은 명령으로 실행한다. 이 PC처럼 Maven이 없으면 Docker로 실행한다: `docker run --rm -v "<services/api 경로>:/src:ro" -v "<Maven 저장소>:/root/.m2" maven:3.9-eclipse-temurin-21 sh -c "cp -r /src /work && cd /work && rm -rf target && mvn -B -ntp clean verify"`.
- 남은 위험: `ddl-auto=none`과 직접 만든 스키마를 쓰는 컨텍스트가 캐시에서 밀려났다가 다시 필요해지면 스키마를 다시 만들다 실패할 수 있다. 이번에는 발생하지 않았고 확인하지 않았다. 컨텍스트 종류가 더 늘면 캐시 한도(`spring.test.context.cache.maxSize`) 조정이나 컨텍스트 통합을 검토한다.

## 배운 점

테스트 본문이나 바꾼 코드와 관계없는 곳에서 "표가 없다"는 오류가 나면 테스트끼리 나눠 쓰는 자원과 실행 순서를 먼저 의심해야 한다. 한 실행기에서 통과했다는 사실은 다른 순서에서도 통과한다는 뜻이 아니다. 오류 문구만으로 원인을 추정해 두 번 틀렸고, 전체 실행 로그에서 컨텍스트가 닫히는 줄을 확인한 뒤에야 원인을 찾았다.
