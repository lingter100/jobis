# EXP-0043: 공고 지원처 공통 추적과 기존 자료 재검증

- **상태:** 로컬 검증 완료
- **날짜:** 2026-10-28
- **영역:** ai/web
- **관련:** S15P31B103-177 후속, Jira 도구 미제공으로 반영 대기

## 목적·가설·방법 (실행 전)
기업별 공고 ID 등록 대신 실제 공고 원문의 지원 링크를 추적하면 신규 기업과 기존 자료 모두 동일하게 처리할 수 있다. 고용24→CATCH→기업 접수, Demoday의 HTML/직렬화 데이터, ALIO를 공통 처리하고 홈페이지 첫 화면·동명기업·다중 후보·오프라인 접수·접근 제한을 구분한다. 출처별 12개 점검 스냅샷에서 중간 주소가 남아 있던 5개와 실제 직접 접수 3개, 플랫폼 2개, 고용24 2개를 기준으로 삼되 이는 전체 정확도 표본이 아니다. 이전 수동 등록 9행과 공통 규칙 적용 범위를 구분한다.

가상 응답으로 다단계 추적, 임의 기업/신규 공고, 닮은 도메인·사설 IP·redirect·추적 순환·다중 후보 거부, 실패 TTL·기존 행 재검증·비동기 저장·중복 주소 선택을 검증한다. 같은 12개 실제 공고에서도 변경 전후 상태와 외부 차단을 구분한다. 원격 DB를 수정하지 않는다.

## 결과
같은 실제 표본 12개 최종 상태: {"resolved": 3, "platform": 3, "offline": 2, "blocked": 3, "review": 1}. resolved 3개·platform 3개는 목표 주소가 확인됐고, offline 2개는 온라인 지원 링크가 아닌 접수 방법을 안내한다. blocked 3개는 robots/접근 제한으로 추적을 완료하지 못했고 review 1개는 기업 표시 대조를 통과하지 못했다. 이 상태를 12개 모두 정상 접수로 해석하지 않는다. 개별 검토 등록부와 독립적으로 실행했으며 등록부를 참조하지 않았다.

기존 Demoday 중간 주소였던 데일리앤코는 원문의 직렬화 application_url에서 dailynco.career.greetinghr.com/ko/o/242222를 자동 확인했다. 이미인은 추적 쿼리 중복을 제거해 Wanted 394771을 확인했다. 다른 직접 주소와 플랫폼 주소는 보존됐다. 별도 실제 DB 처리에서 데일리앤코 1건 checked=1/resolved=1/deferred=0으로 저장했고 Chrome 상세 화면에서 242222 및 다른 직무 242223의 실제 접수 링크를 확인했다. 이 기업은 기존 검토 등록부에 없다.

## 방법·환경·재현

Windows·Python 3.14.6, 기존 http.client/BeautifulSoup 및 공개 주소 고정 연결 코드를 재사용했다. 의존성·유료 서비스·키·DB 스키마를 추가하지 않았다. 원격 서버 읽기 전용 API 스냅샷의 모집 중 공고에서 출처별 2건씩 12개를 선택했다. 고정 표본 파일 SHA-256: 2ac1da56ebca84618ca991c91dd05d65e522a0d6e8e2cafbba4ecfc35ee7a7a1. 공개 원문/중간 결과와 최종 JSON은 ignored `.codex-build/apply-audit-selected.json`, `application-resolution-actual-final.json`에 보존한다. 원문·접속 설정은 커밋하지 않는다.

services/ai에서 `.venv/Scripts/python.exe -m pytest tests/test_application_resolver.py tests/test_application_links.py tests/test_posting_metadata.py tests/test_job_postings.py tests/test_company_logos.py tests/test_employer_homepages.py -q`: 최종 131 passed, 2.95초, 기존 Starlette/httpx 폐기 예정 경고 1개. 새 모듈·시험·공개 미리보기 Ruff 통과. 웹 `node --test tests/job-posting/metadata.test.mjs` 4개 통과, TypeScript·변경 파일 ESLint 통과. 가상 시험은 임의 신규 기업, 공고별 우선 처리 작업자, 기존 행 TTL 재검증, 다른 기업 구조화 자료 거부, 홈페이지/목록 보류, SSRF·redirect·robots·다중 후보·순환·오프라인·차단을 검증한다. 가상 도메인에 실제 네트워크 요청은 하지 않는다.

## 실패·수정과 해석

초기 실제 비교에서 이미인은 같은 Wanted 번호의 추적 쿼리 유무가 두 주소로 판정됐고, 고용24의 ‘접수 방법’ 띄어쓰기 때문에 오프라인 판정을 놓쳤다. 주소 정규화·공백 허용으로 수정하고 같은 표본을 재실행했다. 미리보기 공통 원문 조회 도입 중 기존 대표 Demoday/직무 Work24 묶음 시험 1개가 실패해, 실제 직무 자료가 없을 때만 대표 원문을 재사용하도록 복구했다. 시험 추가 중 한글 bytes literal 문법 오류도 수정 후 전체 재실행했다. 홈페이지 첫 화면으로 이동하거나 기업 표시를 확정하지 못한 경우 성공을 늘리기 위해 임의 주소를 넣지 않았다.

## 한계·결론

공개 원문이 실제 접수 주소를 제공해야 추적할 수 있다. JS 전용·접근 제한·이메일/방문·최초 원문 오류는 구분해 보류하며 회사별 수동 등록으로 전체를 정상 처리했다고 하지 않는다. 12개는 회귀 표본이며 전체 1만여 직무의 정확도 측정이 아니다. 근본 변경은 수집/저장/재검증/화면 상태를 공고별 공통 흐름으로 연결한 것이며 외부 사이트 100% 성공을 보장하지 않는다. 기존 자료는 배치로 순차 처리되며 전체 검수 완료로 보고하지 않는다.

중앙 서버 배포·원격 DB 쓰기·운영 반영은 미실행이다. 공유 DB 동기화는 기존 raw 열을 보존하는 경로를 사용하며 실제 publish는 실행하지 않았다. Jira 도구 미제공으로 S15P31B103-177 후속 반영은 대기 중이다.
