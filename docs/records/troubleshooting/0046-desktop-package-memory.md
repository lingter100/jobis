# TS-0046: 개발 배포 데스크톱 압축 단계 메모리 초과

- **상태:** 진행 중
- **날짜:** 2026-10-30
- **영역:** infra
- **관련:** EXP-0078, develop Jenkins 109 (기능 변경 전 기준선)

## 증상

기능 변경 전 최신 develop의 Jenkins 109가 `Build desktop preview`에서 실패해 개발 웹은 이전 릴리스에 머물렀다. `7za process failed ERR_ELECTRON_BUILDER_CANNOT_EXECUTE`, `Exit code: null`, `7za a -bd -mx=9`를 기록했다. 뒤의 `Backup and deploy`는 실행되지 않았다.

## 환경

제공 Linux 배포 서버, Docker 데스크톱 빌더, `infra/desktop/prepare.sh`의 `--cpus=2 --memory=4g --pids-limit=512`. 확인 시 서버 RAM 15,783 MiB, available 9,329 MiB, swap 0, 디스크 여유 148 GiB였다. 실제 접속 정보는 기록하지 않는다.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | 실행 파일 부재/권한 문제 | 앞선 패키징 진행과 커널 로그 대조 | 오류명만으로 확정할 수 없음. 압축 프로세스는 실제 시작됨 |
| 2 | 디스크 부족 | 파일시스템 여유 확인 | 148 GiB 남아 있음. 해당 실패 근거 아님 |
| 3 | 빌더 메모리 한도 초과 | 실패 시각의 커널 OOM 기록 | 맞음. `7za invoked oom-killer`, `constraint=CONSTRAINT_MEMCG`, `task=7za`, `Memory cgroup out of memory: Killed process` 확인 |

## 근본 원인

7za 압축 프로세스가 포함된 Docker cgroup이 4 GiB 제한에 도달해 커널이 프로세스를 종료했다. `Exit code: null`은 실행 파일을 못 찾은 증거가 아니었다. 새 공고 모델 코드 실행 실패와 무관하다.

## 해결

공고 표 변경의 develop 배포를 막는 동일 경로의 빌더 한도만 6 GiB로 조정했다(커밋 `e64f53bae7`). CPU·PID 제한, 잠금, 임시 작업 폴더 정리, 릴리스 검증과 선행 빌드 필수 조건은 유지한다. 배포 서버의 가용 RAM을 확인했으며 운영 컨테이너와 GPU 설정은 변경하지 않는다. Linux 릴리스 상태 회귀 9개가 통과했다. 적용 후 실제 Jenkins 결과는 같은 작업 일지에 기록한다.

## 재발 방지

동일 증상이 나면 먼저 cgroup OOM 기록과 가용 메모리를 확인한다. 배포/데스크톱 빌드를 생략하거나 성공으로 강제하지 않는다. 스크립트 문법·기존 릴리스 상태 회귀를 실행하고 실제 CI에서 패키징 종료와 후속 배포까지 확인한다.

## 배운 점

패키저의 `CANNOT_EXECUTE`와 null 종료 코드는 OS의 메모리 종료도 포함할 수 있다. 실제 실패 시각의 커널 기록으로 원인을 구분해야 한다.
