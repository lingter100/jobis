# TS-0085: Electron 검증 파일 다운로드 장애 복구

- **상태:** 해결 (개발 배포 #149 확인)
- **날짜:** 2026-11-08
- **영역:** infra
- **관련:** S15P31B103-214, MR !183, EXP-0173, ADR-0152

## 증상

중앙 API 변경을 병합한 Jenkins #147·#148이 Windows 앱 패키징에서 `HTTPError: Response code 504 (Gateway Time-out)`으로 실패했다. 배포 단계는 실행되지 않아 서비스는 이전 정상 버전 `4e422a1e`를 유지했다. API 시험이 통과하거나 develop에 병합됐다는 이유만으로 배포됐다고 판단하지 않았다.

## 환경

Jenkins 개발 파이프라인, Linux 빌더의 Windows x64 앱 패키징, Electron 45.0.0, app-builder-lib 26.18 계열. API 변경도 동일 파이프라인에서 PC 앱을 패키징한다. 비공개 진단 증거는 `test-runs/214-generic-integration-20261104/develop-resume-20261108-v1/`에 있다.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | Electron 실행 파일이 없어 다시 받아야 한다 | 서버 캐시 파일 크기·SHA-256과 공식 릴리스 자산 대조 | 틀림. 158,223,852바이트 파일이 이미 있고 공식 해시와 일치 |
| 2 | 검증 파일을 다시 받는 요청이 실패한다 | 실패 로그와 설치된 app-builder-lib/@electron/get 소스 확인 | 맞음. ZIP 캐시가 있어도 체크섬 목록 조회가 필요했고 공식 다운로드 경로에서 504 발생 |
| 3 | 공식 검증 목록을 미리 제공하면 검증을 유지하며 복구된다 | GitHub 공식 릴리스 API 자산의 크기·해시를 검증한 뒤 지원되는 캐시 경로에 배치 | 맞음. #149가 동일 develop SHA로 빌드·배포·공개 앱 게시까지 SUCCESS |

## 근본 원인

프로그램 ZIP과 그 프로그램이 맞는지 확인하는 체크섬 목록은 별개 파일이다. ZIP을 가지고 있어도 검증 목록을 받지 못하면 정상적으로 빌드를 중단한다. 반복 재시도만으로는 같은 외부 다운로드 장애를 해결할 수 없었다.

## 해결

공식 [Electron v45.0.0 릴리스 API](https://api.github.com/repos/electron/electron/releases/tags/v45.0.0)의 자산을 사용했다. 체크섬 목록은 6,740바이트이며 SHA-256은 `5882ee4d3f943f567cdb6df9bf86e78de9c369e41d9093daaa2e3acaa630093b`다. 기존 Windows ZIP의 SHA-256 `ae53887a23bb640369c93dbd38c408a2af5c0deb86f2fa76c6c244cb444b7f47`도 공식 목록과 대조했다.

설치된 패키징 도구의 `resolveSeededChecksums()`가 지원하는 `SHASUMS256.txt-45.0.0` 캐시만 추가했다. 다른 내용의 파일은 덮어쓰지 않고, 검증을 비활성화하거나 의존성을 바꾸지 않았다. 코드 변경이나 비표준 배포 없이 Jenkins #149를 재실행했다.

#149는 618,144ms 후 SUCCESS였다. 실제 개발 release는 `bd70adc47dd049d8506c677b063fcdf0600cafe3`이고 웹·API·AI 상태 조회는 모두 HTTP 200이었다. 공개 앱 manifest는 preview273이다. 이 배포는 MR !183의 API 변경이며 아직 작업 브랜치에 있는 범용 MRS PC 기능의 공개 배포를 뜻하지 않는다.

## 재발 방지

캐시 복구 시 공식 자산 크기·해시와 로컬 실제 바이트를 모두 비교한다. 네트워크 실패와 무결성 실패를 구분하고, 이전 정상 배포를 유지한다. 향후 같은 장애에는 검증 목록의 공식 버전별 캐시를 확인하고 무작정 전체 빌드를 반복하지 않는다. 원격 파일·복구 결과·빌드 상태·실제 배포 조회는 각각 `remote-electron-cache-sha.json`, `electron-checksum-recovery.json`, `deploy-149.json`, `deployed-149-proof.json`에 보존했다.

## 배운 점

‘빌드 파일이 캐시에 있다’는 것과 ‘검증에 필요한 모든 파일이 있다’는 것은 다르다. 복구는 검증을 없애는 대신 부족한 공식 검증 자료를 채워야 한다. 배포 성공은 실제 서비스의 revision까지 확인한다.
