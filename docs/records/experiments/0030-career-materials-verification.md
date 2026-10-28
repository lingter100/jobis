# EXP-0030: 이력 첨부자료 저장·권한·복구 검증

- **상태:** 완료 (로컬 통합·복원 검증; 원격 배포 결과는 연결된 MR/Jira에 기록)
- **날짜:** 2026-10-27 (시작·로컬 완료)
- **영역:** project
- **관련:** S15P31B103-211, ADR-0060. 원격 SHA·Jenkins 실행·개발 실검증은 MR/Jira에서 추적한다.

## 1. 목적·질문

파일 본문을 서버에, 경로·소유자·메타데이터를 MySQL에 저장하는 이력 관리가 실제 저장·권한·교체·복구 경계에서 올바르게 동작하는지 검증한다. 기존 인증·경험·즐겨찾기 회귀도 확인한다.

## 2. 가설

실행 전 가설: 불변 파일과 revision 기반 갱신을 사용하면 실패·동시 요청에서도 이전 자료가 유지되고, 소유자 확인으로 다른 계정의 다운로드·수정을 차단할 수 있다. API와 파일 볼륨의 수명이 분리되어 재배포 후에도 해시가 보존된다.

## 3. 방법

- 비교 대상(기준선 포함): origin/develop fac07d3의 미연결 career-profile과 구현 후 동일 인증·파일 표본.
- 바꾼 변수: 네 자료 종류 CRUD, 비공개 파일 저장, 버전·권한·파일 검증, 배포 볼륨·백업.
- 고정한 조건: PDF/JPEG/PNG 합성 표본, 세션 인증·CSRF, 계정 2개, 크기 경계, 동일 원본 SHA-256.
- 지표 정의: 성공/거부 응답, 메타데이터와 다운로드 해시 일치, 교차 계정 접근 차단, 재로그인·재시작 복원, 기존 테스트 회귀 수. 신규 기능 부재를 성능 향상으로 계산하지 않는다.
- 표본 수: 네 종류 각 1개 이상, 교체 파일 1개 이상, 다른 계정 1개, 형식·크기·revision·취소/장애 등 경계 사례. 실제 실행 수는 결과에서 기록한다.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 하드웨어 | Windows 개발 PC, 제공 개발 EC2(실행 시 실제 환경 확인) |
| 소프트웨어 | JDK 21, Maven 3.9.11, MySQL 8.0.46 격리 로컬, 저장소 Node/Next/Spring 버전 |
| 모델·체크포인트 | AI 추론 없음 |
| 데이터 버전·해시 | 합성 파일만 사용, 실행 산출물에 SHA-256 기록 |
| 시드 | 고정 파일 내용, 계정·자료 UUID는 충돌 방지용 무작위 값 |

## 5. 실행 절차

구현 전 기준선은 API Maven verify 및 웹 TypeScript·personal 테스트를 실행한다. 구현 후 동일 검사에 실제 MySQL/HTTP·브라우저·백업 복원·배포 확인을 추가한다. 문서 1~4는 기능 구현·통합 검증 전에 작성했다. 웹 기준선은 문서 생성 직후 병렬 작업으로 먼저 실행되었으며 결과를 보고 지표를 바꾸지 않았다.

실행 명령은 JDK 21을 지정한 `mvn -B verify`, `mvn -B -Dtest=MaterialIntegrationTest verify`, 웹 `npx tsc --noEmit`, `npm run lint`, `node --test tests/personal/*.test.mjs`, `npm run build`다. 인프라는 Linux에서 `bash infra/deploy/test-deploy.sh`, `python3 -m unittest discover -s infra/deploy -p 'test_database_*.py'`, `python3 -m unittest discover -s infra/deploy -p 'test_career_*.py'`를 실행했다.

실제 MySQL 시험은 무시 경로 `.codex-build/jira211-validation/`의 `setup-local.mjs`, `start-local.mjs`로 격리 DB/API를 준비하고 `CAREER_BROWSER=1 node verify-http.mjs http://127.0.0.1:18030 local`, `node verify-mysql-races.mjs`, `node verify-boundary.mjs`, `node verify-browser-recovery.mjs`를 실행했다. `verify-local-recovery.mjs run`은 원본 API 정지, SQL/암호문 복사, 새 DB·디렉터리 복원, 격리 API 기동·복호화 검사를 수행하고 `cleanup`으로 시험 복원본을 제거했다. 이 실행 보조 파일과 자격 증명은 배포 코드가 아니며 Git에 넣지 않는다. CI에서 재실행할 회귀는 저장소의 API·웹·인프라 테스트에 포함했다.

## 6. 결과

