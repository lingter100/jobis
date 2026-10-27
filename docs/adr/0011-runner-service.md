# ADR-0011: 자동 지원 실행기 서비스 분리

- **상태:** 승인 (실행 호스트·채널은 ADR-0054로 일부 대체)
- **날짜:** 2026-10-21
- **결정자:** 윤선민 — 2026-10-21 후속 문서 정리(S15P31B103-63) 중 확정

## 배경

[ADR-0010](0010-web-first-server-auto-apply.md)에서 웹 단계의 자동 지원을 EC2의 Playwright 실행기에서 실행하기로 정했다. 기존 [ADR-0001](0001-monorepo-structure.md) 구조에서 PC 자동화 코드는 `apps/desktop`에 두기로 되어 있었으나, 서버에서 실행하는 실행기를 클라이언트 앱 디렉터리에 두는 것은 맞지 않는다. 실행기 코드의 위치와 다른 서비스와의 통신 경계가 필요하다.

## 검토한 선택지

| 선택지 | 장점 | 단점 |
| --- | --- | --- |
| `services/runner` 신설 (Node.js/TypeScript) | API·AI와 장애·자원(Chromium) 분리. 기존 Node/TS Playwright 계획 유지. 데스크톱 전환 때 Electron으로 옮기기 쉬움 | 배포·운영할 서비스가 하나 늘어남 |
| `services/ai`에 포함 (Python) | 서비스 수 유지 | Python Playwright로 변경 필요. 수집·AI 작업과 자원 경쟁 |
| `services/api`에 포함 (Java) | 실행 원장과 같은 프로세스 | 브라우저 실행 장애가 API로 번짐. Java Playwright로 변경 필요 |
| `apps/desktop` 유지 | 기존 경로 유지 | 서버 프로세스를 클라이언트 앱 디렉터리에 두게 됨 |

## 결정

1. 자동 지원 실행기는 `services/runner`에 Node.js/TypeScript + Playwright로 둔다.
2. 사용자 요청은 API를 거친다(웹 → API → runner). runner는 실행 이벤트·결과를 API를 통해 중앙 원장에 보고하며 DB 자격증명을 갖지 않는다.
3. 채용 사이트 세션 보관소와 원격 화면은 runner가 소유한다. 세션은 API·AI·운영 로그로 전달하지 않는다(ADR-0010).
4. 데스크톱 전환 때 runner의 자동화 코드를 `apps/desktop`으로 옮길지는 전환 단계에서 정한다.

## 결과

- ADR-0001의 디렉터리 구조에 `services/runner`가 추가된다. `apps/desktop`은 데스크톱 전환 단계까지 대기한다.
- 이 ADR은 문서 결정이며 디렉터리·코드는 아직 만들지 않았다. 구현 시작 시 `services/runner`를 생성한다.
- 커밋 scope(`runner`) 추가와 `.githooks/commit-msg` 수정은 runner 코드 작업을 시작할 때 결정한다.
- API–runner 요청·이벤트 규격과 실행 대기열·세션 보관소의 상세 설계는 시스템 설계서와 DB 설계에서 정의한다.
