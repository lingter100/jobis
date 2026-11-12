# 저장 분석 결과와 공고 표 조회 계약

2026-11-12 저장소 구현 기준. 중앙 조회 [ADR-0055](../adr/0055-central-analysis-read.md), 근무조건 확장 [ADR-0084](../adr/0084-posting-work-conditions.md), 개발 수집 DB 분석 [ADR-0148](../adr/0148-daily-posting-analysis-gpu-queue.md)을 함께 따른다. 실행·저장은 [운영 안내](../collection/operations.md)를 참고한다. 이 문서는 기존 구현을 설명하며 API·DB·모델을 변경하지 않는다.

`GET /api/v1/job-postings/{posting_id}/analysis`는 기존 목록·상세의 공고 ID를 받는다.
현재 공고의 직무마다 개발 수집 SQLite의 성공 분석을 먼저 읽고, 나머지 직무만
`(source, source_id)`로 공유 MySQL을 조회한다. 이 SQLite는 개발 수집 서버의 저장소이며
사용자 PC 검증 파일·중앙 업무 MySQL과 다르다. 조회는 수집·추론·동기화·자료 변경을 실행하지 않는다.

로컬 결과는 `status=ok`, 지원하는 스키마, 현재 공고 URL과 분석 입력 URL의 일치를 확인한다.
실패·깨진 JSON·옛 URL의 로컬 결과는 후보에서 제외하고 중앙을 조회한다. 로컬 성공과 중앙 결과는
직무별로 합친다([조회 코드](../../services/ai/app/analysis_lookup.py)).

## 응답과 소비 규칙

기존 `postingId`, `notice`, `positions[].positionId/rowId/status/run/model/promptVersion/`
`postprocessVersion/inputMode/analyzedAt/inputMatchesPosting/label/error`를 유지한다.
`rowId`는 개발 수집 DB ID이며 중앙 업무 ID가 아니다. 최상위 `analysisSource`는 로컬 성공이 하나라도
있으면 `local+central_mysql`, 없으면 `central_mysql`이다. 두 저장소 모두를 실제로 읽었다는 뜻은
아니므로 직무별 `lookupState`를 함께 본다.

| 상태 | 의미와 처리 |
| --- | --- |
| `ok`, `lookupState=stored_local` | 개발 수집 SQLite의 같은 URL의 v3/v4 성공 분석. 의미 검수 완료는 아님 |
| `ok`, `lookupState=stored` | 공유 MySQL의 v3/v4 성공 분석. 자동 게시 가능 판정은 아님 |
| `pending`, `lookupState=posting_missing` | 공유 저장소에 같은 출처 공고 키가 없음 |
| `pending`, `lookupState=analysis_missing` | 공고는 있으나 분석 행이 없음 |
| `pending`, `lookupState=sync_in_progress` | 마지막 완료 publish 이후 자료여서 아직 조회 보류 |
| `pending`, `lookupState=local_posting_changed` | 목록 캐시와 현재 로컬 공고의 식별자가 달라 조회 보류 |
| `pending`, `lookupState=central_unavailable` | 일부 로컬 성공은 반환했지만 나머지 직무의 중앙 조회는 실패 |
| `failed`, 기존 모델 error | 저장된 분석 실패. label=null. 원문 확인 안내 |
| `failed`, `ANALYSIS_INPUT_MISMATCH` | 입력 URL 없음/변경 또는 현재 공고 URL 불일치. label=null |
| `failed`, `ANALYSIS_IDENTITY_CONFLICT` | 같은 출처·공고 키가 여러 행. 임의 행 선택 금지 |
| `failed`, `ANALYSIS_INVALID_RESULT` | 깨진 JSON·잘못된 schema·상태·크기 초과. label=null |
| HTTP 404 | 현재 공고 API에 대상 공고가 없음 |
| HTTP 503 | 수집 저장소 장애, 또는 사용 가능한 로컬 성공 없이 중앙 조회 실패. `detail.code/message`, `Retry-After: 5` |

503 code는 `ANALYSIS_SOURCE_NOT_CONFIGURED`, `ANALYSIS_SOURCE_UNAVAILABLE`,
`ANALYSIS_SOURCE_BUSY`, `ANALYSIS_SOURCE_AMBIGUOUS`, `ANALYSIS_POSITION_LIMIT`,
`ANALYSIS_LOCAL_SOURCE_UNAVAILABLE` 중 하나다.
접속 주소·자격증명·원본 DB 오류는 응답에 포함하지 않는다. 503을 ‘미분석 공고’로 표시하지 않는다.
일부 로컬 성공이 있으면 중앙 장애 중에도 해당 결과를 유지하고 나머지만 `central_unavailable`로 둔다.

모든 직무 결과에 `publicationAllowed=false`, `inputSnapshotVerified=false`를 반환한다.
`inputMatchesPosting=true`는 출처 키와 URL 대조만 뜻하며 본문/이미지 버전 검증을 뜻하지 않는다.
값의 known은 모델 판단이다. image/verified=false는 검수 전 그대로이며, questions의 빈 배열은
공고 본문에 문항이 없다는 의미일 수 있다. 실제 지원 양식에 문항이 없다고 판단하면 안 된다.

## 설정·배포·복구

1. AI 전용 환경 파일에 `.env.example`의 `POSTING_ANALYSIS_MYSQL_*`를 설정한다. 현재 분석 표가 있는
   공유 DB로 지정하고 TLS 인증서/호스트를 검증한다. 프런트·runner에는 전달하지 않는다.
