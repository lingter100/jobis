# EXP-0189: 공고 자동지원 시작과 지원중 연결 회귀 검증

- **상태:** 완료 (로컬 합성 API·브라우저 검증)
- **날짜:** 2026-11-17
- **영역:** web
- **관련:** S15P31B103-425

## 1. 목적·질문

공고 담기의 자동 지원 시작이 실제 작업을 만든 뒤 지원중 화면에서 해당 공고·직무를 선택하는지 로컬에서 확인한다. 기존 작업·인증 경계·응답 불명 재시도를 보존하는지도 검사한다.

## 2. 가설

시작 링크를 기존 작업 생성 계약으로 연결하고 목적 화면에서 공고·직무 쿼리를 선택에 사용하면 서버 변경 없이 요구한 흐름을 제공할 수 있다. 동일 활성 작업 조회와 요청 UUID 재사용으로 중복 생성도 피할 수 있다.

## 3. 방법

- 비교 대상: bfdcdc44의 기존 시작 링크와 이번 프런트 연결 변경.
- 바꾼 변수: 공통 시작 버튼과 지원중의 목적 공고 선택.
- 고정 조건: Windows, Node.js, 설치된 Playwright Chromium, 같은 합성 공고·계정·작업·PC 응답. 모든 브라우저 요청은 루프백 출처에서 가로채며 실제 서비스·SSH·Jenkins·DB에 접근하지 않는다.
- 지표: 이동 경로, 공고·직무 목록 및 선택, 생성 요청 횟수·본문·UUID, 실패/계정 전환 시 이동 여부, 회귀 통과·실패 수.
- 표본: 단일 직무 시작·복수 직무 선택·기존 작업 재사용·중복 클릭·PC 없음/복수 PC·실패/응답 불명 재시도·계정 변경·재조회·선택 유지 시나리오. 최초 기준선은 단일 시작 시나리오로 측정한다.

## 4. 환경

개인 계정·실제 공고·자소서·첨부는 사용하지 않았다.

| 항목 | 값 |
| --- | --- |
| 하드웨어 | Windows 개발 PC, CPU 브라우저 검증 |
| 소프트웨어 | Node.js 24.19.0, npm 11.17.0, Next.js 16.4.2, Playwright 1.64.1, Chromium 1248 |
| 모델·체크포인트 | 사용하지 않음 |
| 데이터 버전 | 테스트 파일의 합성 공고 2개·계정·PC·작업 fixture. 원본은 해당 작업 브랜치의 테스트 코드 |
| 시드 | 난수 성능 비교 없음. 요청 UUID는 중복 생성 방지와 재시도 동일성을 검사 |
| 화면 | 데스크톱 1460×960, 모바일 390×844 |

## 5. 실행 절차

저장소 루트에서 다음 명령을 실행한다. 정적 검증은 아래 루프백 주소를 주입한 빌드가 필요하다. 테스트가 잠깐 여는 HTTP 서버는 로컬 PC 전용이며 종료 시 닫힌다.

```powershell
npm --prefix apps/web ci --prefer-offline --no-audit --no-fund
$env:NEXT_PUBLIC_API_BASE_URL = 'http://127.0.0.1:4275'
$env:NEXT_PUBLIC_AI_API_URL = 'http://127.0.0.1:4275'
$env:NEXT_TELEMETRY_DISABLED = '1'
npm --prefix apps/web run build
$env:JOBIS_TEST_BROWSER = Join-Path $env:LOCALAPPDATA 'ms-playwright/chromium-1248/chrome-win64/chrome.exe'
node --test apps/web/tests/personal/jobs-start-progress-browser.test.mjs apps/web/tests/personal/jobs-start-progress-static.test.mjs apps/web/tests/personal/in-progress-browser.test.mjs apps/web/tests/personal/progress-navigation-browser.test.mjs
# apps/web에서: npx --no-install tsc --noEmit
# 변경한 TS/TSX 파일을 지정해 eslint와 prettier --check 실행
```

## 6. 결과

