# 공고 수집·분석 운영 안내

2026-11-12 develop 소스 기준이다. 실행 위치·기본값과 저장 경계를 설명하며, 서버의 현재 실행 상태를 새로 검증한 기록은 아니다. 실제 실행 버전·결과는 실행 영수증과 [실험 기록](../records/README.md)을 함께 확인한다. 초기 모델 후보는 [수집 설계](../ai-collection-design.md)에 보존한다.

## 일일 경로

```mermaid
flowchart TD
  A[EC2 정기 수집] --> B[개발 수집 SQLite: 목록·저장 원문]
  B --> C[분석이 필요한 진행 중 직무 목록 API]
  C --> D[GPU 일일 작업자: 팀 8B · extract_v37]
  D --> E[결과 API: 식별·주소·스키마 검증]
  E --> F[개발 수집 SQLite: posting_analysis]
  F --> G[직무별 저장 분석 조회]
  H[기존 공유 MySQL 분석] --> G
  G --> I[조회 응답·표 항목 변환·추천]
```

여기서 로컬 분석은 **개발 수집 서버의 SQLite**에 저장된 결과다. 사용자 PC의 검증 파일이나 중앙 업무 MySQL과 다르다. 원문은 `postings.raw`·`posting_details` 등 수집 저장소에서 읽고, 모델 결과는 `posting_analysis`에 따로 저장한다. 화면 조회가 추론·재수집·공유 DB 반영을 시작하지 않는다.

