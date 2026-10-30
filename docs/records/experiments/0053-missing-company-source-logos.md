# EXP-0053: 누락 기업 출처별 로고 보완 검증

- **상태:** 완료 (출처 경로·표본 검증, 전체 누락 해소 아님)
- **날짜:** 2026-10-29
- **영역:** ai
- **관련:** TS-0032, 기존 S15P31B103-177 작업 브랜치, 해결 커밋 `765411b`

## 1. 목적·질문

고용24 민간연계 공고의 실제 기업 로고를 원본 채용 사이트에서 확인해 누락을 줄인다.

## 2. 가설

중간 고용24 페이지는 플랫폼 로고만 제공한다. 원본 사이트의 기업 프로필·공식 홈페이지를 기업명 대조 후 읽으면 기업별 수동 매핑 없이 로고 근거를 확보할 수 있다.

## 3. 방법

- 비교 대상: 같은 고용24 CSI 기업 24개
- 바꾼 변수: 기업명·현재 공고 대조를 포함한 원본 사이트별 기업 로고 파서, CDN 허용 경로, 출처 간 우선순위
- 고정한 조건: 로컬 DB, 공개 원문, 기존 요청 간격·robots·이미지 검증
- 지표: 실제 캐시 파일과 attach의 logoUrl 연결 수 (전체 브라우저 성공률과 구분)
- 표본: `SELECT DISTINCT org FROM postings WHERE source='work24' AND url LIKE '%infoTypeCd=CSI%' LIMIT 24`

변경 전 CWK·KOS·CSI 각 1건의 공개 HTML에서 기업 로고 없음 확인. 원본 연결 주소와 기업 프로필의 구조를 관찰한 후 출처별 파서를 추가한다. 동일 원문 fixture의 일치·불일치·여러 기업 추천·로고 미등록을 검증하며 실제 표본의 파일 저장 및 브라우저 로딩까지 구분해 보고한다. 전체 감사는 API·정적 매핑·로컬 파일 검증을 포함해 기록한다.

후속 가설(스케줄러 수정 전): 처리할 기업이 있어도 매 배치 후 60초 쉬는 구조가 초기 보완을 늦춘다. 기본 호스트 요청 간격·재시도 TTL은 유지하고, 시도한 작업이 있는 배치 뒤에는 최대 1초만 쉬도록 한다. 시험 interval=2초, 동일한 attempted=1 응답으로 두 배치 시작 간격을 변경 전후 측정한다. 이는 실제 원문 처리시간 개선 수치가 아니라 유휴 간격 검증이다.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 하드웨어 | 사용자 Windows PC |
| 소프트웨어 | services/ai/.venv Python·SQLite·Playwright Chromium |
| 모델·체크포인트 | 사용하지 않음 |
| 데이터 버전·해시 | 2026-10-29 로컬 public-preview/jobs.db |
| 시드 | 무작위 추출 없음 |

## 5. 실행 절차

위 SQL로 names를 만든 뒤 `enrich_branding(con,names=names,limit=24,budget=110)`, `run(con,names=names,limit=24,budget=50)`을 실행했다. 이미지 단계의 예산 초과·CDN robots 오차단이 있어 수정 후 cache_lock 내부에서 `_run(con,cache_dir(con),fetch,100,70,time.time,names=names)`으로 동일 표본을 재검증했다. 중간 실패 캐시는 checked=0으로 만든 뒤 재시도했고 최종 버전은 11로 올려 기존 실패 기록도 재검증한다.

```powershell
cd services/ai
.venv/Scripts/python.exe -m pytest tests/test_company_logos.py tests/test_posting_metadata.py tests/test_employer_homepages.py tests/test_application_resolver.py -q
.venv/Scripts/python.exe -m ruff check collector/company_logos.py collector/posting_metadata.py tests/test_company_logos.py tests/test_posting_metadata.py
```

## 6. 결과

