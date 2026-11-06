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
| [TS-0024](troubleshooting/0024-preview-list-after-upstream-recovery.md) | 원격 502 복구 후 로컬 공고 목록 응답 지연 | ai | 진행 중 |
| [TS-0025](troubleshooting/0025-logo-unicode-filename.md) | 한글 공백 파일명 로고 다운로드 실패 | ai | 진행 중 |
| [TS-0026](troubleshooting/0026-independent-logo-refresh.md) | 원문 실패로 중단되는 로고 자동 수집 | ai | 진행 중 |
| [TS-0027](troubleshooting/0027-original-logo-host.md) | 원본 기업 로고 미수집과 www 호스트 누락 | ai | 진행 중 |
| [TS-0028](troubleshooting/0028-posting-content-stale-ui.md) | 원문 저장 후에도 준비 중으로 남는 상세 화면 | web | 진행 중 |
| [TS-0029](troubleshooting/0029-employer-logo-discovery.md) | 그룹 채용과 이전된 홈페이지의 기업 로고 누락 | ai | 진행 중 |
| [TS-0030](troubleshooting/0030-password-reset-test-token-isolation.md) | 비밀번호 재설정 테스트 토큰으로 전체 회귀 FK 실패 | api | 완료 |
| [TS-0031](troubleshooting/0031-demoday-logo-evidence-loss.md) | 지원 링크 완료 판정으로 기업 로고 근거 유실 | ai | 진행 중 |
| [TS-0032](troubleshooting/0032-source-company-logo-conflicts.md) | 기업 전용 로고 경로 누락과 출처 충돌 | ai | 진행 중 |
| [TS-0033](troubleshooting/0033-full-logo-backfill-stalls.md) | 누락 로고 전체 순회 정체와 기업 근거 불일치 | ai | 진행 중 |
| [TS-0034](troubleshooting/0034-posting-content-first-load.md) | 첫 상세 조회의 원문 준비 상태 오표시 | web | 완료 |
| [TS-0035](troubleshooting/0035-company-logo-list-coverage.md) | 로고 검증 페이지와 실제 첫 목록의 불일치 | web | 완료 (로컬) |
| [TS-0036](troubleshooting/0036-next-worker-cache-recovery.md) | 제한 실행 후 남은 Next 빌드 캐시의 작업자 연결 실패 | web | 완료 (복구 확인) |
| [TS-0037](troubleshooting/0037-public-preview-cache-update.md) | 로컬 공고 미리보기 재실행 시 갱신 누락 | ai | 완료 (로컬) |
| [TS-0038](troubleshooting/0038-posting-source-identity.md) | 중복 병합 공고의 대표 출처와 직무 ID 불일치 | ai | 완료 (로컬) |
| [TS-0039](troubleshooting/0039-benow-logo-initial-display.md) | 비나우 로고 초기 표시 자료 누락 | web | 해결 |
| [TS-0040](troubleshooting/0040-employer-brand-logo-source.md) | 공식 로고 출처 누락과 포트폴리오 이미지 오인 방지 | ai | 해결·일부 보류 |
| [TS-0041](troubleshooting/0041-original-recruitment-apply-link.md) | 중간 수집 사이트 지원 주소의 원문 연결 보완 | ai | 로컬 해결 |
| [TS-0042](troubleshooting/0042-reviewed-employer-application-links.md) | 기업 접수 주소 검토 반영과 마감 공고 구분 | ai | 로컬 반영 |
| [TS-0043](troubleshooting/0043-posting-list-identity-transfer.md) | 매번 무압축으로 받는 대용량 공고 목록 지연 | ai | 진행 중 |
| [TS-0044](troubleshooting/0044-posting-list-reconnect.md) | 목록 갱신의 공고별 DB 재연결 지연 | ai | 해결 (로컬) |
| [TS-0045](troubleshooting/0045-posting-format-proxy-fallback.md) | 표 조회 경로 누락으로 저장 원문 미표시 | web | 해결 (로컬) |
| [TS-0046](troubleshooting/0046-desktop-preview-7zip-memory.md) | 정적 이미지 증가 후 데스크톱 프리뷰 7za 강제 종료 | infra | 해결 |
| [TS-0047](troubleshooting/0047-local-qwen-json-evidence.md) | 로컬 JSON 제약과 공고 근거 계약 실패 구분 | ai | 원인 확인 |
| [TS-0048](troubleshooting/0048-posting-semantic-validation.md) | 공고 근거 검사에서 분류 오류·누락 통과 수정 | ai | 검증 로직 수정 완료 |
| [TS-0049](troubleshooting/0049-posting-batch-publication.md) | 공고 묶음 실행의 허위 완료와 재분석 게시 경합 수정 | ai | 해결 |
| [TS-0050](troubleshooting/0050-ai-test-image-serving-runner.md) | AI 시험 이미지의 공용 실행기 누락 | ai | 완료 |
| [TS-0051](troubleshooting/0051-company-api-proxy-routing.md) | 기업정보 API 프록시 누락으로 인한 인증 오류 | infra | 배포 확인 대기 |
| [TS-0052](troubleshooting/0052-notice-retry-page.md) | 공지 더 보기 실패 재시도의 페이지 중복 | web | 진행 중 |
| [TS-0053](troubleshooting/0053-flyway-migration-renumber-checksum.md) | Flyway 마이그레이션 번호 변경·충돌로 인한 로컬 체크섬 불일치 | api | 해결 |
| [TS-0054](troubleshooting/0054-withdrawal-policy-member-fk.md) | 회원 FK 추가 시 탈퇴 정책 누락으로 CI 테스트 실패 | api | 해결 |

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
| [EXP-0053](experiments/0053-missing-company-source-logos.md) | 누락 기업 출처별 로고 보완 검증 | ai | 완료 (표본) |
| [EXP-0054](experiments/0054-active-company-logo-backfill.md) | 전체 활성 기업 로고 누락 재처리 검증 | ai | 진행 중 |
| [EXP-0057](experiments/0057-posting-extract-8b-seed.md) | 공고 분석 8B 학습 시드 분산 확인 | ai | 완료 |
| [EXP-0058](experiments/0058-company-logo-collection.md) | 공식 홈페이지 기업 로고 자동 확보 검증 | ai | 완료 (로컬) |
| [EXP-0059](experiments/0059-new-posting-logo-refresh.md) | 신규 공고 기업 로고 자동 보완 검증 | ai | 완료 (로컬) |
| [EXP-0060](experiments/0060-posting-employment-logo-preview.md) | 채용형태 원문 복원과 로고 실화면 연결 검증 | ai | 완료 (로컬) |
| [EXP-0061](experiments/0061-employer-homepage-logo-discovery.md) | 신규 기업 홈페이지 기반 로고 자동 연결 검증 | ai | 완료 |
| [EXP-0062](experiments/0062-application-destination-resolution.md) | 공고 지원처 공통 추적과 기존 자료 재검증 | ai | 로컬 검증 |
| [EXP-0063](experiments/0063-application-resolution-followup.md) | 보류 공고의 대체 원문 추적과 접수처 확정 | ai | 로컬 검증 |
| [EXP-0064](experiments/0064-preview-batch-overlay.md) | 공고 목록 미리보기 일괄 보완 응답 개선 | ai | 계획 |
| [EXP-0065](experiments/0065-logo-url-encoding.md) | 기관 로고 주소 인코딩 복구 검증 | ai | 계획 |
| [EXP-0066](experiments/0066-independent-logo-pipeline.md) | 원문 실패와 독립된 로고 자동 보완 검증 | ai | 계획 |
| [EXP-0067](experiments/0067-original-posting-branding.md) | 원본 공고 기업 로고 자동 연결 검증 | ai | 계획 |
| [EXP-0068](experiments/0068-posting-content-refresh-recovery.md) | 상세 원문 지연 후 자동 갱신 복구 검증 | web | 계획 |
| [EXP-0069](experiments/0069-employer-homepage-routing.md) | 누락 기업 홈페이지 자동 발견과 로고 복구 | ai | 계획 |
| [EXP-0070](experiments/0070-posting-list-transfer-latency.md) | 공고 목록 압축 전송과 재조회 지연 개선 | ai | 계획 |
| [EXP-0071](experiments/0071-demoday-branding-preservation.md) | 데모데이 기업 로고 근거 보존 검증 | ai | 계획 |
| [EXP-0072](experiments/0072-posting-tables-development.md) | 중앙 팀 분석 공고 표의 개발 배포 검증 | ai | 완료 |
| [EXP-0073](experiments/0073-home-live-postings.md) | 홈 실제 공고 연결 검증 | web | 완료 (로컬) |
| [EXP-0074](experiments/0074-posting-list-connection-reuse.md) | 공고 목록 갱신 DB 연결 재사용 검증 | ai | 완료 (로컬) |
| [EXP-0075](experiments/0075-desktop-preview-compression-memory.md) | 데스크톱 프리뷰 압축 메모리 완화 비교 | infra | 완료 |
| [EXP-0078](experiments/0078-posting-work-conditions.md) | 팀 모델 근무조건 여섯 항목 확장 검증 | ai | CPU 완료·GPU 생략 |
| [EXP-0079](experiments/0079-posting-qwen-v4-validation.md) | 기본 Qwen3 VL 8B의 개발 공고 전체 항목 검증 | ai | 완료 (대체 실패) |
| [EXP-0081](experiments/0081-posting-h200-v4-validation.md) | H200 팀 8B 모델의 공고 전체 항목 검증 | ai | 완료 (의미 정확도 미충족) |
| [EXP-0082](experiments/0082-posting-v41-semantic-validation.md) | 팀 8B 공고 항목 분류·누락 검증 개선 | ai | 검증 완료 (품질 미충족) |
| [EXP-0083](experiments/0083-posting-field-repair.md) | 팀 8B 근거 연결과 중복 분류 보정 검증 | ai | 표본 검증 완료 (잔여 품질 문제) |
| [EXP-0084](experiments/0084-posting-completeness.md) | 팀 8B 나머지 항목 분류와 누락 보정 검증 | ai | 회귀 표본 검증 완료 |
| [EXP-0085](experiments/0085-posting-gpu-rollout.md) | 공용 GPU 실행기 갱신과 기존 공고 재분석 | ai | 진행 중 |
| [EXP-0150](experiments/0150-posting-extract-8b-soup-gold-weight.md) | 공고 분석 8B 가중치 평균과 정답 가중 학습 | ai | 완료 |
| [EXP-0151](experiments/0151-posting-extract-8b-soup-mix.md) | 공고 분석 8B 정답 가중 모델의 가중치 평균 | ai | 완료 |
| [EXP-0152](experiments/0152-posting-extract-soup5-serve-speed.md) | 공고 분석 후보 soup5의 서비스 처리 속도와 실패 | ai | 완료 |
| [EXP-0153](experiments/0153-posting-extract-registered-start.md) | 공고 분석 고용24 등록일시의 접수 시작 오인 후처리 | ai | 완료 |
| [EXP-0155](experiments/0155-posting-extract-8b-epoch-rank.md) | 공고 분석 8B 학습 반복 횟수와 LoRA rank | ai | 완료 (미채택) |
| [EXP-0156](experiments/0156-posting-extract-job-name-suffix.md) | 공고 분석 직무명의 인원·경력·채용 꼬리 제거 후처리 | ai | 완료 (미채택) |
| [EXP-0157](experiments/0157-cover-letter-ai-generation.md) | 자소서 AI 초안 생성과 첨삭 계약 검증 | ai | 완료 (계약·합성, 실모델 후속) |
| [EXP-0158](experiments/0158-cover-letter-ai-gms-migration.md) | 자소서 AI GMS 전환 계약 검증 | ai | 완료 (계약·회귀, 실모델 후속) |
| [EXP-0159](experiments/0159-posting-extract-8b-less-training.md) | 공고 분석 8B 학습량 조절(1 epoch, lr 5e-5, lr 2e-4) | ai | 완료 (미채택) |
| [EXP-0160](experiments/0160-posting-extract-long-image-limits.md) | 공고 분석 긴 이미지 공고의 입력 타일·출력 한도 확대 | ai | 완료 (채택) |
| [EXP-0161](experiments/0161-dev-site-analysis-coverage.md) | 개발 사이트 공고 분석 커버리지 채우기 | ai | 계획 |
