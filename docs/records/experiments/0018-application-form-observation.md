# EXP-0018: 공개 지원 양식과 중앙 인계 회귀 검증

- **상태:** 완료 (공개 첫 양식·중앙 저장·개발 배포 검증)
- **날짜:** 2026-10-26
- **영역:** ai
- **관련:** S15P31B103-158, ADR-0051

## 1. 목적·질문
공고 본문의 문항과 실제 지원 양식 문항을 분리하고 한국 근무 공고 한 건에서 공식 양식 API와 실제 지원 화면이 같은 문항을 가리키는지 확인한다. 중앙 API 미구현을 저장 성공으로 표시하지 않는지 검증한다.

## 2. 가설
Greenhouse 공개 API questions=true와 application-form 내부 필드를 대조하면 본문을 추측하지 않고 지원 문항을 확인할 수 있다. 파일/텍스트 대안, 미표시 분량과 조건부 입력은 미확인 상태로 보존해야 한다.

## 3. 방법
기준 develop cb6bd68에는 실제 지원 양식 관찰기와 중앙 저장 endpoint가 없다. 기준은 미구현이며 성능 개선률을 계산하지 않는다. 합성 HTTP/HTML로 대상 혼동·유니코드 인용·robots 차단·누락·저장 실패·재조회 불일치를 시험한다. 실사이트는 Moloco 서울 공고 8002090003을 브라우저에서 입력 없이 대조한다.

## 4. 환경
Windows의 저장소 Python 가상 환경과 개발 서버 Linux Docker/Jenkins, CPU만 사용.
중앙 API의 격리 통합시험은 H2, 배포 검증은 개발 MySQL `jobis_dev`를 사용했다.
모델·학습·GPU 없음. 실제 원문 HTML·API 전체 응답·개인 입력을 Git에 보관하지 않는다.
합성 fixture는 테스트 내부 직접 작성.

## 5. 실행 절차
전용 pytest, Ruff, CLI 실제 관찰을 실행하고 결과를 아래에 추가한다. 중앙 API가 제공되지 않으면 저장은 합성 전송 시험까지만 수행하고 실제 저장 완료로 계산하지 않는다.

중앙 API 부재를 확인한 뒤 사용자가 이번 기능의 중앙 구현도 승인했다. 계획을 확대해 별도 H2
통합시험과 신규 테이블의 개발 MySQL 저장·재조회를 검증한다. 기존 데이터를 수정하는 시험은 하지 않는다.

```sh
# services/ai
python -m pytest tests/ai/test_form_observation.py tests/ai/test_form_store.py tests/ai/test_form_observe_cli.py tests/ai/test_form_contract.py tests/ai/test_form_preflight.py -q
python -m app.ai.form_observe_cli --url https://job-boards.greenhouse.io/moloco/jobs/8002090003 --output <Git 밖 새 파일>
# services/api, 격리 Docker test stage
docker build --target test --file Dockerfile .
```

