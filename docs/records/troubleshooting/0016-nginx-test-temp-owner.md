# TS-0016: Nginx 별도 설정 검사 후 프록시 권한 복구

- **상태:** 해결
- **날짜:** 2026-10-28
- **영역:** infra
- **관련:** S15P31B103-220 · EXP-0048

## 증상

앱의 화면·앱 표식 검사는 통과했지만 공고 API에서 `TypeError: Failed to fetch`, `net::ERR_CONTENT_LENGTH_MISMATCH`가 발생했다. 외부 curl도 HTTP 200을 받은 뒤 `schannel: server closed abruptly (missing close_notify)`와 32,496바이트 부분 수신을 보고했다.

## 환경

Ubuntu Nginx 1.24.0, 실행 worker 사용자 `www-data`, 개발 웹 HTTPS 프록시. Windows Electron 45.0.0/Node 24.19.0. 2026-10-28 04:53~04:56 UTC 확인.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | 패키징 압축 중 로컬 네트워크 일시 오류 | 압축 완료 뒤 같은 앱 재검사 | 동일 실패로 기각 |
| 2 | preload 또는 Electron의 API 처리 오류 | 외부 curl과 서버 loopback curl 비교 | 외부도 실패, loopback은 10,928,128바이트 성공으로 기각 |
| 3 | 호스트 프록시 임시 파일 권한 문제 | Nginx error log와 temp 경로 stat | `open() "<proxy-temp-file>" failed (13: Permission denied) while reading upstream`, proxy/body가 `nobody:root 700`임을 확인 |

## 근본 원인

이번 작업의 에이전트가 다운로드 location 문법 검사를 위해 `events {} http { ... }`만 포함한 별도 설정에 `sudo nginx -t -c ...`를 실행했다. 이 설정에서 `user`를 생략해 기본 사용자 nobody로 검사가 진행됐으며 기존 `/var/lib/nginx/proxy`와 `/var/lib/nginx/body`의 소유권이 바뀌었다. 실행 중인 worker는 www-data이므로 큰 공고 응답을 프록시 임시 파일로 넘길 때 읽기가 끊겼다. `nginx -t`도 파일 시스템에 영향이 있다는 점을 놓친 검증 절차 오류다.

## 해결

2026-10-28 04:56 UTC경 원래 `/etc/nginx/nginx.conf`를 사용하는 `sudo nginx -t`를 실행했다. proxy/body가 `www-data:root 700`으로 복구된 것을 확인했다. 서비스 설정 교체·재시작 없이 개발 HTTPS 공고 API가 HTTP 200, 10,928,128바이트를 끝까지 반환했다. 같은 패키지 회귀도 공고 7,127건, 비인증 me 401, csrf 200으로 통과했다.

소스 런타임 변경이 아닌 검사 부작용 복구이므로 별도 해결 코드 커밋은 없다. 이 기록과 EXP-0048에 실제 복구 절차를 남긴다.

## 재발 방지

별도 Nginx 설정 검사 시 실행 사용자와 모든 temp 경로를 명시하고 운영 경로를 공유하지 않는다. 실제 설정 변경은 기존 설정을 백업하고 사용자를 포함한 전체 설정에서 `nginx -t` 후 reload한다. 문법 검사 전후 temp 디렉터리 소유권과 큰 응답의 전체 수신도 확인한다. 이번 앱 회귀에는 비취소 네트워크 실패 기록·검사를 추가했다.

## 배운 점

설정 문법 검사도 완전히 읽기 전용인 작업으로 가정하지 않는다. HTTP 상태 코드 200만으로 응답 본문의 정상 수신을 판단하지 않는다.
