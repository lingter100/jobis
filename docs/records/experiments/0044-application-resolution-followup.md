# EXP-0044: 보류 공고의 대체 원문 추적과 접수처 확정

- **상태:** 로컬 검증 완료
- **날짜:** 계획 2026-10-28 · 재개/실측 2026-10-29
- **영역:** ai/web
- **관련:** S15P31B103-177 후속, Jira 도구 미제공으로 반영 대기

## 목적·가설·방법 (실행 전)
이전 고정 12건에서 resolved/platform 6, offline 2, blocked 3, review 1이었다. 접수 주소를 원문에서 이미 찾았어도 대상 사이트의 서버 접근 제한 때문에 주소까지 버려졌고, ALIO가 기업 홈페이지 첫 화면만 주면 중복 원문을 찾지 않은 것이 문제다. 주소의 근거 확인과 사이트 접근 결과를 분리하고, 같은 기업·같은 직무의 대체 원문 및 기업 채용 목록을 좁혀 재확인하면 보류를 실제 접수처로 진행시킬 수 있다는 가설을 검증한다. 회사 이름만으로 다른 직무 주소를 대입하지 않는다.

가상 시험: 직접 근거가 있는 목표 주소의 접근 제한, 처음부터 근거 없는 차단, 영문 법인 별칭, 같은 회사의 다른 직무 배제, 일치하는 대체 원문 재추적, 재시도 간격, 마감 상태 보존을 검증한다. 실제 표본의 네 미해결 원인과 기존 자료 저장까지 확인한다. robots·로그인·CAPTCHA를 우회하지 않는다. 대체 검색이 실제로 해결하지 못하면 성공으로 보고하지 않는다.

## 결과
## 환경·실행 절차
Windows·Python 3.14.6·Chrome. 기존 EXP-0043의 `.codex-build/apply-audit-selected.json` 표본을 재사용했다. 원문/결과는 ignored `.codex-build/followup/jobs.db`, `results.json`과 공개 미리보기 DB에만 보존한다. 새 외부 서비스·의존성·API 키·DB 스키마는 추가하지 않았다. 원격 DB를 쓰지 않았다.

services/ai에서 `.venv/Scripts/python.exe -m pytest tests/test_application_resolver.py tests/test_application_links.py tests/test_posting_metadata.py tests/test_job_postings.py tests/test_company_logos.py tests/test_employer_homepages.py -q` 실행. 웹은 `node --test tests/job-posting/metadata.test.mjs`, TypeScript·변경 파일 ESLint를 실행했다. 실제 원문은 같은 공개 HTTPS 주소를 사용하고 robots·redirect·TLS/공개 DNS 검증을 유지했다.

## 결과
기준의 보류 4개 공고와 병원의 같은 직무 대체 원문 1행을 별도 DB에서 실행한 출력은 checked=5, resolved=5, deferred=0이었다. 이 카운트는 접수 주소 확보 기준이다. LS ELECTRIC 1행은 페이지 기업명까지 확인했고, 나머지 4행은 명시적 원문 근거로 정확한 모집 주소를 확보했지만 서버 접근은 blocked여서 `located`·evidenceUrl·accessStatus로 구분했다. 접속 확인 실패를 정상 사이트 검증으로 바꾸지 않았다.

분당서울대병원 ALIO 306200은 같은 직무 Work24 577911 → CATCH → 기업 공고 jobnoticeSn=269922를 찾아 저장했다. 중소기업은행은 기업 채용 상세, 카카오헬스케어는 기업 직무 상세, LS ELECTRIC은 원래 채용 상세가 확정됐다. 검증된 영문 별칭으로 LS의 한국어 기업명/영문 페이지 표시 차이를 해소했다.

실제 공개 미리보기 DB에서 넓혀 확인한 12행은 첫 실행 checked=12/resolved=8/deferred=4였다. 남은 4행을 재처리한 출력은 checked=4/resolved=4/deferred=0이었다. 두 행은 기존에 검토한 동일 공고의 직접 접수 근거를 재사용했고, 두 카카오 그룹 공고는 원 수집기 DETAIL 계약과 ID가 정확히 일치하는 원래 기업 공고 주소를 보존했다. 이 결과는 새 페이지 접수 가능 여부의 HTTP 검증이 아니라 주소 근거를 확정한 것이다. 해당 9행 검토 JSON에 새 기업/공고를 추가하지 않았다.

Python 관련 최종 140 passed, 2.39초, 기존 Starlette/httpx 폐기 예정 경고 1개. 웹 메타데이터 5개 통과. 새/변경 Python 모듈 Ruff, TypeScript·변경 파일 ESLint 통과. 가상 자료는 접수 주소 보존, 근거 없는 최초 차단 거부, 기업 채용 목록에서 직무 분리, 영문 별칭, 다른 직무 제외, 신규 자료에 밀리지 않는 후속 배정, 1분/5분 재시도 저장, 예전 마감 상태 보존, 기업명 누락 거부를 검증한다.

Chrome 로컬 병원 상세에서 기업 모집 공고로 향하는 버튼과 두 직무의 ‘원문에서 접수처 주소 확인’을 확인했다. 화면 증거는 사용자 PC 시각화 폴더의 followup-application-links-20261029.png에 저장했다. 웹·로컬 미리보기는 다시 실행해 유지했다.

## 해석·한계·결론
보류 라벨에서 하루 기다리는 대신 동일 직무의 대체 원문·기업 채용 목록·이미 검증된 근거를 후속 경로로 연결했다. 후속 작업과 신규 작업을 번갈아 배정하므로 새 공고에 밀려 보류가 방치되지 않는다. 근거가 확보된 모집 주소는 제공하되 대상 서버 접근 상태와 접수 마감 여부를 분리한다. 마감 확인을 접속 실패만으로 해제하지 않는다.

집계 resolved에는 located가 포함되므로 사이트 정상 접근 건수나 접수 진행 건수로 읽으면 안 된다. 다른 기업 전체 검수 완료·중앙 DB 저장·서버 배포 완료는 아니다. 실제 주소를 뒷받침할 자료가 없는 공고를 추정해 연결하지 않으며 후속 처리 시각을 보존한다. Jira 도구 미제공으로 S15P31B103-177 후속 반영은 대기 중이다. 구현 변경은 관련 코드 커밋과 별도 실험 기록 커밋으로 보존한다.
