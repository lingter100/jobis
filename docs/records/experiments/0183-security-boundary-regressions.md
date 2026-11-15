# EXP-0183: 전체 서비스 보안 경계 회귀 검증

- 상태: 완료 (개발 반영 확인)
- 날짜: 2026-11-14
- 영역: API·AI·PC·runner·인프라
- 관련: S15P31B103-390~395, TS-0111, ADR-0174

## 1. 목적·질문

외부 입력이 인증·네트워크·진단·자원 경계를 우회하는지 확인하고 동일한 합성 입력으로 수정 전후를 비교한다. 기준선은 c9589098이다. 최초 AI 키 노출·캐시 및 브라우저 리다이렉트 탐색은 기록 작성 전에 수행했으며 사전 계획으로 소급하지 않는다. 이후 실행 전 각 담당의 목적·가설·방법을 모아 계획을 기록했다.

## 2. 가설

기존 재설정 링크 폐기, 외부 Forwarded 제거, 진단 원문 비노출, 검증 IP 연결, 캐시 8개 제한, 리다이렉트 재검사로 공격 조건이 차단되고 정상 요청은 유지된다. 취약 의존성은 최소 수정 버전을 적용하면 기존 파서·서버·빌드 동작을 유지할 것으로 예상했다.

## 3. 방법

- 일반·관리자 비밀번호 변경 후 기존 링크 거절, 변경 실패 시 링크 유지, 새 링크 사용을 비교한다.
- 합성 HTTP 403의 인증 query 값이 로그·수집 결과·DB·공개 응답에 남는지 비교한다.
- 공개 주소가 두 번째 DNS 조회에서 사설 IP로 바뀌는 모의 응답을 사용하고 실제 연결 IP·TLS 호스트를 확인한다.
- 동일 DB의 날짜 키 1,000개를 삽입해 캐시·갱신 시각 수를 센다. 정상 최근 사용 항목과 갱신 동시 실행 한도도 확인한다.
- 실제 Chromium과 로컬 합성 폼에서 307/308 이후 금지 POST 전송 수를 확인하고 정상 301/302/303 GET을 비교한다.
- 실제 Spring ForwardedHeaderFilter로 외부 헤더 우선 해석을 재현하고 최외곽·컨테이너 nginx 설정을 검사한다.
- 현재 잠금/해석 버전을 OSV·pip-audit·npm audit으로 검사한다. 해당 패키지 버전과 알려진 공지의 일치이며 모든 CVE 공격을 재현하는 것은 아니다.

## 4. 환경

Windows·PowerShell·Git Bash, JDK 21.0.12.1, Maven 3.9.11, Node, 시스템 Chrome, uv/Python 3.12 및 별도 Python 3.14 시험. 배포는 Linux/Python 3.12다. 데이터는 합성 입력과 메모리/H2 DB이며 실제 회원 자료·모델·GPU·지원서 제출은 사용하지 않는다. 모델/데이터셋/시드는 해당 없음.

## 5. 실행 절차

- API: JDK 21을 JAVA_HOME으로 지정하고 `mvn -B -f services/api/pom.xml verify`.
- AI: `uv sync --frozen`, `uv run pytest tests/test_security_boundaries.py tests/test_images.py tests/test_attachments.py`; 전체 및 관련 파서·추천 회귀는 로그에 기록.
- runner: `npm run check`, `RUNNER_BROWSER_TEST=1 npm test`. 로컬 브라우저는 RUNNER_TEST_BROWSER로 설치 경로 지정.
- PC: 타입 검사/빌드, OAuth 및 리다이렉트 회귀, 전체 시험의 기존 정책·플랫폼 실패 분류.
- 웹: `npm ci`, `npm run lint`, `npm run build`.
- 인프라: `python -m unittest discover -s infra/jenkins -p 'test_*.py'`, `bash scripts/check-secret-files.sh`.
- 의존성: Maven runtime dependency:list 좌표→OSV querybatch, uv frozen 런타임 export→pip-audit, 각 Node 모듈 `npm audit --package-lock-only --json`.

## 6. 결과

