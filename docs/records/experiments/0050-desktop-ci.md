# EXP-0050: MR 병합 기반 Windows exe 자동 배포 검증

- **상태:** 사전 검증 완료, MR 자동 실행 확인 대기
- **날짜:** 2026-10-28
- **영역:** desktop
- **관련:** S15P31B103-223, ADR-0070

## 목적

develop 병합 후 사람의 Windows 빌드·업로드 없이 증가한 앱 버전과 검증된 exe를 게시할 수 있는지 확인한다.

## 가설

기존 Linux Jenkins에서 고정된 Wine 빌드 이미지와 해당 SHA의 웹 정적 결과를 사용하면 추가 PC 없이 Windows portable을 만들 수 있다. 영속 버전 예약·결과 재사용과 배포 성공 후 게시를 분리하면 재실행·실패 시 기존 최신 파일을 유지할 수 있다.

## 방법

변경 전 Jenkins 단계·서버 latest를 기록한다. 변경 후 Linux 교차 빌드와 실제 Windows 실행, 버전 예약의 새 SHA/동일 SHA/실패/역전 게시를 검사한다. 마지막으로 실제 develop MR 병합의 자동 실행과 동일 SHA 재실행을 확인한다. 초기 의존성 다운로드와 캐시 사용 빌드 시간을 구분하며 Windows 수동 빌드와 다른 환경의 속도를 직접 비교하지 않는다. 고정 앱 소스·Electron 버전·dev origin을 유지하고 무작위 표본은 사용하지 않는다.

## 환경

기준 develop c7a8c55, 공개 앱 0.1.0-preview.221. Windows x64 Node 24.19.0, Electron 45.0.0, electron-builder 26.18.0. 기존 Jenkins Linux x86_64·Docker, RAM 15GiB/사용 가능 9.4GiB, 디스크 여유 186GiB(측정 시점). 모델/시드 해당 없음.

## 실행 절차와 기준값

계획 작성 후 Docker 빌드 도구 검증 → 버전/게시 실패 회귀 → Linux에서 Windows 파일 생성 → Windows 실제 실행 → MR 병합 자동 배포 → 같은 SHA 재실행을 수행한다.

기준: Jenkins develop #86은 검사/이미지 빌드/백업·웹 배포만 실행했으며 exe 단계 없음. latest는 221, 빌드 source be3cba9c. 앞선 Windows 수동 빌드는 199781ms, 파일 114111814바이트. 자동 빌드와 비교 가능한 시간 기준값은 없다.

## 결과

### 격리된 서버 사전 검증

소스 `ab3f3f476cb4745f3ffca8ace934f9a5ac40901b`에서 `bash infra/deploy/ci.sh dev`가 검사·서비스 이미지 빌드를 모두 통과했다. 공개 환경에는 배포하지 않았다. Node 9개, Linux 상태·게시 회귀 9개가 통과했다. Jenkins의 실제 플러그인 classpath에서 알림 Groovy 회귀와 Jenkinsfile 문법 검증도 통과했다. 알림 전송은 모의했다.

첫 패키징은 Electron 다운로드 뒤 `EACCES: permission denied, mkdir '/.cache'`로 실패했다. TS-0018의 캐시 설정 수정을 적용한 준비 스크립트로 같은 앱 소스·웹 이미지·별도 예약 상태를 재실행했다. 이 사전 실행의 앱 소스는 위 SHA이고 수정된 준비 스크립트는 `d209c6e`이며, 최종 병합 SHA의 정식 Jenkins 실행과 구분한다.

| 측정 | 결과 |
| --- | --- |
| 교차 빌드의 Node | 24.22.1 |
| 제한 | 2 CPU, RAM 4GiB, PID 512 |
| 앱 버전 / Windows 파일 버전 | 0.1.0-preview.222 / 0.1.0.222 |
| `build.mjs` 경과 | 222660ms (첫 Electron/NSIS 도구 다운로드 포함, 웹 빌드 제외) |
| exe 크기 | 113675763바이트 |
| exe SHA256 | `6bc49bbc315f7d1074c784a3a8aaa9a313c6644c65901eedb6febc56fdf0d89a` |
| 같은 SHA 준비 재실행 | 733ms, 버전·`builtAt`·전체 파일 해시 유지 |
| 미배포 SHA 게시 시도 | `DEPLOYED_WEB_REVISION_MISMATCH`로 거부, 공개 latest 221 유지 |
| Windows 실제 portable 실행 | 내장 표식 222, 실제 서버 latest 221, `서버 배포 버전보다 새로운 앱입니다` 확인 |
| 실제 패키지에 모의 응답 주입 | 최신/구버전/선행/503/잘못된 URL/8초 시간 초과 6개, 재시도·새로고침·다운로드 대상 통과 |

재현: `JOBIS_DESKTOP_STATE_DIR=<격리 상태 경로> bash infra/desktop/prepare.sh <SHA>`를 두 번 실행한다. 생성 파일을 Windows로 가져와 전체 SHA256과 파일 속성을 검사하고 `node apps/desktop/web-preview/version-smoke.mjs <압축 해제된 실행 파일>`을 실행한다. portable은 `--jobis-web-smoke`와 루프백 CDP로 실제 실행했으며 사용자 로그인 세션을 사용하지 않았다.

원본 결과는 커밋하지 않는 `apps/desktop/release/web-preview/cross-223/`와 서버의 작업 전용 검증 로그에 보존한다. 비밀 값과 접속 정보를 제외한 실행 요약은 [작업 로그](../worklog/seong-donghyeon/logs/2026-10-28-desktop-ci-preflight.log)에 둔다. 실제 develop MR 자동 실행 및 동일 SHA Jenkins 재실행은 병합 뒤 증거를 추가한다.

## 해석

추가 Windows agent 없이 기존 Linux 서버가 실행 가능한 Windows 파일을 만들었다. 같은 SHA의 재실행은 패키징하지 않고 검증된 파일을 재사용했다. Windows 수동 빌드 199781ms와 Linux 222660ms는 CPU·웹 빌드 포함 여부가 달라 성능 전후 개선으로 해석하지 않는다.

## 한계

Windows용 파일 생성 성공만으로 Windows 실행 성공을 주장하지 않는다. 자동 설치·코드 서명·master 운영 앱 배포는 제외한다.

## 결론

교차 빌드·실제 Windows 실행·재사용·게시 차단 사전 검증 완료. 최종 완료 판단은 실제 MR 병합의 Jenkins 자동 빌드·게시와 동일 SHA 재실행 이후에 한다.
