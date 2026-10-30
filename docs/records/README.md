# 작업 기록

트러블슈팅과 실험을 그때그때 남겨 포트폴리오·발표·논문의 근거로 쓴다. 작성 규칙은 [트러블슈팅·실험 기록 규칙](../conventions/engineering-records.md)을 따른다.

새 기록: `sh scripts/new-record.sh troubleshooting|experiment "제목" kebab-slug`

## 트러블슈팅

| 번호 | 제목 | 영역 | 상태 |
| --- | --- | --- | --- |
| [TS-0001](troubleshooting/0001-vllm-cuda13-driver-mismatch.md) | vLLM 기본 설치가 CUDA 13용 torch를 받아 공용 GPU를 못 씀 | ai | 완료 |
| [TS-0002](troubleshooting/0002-capture-empty-exception-crash.md) | 빈 예외 메시지 하나로 공고 캡처 수집 전체가 멈춤 | ai | 완료 |
| [TS-0003](troubleshooting/0003-jsonl-splitlines-u2028.md) | JSONL을 splitlines()로 읽으면 본문 속 U+2028에서 줄이 끊김 | ai | 완료 |
| [TS-0004](troubleshooting/0004-vllm-ninja-path-background.md) | 백그라운드로 띄운 vLLM이 컴파일 단계에서 ninja를 못 찾음 | ai | 완료 |
| [TS-0005](troubleshooting/0005-structured-output-whitespace-loop.md) | 구조화 출력에서 모델이 탭·줄바꿈 반복에 빠져 출력 한도를 다 씀 | ai | 완료 |
| [TS-0006](troubleshooting/0006-gpu-job-hfhome-start-race.md) | GPU 작업 재시작 후 모델 로드 실패와 동시 시작 메모리 경합 | ai | 해결 |
| [TS-0007](troubleshooting/0007-collector-runtime-errors.md) | 개발 수집의 통신 도구 누락과 원문 부분 실패 | infra | 완료 |
| [TS-0008](troubleshooting/0008-google-oauth-empty-client-id.md) | Google OAuth 빈 client ID 배포 | infra | 진행 중 |
| [TS-0009](troubleshooting/0009-runner-checkout-permission.md) | Jenkins 파일 권한으로 비루트 실행기 시작 실패 | runner | 완료 |
| [TS-0010](troubleshooting/0010-posting-catalog-read-timeout.md) | 공고 스트림 본문 대기와 응답 제한 검증 | api | 완료 |
| [TS-0011](troubleshooting/0011-career-backup-checkout-permission.md) | Jenkins 체크아웃 권한으로 이력 백업 컨테이너 실행 실패 | infra | 해결 |
| [TS-0012](troubleshooting/0012-electron-async-decryption-result.md) | Electron 비동기 복호화 반환형과 세션 재시작 실패 | desktop | 해결 |
| [TS-0013](troubleshooting/0013-pc-mysql-datetime.md) | MySQL DATETIME 형식 차이로 PC 요청 실패 | api | 해결 |
| [TS-0014](troubleshooting/0014-self-selected-work-merge-conflict.md) | 병렬 문서 작업의 병합 충돌과 ADR 번호 중복 | repo | 완료 |
| [TS-0024](troubleshooting/0024-attachment-save-readback.md) | 업로드 성공 응답과 실제 저장 첨부 불일치 | ai | 해결 |
| [TS-0025](troubleshooting/0025-miniwob-calendar-observation.md) | 달력 애니메이션으로 인한 행동 재실행 오판 | ai | 해결 |
| [TS-0026](troubleshooting/0026-dom-action-contract.md) | DOM 행동 계약과 편집기 재조회 보완 | ai | 완료 (실행 계약) |
| [TS-0044](troubleshooting/0044-semantic-selection-failure.md) | 구조화 출력과 의미 대응 오답 분리 | ai | 완료 (원인 범위·계약 보완) |

## 실험

