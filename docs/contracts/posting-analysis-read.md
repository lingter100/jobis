# 중앙 분석 결과 조회 계약

관련: S15P31B103-159, [ADR-0055](../adr/0055-central-analysis-read.md).

`GET /api/v1/job-postings/{posting_id}/analysis`는 기존 목록·상세의 공고 ID를 받는다.
현재 공고의 직무마다 `(source, source_id)`를 대조해 공유 MySQL의 저장된 분석을 읽는다.
수집·추론·동기화·자료 변경을 요청하지 않는다. 현재 모델 결과가 있는 제공 공유 MySQL과
개발 업무 MySQL은 서로 다르다. 분석 전용 설정을 사용한다.

## 응답과 소비 규칙

기존 `postingId`, `notice`, `positions[].positionId/rowId/status/run/model/promptVersion/`
`postprocessVersion/inputMode/analyzedAt/inputMatchesPosting/label/error`를 유지한다.
최상위 `analysisSource="central_mysql"`를 추가한다. `rowId`는 개발 수집 DB ID이며 중앙 업무 ID가 아니다.

| 상태 | 의미와 처리 |
| --- | --- |
| `ok`, `lookupState=stored` | 저장된 posting-extract.v3 미리보기. 검수 완료·자동 게시 가능이 아님 |
| `pending`, `lookupState=posting_missing` | 공유 저장소에 같은 출처 공고 키가 없음 |
| `pending`, `lookupState=analysis_missing` | 공고는 있으나 분석 행이 없음 |
| `pending`, `lookupState=sync_in_progress` | 마지막 완료 publish 이후 자료여서 아직 조회 보류 |
| `pending`, `lookupState=local_posting_changed` | 목록 캐시와 현재 로컬 공고의 식별자가 달라 조회 보류 |
| `failed`, 기존 모델 error | 저장된 분석 실패. label=null. 원문 확인 안내 |
| `failed`, `ANALYSIS_INPUT_MISMATCH` | 입력 URL 없음/변경 또는 현재 공고 URL 불일치. label=null |
| `failed`, `ANALYSIS_IDENTITY_CONFLICT` | 같은 출처·공고 키가 여러 행. 임의 행 선택 금지 |
| `failed`, `ANALYSIS_INVALID_RESULT` | 깨진 JSON·잘못된 schema·상태·크기 초과. label=null |
| HTTP 404 | 현재 공고 API에 대상 공고가 없음 |
| HTTP 503 | 설정/연결/조회 장애, 동시 한도 또는 과도한 직무 수. `detail.code/message`, `Retry-After: 5` |

503 code는 `ANALYSIS_SOURCE_NOT_CONFIGURED`, `ANALYSIS_SOURCE_UNAVAILABLE`,
`ANALYSIS_SOURCE_BUSY`, `ANALYSIS_SOURCE_AMBIGUOUS`, `ANALYSIS_POSITION_LIMIT`,
`ANALYSIS_LOCAL_SOURCE_UNAVAILABLE` 중 하나다.
접속 주소·자격증명·원본 DB 오류는 응답에 포함하지 않는다. 503을 ‘미분석 공고’로 표시하지 않는다.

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
4. 장애 시 기존 배포 복원 절차를 사용한다. 새 설정을 제거하면 새 API는 503이며 SQLite로 대체하지 않는다.
   이전 이미지로 복원하면 이전 SQLite 미리보기 동작으로 돌아가므로 저장 분석이 pending일 수 있다.

최대 128직무를 한 쿼리로 조회하고 프로세스당 4개 연결로 제한한다. 결과 label은 512KiB 이하,
연결/읽기/쓰기 제한은 각각 3초, 주요 SELECT 실행 제한은 1.5초다. 전체 공개 목록에 대한 자동
N회 분석 조회는 하지 않는다. 모델 추론과 게시 요청 원장 API는 이 경로에서 실행하지 않는다.
