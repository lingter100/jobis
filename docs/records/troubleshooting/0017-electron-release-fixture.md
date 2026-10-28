# TS-0017: Electron 버전 조회 모의 응답 검증 실패

- **상태:** 해결
- **날짜:** 2026-10-28
- **영역:** desktop
- **관련:** S15P31B103-221, 커밋 `98e7f4d`, [EXP-0049](../experiments/0049-desktop-version.md)

## 증상

실제 Electron 패키지에서 Playwright `page.route`로 latest JSON을 모의했지만 최신 문구를 기다리는 검사가 실패했다. 화면은 `버전을 확인할 수 없습니다`, metadata 응답 관측 배열은 `[]`였다. 이 증상만으로 앱의 실제 서버 연결 장애와 시험 가로채기 실패를 구분할 수 없었다.

## 환경

Windows x64, Node 24.19.0, Electron 45.0.0, Playwright 1.64.1. `web-preview/main.mjs`가 자체 HTTPS protocol로 정적 화면을 공급하고 공개 배포 경로는 네트워크로 전달하는 시험 앱이다. 실행은 `--jobis-web-smoke`의 격리된 비인증 세션이다.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | 제품의 배포 경로 전달 자체가 고장 났다 | 실제 게시 JSON을 앱 fetch로 조회 | HTTP 200, 버전 220 수신 후 서버보다 앞선 앱 221 안내 정상. 이 가설을 뒷받침하지 않음 |
| 2 | CDP route fixture가 custom protocol 요청에 의도대로 적용되지 않았다 | route 방식 대신 해당 URL의 window.fetch 응답만 fixture로 대체 | 최신/구버전/앞선 버전/실패/잘못된 URL/시간 초과 및 재시도 통과 |
| 3 | fixture만 성공하고 실제 새 버전은 실패한다 | 221 게시 후 실제 앱 조회·portable 직접 실행 | HTTP 200, 실제 버전 221, 최신 문구 통과 |

## 근본 원인

관찰된 실패 범위는 Electron custom protocol과 CDP route를 함께 사용한 시험 방식이었다. Electron 내부 구현의 일반적인 제약까지 확인한 것은 아니므로 모든 custom protocol에서 route가 불가능하다고 일반화하지 않는다. 제품 통신 문제로 오인해 TLS나 격리를 끄지 않았다.

## 해결

`version-smoke.mjs`는 버전 조회 URL의 fetch만 시험 응답으로 대체하고 나머지 요청은 원래 fetch로 보낸다. `smoke.mjs`는 fixture 없이 실제 서버 응답과 내장 버전·화면을 함께 확인한다. 구현 커밋 `98e7f4d`. 원본 실패 관측은 ignored `apps/desktop/release/web-preview/version-smoke-failure.json`, 성공은 `version-smoke-result.json`과 `smoke-result.json`에 남겼다.

## 재발 방지

모의 회귀 결과에 `responseSource: fixture`를 기록하고 실제 통신 결과와 분리한다. 버전 고정 링크의 실제 다운로드는 `version-download-smoke.mjs`로 전체 SHA256을 검증한다. custom protocol 시험에서 route 응답이 관측되지 않으면 실제 요청을 별도로 확인한 뒤 원인을 판단한다.

## 배운 점

시험 도구의 가로채기 경로를 제품의 네트워크 경로와 동일하다고 가정하지 않는다. 화면 상태 회귀와 실제 전송 검증을 각각 수행해야 실패 원인을 구분할 수 있다.
