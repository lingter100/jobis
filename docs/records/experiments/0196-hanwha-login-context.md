# EXP-0196: 한화인 로그인 팝업과 인증 세션 복귀 검증

- **상태:** 완료 (실계정 인증 완료 이후는 미검증)
- **날짜:** 2026-11-17
- **영역:** desktop
- **관련:** S15P31B103-425, 코드 `56d61a06`, Draft MR !349, TS-0123, ADR-0179

## 1. 목적·질문

한화인의 수동 로그인 창이 공식 소셜 인증 이동·콜백을 통과하고, 새 작업 연결에 실제 API 인증 쿠키를 전달할 수 있는지 확인한다. 사용자가 한화인만 우선 수정하도록 지정했다. 실제 회원 로그인·지원서 저장·최종 제출과 합성 시험을 구분한다.

## 2. 가설

공식 클라이언트가 발급한 네이버·구글·카카오 인증 주소는 현 동일 origin 탐색 제한에 막힌다. 별도 API 호스트의 `SESSION_PORTAL`도 현재 상태 필터에서 사라진다. 한화인 수동 창에서만 확인한 인증 출처와 원래 콜백·state를 묶고, 해당 세션 쿠키만 보관하면 이 두 장애를 제거할 수 있다. `login_info`는 공식 클라이언트에서 localStorage에 저장하므로 기존 전달을 검증하고 임의 sessionStorage 키를 추가하지 않는다.

## 3. 방법

- 비교 대상(기준선 포함): `022a741f`의 정책·세션 필터와 수정본.
- 바꾼 변수: 한화인 전용 수동 인증 탐색·팝업 수명·완료 대기, 확인된 API 세션 쿠키 전달.
- 고정한 조건: 동일 합성 요청/브라우저 양식, 작업/저장 재조회 정책, HTTPS·공인 주소·회원/기기 검사·취소·최종 제출 경계.
- 지표 정의: 공식 인증 진입 3종 허용 여부, API 세션 쿠키 유지 여부, 잘못된 콜백/타 사이트/미승인 쓰기 차단, 인증 완료 전 자료 관찰·저장 횟수, 새 context에서 인증 상태 복원 여부.
- 표본 수: 공식 진입 3종 + 쿠키 전달 1종 기준선. 회귀 표본은 테스트 코드에 고정하고 결과에 실제 수를 적는다.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 하드웨어 | 동일 로컬 Windows x64 PC, GPU 사용 없음 |
| 소프트웨어 | Windows, Node.js 24, Playwright 1.64.1, 프로젝트 기존 Chromium |
| 모델·체크포인트 | 사용 없음 |
| 데이터 버전·해시 | 한화인 공식 공개 클라이언트 `41a0e8ab`, 합성 인증값만 사용 |
| 시드 | 무작위 평가 없음 |

## 5. 실행 절차

다시 실행할 수 있는 명령과 코드 커밋.

2026-11-17 실행 전 계획: 공개 `/api/oauth2/urls/{NAVER,GOOGLE,KAKAO}/login`의 목적지·콜백 형식과 인증 전 이동만 확인한다. 계정 비밀번호 입력이나 인증 응답 원문은 수집하지 않는다. 동일한 합성 authorize URL과 쿠키로 기준선/변경 정책을 비교하고, 실제 Chromium context에서 팝업·복귀·필터·취소를 검증한다. 공식 클라이언트/응답은 로컬 임시 메모리에서만 확인하고 state·쿠키 값은 기록하지 않는다.

```powershell
npm run check --prefix apps/desktop
npm run build --prefix apps/desktop
$env:JOBIS_REQUEST_GUARD='strict'
$env:JOBIS_TEST_BROWSER=Join-Path $env:LOCALAPPDATA 'ms-playwright/chromium-1248/chrome-win64/chrome.exe'
node --test --test-force-exit --test-timeout=45000 --test-concurrency=4 apps/desktop/tests/hanwha-entry.test.mjs apps/desktop/tests/hanwha-login-flow.test.mjs apps/desktop/tests/input-authentication.test.mjs apps/desktop/tests/input-site-session.test.mjs apps/desktop/tests/input-captcha-policy.test.mjs apps/desktop/tests/greeting-manual-login-policy.test.mjs apps/desktop/tests/input-redirect-guard.test.mjs apps/desktop/tests/generic-redirect-guard-popup.test.mjs apps/desktop/tests/mrs-paused-authentication.test.mjs apps/desktop/tests/mrs-expired-session.test.mjs apps/desktop/tests/mrs-write-session.test.mjs apps/desktop/tests/generic-paused-session.test.mjs
$env:JOBIS_DESKTOP_VERSION='0.1.0-preview.431'
$env:JOBIS_DESKTOP_BROWSER_DIR=Join-Path $env:LOCALAPPDATA 'ms-playwright'
node apps/desktop/web-preview/build.mjs --unpacked-only --output-dir=apps/desktop/release/local-hanwha-login-431
```

공개 화면 검증은 `openInputLogin` 구현을 esbuild로 임시 CJS에 묶고, 빈 context에서 공식 로그인 화면을 열어 각 SNS 버튼의 인증 전 목적지·대기·창 유지만 확인했다. 개인정보 입력·동의·전송은 하지 않았다. 실행 코드는 로컬 임시 영역에 두고 자격 정보와 OAuth state는 저장하지 않았다.

