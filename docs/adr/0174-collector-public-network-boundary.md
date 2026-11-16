# ADR-0174: 수집 HTTP와 브라우저의 공인 IP 연결 경계

- **상태:** 제안
- **날짜:** 2026-11-14
- **결정자:** Codex 구현 제안 (사용자의 전체 보안 검토·수정 요청 범위)

## 배경

외부 공고·참조 iframe·리다이렉트가 사설 주소를 지정할 때 collector의 HTTP/robots/Chromium 경로가 요청을 시도하고 합성 내부 본문을 원문으로 선택하는 문제를 확인했다(S15P31B103-395, EXP-0183). URL 검사 후 일반 DNS 연결을 수행하면 DNS 변경 간극이 남고, redirect 이후 robots 검사는 이미 보낸 요청을 취소하지 못한다.

사용자는 보안 결함의 수정·검증·개발 반영을 요청했다. 구체 구현은 에이전트가 제안하며 사람의 별도 설계 승인으로 표시하지 않는다. 새 외부 서비스·유료 자원·GPU 또는 실제 내부망 요청은 사용하지 않는다.

## 검토한 선택지

| 선택지 | 장점 | 단점 |
| --- | --- | --- |
| URL 검사와 기존 HTTP/브라우저 연결 | 변경이 작음 | 검증 뒤 DNS 재조회·redirect·브라우저 하위 요청에서 우회 가능 |
| HTTPX 연결 backend와 수집 전용 SOCKS5 경계 | HTTP 및 브라우저의 실제 TCP 연결 IP를 검사 가능, TLS는 원래 호스트로 유지 | 프록시 수명·연결수·직접 우회와 실패 복구를 검증해야 함 |
| 외부 방화벽/별도 실행 서비스 도입 | 프로세스 외부 강제 가능 | 제공 환경 구성·운영 변경이 필요하고 이번 수정에 불필요하게 범위 확대 |

## 결정

HTTPX/httpcore의 연결 backend에서 공인 IP를 검증하고 numeric sockaddr에 직접 연결한다. 요청 URL의 원래 Host·TLS SNI/인증서 검증·cookies를 유지한다. 모든 redirect는 다음 요청 전에 URL·robots·속도 제한을 검토하며 기존 메서드 변환 규칙을 유지한다. 연결 경계를 우회하는 urllib/curl fallback은 제거하고 기존 재시도 정책은 보호된 경로에서 유지한다.

수집 Chromium은 프로세스 내부 루프백 임시 SOCKS5 프록시를 사용한다. 프록시가 같은 공인 IP 검증·직접 연결을 수행하며 수명·동시 연결·대기 시간을 제한한다. localhost 우회와 직접 UDP 경로를 차단하고, 적용한 11개 수집기 launch의 재시작/fallback도 같은 경계를 사용한다. 실제 모델·추천 브라우저·PC 자동 입력 정책은 변경하지 않는다.

httpcore는 기존 잠금에 존재하는 버전을 사용한다. 직접 의존성 명시가 필요한 경우 버전 변경 없이 계약만 명시한다. 사설 목적지를 허용하는 운영 설정이나 실패 시 직접 연결 fallback을 만들지 않는다.

## 결과

공고 사이트가 사설망 또는 공개/사설 혼합 DNS를 돌려주면 수집을 실패 처리한다. 과거 연결 호환성을 위해 존재하던 urllib/curl 우회 경로가 없어지므로 일부 사이트 가용성이 달라질 수 있으며 보안 경계를 우회해 복구하지 않는다.

URL·IPv6·혼합 DNS·DNS 변경·robots/GET/POST redirect, 원래 TLS 호스트, proxy 수명·상한·브라우저 iframe/XHR/img/WS, 정상 파서 회귀를 검증한다. 합성 fixture에서 변경 전후 성능을 비교하고 실제 사이트 전체 가용성·실제 내부망 도달성과 구분한다. 결과는 EXP-0183과 TS-0111에 남긴다.

## 근거

- [httpcore network backend](https://www.encode.io/httpcore/network-backends/)
- [Chromium proxy 동작](https://github.com/chromium/chromium/blob/main/net/docs/proxy.md)
- [Chromium SOCKS proxy](https://www.chromium.org/developers/design-documents/network-stack/socks-proxy/)
