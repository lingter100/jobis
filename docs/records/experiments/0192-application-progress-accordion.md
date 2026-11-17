# EXP-0192: 지원중 7단계 펼침 화면 회귀 검증

- **상태:** 완료 (로컬 합성 브라우저 검증)
- **날짜:** 2026-11-17
- **영역:** web
- **관련:** S15P31B103-425 · Draft MR !349 · EXP-0191

## 1. 목적·질문

지원중의 세부 입력 항목을 참고 화면과 같은 7개 단계로 묶고, 제목 클릭/키보드로 펼쳐 볼 수 있는지 확인한다. 공고 선택·조회 갱신·계정 경계·종료 동작을 보존한다.

## 2. 가설

기존 작업 조회·입력 확인 내용을 native details/summary에 배치하면 별도 API나 실행 상태를 만들지 않고 단계별 탐색을 제공할 수 있다. 같은 지원의 갱신은 펼침 상태를 유지하고 다른 지원/계정은 접힌 초기 상태로 바뀔 것이다.

## 3. 방법

- 비교 대상: ab705f43의 기존 펼쳐진 입력 목록과 단계별 접기 UI.
- 바꾼 변수: 지원중 본문의 단계 그룹·접기/펼치기.
- 고정 조건: Windows, Node24, Playwright1.64.1/Chromium1248, 합성 계정·공고·입력 기록. 실제 API/DB/서버/채용 사이트에 요청하지 않는다.
- 지표: 7개 제목·초기 접힘·Enter/Space·독립 펼침·자동 갱신/선택 전환·기존 기록 표시·쓰기 요청0.
- 표본: 새 단계 브라우저 회귀 기준선과 관련 기존 회귀, 데스크톱/모바일 정적 화면.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 하드웨어 | Windows 개발 PC |
| 소프트웨어 | Node24.19.0, Next16.4.2, Playwright1.64.1, Chromium1248 |
| 모델·체크포인트 | 사용하지 않음 |
| 데이터 버전 | 같은 작업 브랜치의 합성 공고·계정·작업 fixture |
| 시드 | 난수 성능 비교 없음 |

## 5. 실행 절차

저장소 루트에서 실행한다. 정적 검증은 루프백 API 주소를 주입한 빌드가 필요하다.

```powershell
$env:JOBIS_TEST_BROWSER = Join-Path $env:LOCALAPPDATA 'ms-playwright/chromium-1248/chrome-win64/chrome.exe'
node --test apps/web/tests/personal/in-progress-browser.test.mjs apps/web/tests/personal/jobs-start-progress-browser.test.mjs apps/web/tests/personal/progress-navigation-browser.test.mjs
$env:NEXT_PUBLIC_API_BASE_URL = 'http://127.0.0.1:4275'
$env:NEXT_PUBLIC_AI_API_URL = 'http://127.0.0.1:4275'
$env:NEXT_TELEMETRY_DISABLED = '1'
npm --prefix apps/web run build
node --test apps/web/tests/personal/jobs-start-progress-static.test.mjs
# apps/web에서 변경 TS/TSX 파일 ESLint·Prettier, npx --no-install tsc --noEmit 실행
```

## 6. 결과

| 조건 | 통과 | 실패 |
| --- | --- | --- |
| 변경 전 새 단계 UI 회귀 | 0 | 1 |
| 변경 후 같은 단계 UI 회귀 | 1 | 0 |
| 단계·기존 지원 흐름 동적 브라우저 전체 | 19 | 0 |
| 실제 정적 화면(두 해상도) | 1 | 0 |
| 최종 합계 | 20 | 0 |

기준선의 실제 실패는 `0 !== 7`(단계 details 수)이었다. 변경 후 7개 제목·초기 접힘·Enter/Space·여러 단계 독립 펼침·동일 지원 자동 갱신 유지·기업/계정 전환 초기화가 통과했다. 펼침/접힘 자체의 쓰기 요청은 0건이다. 기존 시작·중복 방지·종료·계정/오류 처리도 유지했다.

변경 TS/TSX 3개 ESLint·Prettier, 전체 TypeScript, 정적 61페이지 빌드가 통과했다. 1460×960과 390×844에서 페이지 오류0·외부 요청0·가로 넘침 없음을 확인했다. 스크린샷은 로컬 `.codex-build/start-progress/progress-{1460,390}.png` 및 `progress-expanded-{1460,390}.png`에 보존했다. 모바일 스크린샷은 클릭 후 스크롤을 상단으로 되돌리고 전환 애니메이션을 중단해 sticky 헤더의 중간 캡처를 방지했다.

원본 결과: `../worklog/seong-donghyeon/logs/2026-11-17-progress-accordion.log`.

기존 Next 보안 알림 때문에 일부 첫 빌드가 정적 생성 후 exit1이었고, 같은 명령 재실행은 경고를 유지하며 exit0이었다. 의존성이나 보안 경고 설정을 바꾸지 않았다.

## 7. 해석

각 단계는 native details/summary로 구현했다. 같은 공고·직무의 새 조회 결과는 열린 상태를 유지하고 다른 지원은 key가 바뀌어 처음 상태로 돌아간다. 입력 전 단계는 자동 입력 중으로 표시하지 않는다. PC 수신·관찰·승인 기록은 실제 중앙 응답의 근거만 사용하고, 초안 작성·문항 확정 여부는 추정하지 않는다. 자료·문항·승인 화면 링크와 기존 세부 입력 기록을 단계 안에서 제공한다.

## 8. 한계·위협 요인

프런트 배치와 기존 응답 소비를 합성 자료로 확인한 결과다. 서버·DB·실행기·AI·실제 채용 사이트는 변경하거나 실검증하지 않았다. 문항 확정·초안 작성 상태를 중앙 작업 응답이 제공하지 않으므로 해당 단계는 별도 확인으로 표시한다. 단계 열기를 자료 승인이나 작업 실행으로 취급하지 않는다.

## 9. 결론과 다음 행동

참고 화면의 7개 큰 단계와 단계별 상세 펼침을 지원중에 반영했다. 기존 완료/그만두기와 입력 기록을 보존했다. 코드·기록만 작업 브랜치로 공유하고 MR !349는 Draft·자동 병합 해제로 유지한다. 사용자 지시에 따라 어느 MR도 병합하거나 서버에 배포하지 않는다.