| 항목 | 수정 전 | 수정 후 |
| --- | --- | --- |
| 일반·관리자 변경 뒤 옛 reset 링크 | 2건 모두 204 (409 예상 실패) | 2건 차단, 신규·실패 경로 정상 |
| API 전체 검사 | 기존 의존성으로 941 통과 | 갱신 의존성으로 941 통과, verify/JAR 성공 |
| API 실제 기동 | 별도 측정 안 함 | health 200, 미인증 me 401, Tomcat 11.0.27.0/Jackson 3.1.7 |
| Spring 외부 Forwarded | 외부 입력이 프록시 IP보다 우선 | 제거하면 프록시 IP 유지 |
| nginx/자격 파일 검사 | 헤더 2개 시험에서 6개 실패 조건 | 관련 인프라 21개 통과 |
| AI 인증 값·오류 진단 | 최초 보안 회귀 5개+추가 2개 실패 | 관련 통합 373개 통과, 추가 이미지 검사 포함 최종 관련 38개 통과 |
| 목록 캐시 기간 | 1,000개 유지 | 최대 8개, 최근 사용 유지 |
| 이미지 DNS 변경 | 검증 후 호스트로 재연결 | 검증 IP만 연결, 사설 변경 차단, TLS 원래 호스트 유지 |
| 금지 redirect POST | 합성 307에서 1회 | 307/308 등 금지 전송 0회, 최종 runner native 포함 22개 통과 |
| OAuth 주 프레임 | 같은 origin만 확인 | 주 프레임 동일성 확인, 관련 8개 통과 |
| 웹 검사 | 별도 기준선 전체 빌드 없음 | 60페이지 빌드, lint 오류 0·기존 경고 1 |
| PC 파일 필터 | minimatch 9/10 | 11.0.1로 88개 사례 결과 동일 |
| Maven 공개 취약점 | 109개 중 3패키지/11 advisory | 동일 좌표 검사 0 |
| AI 공개 취약점 | 4패키지/54 advisory | 0; Linux/Python 3.12 런타임 51개도 0 |
| npm 공개 취약점 | web 7, desktop 6, runner 0 | 각각 0 |

로컬 원본 결과는 Git 제외 `.codex-build/security-api/services/api/target/`, `.codex-build/security-ai/`, `.codex-build/security-client/`, `.codex-build/security-review/`에 둔다. 저장소에는 합성 결과의 요약만 남긴다.

## 7. 해석

관련 공격 입력이 차단되고 정상 경로가 유지됐다. 보안 버전 변경은 Tomcat/Jackson patch, Pillow 13·pypdf·Soup Sieve 4·OpenTelemetry와 Pillow 호환 fastembed patch, 취약 minimatch 전이 범위로 제한했다. Soup Sieve 요구사항에 맞춰 Python 최소값을 3.11.5로 올렸으며 배포 Python 3.12는 그대로다.

## 8. 한계·위협 요인

AI 최종 Windows UTF-8 전체 시험은 2,508개 통과·40개 실패·10개 skip이며 실패 40개는 모두 `WinError 10014`였다. 같은 실패 노드를 새 프로세스에서 실행하면 40개 모두 통과했다. UTF-8 미설정 시 cp949 오류 8개도 기준선에서 동일하게 재현했다. PC 전체 시험의 기존 수동 인계 정책과 기대값 불일치 19건도 기준선에서 재현했다. 관련 회귀 통과를 전체 시험 통과로 바꾸어 적지 않으며 Linux 결과를 별도로 확인한다. 실제 GPU 추론, 공유 MySQL, 실제 채용 사이트 제출, 운영 배포는 미실행이다. 공개 advisory 0은 취약점 부재를 보장하지 않는다.

## 9. 결론과 다음 행동

코드·의존성 수정, 최신 develop 통합, 로컬 관련 검사와 Linux 전체 사전 검증을 완료했다. MR !308을 develop에 병합하고 build264 SUCCESS와 공개 서비스·Windows 앱의 같은 SHA 반영을 확인했다. 상세 실행 결과는 작업 일지의 [원격 로그 요약](../worklog/seong-donghyeon/logs/2026-11-14-security-validation.md)에 기록했다.

## 추가 수집 경계 실험 계획 (S15P31B103-395)

