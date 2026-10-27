# ADR-0055: 중앙 MySQL 추출 결과의 읽기 전용 조회

- **상태:** 승인 (2026-10-27 사용자: 159번 중앙 MySQL 조회 연결·개발 배포)
- **날짜:** 2026-10-27
- **결정자:** 김태민

## 배경

개발 공고 API는 SQLite의 `posting_analysis`를 조회했지만 실제 개발 DB에는 해당 표가 없다.
기존 결과 13,533건은 제공 공유 MySQL의 `collector_posting_analysis`에 저장돼 있다.
개발 업무 MySQL의 예전 `collector_*` 사본에도 분석 표가 없으므로 주 DB 연결만 바꾸면 해결되지 않는다.
사용자는 기존 자료를 변경하지 않고 이 MySQL 결과를 직접 읽도록 요청했다.
서버 수집기가 갱신한 SQLite의 숫자 행 ID는 공유 DB와 같다고 보장할 수 없다.

## 검토한 선택지

| 선택지 | 장점 | 단점 |
| --- | --- | --- |
| 공유 DB를 개발 SQLite로 전체 pull | 기존 조회 코드 유지 | 서버 수집 소유자·신규 자료를 덮어쓸 위험, 사용자의 중앙 조회 요구와 다름 |
| 분석 결과만 SQLite에 별도 복제 | 조회가 빠름 | ID 재매핑·동기화 지연·중복 저장을 추가 운영해야 함 |
| 현재 결과가 있는 MySQL을 읽기 전용 소비 | 기존 생산자·자료 보존, 결과 갱신 즉시 조회 | MySQL 조회 지연·접속 장애를 명시적으로 처리해야 함 |

## 결정

1. `app/ai/central_analysis.py`를 추가하고 기존 공고 `/analysis` API에 연결한다. 기존 수집·모델·import/publish 구현은 수정하지 않는다. 목록과 원문 저장 구조는 이번 변경에서 바꾸지 않는다.
2. 전용 `POSTING_ANALYSIS_MYSQL_*` 설정으로 실제 분석 저장소를 지정한다. 현재는 제공 공유 MySQL이다. 업무 API의 `MYSQL_*`나 SQLite로 자동 대체하지 않는다. 빈 설정·연결 실패·표 없음은 503으로 구분한다. 개발 AI 환경 파일만 설정하며 운영 배포는 하지 않는다.
3. TLS 인증서·호스트 검증, 3초 연결/읽기/쓰기 제한, READ ONLY 일관 스냅샷 트랜잭션, rollback/close를 강제한다. 프로세스당 동시 연결 4개, 공고당 최대 128직무, SELECT 제한·결과 크기 한도를 둔다. DB 계정은 SELECT 전용을 권장한다. 세션 READ ONLY와 계정 권한 제한은 별개다.
4. `(source, source_id)`를 BINARY 비교로 찾는다. 로컬 `rowId`는 응답 호환용이며 중앙 ID로 승격하지 않는다. 같은 키가 여러 행이면 오류로 격리한다. 현재 로컬 URL·공유 공고 URL·분석 입력 URL이 모두 일치해야 label을 반환한다. URL이 없거나 다르면 label=null이다.
5. 같은 트랜잭션에서 마지막 완료 publish 시각을 읽고 그 이후 동기화된 행은 `sync_in_progress`로 보류한다. 원본 표·인덱스·DDL·데이터는 수정하지 않는다.
6. `ok/failed/pending`과 기존 응답 키를 유지하고 출처·누락 원인을 추가한다. DB 장애를 pending으로 숨기지 않는다. 실패 결과를 누락하지 않으며 unknown·미검수 이미지·빈 문항을 승격하지 않는다.
7. URL 일치는 본문·이미지의 실행 당시 snapshot 검증이 아니다. 모든 결과에 `inputSnapshotVerified=false`, `publicationAllowed=false`를 남긴다. 모델 결과는 기존 개발 미리보기이며 ADR-0037·0045의 검수/게시 경로를 대체하지 않는다. 실제 지원 문항 수집 API와도 구분한다.

## 결과

완료 조건은 실제 저장 결과의 공고 API 조회·실패/누락 구분·개발 배포 확인이다. 새 공고의 자동 추론,
중앙 요청 원장·불변 snapshot·게시 승인, 웹 분석 표시 통합은 별도 후속 업무로 남긴다.
`collector_postings`의 출처 키에는 현재 인덱스가 없어 읽기 지연을 측정한다. 공유 생산자 표에
임의 인덱스를 추가하지 않으며 성장 시 담당자와 중앙 인덱스/API 전환을 협의한다.
근거와 한계는 [EXP-0026](../records/experiments/0026-central-analysis-read.md),
응답·운영 규칙은 [조회 계약](../contracts/posting-analysis-read.md)에 기록한다.
