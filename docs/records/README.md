# 작업 기록

트러블슈팅과 실험을 그때그때 남겨 포트폴리오·발표·논문의 근거로 쓴다. 작성 규칙은 [트러블슈팅·실험 기록 규칙](../conventions/engineering-records.md)을 따른다.

새 기록: `sh scripts/new-record.sh troubleshooting|experiment "제목" kebab-slug`

작업 일지: [`worklog/`](worklog/README.md)에 날짜별로 남긴다. `sh scripts/worklog.sh <작성자> "<내용>"`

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
| [TS-0015](troubleshooting/0015-windows-static-rsc.md) | Windows 정적 웹의 RSC 경로와 앱 패키지 검증 | desktop | 해결 |
| [TS-0016](troubleshooting/0016-nginx-test-temp-owner.md) | Nginx 별도 설정 검사 후 프록시 권한 복구 | infra | 해결 |
| [TS-0017](troubleshooting/0017-electron-release-fixture.md) | Electron 버전 조회 모의 응답 검증 실패 | desktop | 해결 |
| [TS-0018](troubleshooting/0018-desktop-ci-cache.md) | Linux 교차 빌드의 Electron 캐시 권한 오류 | infra | 해결 |
| [TS-0019](troubleshooting/0019-account-withdrawal-data-cleanup.md) | 회원 탈퇴 데이터 정리와 파일 삭제 복구 | api | 완료 |
| [TS-0020](troubleshooting/0020-jsonpath-varargs-header-cast.md) | MockMvc 헤더에 넣은 JsonPath 결과의 Object 배열 추론 | api | 완료 |
| [TS-0021](troubleshooting/0021-scratchpad-eval-gold-loss.md) | AI 도구 임시 폴더 정리로 평가 정답이 사라짐 | ai | 해결 |
| [TS-0022](troubleshooting/0022-manifest-tile-root.md) | 입력 목록만 다른 폴더로 옮긴 재분석이 이미지를 못 찾고 중단됨 | ai | 해결 |
| [TS-0023](troubleshooting/0023-admin-verification-deploy-race.md) | 개발 API 검증 중 후속 자동 배포로 일시 502 발생 | infra | 완료 |
| [TS-0030](troubleshooting/0030-password-reset-test-token-isolation.md) | 비밀번호 재설정 테스트 토큰으로 전체 회귀 FK 실패 | api | 완료 |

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
| [EXP-0047](experiments/0047-web-desktop-package.md) | 현재 웹 Windows 앱 패키징 검증 | desktop | 완료 (Windows 개발 PC) |
| [EXP-0048](experiments/0048-desktop-download.md) | 웹 앱 구분과 Windows 다운로드 검증 | desktop | 진행 중 |
| [EXP-0049](experiments/0049-desktop-version.md) | 앱 버전 비교와 최신 실행 파일 다운로드 검증 | desktop | 완료 |
| [EXP-0050](experiments/0050-desktop-ci.md) | MR 병합 기반 Windows exe 자동 배포 검증 | desktop | 완료 |
| [EXP-0051](experiments/0051-posting-extract-gold-scale.md) | 공고 분석 학습용 정답 500건 확대와 8B 학습 | ai | 완료 |
| [EXP-0052](experiments/0052-posting-extract-serve-swap.md) | 공고 분석 서비스 모델 교체의 처리 속도와 추천 영향 | ai | 완료 |
| [EXP-0057](experiments/0057-posting-extract-8b-seed.md) | 공고 분석 8B 학습 시드 분산 확인 | ai | 완료 |
| [EXP-0072](experiments/0072-posting-tables-development.md) | 중앙 팀 분석 공고 표의 개발 배포 검증 | ai | 진행 중 |
