# TS-0020: MockMvc 헤더에 넣은 JsonPath 결과의 Object 배열 추론

- **상태:** 완료
- **날짜:** 2026-10-28
- **영역:** api
- **관련:** S15P31B103-189·192·197, 해결 커밋 `8e95e5d`, `ab66000`

## 증상

관리자·고객지원 에픽(S15P31B103-181)의 API 통합 테스트를 실행하자 공지·FAQ 테스트의 모든 메서드가 준비 단계(`@BeforeEach`)에서 실패했다. 사용자가 전달한 실제 출력이다.

```text
java.lang.ClassCastException: class java.lang.String cannot be cast to class [Ljava.lang.Object; (java.lang.String and [Ljava.lang.Object; are in module java.base of loader 'bootstrap')
 at com.jobis.api.faq.FaqIntegrationTest.login(FaqIntegrationTest.java:258)
 at com.jobis.api.faq.FaqIntegrationTest.readyAdmin(FaqIntegrationTest.java:233)
 at com.jobis.api.faq.FaqIntegrationTest.setUp(FaqIntegrationTest.java:51)
```

`NoticeIntegrationTest.login(NoticeIntegrationTest.java:271)`에서도 같은 예외가 났다. 제품 코드가 아니라 테스트 도우미에서 난 예외다.

첫 수정 뒤 다시 실행하자 다른 실패가 나왔다.

```text
java.lang.AssertionError:
Expected size: 4 but was: 5 in:
[{"action"="ADMIN_BOOTSTRAP", ... }, {"action"="FAQ_EDIT", ... }, ...]
 at com.jobis.api.faq.FaqIntegrationTest.editsAreAuditedAndCategoryChangeMovesToEnd(FaqIntegrationTest.java:122)
```

```text
org.opentest4j.AssertionFailedError:
expected: 0L
 but was: 1L
 at com.jobis.api.notice.NoticeIntegrationTest.adminPublishesEditsAndUnpublishesWithAuditLog(NoticeIntegrationTest.java:118)
```

## 환경

사용자 Windows PC, JDK 21.0.11, Spring Boot 4.1.1, MockMvc, json-path, 테스트 DB H2(MySQL 모드). 테스트는 사용자가 VS Code에서 실행했다. 실행 방식(테스트 패널·Maven)은 기록하지 않았다.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | CSRF 토큰 API 응답이 문자열이 아니게 바뀌었다 | 같은 `GET /auth/csrf`를 쓰는 `AdminAccessIntegrationTest`는 통과. 그 테스트는 토큰을 `String token` 변수에 먼저 받는다 | 틀림 |
| 2 | `JsonPath.read`의 제네릭 반환 형이 가변 인자 `header(String, Object...)`의 `Object[]`로 추론되어 문자열을 배열로 바꾸려 했다 | 실패한 줄이 모두 `.header("X-XSRF-TOKEN", JsonPath.read(...))` 형태. 예외가 `String` → `[Ljava.lang.Object;` 변환 실패 | 맞음 |
| 3 | 감사 로그 검증 실패는 기능 오류다 | 실패 출력의 감사 로그 내용 확인. FAQ 작성 3건과 수정 1건은 기대대로 남았고, 추가된 1건은 준비 단계의 첫 관리자 생성(`ADMIN_BOOTSTRAP`) | 틀림. 테스트가 첫 관리자 기록까지 셌다 |

사용자는 공지·FAQ 테스트가 전날(2026-10-27) 통과했다고 알렸다. 위 두 결함은 테스트가 끝까지 실행됐다면 전날에도 실패했을 결함이다. 전날 이 두 테스트 클래스가 실제로 실행됐는지는 확인하지 못했다.

## 근본 원인

1. `JsonPath.read`는 `<T> T read(String json, String path, Predicate... filters)`라서 반환 형을 호출 위치에서 추론한다. 인자 위치가 가변 인자 `Object...`이면 컴파일러가 `T`를 `Object[]`로 추론할 수 있다. 그러면 문자열 결과를 배열로 형 변환하는 코드가 생겨 실행 중에 `ClassCastException`이 난다.
2. 각 테스트는 시작할 때 첫 관리자를 만들어 감사 로그에 `ADMIN_BOOTSTRAP` 1건이 남는데, 검증 쿼리가 대상 종류를 거르지 않고 전체 건수를 셌다.

## 해결

- `8e95e5d` (`fix(api): 공지·FAQ 테스트의 CSRF 토큰 형 추론과 감사 로그 집계 수정`)
  - CSRF 토큰을 읽는 곳에 형을 명시: `JsonPath.<String>read(...)`
  - 감사 로그 검증 쿼리를 `target_type = 'NOTICE'`, `target_type = 'FAQ'`로 제한
- `ab66000` (`feat(api): 문의 접수·첨부·내 문의 API 구현`): 같은 패턴이 있던 `InquiryIntegrationTest`를 커밋 전에 같은 방식으로 고쳤다.

수정 후 사용자가 API 전체 테스트를 다시 실행해 통과를 확인했다.

## 재발 방지

- MockMvc 테스트에서 `JsonPath.read` 결과를 `header(...)`·`param(...)` 같은 가변 인자 메서드에 넘길 때는 `String token = JsonPath.read(...)`처럼 변수에 먼저 받거나 `JsonPath.<String>read(...)`로 형을 명시한다.
- 감사 로그처럼 준비 단계에서도 행이 생기는 표를 검증할 때는 검증 대상 행위·대상 종류로 걸러서 센다.

## 배운 점

제네릭 메서드의 반환값을 가변 인자에 바로 넘기면, 컴파일은 되지만 실행 중에 형 변환 오류가 날 수 있다. 예외 메시지의 `[Ljava.lang.Object;`는 배열 형 변환이 일어났다는 신호다.