- 목적: 이미지 중계와 별개인 HTTP·robots·원문 Chromium의 실제 연결 단계까지 사설 IP를 차단한다.
- 가설: httpcore 검증 IP backend와 수집 전용 SOCKS5 경계를 사용하면 DNS 변경·redirect·브라우저 하위 요청을 차단하면서 정상 메서드·쿠키·robots·속도 제한을 보존한다.
- 방법: 실제 DNS/socket 연결을 금지한 합성 transport로 private robots/content, public→private redirect, POST303, iframe 본문 선택을 재현한다. 새로 띄운 loopback-only 합성 서버로 HTTP100회·브라우저20회 지연을 전후 비교한다. 성능 비교에서 throttle만 양측 동일하게 제외하고 실제 throttle 계약은 별도 회귀로 검사한다.
- 변경 전: HTTP p50 0.520ms/p95 0.698ms/합56.302ms. 브라우저 navigation+본문확인 p50 20.116ms/p95 24.523ms/합427.733ms. 실제 외부 사이트·운영 데이터는 사용하지 않았다.
- 수정 후: HTTP p50 0.758ms/p95 0.978ms/합81.110ms. 브라우저 p50 23.194ms/p95 27.873ms/합499.334ms. HTTP100회는 TCP연결1개를 재사용했다. 평균 추가 지연은 HTTP0.248ms·브라우저3.58ms였으며 실제 외부망 성능으로 일반화하지 않는다.
- 집중 회귀45개 통과: 공인/사설 혼합 DNS, IPv6, DNS 변경, robots·GET·POST redirect, TLS 원래 호스트, iframe/XHR/img/WS, file/ftp, 프록시 종료 뒤 직접 연결 차단, 혼합 배치 계속 처리, redirect history 보존을 확인했다. 새4파일 Ruff 오류0, 잠금 package(name,version) 목록은 변경 전과 동일하다.
- 구현 방안과 한계: ADR-0174. 로컬 원본은 `.codex-build/security-ai/`와 `.codex-build/ai-ssrf.patch`에 보관했다. 실제 외부 사이트 전체 가용성은 검증하지 않았다. 연결 우회 fallback을 제거했으므로 과거 일부 사이트의 성공률이 달라질 수 있다.

## 추가 자체 리뷰 결과

- 파일명 검사에서 Git이 한글 경로를 인용하면 정규식이 놓치는 우회를 재현했다. NUL 구분 경로와 basename 검사로 수정하고 한글·공백·인용부호·개행 경로를 회귀에 포함했다(Windows가 허용하지 않는 이름은 Linux에서 검사).
- Chromium OOPIF의 최초/중첩 프레임에서 기존 guard의 금지 요청2건을 재현했다. child CDP 연결을 실행 전에 설정하고 프로세스 복귀 전환은 검사를 잃기 전에 차단했다. 정상 최초 iframe은 유지하며 해당 프레임의 교차 출처 전환 일부는 보수적으로 거절한다.
- 직접 URL popup은 최초 request에 Frame이 없어 일괄 차단되는 회귀를 발견했다. 네트워크를 보내지 않는 최초 GET bootstrap과 guard 설치 후 원래 GET 재개로 정상 팝업을 복구했다. 정상 GET·302는 각각 실제1회, 금지 목적지는0회였고 별도 에이전트의 자체 재검증도 같았다.
- PC 관련 최종9개 회귀, runner22개 전체 및 타입 검사·PC 빌드 통과. 로그인 대기의 금지307 재전송0회→보존 창 수동 인계 후1회→자동 입력 재개 뒤 추가0회를 확인했다. 최신 develop6287a0c1을 통합한 루트에서도 핵심3개와 타입 검사·빌드를 통과했다.

## Linux 통합 실행

- 사전 검증1: `6ca3af5d0391907468063dbceea32b8296b90391`, 격리 Jenkins `jobis-security-390-validation` build1 SUCCESS. 인프라21개, API941개, AI2,505개(9skip·20subtests), runner native20개 통과. DB·배포 변경 없이 실행했다.
- 최종 코드 `73962855e01e515d23f7158ea4a483527fa339d1`에는 추가 수집 경계·팝업·OOPIF·수동 인계 수정이 포함된다. 같은 job build2 SUCCESS, 954.355초. 인프라21개·API941개·AI2,550개(9skip·20subtests)·runner native22개와 웹 시험 이미지를 통과했다. runner 비루트 기본 시험은15통과·7개 명시적 native skip이다. 원격 로그 요약은 작업 일지의 `logs/`에 남긴다.
