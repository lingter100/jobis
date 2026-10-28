# EXP-0031: PC 기기 연결과 로그인 재사용 검증

- **상태:** 검증 완료 (최종 백그라운드 변경의 병합·개발 배포 확인 예정)
- **날짜:** 2026-10-27
- **영역:** runner
- **관련:** S15P31B103-173, MR !102·!103, ADR-0062·0064, TS-0012·0013, API cff15e4·58a0b7b·5de209e / runner ccd4d53 / desktop 49cd5f4 / web e765af5·8aa28e4

## 1. 목적·질문

일반 웹 요청을 소유한 PC만 실행하고, 재시작 후 보호된 사이트 로그인 상태를 복구하며,
실행권 만료·취소·재전송·오프라인을 완료로 오인하지 않는가.

## 2. 가설

중앙 작업 원장과 OS 암호화 상태 저장을 연결하면 전용 웹 브리지 없이 자동 수집이 가능하다.
사이트별 등록 경계는 미지원 주소 실행과 기존 사이트 세션의 다른 회원 재사용을 막는다.

## 3. 방법

- 비교 대상: 172 일반 웹은 수집 버튼 비활성, 전용 호스트 종료 시 로그인 상태 소실(직전 실검증).
- 바꾼 변수: 중앙 기기/작업 임대와 Windows 암호화 저장, 교체 가능한 수집기 등록.
- 고정한 조건: LG 읽기 수집기와 기존 v2 검증/관찰 저장, 동일 개발 사이트/테스트 회원.
- 지표: 연결/소유권/폐기, 재시작 인증 상태, 요청→결과 지연, 중복/역순/만료/취소 결과,
  기존 관찰 보존, 개인 답변·평문 세션의 저장/전송 부재.
- 표본: 합성 브라우저·중앙 API 계약 회귀 후 승인된 실제 LG 한 공고로 연결 시험.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 하드웨어 | Windows 개발 PC, 제공 EC2 격리 API 시험 컨테이너 |
| 소프트웨어 | Node 24.18.0, Electron 45.0.0, Playwright 1.64.1, Java 21, Next 16.4.2 |
| 모델·체크포인트 | 사용하지 않음 |
| 데이터 버전·해시 | 합성 테스트 고정 자료, LG 1002328의 공식 문항 투영. 기존 관찰/투영 해시 일치 |
| 시드 | 무작위 품질 평가 아님. 임의 기기 비밀은 결과/문서에 기록하지 않음 |

## 5. 실행 절차

```powershell
cd services/runner
$env:RUNNER_BROWSER_TEST='1'
$env:PLAYWRIGHT_BROWSERS_PATH='<저장소>/apps/desktop/browser'
npm test
npm run check
# services/api: Dockerfile의 test target, 실제 DB와 분리한 H2 전체 회귀
# apps/web: 변경 파일 eslint, tsc --noEmit, npm run build
cd ../../apps/desktop
npm test
npm run check
npm run test:native
npm run package:win
node tests/native-smoke.mjs 'release/win-unpacked/Jobis PC 개발.exe'
```

## 6. 결과

| 조건 | 결과 | 범위 |
| --- | --- | --- |
| 172 기준선 | 일반 웹 단독으로 PC 실행 불가, 실행 호스트 종료 시 사이트 세션 소실 | 직전 실검증 |
| 중앙 API | 최종 148 tests, 0 failures/errors/skipped | 격리 전체 회귀. 신규 PC 9 + 상속 기존 관찰 8 포함 |
| runner | 최종 18 tests, 18 pass, 0 skip | 실제 Chromium의 합성 로그인/공개 문항, 인증창→백그라운드 복귀 계약 포함 |
| desktop 단위 | 4 pass | 경로/출처/쿠키 전달 차단, 결과 바이트, 암호문/손상/실패 |
| Windows 네이티브 | OS 보호·암호문 저장·앱 재시작·cookie/localStorage 복구·renderer Node 비활성·창 닫기 숨김·인증창에서 background로 상태 전달·idle browser 종료 통과 | 합성 시험은 별도 임시 userData로 실제 계정과 분리 |
| 패키지 실행 파일 | `win-unpacked` 네이티브 시험 동일 통과, portable 일반 실행·PC 승인·수집 성공 | 다른 PC 설치·코드 서명·자동 업데이트 아님 |
| 웹 | eslint/타입/production build 통과, 28 정적 경로 생성 | 브라우저–개발 API 실제 연결은 후속 |
| 실제 LG 공개 수집 | 일반 웹→portable PC→중앙 저장→웹 자동 재조회, 10.7181초 | 7개 분야 각각 2문항, anonymous. 인증 분량은 needs_auth 유지 |
| 실제 LG 인증 수집 | waiting_auth→사용자 이메일 로그인→자동 저장, 분야4의 2문항 100~700자 | 로그인 대기 중 웹 새로고침 뒤 동일 작업 복구 |
| 실제 앱 재시작 | 앱/브라우저 프로세스 완전 종료, online=false·queued 확인. 재실행 후 추가 로그인 없이 인증 문항 재수집 | 297.9535초는 앱을 꺼 둔 대기·재실행 시간을 포함하며 추론/수집 속도가 아님 |
| 실제 백그라운드 수집 | 앱 0.1.1 상태 창0, headless 프로세스 관찰=true·표시 브라우저=false, 인증 유지·2문항 100~700자 저장 | 요청→저장 5.0607초, 수집 자체3.544초. 완료 뒤 브라우저 종료 |
| 실제 취소/폐기 API | 승인·요청·수신·취소200, 취소 뒤 이벤트409, 기기 폐기200, 폐기 뒤 수신401 | 별도 시험 기기 사용·폐기. 본인 PC 연결/로그인 상태 유지 |
| 개발 배포 | #67 efc788d 정상 배포 뒤 MySQL 기능 실패 발견. #68 5e98438 수정 배포·4개 healthy·공개 release 일치 | 배포 성공과 기능 성공을 분리. TS-0013 |