| 조건 | 실제 결과 | 해석 |
| --- | --- | --- |
| API 기준선 | 112건 성공, Maven 57.333초 | 기존 기능 회귀 기준 |
| API 구현 후 | 전체 127건 성공, 47.801초; 최종 PDF 간접 action 회귀 추가 후 첨부 16건 성공, 18.309초 | 마지막 전체 실행 뒤 추가된 1건은 별도 관련 검증으로 확인; 최종 전체 수는 CI 결과를 따른다 |
| 웹 | TypeScript·ESLint 성공, personal 33건(기존 20+첨부 13) 성공, 정적 27페이지 빌드 | 공개 API 주소를 배포 빌드 시 주입 |
| Linux 배포 회귀 | shell 배포 회귀 성공, DB 20건·파일 아카이브 30건 성공 | Windows 심볼릭 링크 생략을 Linux 실행으로 보완 |
| 실제 MySQL·HTTP·브라우저 | 13개 검증 묶음 성공 | 네 종류 저장·수정·교체·다운로드·복원, CSRF/소유권, 새 로그인·계정 전환, 모바일 390px 확인 |
| MySQL 동시 요청 | 소유자 잠금 대기 중 메타데이터 변경은 409, 삭제는 404 | REPEATABLE READ의 오래된 조회로 revision 검사를 통과하지 않음 |
| 파일 크기 경계 | 10,485,760바이트 PDF 업로드·동일 SHA 다운로드 성공, 10,485,761바이트는 413 | 허용값과 초과값을 실제 요청으로 확인 |
| 브라우저 장애 복구 | 생성 성공 응답 유실 후 재시도 시 기존 자료 복구, 버전 조회 503 후 재조회, 종류 전환 시 숨은 잘못된 입력 제외·초안 보존 성공 | 중복 생성·입력 유실·무한 재시도 없이 복구 |
| SQL·암호문 실제 복원 | 10개 암호문 10,494,714바이트 복원; 활성 자료 7개, 현재·과거 파일 다운로드 9개 원문 SHA 일치 | 격리 MySQL·파일·같은 키로 복원된 API에서 검증 |

원본 결과 위치: `.codex-build/career211-validation/api-{baseline,final,final-material}.log`, `.codex-build/jira211-validation/{local-http-evidence,mysql-race-evidence,local-boundary-evidence,browser-recovery-evidence}.json`, `linux-infra-tests-final.log`, `recovery-28d0d121-4cfe-4429-8919-ddf740b1fa94/evidence.json`. 화면은 같은 경로의 `local-desktop-library.png`, `local-mobile-{library,upload}-final.png`에 보관했다.

복원 SQL은 기존 `application_form_observation`의 명시/상속 문자셋 표기 차이만 기존 DDL 정규화 함수로 처리했으며 정규화 SHA-256은 `c1629335a7b4eff86d6adea35166dcd2c62b5c95ec5faaedd4aac9821460384b`로 같았다. 원본 dump 두 해시는 증거 파일에 함께 남겼다. 복원 scratch DB·API·파일 복사본 제거 및 원본 API 재시작도 확인했다.

## 7. 해석

실제 저장·새 세션·불변 교체 버전과 권한 차단이 확인됐다. AI 자체/교차 검토에서 MySQL 일관 읽기 전에 소유자 잠금을 얻도록 순서를 수정했고, PDF의 간접 `/S` action 검사와 생성 응답 유실/버전 조회 실패 복구를 보완한 뒤 해당 회귀를 통과했다. 전체 테스트 시간 차이는 캐시·환경 영향이 있어 처리 성능 개선으로 해석하지 않는다.

시험 준비 중 MySQL TLS 비활성 접속은 `Public Key Retrieval is not allowed`로 실패해 격리 환경에서 PREFERRED로 접속했다. 실제 배포의 VERIFY_IDENTITY 설정은 바꾸지 않았다. Playwright 요청 전달/locator/대기 조건 오류는 시험 코드에서 수정했으며 제품 오류로 집계하지 않았다.

## 8. 한계·위협 요인

합성 PDF·JPEG·PNG와 두 계정 시험이며 악성 문서 전체·대규모 부하·독립 보안 감사를 대체하지 않는다. H2 회귀만으로 DB 잠금의 정확성을 주장하지 않고 실제 MySQL 대기 시나리오를 별도로 실행했다. 백업 자동화의 파일 복원 시험은 암호문 검증이고, 이번 로컬 SQL+API 복원에서만 원문까지 확인했다. 원격 개발 배포·API 재시작·서버 밖 백업 결과는 실행 후 MR/Jira에 별도 기록한다. 운영 파일 승격은 구현 범위 밖이며 자료가 있으면 기존 전체 DB 승격을 차단한다.

## 9. 결론과 다음 행동

로컬 기능·권한·파일 경계·복원 가설을 충족했다. develop 병합 후 Jenkins 결과와 실제 개발 화면/업로드/재시작 해시를 확인하고 합성 계정·파일을 정리한다. 운영 자료 동시 승격과 정기적인 서버 밖 백업 운영은 별도 후속 범위다.