| 단계 | 현재 저장소 기준 | 근거 |
| --- | --- | --- |
| 목록·원문 수집 | EC2에서 한국 시각 07:10·13:10·19:10 수집, 매시간 상태 감시. Windows 등록 도구는 별도 로컬 시험용이며 중복 등록하지 않음 | [수집 운영 결정](../adr/0046-ec2-development-collection-operation.md), [스케줄 예시](../../infra/scheduler/crontab.example) |
| 원문 갱신 | 마감 전 공고 중 신규·변경·7일 경과·이전 원문 규칙 적용 공고. 목록 발견과 상세 갱신의 대상 조건은 다름 | [수집 README](../../services/ai/README.md#매일-운영) |
| 대기 목록 | 진행 중 직무에서 기존 성공 결과 제외. 기본 200건/라운드, 모델 실패는 3일, 입력 없음은 6시간 동안 다시 선택하지 않음. 지정한 옛 버전 재분석은 별도 옵션 | [분석 대기열 결정](../adr/0148-daily-posting-analysis-gpu-queue.md), [대기열 코드](../../services/ai/app/analysis_worker.py) |
| GPU 실행 | 일이 없을 때 기본 1,800초 대기. 팀 `ckpt/8b-g1-500/merged`와 `extract_v37` 사용. 모델은 라운드별 자식 프로세스로 실행·종료 | [일일 작업자](../../services/ai/notebooks/posting_extract/daily_analysis_worker.py) |
| GPU 예산 | 기본 메모리 비율 0.30, 라운드 시작 전 여유 50GiB 확인. 예산과 실제 최고 사용량은 다르며 여유 확인만으로 다른 작업과의 무경합을 보장하지 않음 | [일일 작업자](../../services/ai/notebooks/posting_extract/daily_analysis_worker.py) |
| 결과 저장 | 결과 API가 현재 공고 주소·스키마·크기를 검사하고 개발 수집 DB에 저장. 기존 성공 결과를 실패 결과로 덮지 않음 | [저장 코드](../../services/ai/app/analysis_worker.py) |
| 조회 | 같은 주소의 지원 스키마 로컬 성공 결과 우선, 나머지 직무만 중앙 MySQL 조회. 일부 로컬 성공이 있으면 중앙 장애 중에도 해당 결과 반환 | [조회 계약](../contracts/posting-analysis-read.md), [조회 코드](../../services/ai/app/analysis_lookup.py) |

일일 작업자는 전용 인증과 [GPU 외향 연결](../adr/0143-authenticated-gpu-outbound-relay.md)을 사용한다. 개발 PC의 VPN 연결만으로 작업자가 자동 등록되지는 않는다. `gpu_workers.sh`가 프로세스를 관리하며 JupyterHub 서버 재시작 후에는 운영자가 다시 시작해야 한다([ADR-0148](../adr/0148-daily-posting-analysis-gpu-queue.md)). 토큰 원문·서버 주소·쿠키를 문서나 로그에 복사하지 않는다.

## 일일 분석과 별도 v4 배치

| 구분 | 일일 자동 분석 | 별도 v4 배치·검증 |
| --- | --- | --- |
| 진입점 | `daily_analysis_worker.py` | `serve_batch.sh`, `run_teacher.py` |
| 추출 기본값 | `extract_v37`, v3.7 후처리 | `SERVE_EXTRACT` 기본 `extract_v4` |
| 모델 | 기존 팀 `8b-g1-500` | 기존 팀 8B, 실행 인자·영수증으로 확인 |
| 추가 항목 | v4 전용 6항목 생성을 전제하지 않음 | 급여·근무시간·사회보험·퇴직금·복리후생·담당업무 |
| 결과 경로 | 결과 API → 개발 수집 SQLite | 실행 파일·검증 결과 별도 보존. SQL 반영은 별도 작업 |
| 표시 | 저장 label의 실제 스키마·근거에 따라 변환 | 지원 스키마여도 근거·상태 검증을 통과한 항목만 변환 |

[v4 실행 안내](../../services/ai/notebooks/posting_extract/README.md)에 프롬프트·후처리·원응답·재시도·원문 근거 보존 규칙이 있다. Git 병합이나 웹 배포는 별도 GPU 작업 폴더의 갱신을 뜻하지 않는다. CPU에서 기존 응답을 재검사한 결과와 새 GPU 추론 결과를 구분한다. 검증 파일 보관 완료를 DB 반영 완료나 모든 오류 해결로 표시하지 않는다.

공유 MySQL의 기존 분석과 개발 SQLite의 새 분석은 공고별로 함께 조회될 수 있다. 일일 결과 저장은 공유 DB 전체 게시 작업이 아니다. 이전 4B·v3.5 수치는 [당시 실험](../records/experiments/0021-posting-extract-v35-quote-matching.md)의 조건에서만 해석한다.

## 장애 확인과 복구 경계

1. 수집 보고서·상태 감시 결과로 목록과 원문이 저장됐는지 확인한다. 새 목록 수와 실제 읽을 수 있는 원문 수를 구분한다.
2. GPU 작업자 상태와 대기 수를 확인한다. 기존 GPU 작업 폴더의 `python daily_analysis_worker.py --check`는 연결·대기 수 확인용이다. `--once`, `start`, 재분석 옵션은 실제 추론·저장을 실행하므로 상태 조회와 구분한다.
3. 실행 중이면 같은 배치를 다시 띄우거나 모델·소스를 교체하지 않는다. GPU 여유 부족, 인증·터널, 입력 없음, 추론 실패, 저장 거절을 나눠 확인한다.
4. 결과 API의 `stored`·`rejected`와 분석 `status`, `run`, `model`, `promptVersion`, `postprocessVersion`, `lookupState`를 확인한다. `ok`는 의미 정확도나 자동 게시 승인이 아니다.
5. 화면 문제는 [표 조회 계약](../contracts/posting-analysis-read.md)의 이미지·정형·비정형 분기와 대조한다. 저장 분석과 화면의 원문 식별·근거 조건을 함께 본다.
6. 재처리·DB 수입·공유 DB 게시·배포 복원은 각각 승인된 범위와 기존 운영 절차로 수행한다. 오래된 PC 수집 DB의 `shared_db publish`를 조회 복구 수단으로 사용하지 않는다.

이 문서 변경 자체는 스케줄 등록·모델 실행·GPU 설정·DB 자료를 변경하지 않는다.
