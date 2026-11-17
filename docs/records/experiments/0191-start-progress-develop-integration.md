# EXP-0191: 지원 시작과 최신 develop 통합 회귀 검증

- **상태:** 완료 (로컬 합성 API·브라우저)
- **날짜:** 2026-11-17
- **영역:** web
- **관련:** S15P31B103-425, MR !349, TS-0120, 통합 커밋 `7b0bca76`, EXP-0189 · jobs-start-progress

## 1. 목적·질문

공고 시작 후 쿼리 선택과 develop의 검색·지원 종료 동작을 통합해 함께 보존하는지 확인한다. 실행 전 계획은 Git 제외 `.codex-build/branch-cleanup-425/validation-plan.md`에 먼저 작성했다.

## 2. 가설

공고·직무 전체 타입과 쿼리 선택을 유지하며 최신 검색·종료·refresh를 결합하면 기존 시작 흐름과 명시적인 지원 종료가 모두 유지된다.

## 3. 방법

- 기준선: 통합 전 cbe11496의 기존 브라우저 회귀 14건.
- 변경 변수: origin/develop b3f260cf의 통합 및 충돌 해결.
- 고정 조건: 같은 PC·Node·Playwright, 합성 공고·작업·계정, 루프백 출처. 실제 서비스 호출 없음.
- 지표: 시작/선택/새로고침/계정 경계의 성공, 요청 횟수·본문, 종료 확인 취소·성공·실패와 다른 항목 보존.
- 추가 표본: 시작한 작업의 완료 표시·그만두기, 확인 취소, 실패/재시도와 중복 클릭, 실행 중 종료 차단.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 하드웨어 | Windows 개발 PC |
| 소프트웨어 | Node.js 24.19.0, npm 11.17.0, Next.js 16.4.2, 설치된 Playwright Chromium 1248 |
| 모델·체크포인트 | 사용하지 않음 |
| 데이터 버전·해시 | 작업 브랜치의 합성 fixture, 실제 개인 자료 없음 |
| 시드 | 난수 성능 비교 없음 |

## 5. 실행 절차

```powershell
$env:JOBIS_TEST_BROWSER = Join-Path $env:LOCALAPPDATA 'ms-playwright/chromium-1248/chrome-win64/chrome.exe'
node --test apps/web/tests/personal/jobs-start-progress-browser.test.mjs apps/web/tests/personal/in-progress-browser.test.mjs apps/web/tests/personal/progress-navigation-browser.test.mjs
$env:NEXT_PUBLIC_API_BASE_URL = 'http://127.0.0.1:4275'
$env:NEXT_PUBLIC_AI_API_URL = 'http://127.0.0.1:4275'
$env:NEXT_TELEMETRY_DISABLED = '1'
npm --prefix apps/web run build
node --test apps/web/tests/personal/jobs-start-progress-static.test.mjs
# apps/web에서 변경 TS/TSX ESLint·Prettier 및 npx --no-install tsc --noEmit
```

## 6. 결과

기준선 14통과·0실패·skip0. 최초 통합 13통과·1실패: 기존 시험이 화면 어디에도 `지원 완료` 문구가 없어야 한다고 가정해 develop의 명시적 종료 버튼과 충돌했다. 실제 완료 상태 문구와 명시적 버튼을 구분하고 자동 쓰기가 없음을 계속 확인하도록 수정한다.

| 조건 | 통과 | 실패 | 해석 |
| --- | --- | --- | --- |
| 통합 전 기존 브라우저 기준선 | 14 | 0 | cbe11496, skip0 |
| 최초 통합 | 13 | 1 | 종료 버튼을 실제 완료 상태와 혼동한 이전 검사 수정 |
| 종료 회귀 추가 | 17 | 1 | 중복 종료 POST 3건을 재현해 ref 잠금으로 수정(TS-0120) |
| 최종 동적 브라우저 회귀 | 18 | 0 | skip0, 계정 경계·시작·선택·종료·재시도 |
| 최종 실제 정적 화면 회귀 | 1 | 0 | 두 해상도, 목록·상세 시작·선택·재조회, 오류0·외부 요청0·가로 넘침 없음 |

변경 TS/TSX 6개 ESLint·Prettier, 전체 TypeScript, 정적 61페이지 빌드가 통과했다. 정적 시험 첫 실행은 모바일에서 숨겨진 `지원중` 메뉴 링크를 기다리다 30000ms timeout이었다. develop의 모바일 메뉴 접기 동작에 맞춰 메뉴 펼치기를 수행한 뒤 통과했다.

최초 빌드와 종료 잠금 수정 후 첫 빌드는 설치된 Next.js의 `SecurityFatalError` 보안 알림으로 exit1이었다. 각각 같은 명령을 재실행해 exit0으로 완료했으며 최종 빌드에도 알려진 보안 취약점 업그레이드 권고 경고가 남았다. 의존성·경고 설정을 바꾸거나 숨기지 않았다. 별도 보안 업데이트 검토가 필요하다.

원본 실행 로그는 Git 제외 `.codex-build/branch-cleanup-425/`에 수집하고 최종 요약을 작업 일지의 logs 폴더에 보존한다.

## 7. 해석

최신 검색의 필터·페이지 처리·직무 전체 타입을 유지하고, 시작한 공고의 쿼리 선택과 명시적 종료·refresh를 결합했다. 수동 선택은 자동 갱신에도 유지한다. 완료 표시·그만두기는 사용자 확인 후에만 요청하며 실행 중에는 노출하지 않는다. Codex 자체 리뷰이며 독립 리뷰가 아니다.

## 8. 한계·위협 요인

로컬 합성 API·브라우저 검증이며 실제 중앙 API·DB·PC 실행기·채용 사이트·접수 결과는 확인하지 않는다. 통합된 다른 기능 전체의 독립 검증으로 해석하지 않는다. 정적 화면은 데스크톱 1460×960·모바일 390×844에서 검사한다.

## 9. 결론과 다음 행동

관련 검증 후 작업 브랜치를 push하고 MR !349를 Draft·자동 병합 해제로 유지한다. develop/master 병합·배포는 수행하지 않는다.
