# TS-0101: 빌드 서버 디스크 가득 참으로 develop 빌드 실패

- **상태:** 해결
- **날짜:** 2026-11-13
- **영역:** infra
- **관련:** S15P31B103-214, Jenkins `jobis/develop` #223~#225, 브랜치 `bugfix/S15P31B103-214-ci-image-cleanup`

## 증상

develop 빌드가 #223부터 3번 연속 실패했다. 개발 서버는 #222(f65e85c8)에 머물렀다. 세 빌드 모두 PC 앱 묶음을 만드는 단계에서 끝났다.

```
#223 Error: ENOSPC: no space left on device, copyfile '/work/apps/desktop/browser/chromium-1248/chrome-win64/locales/he_NEUTER.pak' -> ...
#224 Error: /cache/builder/7zip@1.0.0/7zip-linux-x64-16wjr/bin/7za process failed 2
#225 Error: ENOSPC: no space left on device, copyfile '/work/apps/desktop/browser/chromium-1248/chrome-win64/chrome.dll' -> ...
```

## 환경

Jenkins 빌드 에이전트 `jobis-builder`(uid 999, docker 그룹), Docker 29.9.2, 루트 파일시스템 309GB. 개발·운영 컨테이너가 같은 호스트에서 돈다.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | 코드 변경이 빌드를 깨뜨렸다 | #223~#225 콘솔 로그 | 틀림. 웹 빌드·시험은 통과했고 PC 앱 묶음 복사에서 디스크 부족으로 끝났다 |
| 2 | Jenkins 작업 공간·기록이 크다 | 컨트롤러에서 `du` | 틀림. `/var/lib/jenkins` 781MB. 컨트롤러 사용자는 도커에 접근할 수 없었다 |
| 3 | DB 백업이 쌓였다 | 빌드 에이전트에서 `du` | 틀림. 개발 백업 6.4GB, 운영 1.2GB |
| 4 | 도커 이미지·빌드 캐시가 쌓였다 | 빌드 에이전트에서 `docker system df`, 저장소별 이미지 수 | 맞음. 이미지 1,515개 223.9GB(회수 가능 97.86GB), 빌드 캐시 40.86GB(회수 가능 30.87GB) |

디스크: `/dev/root 309G 308G 1.6G 100%`.

이미지 수: `web-test` 228, `api-test` 224, `ai-test` 216, `web` 217, `api` 215, `ai` 215, 각 `*-retained` 203, `runner` 160, `runner-retained` 151.

## 근본 원인

`infra/deploy/ci.sh`는 빌드마다 시험용·실행용 이미지를 리비전 태그로 새로 만들지만, 지우는 단계가 없었다. 빌드 캐시도 상한 없이 쌓였다. 약 220번의 빌드 동안 쌓인 이미지와 캐시가 디스크를 채웠다.

## 해결

사용자 승인(2026-11-13) 뒤 빌드 에이전트에서 실행했다. 실행 중인 개발·운영 컨테이너 8개는 모두 그대로 healthy였다.

1. `docker builder prune -f`: 30.82GB 회수, 사용 308G → 288G.
2. 시험용 이미지(`jobis/{web,api,ai}-test:*`) 668개 삭제. 배포·되돌리기에 쓰지 않는다. 사용 288G → 228G(74%), 남은 공간 82GB.
3. develop 빌드 다시 시작.

실행·보관 이미지(`jobis/{web,api,ai,runner}`, `*-retained`)는 개발·운영 실행과 되돌리기에 쓰여 지우지 않았다.

## 재발 방지

- `ci.sh`가 끝날 때(성공·실패 모두) 시험용 이미지를 지운다.
- `ci.sh`가 시작할 때 빌드 캐시를 20GB까지만 남긴다(`docker builder prune --max-used-space 20gb`).
- 정리 실패는 빌드를 멈추지 않는다.
- 한계: 실행·보관 이미지는 여전히 빌드마다 쌓인다(남은 회수 가능 약 75GB). 몇 개까지 남길지는 되돌리기 규칙과 함께 정해야 한다.

## 배운 점

- 빌드 실패가 연속으로 날 때 코드가 아니라 서버 자원을 먼저 봐야 했다. 오류 문구(`ENOSPC`)가 바로 알려 주고 있었다.
- 빌드는 Jenkins 컨트롤러가 아니라 별도 에이전트 사용자로 돈다. 컨트롤러에서는 도커 사용량이 보이지 않는다.
- 이 진단에 쓴 Jenkins 관리자 계정 정보가 저장소(`docs/cicd/jenkins-admin.json`)에 커밋돼 있다. 비밀번호 변경과 파일 제거가 필요하다.
