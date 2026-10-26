# TS-0008: Google OAuth 빈 client ID 배포

- **상태:** 진행 중
- **날짜:** 2026-10-26
- **영역:** infra
- **관련:** 커밋 `2ed7e77`, `2821bc5`, MR !75, ADR-0047

## 증상

개발 인증 페이지는 HTTP 200으로 열렸지만 Google 로그인 대신 `Google 로그인이 아직 설정되지 않았습니다. 현재는 이메일 로그인을 이용해 주세요.` 안내가 표시됐다. 내려받은 정적 JavaScript 번들에서 Google Identity Services 초기화 값이 실제로 `client_id:""`였다.

## 환경

`develop`을 Jenkins Multibranch Pipeline으로 빌드해 Docker Compose로 배포하는 환경이다. Next.js 정적 웹은 `apps/web/Dockerfile`의 `NEXT_PUBLIC_GOOGLE_CLIENT_ID` 빌드 인자로 client ID를 받으며, API는 `/etc/jobis/dev.env`의 `GOOGLE_OAUTH_CLIENT_ID`를 런타임에 읽는다. 점검은 2026-10-26 배포된 개발 페이지와 로컬 Windows PowerShell·Git Bash에서 수행했다.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | Google Cloud 승인된 JavaScript 원본이 빠졌다 | 사용자가 등록한 원본과 버튼 렌더링 전 상태를 확인 | 원본 문제라면 요청 단계에서 거부되지만 현재는 client ID 자체가 없어 직접 원인이 아님 |
| 2 | Google 로그인 구현이 `develop`에 포함되지 않았다 | 저장소에서 `GoogleSignInButton`과 GIS callback 구현 검색 | 구현과 API 경로가 모두 있어 틀림 |
| 3 | 정적 웹 빌드에 client ID가 들어가지 않았다 | 배포 HTML의 JavaScript 청크를 내려받아 GIS 초기화 코드 확인 | `client_id:""` 확인, 맞음 |
| 4 | CI가 누락된 환경 값을 실패로 처리하지 않았다 | `infra/deploy/ci.sh`의 환경 파일 읽기와 Docker build 인자 확인 | 읽기 실패·키 누락·빈 값 모두 빈 문자열로 계속 빌드해 맞음 |

## 근본 원인

`ci.sh`가 `/etc/jobis/<환경>.env`에서 값을 찾지 못해도 `google_client_id=""`를 유지한 채 Docker 빌드를 계속했다. Next.js의 `NEXT_PUBLIC_*` 값은 빌드 시 번들에 고정되므로 이후 컨테이너를 재시작해도 복구되지 않았다.

## 해결

공용 배포 라이브러리에 환경 파일 읽기, 빈 값, Google 웹 client ID 형식을 검증하는 `google_oauth_client_id` 함수를 추가했다. `ci.sh`는 이미지 검사·빌드 전에 이 검증을 호출하고 검증된 값을 웹 Docker 빌드 인자로 전달한다. 설정 방법과 실제 검증 경계를 문서화해 MR !75로 올렸다.

사용자가 서버 SSH PEM을 추가한 뒤 `/etc/jobis/dev.env`와 `/etc/jobis/prod.env`에 같은 client ID를 직접 등록했다. 변경 전 파일은 타임스탬프 백업으로 보존했고 두 파일의 `640 root:jobis-builder` 권한을 유지했다. MR 병합, Jenkins 재배포와 실계정 로그인 확인 후 상태를 완료로 갱신한다.

## 재발 방지

- 정상 client ID 반환, 빈 값 거부, 잘못된 형식 거부, 파일 누락 거부를 자동 검사한다.
- 설정이 잘못되면 빈 Google 로그인 UI를 배포하지 않고 CI를 실패시킨다.
- `docs/cicd/setup.md`와 `docs/cicd/verification.md`에 단일 환경 값의 API·웹 전달 방식과 미검증 범위를 기록했다.
- Bash 구문 검사와 새 설정 검증은 통과했다. 전체 모의 배포 시험은 로컬 Git Bash에 `flock`이 없어 기본 실행이 중단됐고, 시험용 대체 후에는 Windows의 심볼릭 링크 해석 차이로 `current` 링크 확인에서 중단됐다. Jenkins Linux에서 다시 수행한다.

## 배운 점

브라우저에 공개되는 OAuth client ID도 정적 빌드의 필수 구성값이면 배포 전에 검증해야 한다. 외부 콘솔 설정만 확인해서는 충분하지 않고, 실제 배포 번들의 초기화 값까지 확인해야 원본 등록 문제와 빌드 인자 누락을 구분할 수 있다.