| 조건 | 결과 | 해석 |
| --- | --- | --- |
| 변경 전 CSI 표본 | 1/24 logoUrl | 캐시 파일 연결 기준 |
| 최초 기업 근거 배치 | attempted 23 / stored 18 / failed 5 | 이미지 저장과 별개 |
| 최초 이미지 배치 | stored 1 / failed 20 | CDN robots 경로를 잘못 차단한 실패 실험 |
| CDN 수정·전체 이미지 단계 후 | 22/24 logoUrl | 출처 충돌 기업 1개와 원문 부재 1개 남음 |
| 동일 기업의 출처 충돌 수정 후 | 23/24 logoUrl | 기존 1개 대비 22개 증가 |
| 별도 잡코리아 다운로드 | 4,886 bytes | 공고 50251746→기업 1656698 대조 |
| 별도 캐치 다운로드 | 3,493 bytes | 공고 577925 기업명 일치 |
| 별도 원티드 다운로드 | 1,771 bytes | 공고 194945 기업명·ID 일치 |
| 배치 간격 (interval=2 동일 시험) | 2.008초→0.996초 | 원문 처리시간·전체 처리율 아님 |
| 최종 회귀·Ruff | 154 passed / 통과 | 기존 deprecation warning 1개 |
| 전체 로컬 관찰 | 기업명 5,487개 중 캐시 연결 902개 | 정적 웹 매핑 제외, 다른 시점의 감사와 단순 비교 금지 |

원문과 DB는 `.codex-build/`에 비커밋 보관. 브라우저 벽산엔지니어링 이미지 `complete=true`, `naturalWidth>0` 확인. 증거: 사용자 visualizations의 `source-logos-fixed-20261029.png`.

## 7. 해석

중간 페이지에서 보이지 않던 기업 로고를 현재 공고의 기업 영역에서 확보했다. 동일 기업의 사람인·캐치 URL을 다른 기업의 충돌처럼 취급하던 문제도 확인했다. 기업 전용 CDN별 우선순위를 정하되 같은 출처 내부 충돌은 계속 제외한다. 플랫폼 헤더 광고 로고·추천 기업 이미지·기업 배너는 사용하지 않는다. 자동 워커는 처리 시도가 있으면 최대 1초 후 다음 배치를 실행해 기존 누락을 계속 보완한다.

## 8. 한계·위협 요인

표본의 남은 스카이앤드는 고용24 원문에서 지원처 링크 자체가 더 이상 나오지 않는다. CWK 42행·KOS 102행 등은 기업 로고를 제공하지 않거나 별도 기업 정보 로딩이 필요해 이번 출처 파서의 해결 범위가 아니다. 23/24를 전체 성공률로 일반화하지 않는다. 자동 전체 보완은 로컬 API에서 실행 중이며 완료·배포로 보고하지 않는다. 원본이 삭제되거나 기업 로고가 공개되지 않은 경우 실제 이미지 확보를 보장할 수 없다.

## 9. 결론과 다음 행동

사람인·잡코리아·원티드·캐치 원본 경로를 보완했고 신규·기존 공고 모두 같은 파이프라인을 이용한다. Git 작업 브랜치와 로컬 실행에 반영한다. 기존 MR !91·!113은 사용자 종료 이력을 유지하며 임의 재생성하지 않는다.

Jira 등록 대기: 도구가 제공되지 않아 기존 이슈·Epic·활성 스프린트 조회 불가. 제목 제안은 「채용 원본별 기업 로고 자동 보완 및 누락 재처리」, Story Point 제안 3, 담당·Epic은 기존 실제 Jira 확인 후 지정한다. 완료 조건은 출처별 기업명·공고 ID 검증, 실제 파일 저장·브라우저 로딩, 기존 공고 재처리, 잔여 누락과 배포 상태 구분이다. 전체 누락 해결 이슈를 완료 처리하지 않는다.