| 조건 | 통과 | 실패 | 관찰 |
| --- | --- | --- | --- |
| 변경 전 단일 직무 시작 기준선 | 0 | 1 | 지원중 이동을 기다리다 2500ms timeout. 기존 링크는 별도 apply-run 화면을 엶 |
| 변경 후 같은 단일 직무 시나리오 | 1 | 0 | 생성 POST 1회, 올바른 공고·직무·계정, 지원중의 새 공고 선택 |
| 시작 경로 브라우저 회귀 | 11 | 0 | 단일/복수 직무·중복 클릭·기존 작업 재사용·오류/동일 UUID 재시도·PC 없음/복수 PC·계정 경계 |
| 기존 지원중·기본 진입 회귀 | 3 | 0 | 조회·선택·갱신·계정/오류 상태·기존 오늘 할 일 메뉴 |
| 실제 정적 앱 회귀 | 1 | 0 | 두 해상도에서 실제 Next 라우터로 목록/상세 → 지원중, 새로고침 후 목록·선택 유지 |
| 최종 합계 | 15 | 0 | skip 0, cancel 0 |

변경 파일 ESLint·Prettier, 전체 TypeScript 검사, Next 정적 61페이지 빌드가 통과했다. 실제 정적 앱의 페이지 오류 0건, 외부 요청 0건, 가로 넘침 없음. 시작은 양식 확인 작업 생성만 호출하고 입력 승인·저장·제출 요청은 만들지 않았다.

원본 결과: `../worklog/seong-donghyeon/logs/2026-11-17-start-progress-regression.log`. 화면은 Git 제외 로컬 `.codex-build/start-progress/{jobs,progress}-{1460,390}.png`에 보존했다.

실패한 준비 시도도 구분한다. 첫 테스트 하네스는 상대경로 Ring mock 누락으로 `No matching export ... STATUS_GROUPS`가 발생했고 mock을 보완한 뒤 기준선을 측정했다. 실제 정적 하네스는 처음에 메타데이터 조회 fixture가 빠져 예상 외 API를 차단했고 정확한 기존 경로를 추가한 뒤 통과했다. 외부 API로 우회하지 않았다.

첫 TypeScript 검사는 이전 checkout의 `.next/types` 경로와 미설치된 기존 결제 SDK 때문에 실패했다. lockfile대로 `npm ci`하고 정적 빌드로 타입을 재생성한 뒤 통과했으며 package/lockfile은 변경하지 않았다. 첫 빌드는 정적 생성 후 설치된 Next.js의 `SecurityFatalError` 보안 알림으로 exit 1이었다. 동일 명령 재실행은 경고를 유지하며 exit 0으로 완료했다. 의존성 보안 경고는 별도 후속 확인 대상이며 이번 기능 수정에서 버전을 바꾸거나 경고를 숨기지 않았다.

## 7. 해석

기존 중앙 작업 생성 계약을 소비하면 서버·DB 변경 없이 목록을 복원할 수 있다. 직무가 하나인 공고는 해당 직무를 자동 사용하며, 여러 직무와 여러 온라인 PC는 사용자가 선택한다. 기존 미취소 작업 중 진행/확인 상태는 재사용하고, 응답 불명 시 동일 요청 UUID로 확인한다. 생성 응답의 계정·공고·직무·PC 일치를 검증하며 계정 변경·화면 종료는 요청을 취소한다.

## 8. 한계·위협 요인

합성 응답으로 프런트 계약·라우팅·표시를 검증했다. 실제 개발/운영 API·DB·PC 실행기·채용 사이트·모델 추론·파일 입력/저장/접수는 실행하지 않았다. 중앙 목록의 기존 최근 20건 제한은 바꾸지 않았다. 기존 `/apply-run`의 초안 작성 흐름은 이번 새 시작 경로에서 실행하지 않으며 양식 확인 후 자료 검토·입력 승인은 기존 자동 입력 화면에서 이어간다.

동시 진행 MR !347(S15P31B103-424)이 `InProgressPage.tsx`도 수정하는 것을 확인했다. 이번 변경은 쿼리에 따른 선택에 한정하며 완료/그만두기·API·PC 실행기 코드를 가져오지 않았다. 향후 반영 시 두 MR의 선택 로직과 완료 상태를 함께 재검증해야 한다. 사용자 지시대로 이번 작업은 어느 MR도 병합하지 않는다.

## 9. 결론과 다음 행동

요청한 시작 → 지원중 이동·목록 추가·해당 공고 선택을 로컬에서 확인했다. 작업 브랜치의 코드·기록만 공유하고 사용자 검토용 Draft MR로 둔다. 서버 코드·설정·DB·배포·공개 exe는 바꾸지 않는다. 서버 실검증과 MR 병합은 이번 범위에서 실행하지 않는다.
