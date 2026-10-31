# EXP-0094: 중앙 자소서 원본 저장과 승인 무효화 검증

- **상태:** 진행 중
- **날짜:** 2026-10-31
- **영역:** api · web · desktop
- **관련:** S15P31B103-135·174, ADR-0089

## 목적·가설 (구현 전 기록)

실제 회원의 원문과 자료를 중앙에서 저장·조회하고, 승인한 버전이 바뀌면 PC 자동입력을 막는 연결을 검증한다. 모델 정확도를 측정하는 실험이 아니다.

소유자 조건과 revision 검사, 요청 당시 회원 ID 대조, 원문 보존, 승인 직전 재검증을 적용하면 다른 사람 자료·오래된 자료의 입력을 막을 수 있다고 예상한다. 수정 중인 내용을 API 실패가 성공으로 표시하거나 덮어쓰지 않아야 한다.

## 기준과 방법

기준 코드 02d9f75 (develop ee04832 포함): 중앙 파일 저장은 존재, 중앙 자소서 API 없음. 편집기는 계정 없는 localStorage, 자동지원 선택은 mock. 변경 전 MaterialIntegrationTest·ExperienceIntegrationTest·AccountWithdrawalMigrationCoverageTest를 먼저 실행한다.

새 API를 H2의 격리된 합성 회원 두 명으로 검증한다. 원문 공백/줄바꿈/한글/emoji, 생성 재전송, 다른 회원 조회·수정, 계정 전환, 동시 revision, 삭제·탈퇴 정책, 유효하지 않은 문항 ID/크기와 인증/CSRF를 검사한다. 웹은 API 실패·충돌·계정 전환·재조회와 실제 편집 동작을 검사한다. 이후 승인/실행 연결은 별도 결과 표에 기록한다.

개발·운영 기존 데이터, 실제 지원 계정, GPU는 이 단계에서 사용하지 않는다. 실제 사이트 임시저장 성공은 이번 중앙 저장 결과와 구분한다.

## 환경·재현

Windows, JDK 21.0.12.1, Maven 3.9.16, Spring Boot 4.1.1. 웹 패키지 버전은 lockfile을 따른다. 실행 결과는 저장소 밖 `test-runs/135-*-20261031*`에 보관한다. 개인 원문 대신 시험용 텍스트만 사용한다.

## 결과

| 범위 | 실제 결과 |
| --- | --- |
| 변경 전 자료·경험·탈퇴 정책 | 27건 통과 |
| 중앙 자소서 추가 후 API 전체 | 222건 통과, 실패 0 |
| 이후 자료 검토·삭제 원문 제거 포함 관련 API | 40건 통과, 실패 0 (자소서 10, 자료 검토 6, 탈퇴 정책 1, 기존 workspace 6, PC 문항 17) |
| 웹 개인 자료 회귀 | 53건 통과, 실패 0 |
| 로컬 실제 HTTP + Chromium | 원문 저장/새로고침, 과거 로컬 초안 미이관, 목록 재진입, 다른 탭 충돌 보존, 사진 업로드/선택 자료 확인, 합성 회원 탈퇴 6개 흐름 통과 |
| 원본 파일 비교 | 사진의 실제 업로드 SHA256과 자료 검토 응답 일치. 탈퇴 후 시험용 암호화 파일 잔여 0개 |
| 웹 타입·변경 파일 lint | 통과 |
| 웹 정적 패키지 | 46개 페이지 빌드 성공. 배포/설치 파일 갱신 아님 |

API 전체 222건은 자료 검토 API 추가 전이다. 최신 변경 전체를 222건으로 다시 검사했다고 합산하지 않는다. 이후 관련 40건과 실제 HTTP 결과를 추가 근거로 사용한다.

최초 브라우저 시도는 목록 링크 클릭 직후 URL을 검사해 이동 완료 전에 실패했다. 원문 저장/재조회는 이미 통과했고, 이동 완료를 기다리게 시험 코드를 고쳐 재실행했다. 최초 실패 로그도 보존했다. 문자열 비교는 JSON 객체 키 순서와 원문 내용의 차이를 구분하도록 필드 순서를 고정해 비교한다.

## 재현과 원본 기록

- API: `mvn -B -ntp -f services/api/pom.xml test`. 관련 재검사는 `-Dtest=CoverLetterIntegrationTest,MaterialPreviewIntegrationTest,AccountWithdrawalMigrationCoverageTest,FormWorkspaceIntegrationTest,PcQuestionIntegrationTest`.
- 웹: `node --test tests/personal/*.test.mjs`, 변경 파일 ESLint, `tsc --noEmit`.
- 실제 화면: `apps/web/tests/personal/cover-letter-browser.mjs`. localhost의 H2 API·웹만 허용한다. `JOBIS_TEST_MATERIALS=1`이면 공고 제공 API를 18086의 통제된 합성 서버로 두고 사진 업로드까지 확인한다. 실제 공고 사이트를 방문하지 않는다. 시험 종료 시 가입한 회원을 탈퇴한다.
- 로컬 API는 test classpath, Flyway 비활성, Hibernate create-drop, SQL 초기화는 JPA 이후에 수행한다. 기존 시험 schema의 attachment_file 이후 부분+career-material+cover-letter+account_file_deletion을 합친 격리 schema를 사용했다. 파일 암호화 키는 실행 때 생성해 메모리에만 전달했다.
- 원본: `test-runs/135-baseline-20261031.log`, `135-api-full-20261031.log`, `135-api-focused-20261031.log`, `135-web-tests-final-20261031.log`, `135-browser-materials-final-20261031.log`, `135-auto-apply-20261031.png`. 개인 원문 없음. 실제 사이트 인증·지원 기록 없음.

## 해석·한계

실제 브라우저와 실제 HTTP 세션/CSRF, DB·암호화 저장을 거친 기능 검증이다. DB는 H2, 공고는 합성이다. MySQL V20 실적용·배포·PC 앱의 입력 실행·임시저장 재조회는 아직 이 결과에 포함되지 않는다.

자료 검토 응답은 항상 입력/최종 제출 권한 false다. 승인 원장, 전체 이력의 중앙 구조화 자료, 실제 양식 관찰과 PC 실행은 후속이다. 이 결과로 135·174·214를 완료 처리하지 않는다.

