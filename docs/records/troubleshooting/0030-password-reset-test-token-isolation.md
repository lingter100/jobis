# TS-0030: 비밀번호 재설정 테스트 토큰으로 전체 회귀 FK 실패

- **상태:** 완료
- **날짜:** 2026-10-30
- **영역:** api
- **관련:** 비밀번호 재설정 전체 API 회귀 검증

## 증상

`PasswordResetIntegrationTest` 6건은 모두 통과했지만 이어 실행한 커뮤니티·문의·공지 등 기존
테스트 53건이 초기 DB 정리에서 아래 오류로 실패했다.

```text
Referential integrity constraint violation:
public.member_password_reset FOREIGN KEY(member_id) REFERENCES public.app_member(id)
SQL statement: DELETE FROM app_member
```

## 환경

Windows 11, Eclipse Temurin JDK 21.0.13, Maven 3.9.9, Spring Boot 4.1.1, Hibernate 7.4.5,
H2 2.4.240. `services/api`에서 `mvn test`로 210건 전체 회귀를 실행했다. 테스트는
`jdbc:h2:mem:jobis` 컨텍스트를 여러 통합 테스트 클래스가 재사용한다.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | 탈퇴 삭제 구현이 `member_password_reset`을 지우지 않는다 | 비밀번호 재설정 통합 테스트의 탈퇴 시 토큰 삭제 검증 확인 | 틀림. 해당 검증은 통과했다 |
| 2 | 기존 테스트가 새 테이블을 정리하지 않아 각 테스트에서 누적된다 | 첫 실패 전 실행 순서와 신규 테스트의 `@BeforeEach` 확인 | 일부 맞음. 신규 테스트 내부에서는 매번 정리됐지만 클래스 마지막 행은 남았다 |
| 3 | 신규 테스트가 종료된 뒤 토큰을 남겨 공유 H2 컨텍스트의 다음 클래스가 회원을 먼저 삭제한다 | 전체 실행 로그의 마지막 신규 테스트와 첫 기존 실패의 FK 대상 회원 비교 | 맞음 |

## 근본 원인

신규 통합 테스트는 `@BeforeEach`에서 토큰을 삭제했지만 `@AfterEach` 정리가 없었다. 마지막 테스트가
남긴 토큰은 같은 H2 컨텍스트를 재사용하는 다음 테스트 클래스까지 유지됐다. 기존 테스트의 정리
순서는 새 테이블을 알지 못해 `app_member`를 먼저 삭제했고 FK가 이를 거부했다. 기능 트랜잭션이나
탈퇴 삭제가 아니라 테스트 클래스 경계의 격리 누락이 원인이었다.

## 해결

`PasswordResetIntegrationTest`에 `@AfterEach` 정리를 추가해 성공·실패 여부와 실행 순서에 관계없이
각 테스트 뒤 `member_password_reset`을 비운다. 수정 뒤 신규 테스트와 API 전체 회귀를 다시 실행한다.

수정 후 신규 통합 테스트 6건과 API 전체 회귀 210건이 모두 통과했다(`Failures: 0`, `Errors: 0`).

## 재발 방지

- 회원 FK를 가진 새 엔티티의 통합 테스트는 `@BeforeEach`뿐 아니라 `@AfterEach`에서도 자기 행을 정리한다.
- 대상 테스트만 통과한 결과로 완료하지 않고 같은 H2 컨텍스트를 쓰는 API 전체 회귀를 실행한다.
- 기존 테스트 전부에 새 저장소 의존성을 추가하는 대신 신규 테스트가 생성한 상태를 스스로 회수한다.

## 배운 점

테스트 클래스 안의 독립성만 확인하면 클래스 사이에 남는 FK 행을 놓칠 수 있다. 새 회원 소유 테이블을
추가할 때는 기능 테스트 통과와 전체 테스트 컨텍스트 정리를 별개의 완료 조건으로 확인해야 한다.
