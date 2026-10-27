# EXP-0026: 중앙 추출 결과 조회 연결 전후 검증

- **상태:** 진행 중 (CPU·실제 DB 사전 검증 완료, 배포 후 측정 대기)
- **날짜:** 2026-10-27
- **영역:** ai
- **관련:** S15P31B103-159, [ADR-0055](../../adr/0055-central-analysis-read.md)

## 1. 목적·질문

기존 MySQL 분석 결과를 데이터 변경 없이 공고 API에서 읽을 수 있는지 확인한다.
실행 전 세운 계획은 LG `group:lg-1001393` 분석 GET을 개발 서버에서 순차 5회 측정하고,
배포 후 같은 URL·실행 호스트에서 상태·직무 수·시간을 비교하는 것이다.
원문·label 전문·비밀값은 보고서에 남기지 않는다.

## 2. 가설

SQLite 분석 표가 없어 pending인 항목도 MySQL의 출처·공고 키와 입력 주소가 맞으면
기존 저장 결과를 반환할 수 있다. 실제 결과를 읽으므로 이전 pending 응답보다 조회 비용은 증가한다.
이 연결이 저장되지 않은 결과를 생성하거나 검수 품질을 높이지는 않는다.

## 3. 방법

- 비교: 배포 전/후 같은 공고 분석 API, 개발 서버에서 HTTPS GET 순차 5회.
- 지표: 전체 응답 시간, 직무 수와 상태별 개수. 캐시를 지우지 않아 cold 측정으로 주장하지 않는다.
- 별도 사전 검증: 새 모듈을 기존 개발 AI 이미지의 별도 Python 프로세스에서 실행하고 실제 MySQL을 읽는다.
  서비스 코드/프로세스/DB를 교체하지 않는다. 이 시간은 HTTP 측정과 직접 비교하지 않는다.
- 합성 CPU 시험: 행 ID 차이, 키 충돌, 변경/누락 URL, 실패/누락, 미완료 동기화, 깨진 JSON,
  READ ONLY/TLS/연결 종료, 동시 한도, 캐시 행 ID 재사용, 조회 준비 전 쓰기 차단.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 기준 develop | `3b8251d0e8bb0f6003e166f8fc73cc08273517a2` |
| 실행 | 제공 EC2, 개발 AI Python 컨테이너, MySQL TLS |
| 로컬 시험 | Windows, 기존 services/ai/.venv, pytest/ruff |
| 모델 실행 | 없음. 기존 run `20261026`, 모델 `ckpt/4b-v32-e2/merged` 결과 조회 |
| 원본 분석 | 13,533건, failed 14건, input_url 누락 0건 |
| 최신 imported_at | `2026-10-26T15:21:42` (저장 문자열 그대로) |
| 시드 | 비무작위 표본·합성 고정 입력 |

## 5. 실행 절차

```bash
cd services/ai
python -m pytest -q tests/test_central_analysis.py tests/test_posting_analysis.py tests/ai/test_posting_delivery.py tests/test_job_postings.py
ruff check app/ai/central_analysis.py tests/test_central_analysis.py
```

서버에서 기존 `/api/v1/job-postings/group%3Alg-1001393/analysis`를 같은 환경으로 5회 GET한다.
서버 자격증명은 읽기 프로세스 안에서만 사용한다. DB 조회는 READ ONLY 트랜잭션이며
import/publish/pull·DDL은 실행하지 않는다. 개발 AI 설정 파일에 분석 연결만 추가하고 원본은 보관한다.

## 6. 결과

| 단계 | 시간(초, 실행 순서) | 결과 |
| --- | --- | --- |
| 변경 전 HTTPS API | 0.0878 / 0.0283 / 0.0287 / 0.0275 / 0.0304 | 13항목 모두 pending |
| 별도 프로세스 실제 MySQL 소비 모듈 | 0.1402 / 0.1309 / 0.1241 / 0.1177 / 0.1236 | ok 4, pending 9 |
| 변경 후 HTTPS API | 배포 후 측정 | 대기 |

- 9 pending은 공유 공고 없음 3, 분석 없음 6이다. 실패 실표본 2건도 failed·label=null을 유지했다.
- 70개 관련 CPU 회귀 통과, 신규 모듈/시험 Ruff 통과.
- 초기 점검 쿼리는 `only_full_group_by` 오류로 중단했다. SELECT도 BINARY 표현으로 맞춰 재실행했으며 데이터 변경은 없었다.
- Windows 제한 환경의 임시 디렉터리 접근 오류·TestClient 정지를 분리하고 정상 실행 환경에서 검증했다.
- 자체 리뷰에서 초기 공고 목록 생성이 중복 표 DDL을 호출하는 사실을 확인했다. 이 조회는 읽기 전용으로
  차단하고 미준비 상태를 503으로 반환하게 보완했다. 캐시 행 ID 재사용도 재대조한다.
- 원본: 저장소 밖 `../test-runs/159-baseline.py/json`, `159-live-read.py/json`, `159-configure-dev.json`.

## 7. 해석

실제 분석 결과가 있는데도 SQLite에 표가 없어 대기로 나오던 문제를 해소할 수 있음을 확인했다.
모든 공고에 결과가 있다는 뜻은 아니다. 행 번호가 아닌 출처 키로 연결하며 원문 URL 불일치 결과는 숨긴다.

## 8. 한계·위협 요인

단일 공고 묶음·5회 측정은 부하 시험이 아니다. URL 일치는 분석 당시 본문/이미지 해시 검증이 아니다.
표본 13항목에는 과거 공고도 포함된다. 모델 정확도·새 추론·지원 양식 문항·게시 승인은 측정하지 않았다.
동시 생산자가 있으므로 전체 DB 건수만 같다는 사실로 모든 행 불변을 증명할 수 없다.
변경 코드는 DML·DDL 없이 읽기 전용 세션과 SELECT만 사용한다.

## 9. 결론과 다음 행동

개발 배포 후 HTTP 응답·배포 SHA·기존 분석 건수를 재검증한다. 중앙 요청 원장/snapshot/게시 검증은
S15P31B103-176으로 분리했으며 이번 미리보기 조회 완료로 보고하지 않는다.
