# TS-0009: Jenkins 파일 권한으로 비루트 실행기 시작 실패

- **상태:** 완료
- **날짜:** 2026-10-26
- **영역:** runner
- **관련:** S15P31B103-172, MR !81·!82, EXP-0023, ADR-0053

## 증상

Jenkins 개발 배포 #48·#49에서 runner가 시작 직후 재시작했다.
`Error: Cannot read package config /app/package.json: permission denied.`
`code: 'ERR_INVALID_PACKAGE_CONFIG'`
개발 배포는 실패했고 이전 버전 99cf813으로 자동 복원했다. 실제 LG 로그인은 실행하지 않았다.

## 환경

Node 24.22.1, Playwright 1.64.1, Docker, uid/gid 10002, 읽기 전용 rootfs.
같은 Git 코드의 사전 git archive 빌드는 통과했지만 Jenkins checkout 기반 이미지에서 실패했다.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | Chromium sandbox나 세션 볼륨 문제 | 컨테이너 오류 단계 확인 | Chromium 시작 전 package.json 로드에서 실패해 직접 원인이 아님 |
| 2 | checkout 파일 권한이 이미지로 복사됨 | 실패 이미지 내부 stat 확인 | /app는 755, package.json·src/server.ts는 root:root 640 |
| 3 | root 빌드 시험이 비루트 문제를 놓침 | Dockerfile RUN/USER 순서 대조 | 기존 회귀는 USER 전 root에서 실행됨 |

## 근본 원인
Docker COPY가 제한적인 checkout 권한을 보존했고 실행 uid는 소스 파일 소유자/그룹이 아니었다.
archive 검증 컨텍스트와 Jenkins checkout의 파일 모드가 달랐다. 코드 동일성만으로 실행 환경까지 같다고 볼 수 없었다.

## 해결

공개 코드/의존성만 있는 /app에 a+rX를 적용한다. 비밀 세션 볼륨 /state의 0700과 파일 0600은 유지한다.
빌드의 root Chromium 회귀에 더해 USER 10002 이후 단위 시험을 수행한다.
CI에서 네트워크를 끈 읽기 전용 컨테이너·실제 seccomp·uid로 configuredRunner 시작/종료를 검사한다.
검증용 0으로 채운 키는 외부 연결 없는 임시 /tmp 저장소 전용이며 실제 배포 비밀로 사용하지 않는다.
제한 모드 재현 이미지 빌드 통과: root Chromium 포함 5 passed, uid 10002 단위 4 passed/1 browser skipped.
별도 읽기 전용·네트워크 차단·seccomp 컨테이너에서 `runner runtime startup passed`, exit 0을 확인했다.
수정 커밋 530ba4c·e34f66e, MR !84를 포함한 f32b01e의 Jenkins #51은 SUCCESS(141.073초)다.
실제 runner는 uid 10002, 읽기 전용 rootfs, 외부 공개 포트 없이 healthy였고 공개 LG 페이지 렌더링/암호화 조작/연결 삭제를 확인했다.
원격 HTTP release와 실제 배포 symlink가 같은 SHA인 것을 확인했다. 로그인 뒤 문항 검증은 별개인 172의 남은 작업이다.

## 재발 방지

제한 파일 모드(0600/0700)를 가진 별도 컨텍스트로 재현하고 같은 조건에서 수정 이미지 시작을 검증한다.
검증 실패 시 배포 단계로 넘어가지 않는다. 원본은 저장소 밖 test-runs/172-permission-check-result.json과 Jenkins #48·#49 로그에 보존한다.

## 배운 점
비루트 서비스는 이미지 빌드 통과뿐 아니라 실제 UID와 읽기 전용 파일시스템에서 시작을 확인해야 한다.