## 6. 결과

| 조건 | 소셜 인증 진입 허용 | API 인증 쿠키 유지 |
| --- | --- | --- |
| 기준선 `022a741f` | 0/3 | 0/1 |
| 변경 `56d61a06` | 3/3 | 1/1 |

한화인 신규 회귀 12개를 포함한 로그인·세션·redirect·CAPTCHA·MRS 관련 66개가 통과했다. 확장한 기존 보존 화면 시험 7개 중 6개 통과, 1개 실패로 전체는 **73개 중 72통과1실패·skip0**다. 실패는 `generic-paused-session.test.mjs`의 선택 전 검색어 fixture에서 `/NOT_FILLABLE/` 대신 `TypeError: Cannot read properties of undefined (reading 'ref')`가 난 것이며, 이번 수정 대상 모듈을 `git show HEAD`의 변경 전 코드로 대체해 묶은 별도 시험에서도 동일하게 재현했다. 무관한 fixture/기능을 바꾸지 않았다.

첫 확장 실행은 고정된 저장소 내 Chromium 경로가 없어 2개가 실행 실패했고, 열린 fixture server 때문에 종료 대기가 남아 해당 시험 프로세스만 정리했다. 설치된 동일 revision을 `JOBIS_TEST_BROWSER`로 명시하고 `--test-force-exit`을 사용해 다시 실행했다. 위 1개 기존 실패가 남았다. 첫 타입 검사의 `TS2345`(선택 인자의 undefined 타입 추론)는 JSDoc 타입 보완 후 통과했다. 최종 poll 경합 방어 보완 후 영향받는 한화인·인증 24개를 다시 실행해 모두 통과했다. 데스크톱 TypeScript·bundle·새 파일 포맷·diff check도 통과했다.

최종 코드의 실제 한화인 공개 화면에서 세 SNS 버튼이 각각 인증 화면에 도달하고 `pending=true`, 창 열린 상태를 확인했다. 별도 소유 구글 팝업도 유지됐다. 개인 비밀번호 입력 이후의 로그인 완료·문항·입력/저장은 실행하지 않았다.

로컬 preview.431 패키징 통과, 소스 `56d61a061419191126a4afa3877d09f3e1a2a7f9`, FileVersion0.1.0.431, exe249798144바이트, SHA256 `23027ea943b25dd26936457f6a22da9dc1d10e27e35eadcd9bfd46c8c6dbee00`. 첫 Next 빌드는 기존 SecurityFatalError 알림으로 61페이지 생성 후 중단했고, 같은 명령 재시도는 기존 경고를 유지하며 61페이지·패키징까지 44142ms에 통과했다. 의존성이나 경고 설정은 변경하지 않았다.

실제 preview.431에서 기존 시험 계정 로그인·본인 현재 기기·서버 기기 목록 일치·online을 확인했다. 진단 포트는 loopback만 사용했고 종료 후 일반 실행으로 전환했다. 지원중 경로에서 일반 status IPC는 `PC_IPC_REJECTED`로 의도대로 차단되어, 허용된 currentDevice IPC와 서버 본인 기기 목록으로 확인했다. 새 지원 작업을 생성하지 않았고 기존 6개 작업의 id/state/device 조합은 전후 동일했다. 일반 실행의 첫 Hidden 시작은 창이 보이지 않아, 활성 작업/편집 화면이 없는 본인 시험 프로세스만 정리하고 사용자 요청의 표시 실행으로 재시작했다. 최종 지원중 창·지정 시험 계정 표시·앱 주 프로세스 한 개·진단 포트 없음·바탕화면 바로가기431을 확인했다.

원본 결과 위치: 로컬 `.codex-build/hanwha-login-regressions.log`, `hanwha-unrelated-baseline.log`, `hanwha-login-build-first.log`, `hanwha-login-build-retry.log`. 개인정보를 제외한 요약: [실행 로그](../worklog/seong-donghyeon/logs/2026-11-17-hanwha-login-flow.log).

## 7. 해석

원인 후보 중 외부 탐색·팝업 차단은 확인됐다. 쿠키 문제는 단순 부모 도메인만이 아니라 별도 API 호스트 누락이었다. 한화인 localStorage 전달은 이미 구현돼 있어 임의 탭 저장소 복제를 추가하지 않았다. 인증 제공자의 원래 흐름을 유지하면서 새 양식 확인까지 기존 대기를 이어 간다.

## 8. 한계·위협 요인

실제 회원 인증 완료 후 양식 접근·자동 입력·저장 성공률은 측정하지 않았다. 로그인 제공자의 브라우저 제한·추가 인증은 우회하지 않는다. 다른 채용 사이트는 이번 범위가 아니다. 소셜 API의 경로/파라미터 계약이 바뀌면 재검증이 필요하다. 기존 검색 선택 fixture 1개와 Next 의존성 보안 경고가 남아 있으며 전체 검증 통과로 표현하지 않는다.

## 9. 결론과 다음 행동

사용자가 지정한 한화인의 수동 인증 이동·팝업·세션 전달을 로컬에서 수정하고 실행본을 준비했다. 실제 비밀번호 입력 이후의 확인은 별도 미완 범위이며 Jira는 진행 중, MR은 Draft·자동 병합 해제를 유지한다. 서버 코드·설정·스키마·공개 다운로드·병합·배포는 변경하지 않는다.