2. SELECT 전용 계정을 권장한다. 앱은 계정의 다른 권한과 무관하게 모든 조회 세션에 READ ONLY를 설정한다.
   기존 서버 계정을 재사용했을 때 이를 별도 SELECT 전용 계정 생성으로 보고하면 안 된다.
3. develop 배포 후 같은 공고의 ok/failed/pending과 원본 MySQL 건수를 확인한다.
   `collector.shared_db pull`이나 원본 표 DDL은 필요하지 않다. 비밀값은 Git/로그에 넣지 않는다.
4. 장애 시 [배포 복원 절차](../cicd/operations.md)를 사용한다. 중앙 설정을 제거해도 로컬 성공이 있는
   직무는 유지하며 나머지는 확인 대기 또는 503이 될 수 있다. 이전 이미지로 복원하면 조회 우선순위도
   그 버전으로 돌아간다. `shared_db pull`이나 전체 게시를 조회 장애 복구 수단으로 사용하지 않는다.

최대 128직무를 한 쿼리로 조회하고 프로세스당 4개 연결로 제한한다. 결과 label은 512KiB 이하,
연결/읽기/쓰기 제한은 각각 3초, 주요 SELECT 실행 제한은 1.5초다. 전체 공개 목록에 대한 자동
N회 분석 조회는 하지 않는다. 모델 추론과 게시 요청 원장 API는 이 경로에서 실행하지 않는다.

## v3/v4와 표 항목

소비 코드는 `posting-extract.v3`와 `posting-extract.v4`를 지원한다. 일일 작업자는 `extract_v37`,
별도 배치는 기본 `extract_v4`를 사용하므로 모든 저장 결과에 추가 항목이 있다고 가정하지 않는다.
[변환 코드](../../services/ai/app/ai/posting_table.py)는 현재 저장 원문과 맞는 근거만 표에 투영한다.

| v4 추가 필드 | 형태 | 표 키·표시 |
| --- | --- | --- |
| `salary` | 문자열 Fact | `salary` · 임금조건 |
| `work_hours` | 문자열 Fact | `workHours` · 근무 시간 |
| `insurance` | Fact 목록 | `insurance` · 사회보험 |
| `severance` | 문자열 Fact | `severance` · 퇴직금 지급 방법 |
| `benefits` | Fact 목록 | `benefits` · 복리후생 |
| `duties` | Fact 목록 | `duties` · 담당업무 |

이 여섯 개는 **추가된 모델 필드**다. 화면은 [필드 정의](../../services/ai/app/ai/posting_source.py)에 따라
총 16개 항목을 배치한다. 모집요강 10개는 모집 직종·모집 인원·경력·학력·고용형태·근무 예정지·임금조건·
채용 직급·우대조건·담당업무이며, 근무조건 6개는 근무 형태·근무 시간·사회보험·퇴직금 지급 방법·복리후생·
인근 전철역이다. 화면 항목 수와 모델의 독립 추출 필드 수는 같지 않다.

v3에 없는 추가 필드나 근거가 부족한 값을 추정해서 채우지 않는다. 구조화 raw 보완·학력/경력 등의
투영 규칙은 변환 코드가 허용한 범위만 사용한다. `known/not_stated/unknown/conflicting/not_applicable`을
유지하며 빈 값과 충돌을 성공한 값으로 바꾸지 않는다.

## 정형·비정형·이미지 표시

표는 별도 `GET /api/v1/posting-formats/{row_id}` 응답을
[FormattedPosting](../../apps/web/src/features/job-posting/components/FormattedPosting.tsx)에서 표시한다.
분석 API의 공고 ID와 달리 표 경로는 개발 수집 DB `row_id`를 사용한다.
[표 응답 서비스](../../services/ai/app/posting_format.py)는 원문 분류·저장 결과 변환만 하며 요청 중 모델을 호출하지 않는다.

| 원문 분류 | 결과와 화면 |
| --- | --- |
| `image` | 허용된 공개 원본 이미지 URL만 반환. 표 필드·본문 블록·직무 목록은 비우며 분석 조회·모델 호출을 하지 않음. 표시할 이미지가 없으면 `unavailable` |
| `structured` | 유효한 저장 분석은 표로 변환. 분석 대기 중이면 지원 raw 필드만 `displaySource=structured_source`로 제공하고 분석 상태는 `pending` 유지 |
| `html` | 같은 공고 주소의 저장 분석을 검증해 모집요강·근무조건 표로 변환. 결과가 있으면 정리 본문을 표 아래에 덧붙이지 않음 |

표 응답의 `status`는 `ready/pending/error/unavailable`이고 웹 요청 중 상태는 `loading`이다.
`result`가 없고 기존 원문 fallback이 전달됐으면 현재 화면은 그 원문을 표시한다.
**표가 있는 경우의 본문 숨김과 미분석·오류 시 원문 대체 표시를 구분한다.**
이미지 결과가 있으면 표 대신 이미지가 나타나며 유형·원문 사이트 링크 등 화면 도구는 유지한다.

`format` 응답의 기존 `analysisSource="central_mysql"` 표기는 로컬 결과를 읽은 경우에도 붙을 수 있다.
이 문자열만으로 실제 조회 저장소를 판별하지 않고 `analysis.lookupState`를 함께 확인한다.
문서 정리에서는 응답 코드를 바꾸지 않았다. 조회 스키마 수용과 표의 근거 검증, 의미 정확도는 별개다.
