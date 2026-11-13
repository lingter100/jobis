# TS-0074: 브라우저 리디렉션이 요청 승인 경계를 우회하던 문제

- **상태:** 완료
- **날짜:** 2026-11-05
- **영역:** desktop
- **관련:** S15P31B103-214, `67e49d3f`, `8d200ba2`, [ADR-0132](../../adr/0132-chromium-redirect-guard.md), [EXP-0132](../experiments/0132-packaged-repeat-material-flow.md)

## 증상

합성 패키지 전송 시험에서 임시저장 POST에 303을 반환했다. 브라우저 주소는 바뀌었지만, 시험 전송과 제품의 `context.route`가 다음 GET을 받지 않았다. 기대한 메서드 목록은 `GET, POST, GET`이었고 관찰값은 `GET, POST`였다. 후속 GET은 합성 서버 치환 밖으로 나갔다. 원래 POST의 재실행으로 해결할 문제가 아니었다.

이 문제는 시험 도구에만 있지 않았다. 제품도 `request.redirectedFrom()`을 route 안에서 검사했으므로, route가 호출되지 않는 후속 요청에는 검사가 적용되지 않았다. 승인된 저장 POST 뒤 307/308이 오면 같은 본문을 다른 주소로 다시 보내거나, GET 이동이 제출 주소로 향할 위험이 있었다.

## 환경

Windows, Node `v24.18.0`, Playwright `1.64.1`, 저장소의 `chromium-1248`. 로컬 임시 HTTP 서버와 합성 HTML만 사용했다. 실제 채용 사이트·GPU·모델 호출·기존 지원서 쓰기는 0이다.

원인 확인 도구는 비공개 `test-runs/214-generic-integration-20261104/redirect-cdp-probe*.mjs`에 보존했다. 당시 실행한 패키지 v12는 변경 전 번들을 그대로 사용했으며, 이번 수정의 시험 결과와 구분한다.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | 303을 브라우저에 반환하면 후속 GET도 기존 route가 검사한다 | 패키지 전송의 실제 Chromium 회귀 | 틀림. 첫 GET과 POST만 route에 전달됨 |
| 2 | 전송 코드가 Location을 잘못 만든 문제다 | Playwright 공식 Redirects 설명과 대조 | 주원인 아님. route는 요청과 redirect 체인을 하나로 취급함 |
| 3 | 별도 Chromium Fetch 요청 단계는 후속 이동을 포착한다 | 로컬 `/start → /middle → /blocked` | 맞음. 서버 도착은 앞의 GET 2개, CDP 관찰은 3개, 마지막 전송 차단 |
| 4 | 같은 페이지의 기존 route와 CDP 응답 검사도 함께 동작한다 | native 폼 저장·iframe·다른 프로세스 iframe 회귀 | 통과. 원래 요청의 기존 승인 경계 유지 |
| 5 | 닫힌 CDP guard를 계속 두면 같은 보류 화면의 재개도 막는다 | 새 정책으로 교체한 뒤 GET 회귀 | 새 guard 설치 뒤 이전 닫힌 guard만 해제하여 해결 |

## 근본 원인

저장 서버가 응답으로 다른 주소를 안내하는 동작을 리디렉션이라고 한다. 기존 코드는 첫 요청을 검사하는 문이 다음 이동에도 열릴 것이라고 기대했다. 그러나 Playwright는 이 연속 이동을 한 요청 단위로 다룬다. `fulfill(3xx)`도 후속 route 호출을 만들지 않는다. 요청 로그에 이동이 보인다는 사실과, **전송 전에 그 이동을 막을 수 있다는 사실**을 혼동한 것이 원인이었다.

## 해결

`67e49d3f`는 기존 자료 원문·단발 쓰기 승인을 유지하면서 별도 Chromium Fetch 요청·응답 검사를 추가한다.

- 각 301/302/303 응답의 목적지가 같은 승인 origin인지, 최종 제출·결제·삭제 등의 주소가 아닌지 검사한다. 승인 POST가 GET으로 바뀌는 경우만 후속 조회를 허용한다.
- 307/308의 쓰기 본문 재전송과 POST 외 쓰기의 유지 이동을 차단한다. 후속 요청 단계에서도 쓰기 메서드를 다시 거절한다.
- 두 번째 이후 이동도 검사하고 사용자·작업의 유효 상태를 다시 확인한다. URL, 본문, 쿠키를 기록하거나 직접 재전송하지 않는다.
- 일반 iframe은 부모 CDP 세션, 별도 프로세스 iframe은 독립 CDP 세션으로 보호한다. 필요한 경계를 설치하지 못하면 실행하지 않는다.
- 보류 화면의 새 정책은 새 guard 설치를 완료한 다음 이전 닫힌 guard를 해제한다. 이전 쓰기 권한을 다시 발급하는 방식은 아니다.

`8d200ba2`는 합성 전송에서 모든 지원 대상 3xx를 `PACKAGE_FIXTURE_REDIRECT_UNSUPPORTED`로 차단한다. 해당 전송 도구는 저장 HTML을 바로 반환하는 200형 양식만 지원한다. Node가 몰래 redirect를 따라가거나 200 응답으로 바꾸지 않는다. v1 fixture와 기록을 남기고, 동일 59개 자료의 별도 v2 fixture만 200 응답으로 준비했다. 준비 과정 POST는 0이었다.

## 재발 방지

실행 위치는 `apps/desktop`이다.

```sh
node --test tests/generic-redirect-guard.test.mjs tests/generic-native-form-evidence.test.mjs tests/generic-public-assets.test.mjs
node --test tests/generic-redirect-guard.test.mjs tests/generic-paused-session.test.mjs tests/generic-resume.test.mjs
node --test tests/generic-package-flow-transport.test.mjs
npm run check
```

새 redirect 회귀 3개는 11가지 이동 시나리오, 일반 iframe·정책 종료/교체, 별도 프로세스 iframe을 다룬다. 승인 POST는 각각 1회, 재POST·외부 서버 도착·제출 주소 도착은 0이었다. 기존 native 폼·공개 자산·보류 화면 재개 회귀도 통과했다. 합성 전송 4개 시험과 TypeScript 검사도 통과했다. 두 명령에 겹치는 redirect 시험을 별개 검증 수로 합산하지 않는다.

현재 패키지 v12의 학교 자료 매칭 중단은 별도 모델/자료 결정 문제다. 이 브라우저 경계가 통과했다고 전체 양식·실사이트·설치본 완료로 바꾸지 않는다. 새 번들에서의 제품 흐름 검증은 후속이다. 외부 origin으로 향하는 자산 redirect도 이번 경계에서는 차단되며, 직접 허용된 공개 자산 읽기는 유지된다.

## 배운 점

단발 요청 허가는 응답 이후의 이동에도 적용되어야 한다. 일반 로그나 주소 표시만으로 승인 검사가 실제 실행됐다고 판단하면 안 된다. 테스트 서버의 수신 횟수로 원래 쓰기 1회와 금지된 후속 쓰기 0회를 확인해야 한다.

공식 근거: [Playwright의 redirect 처리](https://playwright.dev/docs/network#redirects), [Chromium Fetch 프로토콜 원본](https://github.com/ChromeDevTools/devtools-protocol/blob/master/pdl/domains/Fetch.pdl). 후자는 `Request`/`Response` 단계, `redirectedRequestId`, 요청 일시정지와 차단 동작을 정의한다. 확인일은 2026-11-05이며 저장소의 실제 Chromium에서도 별도로 검증했다.
