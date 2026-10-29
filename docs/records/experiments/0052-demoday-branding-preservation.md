# EXP-0052: 데모데이 기업 로고 근거 보존 검증

- **상태:** 완료 (전체 로고 누락 해결을 의미하지 않음)
- **날짜:** 2026-10-29
- **영역:** ai
- **관련:** TS-0031, S15P31B103-177 작업 브랜치, 해결 커밋 `4652793`

## 1. 목적·질문

데모데이 원문의 기업 정보가 링크 보완 단계에서 유실되는지 확인하고 기존 공고의 재보완을 검증한다.

## 2. 가설

지원 링크만으로 완료 판정하면 hiringOrganization이 없는 기존 공고를 영구 건너뛴다. 기업 근거 확인 버전과 지원 링크 완료를 구분하면 재수집 후 로고·홈페이지 경로에 전달된다.

## 3. 방법

- 비교 대상(기준선 포함):
- 바꾼 변수:
- 고정한 조건:
- 지표 정의:
- 표본 수:

동일한 기업명 일치 JSON-LD 응답을 사용한 회귀 시험에서 변경 전후 posting_logos·homepage_candidates 결과와 두 번째 실행의 요청 수를 비교한다. 로고가 없거나 지원 링크가 없는 원문도 분리한다. 실제 로컬 DB는 데모데이 1,050행 중 지원 링크만 있고 hiringOrganization이 없는 행 218개다. 전체 브라우저 표시율 향상으로 해석하지 않는다.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 하드웨어 | 사용자 Windows PC |
| 소프트웨어 | services/ai/.venv Python, SQLite, pytest |
| 모델·체크포인트 | 사용하지 않음 |
| 데이터 버전·해시 | 2026-10-29 로컬 public-preview/jobs.db |
| 시드 | 무작위 선택 없음, DB distinct org 처음 40개 |

## 5. 실행 절차

`enrich_employers(con, names=names, limit=40, budget=45)` 후 `run(con, names=names, limit=40, budget=45)` 실행. names는 `SELECT DISTINCT org FROM postings WHERE source='demoday' LIMIT 40` 결과다. 네트워크 단일 요청 시간이 예산보다 길 수 있으므로 전체 소요는 90.16초였다.

```powershell
cd services/ai
.venv/Scripts/python.exe -m pytest tests/test_company_logos.py tests/test_posting_metadata.py tests/test_employer_homepages.py tests/test_application_resolver.py -q
```

## 6. 결과

| 조건 | 결과 | 범위 |
| --- | --- | --- |
| 기준선 | 데모데이 1,050행 중 링크만 저장된 218행 | 로컬 DB |
| 원문 표본 | 3/3 hiringOrganization.logo 제공 | ID 38449, 38450, 38454 |
| 변경 후 1차 근거 수집 | attempted 40 / stored 40 / failed 0 | 선택 기업 공고 |
| 후속 run 이미지 처리 | attempted 11 / stored 10 / failed 1 | 같은 기업 범위 |
| 회귀 검증 | 145 passed | Python 관련 4개 파일 |
| 브라우저 확인 | 모두의연구소 2개 공고 이미지 loaded=true | 고용24·데모데이 간 기업 재사용 |

원본 입력: `.codex-build/logo-coverage-feed.json`, `.codex-build/public-preview/jobs.db` (비커밋). 브라우저 증거: 사용자 visualizations 폴더의 `logo-evidence-recovered-20261029.png`.

## 7. 해석

지원 링크 완료 여부만으로 기업 근거 수집을 종료한 것이 누락 원인 중 하나다. 홈페이지뿐인 employerBranding이 실제 hiringOrganization.logo를 가리는 우선순위도 필드별로 수정했다. 40개 표본에서 기존 API 스냅샷은 13개 기업에 logoUrl이 있었고 현재 attach 결과는 21개다. 스냅샷과 현재 DB의 검증·재사용 경로가 다르므로 이 수치를 통제된 전체 표시율 비교로 해석하지 않는다.

## 8. 한계·위협 요인

전체 5,408개 기업 감사에서 API/수집 정적 매핑 기준 available 804개였다. 수동 매핑 64개는 초기 감사에 포함하지 않아 정확한 전체 브라우저 성공률이 아니다. 나머지 누락 중 고용24가 3,759개로 가장 크며 이번 수정으로 이 경로 전체를 해결하지 못했다. 개별 이미지 실패 1건도 남았다. 로컬 워커에서 PermissionError 반복을 확인하여 접근이 가능한 실행 환경으로 재시작했지만 예외 종류만 있는 과거 로그로 OS 원인을 단정하지 않는다.

## 9. 결론과 다음 행동

근거 유실과 잘못된 완료 판정은 수정했다. 신규 공고 및 기존 링크 전용 공고 모두 기업 근거를 저장하고 캐시·동일 기업 재사용 경로에 전달한다. 전체 로고 보장이나 서버 배포 완료로 보고하지 않는다. Jira 도구가 제공되지 않아 이번 세부 증거·완료 조건 등록은 대기 상태다. 고용24의 원본 채용 사이트별 기업 근거 획득은 미완료다.