| 번호 | 제목 | 영역 | 상태 |
| --- | --- | --- | --- |
| [EXP-0001](experiments/0001-teacher-format-v2-vs-v3.md) | 교사 모델 출력 형식 v2와 v3의 검증 통과율 비교 | ai | 완료 |
| [EXP-0002](experiments/0002-disable-whitespace-structured-output.md) | 구조화 출력의 탭·줄바꿈 반복 실패를 막는 방법 비교 | ai | 완료 |
| [EXP-0003](experiments/0003-posting-extract-distillation-size.md) | 공고 분석 증류: 정확도를 지키며 모델을 얼마나 줄일 수 있는가 | ai | 완료 |
| [EXP-0004](experiments/0004-posting-extract-4b-epochs.md) | 공고 분석 학생 모델 학습 epoch 1과 2 비교 | ai | 완료 |
| [EXP-0005](experiments/0005-posting-extract-learning-curve.md) | 공고 분석 4B 학습 데이터 양별 학습 곡선 | ai | 완료 |
| [EXP-0006](experiments/0006-posting-extract-leave-one-source.md) | 공고 분석 4B 처음 보는 출처 일반화 | ai | 완료 |
| [EXP-0007](experiments/0007-posting-extract-fp8-serving.md) | 공고 분석 학생 모델 FP8 양자화와 서빙 지연·처리량 | ai | 완료 |
| [EXP-0008](experiments/0008-posting-extract-gold-accuracy.md) | 공고 분석 독립 검수 정답으로 실제 정확도 측정 | ai | 완료 |
| [EXP-0009](experiments/0009-posting-extract-v32-input.md) | 공고 분석 v3.2 입력 목록 정보와 규칙 정비 효과 | ai | 완료 |
| [EXP-0010](experiments/0010-posting-extract-header-dropout.md) | 공고 분석 목록 정보 누락 견고성과 드롭아웃 학습 | ai | 완료 |
| [EXP-0011](experiments/0011-posting-extract-seed-soup.md) | 공고 분석 4B 시드 분산·가중치 평균·LoRA 설정 | ai | 완료 |
| [EXP-0012](experiments/0012-posting-extract-self-consistency.md) | 공고 분석 self-consistency 출력 선택 효과 | ai | 완료 |
| [EXP-0013](experiments/0013-posting-extract-v33-postprocess.md) | 공고 분석 v3.3 후처리 규칙 보정 효과 | ai | 완료 |
| [EXP-0014](experiments/0014-posting-extract-multijob-upsample.md) | 공고 분석 다직무 공고 반복 학습 효과 | ai | 완료 |
| [EXP-0015](experiments/0015-posting-extract-8b-v33.md) | 공고 분석 8B 학생 v3.3 증류 | ai | 완료 |
| [EXP-0016](experiments/0016-posting-extract-base-vs-distilled.md) | 공고 분석 기본 4B 대비 증류 효과 재측정 | ai | 완료 |
| [EXP-0017](experiments/0017-collector-detail-retry.md) | 원문 실패 3건의 단일 작업자 재검증 | infra | 완료 |
| [EXP-0018](experiments/0018-application-form-observation.md) | 공개 지원 양식과 중앙 인계 회귀 검증 | ai | 완료 |
| [EXP-0019](experiments/0019-automatic-form-check.md) | 실제 지원 양식 자동 작업과 복구 검증 | api | 완료 |
| [EXP-0020](experiments/0020-posting-extract-v34-postprocess.md) | 공고 분석 v3.4 후처리 인용 제어 문자·규칙 보정 | ai | 완료 |
| [EXP-0021](experiments/0021-posting-extract-v35-quote-matching.md) | 공고 분석 v3.5 인용 위치 관대한 대조 | ai | 완료 |
| [EXP-0022](experiments/0022-posting-extract-requirements-scoring.md) | 공고 분석 자격요건·우대사항·문항 채점 | ai | 완료 |
| [EXP-0023](experiments/0023-authenticated-form-binding.md) | 인증 분기 양식 관찰과 소유권 연결 검증 | ai | 진행 중 |
| [EXP-0024](experiments/0024-posting-extract-ocr-image.md) | 공고 분석 이미지 공고 OCR 병행 비교 | ai | 완료 |
| [EXP-0025](experiments/0025-posting-extract-tile-upscale.md) | 공고 분석 이미지 타일 2배 확대 비교 | ai | 완료 |
| [EXP-0026](experiments/0026-central-analysis-read.md) | 중앙 추출 결과 조회 연결 전후 검증 | ai | 완료 |
| [EXP-0027](experiments/0027-public-form-providers.md) | 공개 지원 문항 수집 범위와 중앙 저장 검증 | ai | 완료 |
| [EXP-0028](experiments/0028-favorites-notifications-verification.md) | 즐겨찾기와 알림의 계정 격리 및 재시도 검증 | api · web | 완료 |
| [EXP-0029](experiments/0029-lg-local-question-collection.md) | LG PC 문항 자동 조회와 중앙 저장 검증 | runner | 완료 |
| [EXP-0030](experiments/0030-career-materials-verification.md) | 이력 첨부자료 저장·권한·복구 검증 | project | 완료 (로컬, 배포는 MR/Jira) |
| [EXP-0031](experiments/0031-pc-question-device-execution.md) | PC 기기 연결과 로그인 재사용 검증 | runner | 검증 완료 (최종 배포 MR/Jira) |
| [EXP-0032](experiments/0032-posting-extract-guide-teacher.md) | 공고 분석 지침 맞춘 교사 라벨 재생성 | ai | 완료 |
| [EXP-0033](experiments/0033-posting-extract-train-gold.md) | 공고 분석 학습용 검수 정답 추가 | ai | 완료 |
| [EXP-0034](experiments/0034-posting-recommendation-eval.md) | 맞춤 공고 추천 관련도·지연 측정 | ai | 완료 |
| [EXP-0035](experiments/0035-posting-recommendation-career.md) | 맞춤 추천 경력 수준 조건 반영 | ai | 완료 |
| [EXP-0036](experiments/0036-posting-recommendation-llm-rerank.md) | 맞춤 추천 LLM 재순위 | ai | 완료 |
| [EXP-0037](experiments/0037-recommendation-rerank-distill.md) | LLM 재순위의 CPU 리랭커 증류 | ai | 완료 |
| [EXP-0038](experiments/0038-recommendation-rerank-cpu.md) | 증류 리랭커 CPU 경량화 | ai | 완료 |
| [EXP-0039](experiments/0039-recommendation-rerank-button.md) | AI 정밀 추천 리랭커 int8 품질·지연 | ai | 완료 |
| [EXP-0040](experiments/0040-posting-category-fallback.md) | 공고 직무 분류 기본값 오분류 개선 | ai | 완료 |
| [EXP-0041](experiments/0041-posting-category-head-final.md) | 공고 직무 분류 직무명 끝 단서 우선 판정 | ai | 완료 |
| [EXP-0042](experiments/0042-posting-category-analysis.md) | 공고 직무 분류 AI 분석 요건 보정 | ai | 완료 |
| [EXP-0043](experiments/0043-career-material-management.md) | 이력 자료 종류 확장과 영구 삭제 회귀 검증 | api, web | 완료 (로컬 검증) |
| [EXP-0044](experiments/0044-question-navigation-baseline.md) | 다중 채용 사이트 문항 수집 기준선 비교 | ai | 완료 (기준선 실험) |
| [EXP-0045](experiments/0045-trace-demonstration-export.md) | Trace 시연 자료의 검증과 실제 임시저장 | ai | 계획 |
| [EXP-0046](experiments/0046-recommendation-preferences.md) | 맞춤 추천 선호 조건 가산 | ai | 완료 |
| [EXP-0053](experiments/0053-outcome-application-dataset.md) | 원본 재사용과 전체 지원 양식 결과 검증 | ai | 진행 중 |
| [EXP-0054](experiments/0054-attachment-action-review.md) | 사진·증빙 재조회와 행동 정답 검수 | ai | 완료 |
| [EXP-0055](experiments/0055-outcome-pilot-preparation.md) | GPU 대기 중 자료 확대와 고정 분할 평가 준비 | ai | 완료 (수집 배치·4B/8B 부분 과제 파일럿) |
| [EXP-0056](experiments/0056-public-browser-data.md) | 공개 조작 자료와 로컬 폼 수집 검증 | ai | 완료 |
| [EXP-0058](experiments/0058-multi-company-workflow-collection.md) | 다중 기업 지원 흐름 수집 확대 | ai | 진행 중 |
| [EXP-0059](experiments/0059-workflow-trace-alignment.md) | 지원 단계와 실제 Trace 호출 연결 | ai | 완료 (호출 연결 인덱스) |
| [EXP-0060](experiments/0060-visual-action-model-pilot.md) | 화면 행동 모델의 기본 성능과 학습 비교 | ai | 완료(파일럿·CPU 보충, 추가 학습 중단) |
| [EXP-0061](experiments/0061-balanced-visual-action-resume.md) | 균형 배치 자료의 추가 학습과 견고성 평가 | ai | 기준선 완료·추가 학습 대기 |
| [EXP-0062](experiments/0062-miniwob-material-replay.md) | 공개 브라우저 행동의 모델 계약 재실행 검증 | ai | 완료 (CPU 변환·재실행) |
| [EXP-0063](experiments/0063-train-only-data-expansion.md) | GPU 대기 중 학습 분할과 첨부 흐름 확대 | ai | 완료 (CPU 수집·검수·포장) |
| [EXP-0064](experiments/0064-attachment-layout-expansion.md) | 입력과 첨부 배치 변화 학습 자료 보충 | ai | 완료 (CPU 수집·재실행·포장) |
| [EXP-0065](experiments/0065-expanded-lora-comparison.md) | 확대 자료의 제한 메모리 LoRA 전후 비교 | ai | 진행 중 (메모리 시험 통과·본 학습) |
| [EXP-0066](experiments/0066-dom-first-form-baseline.md) | DOM 우선 폼 에이전트 무학습 기준선 | ai | 완료 (합성 기준선) |
| [EXP-0074](experiments/0074-dom-matching-data.md) | DOM 의미 매칭 계약과 데이터 분할 비교 | ai | 완료 (합성 학습 전후·실행 검증) |
| [EXP-0075](experiments/0075-scoped-form-flow.md) | 지원 대상 및 반복 조건부 단계 검증 | ai | 완료 |
| [EXP-0076](experiments/0076-heldout-form-model-evaluation.md) | 미학습 양식의 기본 및 LoRA 완주 비교 | ai | 완료 |
| [EXP-0077](experiments/0077-semantic-matching-robustness.md) | 자료 선택의 표현 보충 및 순서 강건성 | ai | 완료 (진단·추론 개선·자료 보충) |
| [EXP-0078](experiments/0078-prospective-594-lora.md) | 선고정 양식과 594건 의미 LoRA 비교 | ai | 완료 (학습·동일 조건 비교) |