원본: 작업 PC의 Git 밖 `test-runs/173-pc-api-check-v2.json`, 원격 격리 시험
`/tmp/jobis-173-pc-api-test-89111b9f0f49/build.log`, 로컬 테스트 실행 출력.
최종 API 로그: `test-runs/173-pc-api-check-v4.json` 및 격리 컨테이너
`/tmp/jobis-173-pc-api-test-e65090eab557/build.log`.
실제 결과: `test-runs/173-pc-jobs-public.json`, `173-db-before.json`, `173-db-after-auth.json`, `173-deploy-status.json`.
Windows 제한 임시 폴더의 rename EPERM은 일반 사용자 환경 재실행으로 통과했다.
첫 네이티브 복호화 실패와 실제 수정/재실행은 TS-0012에 보존했다.
Portable exe에 Playwright `_electron.launch`를 직접 붙인 시험은 60초 timeout이었다.
일반 실행에서는 시작·렌더링·기기 승인·브라우저 실행·공개/인증 수집이 성공했다.
초기 0.1.0 portable 크기 241,086,965 bytes, SHA-256 `2425099c5c7e8feaa89b3d67f4066a0dbf672cef0123ac7db2c67c1ae9dc2486`.
백그라운드 0.1.1 portable 크기 241,058,663 bytes, SHA-256 `8f73467305e880913514df94dfde775e0d526cb94d6c13ac142b2069e9d20fd1`.
실제 백그라운드 결과: `test-runs/173-pc-jobs-background.json`, `173-db-background.json`.
첫 수동 API 시험은 같은 CSRF 값을 재사용해403이었고, 제품과 같은 매 요청 발급·기기 쿠키 미전달로 재검증했다.
중간502는 팀원의 #69/#70 develop 배포 중 발생했다. 해당 배포와 겹친 요청은 성공으로 세지 않았다.

## 7. 해석

합성 회귀는 소유권·실행권·취소·중복/역순·재시작 보호 경계를 검증한다.
중앙 원문/검수 기록을 변경하지 않는 신규 표와 기존 관찰 검증 경로로 연결했다.
여러 PC의 요청 교체/결과 저장 간 잠금 순서를 자체 리뷰에서 보완했다.

## 8. 한계·위협 요인

기존 공개 관찰5·v1관찰4·v2관찰6은 보존됐고 공개/인증/재시작/백그라운드 결과4건이 추가됐다.
모든 투영/내용 해시 일치, 개인 답변 필드 없음, 검수/전체 범위 승인 false다.
새 사이트 등록 구조의 합성 성공은 다른 채용 사이트 실지원 증거가 아니다.
세션 만료·추가 인증은 사이트 정책에 따라 다시 필요하다. 개인 조건의 전체 문항 확인과
입력·임시 저장·제출은 이 읽기 시험의 성공 판정에 포함하지 않는다.

## 9. 결론과 다음 행동

본인 PC 승인→공개 문항 저장→실제 로그인→앱 재시작→추가 로그인 없는 재수집→중앙/일반 웹
재조회까지 확인했다. 화면 점유 피드백은 ADR-0064로 반영했다. 최종 코드 병합·배포 후 Jira를 완료 처리한다.
