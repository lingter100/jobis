# TS-0018: Linux 교차 빌드의 Electron 캐시 권한 오류

- **상태:** 해결
- **날짜:** 2026-10-28
- **영역:** infra
- **관련:** S15P31B103-223, EXP-0050, ADR-0070, 수정 커밋 `d209c6e`

## 증상

Linux 비루트 빌드 컨테이너에서 Electron zip 다운로드가 100%까지 진행된 다음 `Error: EACCES: permission denied, mkdir '/.cache'`로 종료했다. 공개 파일을 바꾸기 전 준비 단계에서 실패했으므로 기존 221 버전은 유지됐다.

## 환경

Linux x86_64 Docker, 고정 electronuserland/builder 이미지, Node 24.22.1, Electron 45.0.0, electron-builder 26.18.0. 호스트 빌드 사용자의 UID/GID로 컨테이너를 실행하고 전용 캐시 볼륨을 마운트했다. 실제 CI와 분리한 상태 디렉터리에서 `prepare.sh`를 실행했다.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | `ELECTRON_CACHE`를 지정하면 Electron 다운로드 캐시가 모두 이동한다 | 실패 로그와 설치된 `@electron/get/dist/Cache.js`·`env-paths/index.js` 확인 | 틀림. 해당 경로는 이 입력을 사용하지 않고 XDG 캐시를 선택함 |
| 2 | 권한을 늘리지 않고 XDG 캐시 루트를 쓰기 가능한 마운트로 지정하면 해결된다 | `XDG_CACHE_HOME=/cache`로 변경 후 같은 소스와 예약 번호 재실행 | 맞음. 222 exe 생성·Windows 실제 실행·6개 화면 회귀 통과. EXP-0050 참조 |

## 근본 원인

다운로드 캐시 선택에 사용하는 환경 변수가 라이브러리 경로마다 달랐다. 컨테이너의 숫자 UID 실행에서 기본 홈 기반 `/.cache`는 쓰기 불가능했고, `ELECTRON_BUILDER_CACHE`는 빌더 도구 캐시만 지정하므로 Electron zip 캐시까지 해결하지 못했다.

## 해결

`prepare.sh`에서 `XDG_CACHE_HOME=/cache`, `ELECTRON_BUILDER_CACHE=/cache/builder`를 지정했다(`d209c6e`). 루트 실행이나 전체 쓰기 권한으로 우회하지 않았다. 중단 시 자신의 빌드 컨테이너를 정리하는 EXIT/INT/TERM 처리도 추가했다.

## 재발 방지

전용 비루트 컨테이너에서 실제 Windows 교차 빌드를 수행하고, 생성된 exe를 Windows에서 실행한다. 빈 Electron 캐시에서의 첫 빌드와 같은 SHA의 재사용을 구분해 기록한다. 공개 latest는 준비 성공과 웹 배포 성공 뒤에만 전환한다.

## 배운 점

환경 변수 이름만으로 적용 범위를 추정하지 말고 실제 설치 버전의 호출 경로와 캐시 선택 코드를 확인해야 한다.