## 6. 결과
| 검사 | 결과 |
| --- | --- |
| Python 관찰·전달 및 기존 사전검사 | 101 passed/0.95s. 이후 결과 불명 회귀를 추가해 해당 CLI 4 passed/0.36s |
| 중앙 API 전체 회귀 | 61 tests, failures/errors/skipped 0. Java 21.0.12.1, Spring Boot 4.1.1, H2 |
| 동시 재전송 | 8개 요청, 기존 단일 관찰 유지. 합성 H2 시험 |
| 실페이지 | 몰로코 서울 근무 8002090003. 질문 그룹 19개, 대조된 long_text 1개 |
| 실문항 분량 | 2~3문장 안내 보존. maxlength 미표시를 무제한으로 바꾸지 않음 |
| 원문 대신 본문 사용/개인 값 수집 | 합성 회귀에서 제외 확인 |
| local 모의 배포 | Windows Git Bash의 `flock: command not found`로 실행 불가. 이후 Linux Jenkins #39에서 배포 시험 단계 포함 전체 성공 |
| Jenkins #39 AI 전체 회귀 | 652 passed, 5 skipped, 1 warning in 17.14s. 건너뛴 5건을 통과로 계산하지 않음 |
| Jenkins #39 중앙 API 전체 회귀 | 61 tests, failures/errors/skipped 0 |
| 실제 중앙 저장·재조회 | 공개 양식 관찰을 내부 HTTPS POST로 저장하고 GET 결과 전체 대조 성공. MySQL 원본 JSON도 관찰과 일치 |
| 실제 동일 관찰 재전송 | 첫 저장·재전송에서 같은 observationId. 해당 관찰의 MySQL 행 수 1 |
| 실제 인증 | 토큰 없음 401, 잘못된 토큰 401, 유효 토큰이어도 브라우저 Origin이 있으면 403 |
| 기존 DB 보존 확인 | 기존 32개 테이블의 정규화한 SHOW CREATE 해시 모두 동일. 기존 업무 테이블 행 수 동일, Flyway 이력만 5→6. 신규 관찰 테이블 1개·1행 추가 |
| 개발 배포 | MR !72, Jenkins develop #39 SUCCESS. 실행 버전·공개 release의 SHA 모두 `7baf1831e783d89ccd990091964a0a9fcce2bcf3` |
| 개발 health | web 200/ok, API 200/UP, AI 200/ok·db=true·공고 20,065건 |
| 운영 버전 | 전후 `f710b8c775fd753dc00eec7b698b0a9017b3e276` 유지 |

원본 결과는 Git 밖 `C:\Users\SSAFY\Jobis\test-runs\158-moloco-observation-v1.json`,
`158-api-final-result.json`, `158-dev-preflight-result.json`, `158-deployed-result.json`,
`158-ci-evidence.json`. 실제 저장 확인 시각은 2026-10-26 13:43:44 KST다.
관찰 ID는 `24bbc49afed309eef225fc48e23013ba55ec150e68901381237209a37b3dc6af`이며,
서버의 비공개 검증 파일은 `/var/lib/jobis/dev/form-observation-validation/158-<관찰 ID>.json`이다.
이 파일과 DB에 문항·컨트롤 근거만 저장했으며 토큰·지원자 입력은 결과에 포함하지 않았다.
실페이지 브라우저 확인과 파서 관찰은 독립 사람 검수나 모든 국내 지원 플랫폼 호환성 평가가 아니다.
기능 커밋: 관찰 fe5f4ae, 전달 005a6f5, 중앙 07046b0, 배포 경로 0b9976f.

## 7. 해석
공식 API의 질문을 실제 양식 내부와 대조해 본문 의존을 제거했다. 필수·종류가 다르거나
대안/숨김 필드이면 확인된 필드로 승격하지 않는다. 저장 timeout은 저장 여부 불명(null)으로
남기고 같은 원본 파일/전송 키로 재조회·재시도한다.

## 8. 한계·위협 요인
현재 공개 양식의 첫 화면만 확인한다. 조건부·로그인 이후·파일 대안·클라이언트 검증은 별도다. 입력·동의·임시저장·제출을 하지 않는다.
19개는 인적사항·첨부 등을 포함한 질문 그룹 수이며 자소서 문항 19개를 뜻하지 않는다.
실제 관찰에서도 `drafting_authorized=false`를 유지한다. 기존 테이블의 구조·행 수 비교는
모든 기존 행의 바이트 단위 동일성 검증은 아니다. 이번 구현·시험의 기존 업무 데이터 UPDATE/DELETE는 없다.

## 9. 결론과 다음 행동
공개 실제 지원 양식 관찰부터 중앙 MySQL 저장·재조회까지 개발 배포에서 확인했다.
158의 첫 공개 플랫폼·중앙 저장 완료 범위와 구분해, 중앙 지원 작업/공고/직무 연결,
인증·조건부 단계 확인, 초안·화면 연결은 S15P31B103-171 백로그로 남겼다.
양식 전체 확인·검수 승인·사용자 초안 생성까지 완료한 것으로 해석하지 않는다.
