# TS-0054: 회원 FK 추가 시 탈퇴 정책 누락으로 CI 테스트 실패

- **상태:** 해결 (develop 파이프라인 성공 확인)
- **날짜:** 2026-11-04
- **영역:** api
- **관련:** 원인 병합 `386d69ff`(feature/S15P31B103-228-community-followup → develop, 커뮤니티 주제 V22), Jenkins `jobis/develop #121`, 수정 브랜치 `bugfix/S15P31B103-234-withdrawal-policy-topic`, 이전 기록 TS-0053

## 증상

커뮤니티 고도화 브랜치를 develop에 병합한 뒤 Jenkins 파이프라인의 API 이미지 빌드(`mvn -B -ntp clean verify`)가 테스트 단계에서 실패했다. GitLab에는 `Notifying branch build status: FAILED jobis/develop #121`로 표시됐다.

```text
[ERROR] Tests run: 228, Failures: 1, Errors: 3, Skipped: 0
[ERROR]   AccountWithdrawalMigrationCoverageTest.everyMemberForeignKeyHasAnExplicitWithdrawalHandlingPolicy:47
but the following elements were unexpected:
  [MemberReference[table=community_topic, column=created_by]]
[ERROR]   AccountIntegrationTest.googleOnlyWithdrawalRequiresMatchingGoogleIdentity:485 » Servlet Request processing failed:
  java.lang.IllegalStateException: ACCOUNT_WITHDRAWAL_POLICY_INCOMPLETE: [MemberReference[table=community_topic, column=created_by]]
[ERROR]   AccountIntegrationTest.localWithdrawalRequiresPasswordAndPseudonymizesAccount:425 » (같은 예외)
[ERROR]   PasswordResetIntegrationTest.withdrawalDeletesPasswordResetTokens:197 » (같은 예외)
[INFO] BUILD FAILURE
```

테스트가 멈춰 개발 서버 배포는 진행되지 않았다. 배포됐다면 회원 탈퇴 요청이 모두 `ACCOUNT_WITHDRAWAL_POLICY_INCOMPLETE`로 실패했을 상태다.

## 환경

- API: Spring Boot 4.1.1, Java 21, Maven Surefire 3.5.6. CI는 Jenkins의 Docker 빌드 안에서 `mvn clean verify`로 전체 테스트를 실행한다.
- 테스트 DB: H2(MySQL 모드), `ddl-auto: create-drop`

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | 커뮤니티 주제 기능의 테스트가 실패했다 | 실패 목록 확인: 커뮤니티 테스트는 모두 통과, 실패는 `auth` 패키지 테스트 4개 | 틀림 |
| 2 | 탈퇴 코드에 회귀가 생겼다 | 예외 메시지 확인: 탈퇴 로직이 아니라 정책 검증(`ACCOUNT_WITHDRAWAL_POLICY_INCOMPLETE`)에서 중단 | 틀림 |
| 3 | 새 회원 FK가 탈퇴 정책 목록에 없다 | `AccountWithdrawalDataPolicy`의 등록 목록과 실패 메시지 비교: `community_topic.created_by`만 빠짐 | 맞음 |
| 4 | 로컬에서 통과한 이유가 있다 | 작업 중 실행한 테스트 범위 확인: 커뮤니티·관리자 테스트 위주로 확인했고 `auth` 패키지의 탈퇴 테스트까지 함께 보지 않음 | 맞음 (확인 범위 누락) |

## 근본 원인

`AccountWithdrawalDataPolicy`는 `app_member`를 직접 참조하는 모든 컬럼에 대해 탈퇴 시 삭제(`DELETE_WITH_ACCOUNT`) 또는 보존(`PRESERVE_PSEUDONYMOUS_OR_RETENTION`)을 명시하도록 강제한다. `AccountWithdrawalMigrationCoverageTest`는 마이그레이션 파일의 `FOREIGN KEY ... REFERENCES app_member`를 모두 찾아 이 목록과 정확히 같은지 검사하고, 실제 탈퇴 처리도 등록되지 않은 참조가 있으면 중단한다.

V22에서 `community_topic.created_by → app_member` FK를 추가하면서 이 목록에 등록하지 않았다. 새 회원 FK를 추가할 때 이 정책 파일을 함께 바꿔야 한다는 규칙을 작업 계획에서 확인하지 않았다.

## 해결

`AccountWithdrawalDataPolicy`에 `preserved("community_topic", "created_by")`를 추가했다. 주제는 여러 회원의 글이 함께 쓰는 공용 데이터라 만든 회원이 탈퇴해도 지우지 않는다. 탈퇴한 `app_member` 행은 비식별화된 채 남으므로 FK도 유지된다. 커뮤니티 글·댓글(`community_post`, `community_comment`)과 같은 처리다. 탈퇴 삭제 로직(`AccountWithdrawalService`)은 바꾸지 않았다.

## 재발 방지

- `app_member`를 참조하는 FK를 새로 만들면 같은 커밋에서 `AccountWithdrawalDataPolicy`에 삭제/보존을 등록한다.
- 마이그레이션을 추가·변경한 작업은 커밋 전에 영역 테스트만이 아니라 `services/api` 전체 테스트(`mvn clean verify`, CI와 같은 명령)를 실행한다.
- 커뮤니티 작업 계획 문서의 공통 진행 규칙에 "회원 FK 추가 시 탈퇴 정책 등록"을 확인 항목으로 둔다.

## 배운 점

같은 저장소 안에서도 다른 영역(계정 탈퇴)이 새 테이블 구조를 강제로 검사하고 있었다. "내 영역 테스트 통과"가 "전체 테스트 통과"를 뜻하지 않으며, DB 구조를 바꾸는 작업일수록 CI와 같은 전체 테스트로 확인해야 한다.
