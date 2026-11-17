# ADR (Architecture Decision Record)

되돌리기 어려운 기술 결정을 **왜** 그렇게 했는지 기록합니다. 나중에 합류한 사람(그리고 AI 도구)이 맥락을 잃지 않게 하는 것이 목적입니다.

이미 병합된 중복 번호는 [중복 기록 번호 참조표](../reference-identifiers.md)에 정리했다. 해당 항목은 번호만 인용하지 않고 제목과 전체 파일명을 함께 확인한다.

## 작성 기준

- 프레임워크·DB·인프라 선택, 모듈 경계, API 공통 규칙처럼 바꾸는 비용이 큰 결정
- 파일명: `NNNN-kebab-case-title.md` (번호는 순서대로 증가)
- 병합 전에 최신 `origin/develop`을 반영하고 번호 중복을 확인합니다. 병렬 브랜치에서 번호가 겹치면 먼저 병합된 ADR을 보존하고, 아직 병합하지 않은 ADR의 번호·목록·본문 참조·링크를 함께 갱신합니다.
- [템플릿](0000-template.md)을 복사해서 작성
- 결정을 바꿀 때는 기존 ADR을 수정하지 않고 새 ADR을 쓴 뒤, 기존 ADR 상태를 `대체됨 (ADR-NNNN)`으로 바꿉니다.

## 목록

| 번호 | 제목 | 상태 |
| --- | --- | --- |

| [0001](0001-monorepo-structure.md) | 모노레포 디렉터리 구조 | 제안 (`services/runner` 추가는 ADR-0011) |
| [0002](0002-web-frontend-stack.md) | 웹 프론트엔드 기술 스택 | 승인 |
| [0003](0003-initial-implementation-baseline.md) | 초기 데스크톱과 서버 구현 기준 | 승인 (인프라 ADR-0004, DB ADR-0006, 개인 저장 경계 ADR-0007, 데스크톱 우선 구현 ADR-0010, 인증 ADR-0014, CI/CD ADR-0015로 일부 대체) |
| [0004](0004-ssafy-provided-infrastructure.md) | SSAFY 제공 서버 사용과 추가 지출 제한 | 승인 |
| [0005](0005-system-communication-boundaries.md) | 시스템 모듈과 통신 경계 | 승인 (개인 저장·실행 경계 ADR-0007, PC 실행기 배치 ADR-0010으로 일부 대체) |
| [0006](0006-mysql-database.md) | 데이터베이스로 MySQL 선택 | 승인 (개인 원본 제외 범위 ADR-0007로 대체) |
| [0007](0007-central-storage-and-pc-execution.md) | 중앙 개인 자료 저장과 PC 실행 경계 | 승인 (PC 실행 경계 ADR-0010으로 일부 대체) |
| [0008](0008-job-posting-collector.md) | 공고 수집기와 AI 서버 초기 구성 | 제안 |
| [0009](0009-collector-shared-mysql.md) | 수집 결과를 공유 MySQL 수집기 전용 표로 공유 | 제안 |
| [0010](0010-web-first-server-auto-apply.md) | 웹 우선 구현과 서버 자동 지원 실행 | 대체됨 (ADR-0054; 웹 제공·개인 자동화 실행 위치) |
| [0011](0011-runner-service.md) | 자동 지원 실행기 서비스 분리 | 승인 (실행 호스트·채널은 ADR-0054로 일부 대체) |
| [0012](0012-site-session-storage.md) | 채용 사이트 세션 저장 매체 | 승인 (세션 보관 위치는 ADR-0054로 일부 대체) |
| [0013](0013-posting-hybrid-semantic-search.md) | 공고 검색에 오픈소스 임베딩 하이브리드 검색 도입 | 제안 |
| [0014](0014-local-email-password-authentication.md) | 자체 이메일 비밀번호 우선 구현과 Google 로그인 후속 추가 | 승인 |
| [0015](0015-jenkins-dev-prod-cicd.md) | Jenkins 기반 개발·운영 자동 배포 | 승인 (개발 DB 배치는 ADR-0016, 팀원 승인 의무는 ADR-0058로 일부 대체) |
| [0016](0016-ec2-development-mysql.md) | EC2 개발 전용 MySQL과 운영 DB 분리 | 대체됨 (ADR-0018, 팀원 승인 규칙 언급은 ADR-0058) |
| [0017](0017-mattermost-deployment-notifications.md) | Mattermost 배포 결과 알림 | 승인 |
| [0018](0018-database-snapshot-promotion.md) | 개발 DB 스냅샷의 운영 자동 반영 | 승인 |
| [0019](0019-fsc-company-information.md) | 금융위원회 기업기본정보 API 연동 | 승인 |
| [0020](0020-h200-bf16-lora-first.md) | H200 단일 GPU의 BF16 LoRA 우선 학습 | 제안 (최초 과제 가설 일부 대체됨: ADR-0025) |
| [0021](0021-grounded-retrieval-model-evaluation.md) | 근거 검색과 생성 분리 및 검색 모델 비교 | 제안 |
| [0022](0022-ai-data-evaluation-gates.md) | AI 데이터 분할과 모델 채택 평가 기준 | 제안 (첫 과제의 데이터 구성 일부 대체됨: ADR-0025) |
| [0023](0023-ai-data-sourcing-freshness.md) | AI 데이터 확보와 최신성 및 수량 판단 기준 | 제안 |
| [0024](0024-task-adapters-and-inference-artifacts.md) | 기능별 순차 학습과 추론 산출물 관리 | 제안 (첨삭 우선 가설 일부 대체됨: ADR-0025) |
| [0025](0025-evidence-grounded-extraction-first.md) | 원문 정답을 검증할 수 있는 추출 과제 우선 | 제안 |
| [0026](0026-application-discovery-and-profile-reuse.md) | 작성 전 지원 양식 탐색과 저장 이력 자동 재사용 | 제안 |
| [0027](0027-application-workspace-and-form-versions.md) | 공고별 지원 작업과 양식 버전을 중심으로 기능 연결 | 제안 |
| [0028](0028-ai-assisted-posting-collection.md) | 공고 수집에 AI 탐색과 근거 기반 구조화 연결 | 제안 |
| [0029](0029-collection-baseline-model-runtime.md) | AI 공고 수집의 무학습 기준선과 모델 실행 경계 | 부분 대체됨 (ADR-0031), 나머지 제안 |
| [0030](0030-collection-data-and-training-gates.md) | 공고 수집 정답 데이터와 조건부 학습 채택 기준 | 부분 대체됨 (ADR-0031), 나머지 제안 |
| [0031](0031-posting-extraction-teacher-integration.md) | 교사 라벨 후보와 독립 정답을 분리한 공고 추출 통합 | 제안 |
| [0032](0032-external-teacher-label-policy.md) | 외부 교사 모델의 조건부 비교와 학습 이용 경계 | 제안 |
| [0033](0033-real-pilot-input-reservation.md) | 실제 업로드 pilot의 공통 입력과 개발 그룹 예약 | 제안 |
| [0034](0034-agent-reviewed-pilot-benchmark.md) | 에이전트 원문 검수 기반 pilot 추론 비교와 잠정 평가 | 승인 (pilot 실행 범위; 모델 채택 미정) |
| [0035](0035-extraction-candidate-gate.md) | 추출 형식 통과와 최소 내용 후보 분리 | 제안 |
| [0036](0036-jobis-generation-model-candidates.md) | Jobis 생성 모델 후보와 역할 선정 | 제안 |
| [0037](0037-posting-model-service-boundary.md) | 공고 모델과 서비스 통합의 작업 경계 분리 | 제안 (개인별 고정 배정은 ADR-0066으로 대체됨) |
| [0038](0038-v3-cpu-intake-provenance.md) | v3 결과의 CPU 검증과 실행 근거 분리 | 제안 |
| [0039](0039-v3-handoff-preflight.md) | v3 인계 자료의 CPU 검수와 저장 경계 분리 | 제안 |
| [0040](0040-service-quality-acceptance.md) | 서비스 품질 판정과 모델 채점 실행 분리 | 제안 |
| [0041](0041-unbound-handoff-review.md) | 원장 없는 인계 자료의 검수 전용 경로 분리 | 제안 |
| [0042](0042-explicit-condition-recommendation.md) | 명시 조건 추천의 CPU 소비와 서비스 인증 경계 분리 | 제안 |
| [0043](0043-form-preflight-boundary.md) | 실제 양식 관찰의 CPU 사전검사와 초안 재확인 경계 | 제안 |
| [0044](0044-field-mapping-review-boundary.md) | 지원 필드 매핑의 자료 권한과 검토 제안 경계 | 제안 |
| [0045](0045-posting-extraction-central-link.md) | 공고 추출 결과의 중앙 연결 방식 | 제안 |
| [0046](0046-ec2-development-collection-operation.md) | EC2 개발 공고 공급의 단일 실행과 운영 상태 분리 | 제안 (상시 공급은 사용자 요청) |
| [0047](0047-google-oidc-login.md) | Google OIDC 로그인과 명시적 계정 연결 | 승인 |
| [0048](0048-posting-delivery-refresh.md) | 원문 조회와 수집 대기 분리 | 제안 |
| [0049](0049-posting-extract-4b-distilled-candidate.md) | 공고 추출 서비스 후보로 v3.2 입력·v3.3 후처리와 4B 증류 모델 선정 (v3.4 후처리 반영) | 대체됨 (ADR-0074) |
| [0050](0050-collector-error-recovery.md) | 수집 오류 분류와 제한 재검증 | 제안 |
| [0051](0051-public-application-form-observation.md) | 실제 지원 양식 관찰과 중앙 저장 인계 경계 | 제안 |
| [0052](0052-automatic-form-check.md) | 요청 기반 실제 지원 양식 자동 확인 | 제안 |
| [0053](0053-authenticated-form-binding.md) | 인증 양식 관찰과 중앙 직무 연결의 신뢰 경계 | 제안 (서버 원격 화면·수동 관찰 기본 흐름은 ADR-0054로 대체) |
| [0054](0054-web-linked-local-application-runner.md) | 웹 연동 PC 앱의 문항 조회와 지원서 임시 저장 | 승인 |
| [0055](0055-central-analysis-read.md) | 중앙 MySQL 추출 결과의 읽기 전용 조회 | 승인 |
| [0056](0056-public-form-providers.md) | 공개 지원 양식 수집의 플랫폼 분기와 확인 범위 유지 | 승인 |
| [0057](0057-favorites-notifications.md) | 계정별 즐겨찾기와 마감 알림 저장 경계 | 제안 |
| [0058](0058-optional-peer-approval.md) | MR 팀원 승인 의무 폐지 | 승인 |
| [0059](0059-lg-local-question-preview.md) | LG 분야별 PC 문항 조회와 비공개 저장 | 승인 |
| [0060](0060-career-materials-private-storage.md) | 이력 첨부자료의 비공개 파일 저장과 불변 버전 관리 | 승인 |
| [0061](0061-lg-authenticated-question-metadata.md) | LG 인증 문항 메타데이터의 직무 귀속과 비공개 투영 | 승인 |
| [0062](0062-pc-question-device-execution.md) | 웹 요청 기반 PC 문항 작업과 기기 세션 보호 | 승인 |
| [0063](0063-posting-recommendation-api.md) | 맞춤 공고 추천의 무상태 AI 추천 API와 순위 방식 | 제안 |
| [0064](0064-background-question-auth-window.md) | PC 문항 수집의 백그라운드 실행과 인증창 분리 | 승인 |
| [0065](0065-recommendation-llm-rerank-gpu.md) | 맞춤 추천 AI 재순위의 GPU 연결 방식 | 대체됨 (ADR-0156) |
| [0066](0066-self-selected-work.md) | 고정 담당 폐지와 Jira 기반 자율 업무 선택 | 승인 |
| [0067](0067-question-navigation-evaluation.md) | 다중 사이트 문항 탐색과 근거 기반 모델 평가 | 승인 |
| [0068](0068-verified-browser-demonstrations.md) | 검증된 브라우저 시연의 학습 자료 구성 | 승인 |
| [0075](0075-workflow-data-sufficiency.md) | 다중 기업 수집 자료의 충분성 판정과 분할 기준 | 제안 |
| [0076](0076-outcome-pilot-model-selection.md) | 과제별 다중 모델 비교와 LoRA 파일럿 | 승인 (4B/8B 비교, 최종 모델 미정) |
| [ADR-0086 · autonomous-browser-data](0086-autonomous-browser-data.md) | 자율 수집용 공개 조작 자료와 로컬 폼 선택 | 승인 (GPU 조건 ADR-0079·주 경로 ADR-0080 부분 대체) |
| [0078](0078-outcome-verified-application-dataset.md) | 결과 검증 중심 지원 업무 학습 자료 구성 | 승인 |
| [0079](0079-shared-gpu-training-budget.md) | 명시적 메모리 예산의 GPU 공유 학습 | 승인 |
| [0080](0080-dom-first-form-agent-review.md) | 범용 폼 에이전트의 DOM 우선 결합 | 승인 (기준선 구현, 제품 완료 아님) |
| [0081](0081-semantic-selection-boundary.md) | DOM 의미 선택과 실행 권한의 분리 | 승인 |
| [0082](0082-scoped-form-flow.md) | 지원 대상과 반복 행에 묶인 자료 실행 | 승인 |
| [0083](0083-heldout-form-model-evaluation.md) | 미학습 양식의 고정 모델 완주 평가 | 승인 |
| [ADR-0087 · short-material-references](0087-short-material-references.md) | 자료 선택의 짧은 참조와 회귀 기준 | 제안 |
| [ADR-0085 · prospective-lora-comparison](0085-prospective-lora-comparison.md) | 선고정 평가와 동일 예산 LoRA 비교 | 제안 |
| [0069](0069-work-log-records.md) | 작업 일지와 실행 로그의 저장소 기록 | 승인 |
| [0070](0070-desktop-preview-ci.md) | Jenkins의 데스크톱 시험 앱 자동 버전과 게시 | 일부 대체됨 (ADR-0178) |
| [0071](0071-account-security-and-withdrawal.md) | 계정 보안 후속 처리와 탈퇴 삭제 경계 | 제안 |
| [0072](0072-admin-account-and-area.md) | 관리자 계정 발급과 관리자 영역 분리 | 승인 (권한 회수 방식은 ADR-0090으로 일부 대체) |
| [0073](0073-inquiry-conversation.md) | 문의 대화 방식과 종료·보관 규칙 | 승인 (2026-11-04 보관 30일 확정·답변 알림, 2026-11-05 탈퇴 회원 문의 정리 추가 기록) |
| [0074](0074-posting-extract-serve-8b.md) | 공고 분석 서비스 모델을 8B 정답 500건 학습 모델로 교체 | 승인 |
| [0077](0077-posting-tables-development.md) | 중앙 팀 분석 결과의 공고 표 개발 배포 | 승인 |
| [0084](0084-posting-work-conditions.md) | 팀 공고 모델 근무조건 출력 계약 확장 | 승인 |
| [ADR-0088 · integrated-desktop-automation](0088-integrated-desktop-automation.md) | 웹 포함 앱의 자동지원 연결과 출시 검증 기준 | 승인 (출시 미완료) |
| [ADR-0089 · central-approved-materials](0089-central-approved-materials.md) | 중앙 답변 원본과 자동입력 승인 버전 연결 | 제안 |
| [ADR-0090 · pc-input-job-lifecycle](0090-pc-input-job-lifecycle.md) | PC 입력 작업의 단일 실행과 중단 상태 관리 | 부분 대체 제안 (0094) |
| [ADR-0091 · application-profile-references](0091-application-profile-references.md) | 지원 이력의 버전과 항목별 원문 참조 | 제안 |
| [0092](0092-approved-select-options.md) | 지원 선택지는 표시 원문으로 일치 확인 | 제안 |
| [0093](0093-approved-radio-group.md) | 라디오 항목을 실제 HTML 그룹 단위로 승인 | 제안 |
| [0094](0094-conditional-input-rounds.md) | 조건부 문항은 같은 PC 세션에서 새 승인으로 연결 | 제안 |
| [0095](0095-db-session-csrf-lifecycle.md) | DB 로그인 세션의 CSRF 갱신 시점 분리 | 제안 |
| [0096](0096-input-site-session-scope.md) | 지원 입력 세션을 회원·기기·사이트 범위로 복원 | 제안 |
| [0097](0097-input-auth-resume.md) | 지원 입력의 로그인 대기와 백그라운드 복귀 | 부분 대체 제안 (ADR-0179), 나머지 제안 |
| [0098](0098-input-next-step.md) | 다단계 양식 이동을 관찰한 버튼과 승인에 연결 | 제안 |
| [0099](0099-material-match-suggestion.md) | 자료 매칭 모델의 제안과 실행 승인을 분리 | 제안 |
| [0100](0100-material-order-consistency.md) | 자료 순서 교차 확인과 선택 보류 | 제안 |
| [0101](0101-input-repeat-row.md) | 반복 이력 추가를 관찰과 별도 승인에 연결 | 제안 |
| [0102](0102-draft-save-readback.md) | 임시저장은 한 번 실행하고 새 조회로 검증 | 제안 |
| [0103](0103-central-draft-approval.md) | 입력 승인과 사이트 임시저장 승인을 분리 | 제안 |
| [0104](0104-explicit-hidden-file-surface.md) | 숨긴 첨부칸의 표시 라벨 검증 | 제안 |
| [0105](0105-single-group-text-label.md) | 단일 문항 그룹의 표시 라벨 연결 | 제안 |
| [0106](0106-live-form-model-verification.md) | 실제 지원 양식의 모델 연결과 임시저장 검증 | 제안 |
| [0107](0107-bounded-site-transfer.md) | 지원서 업로드와 저장 증거 수준 분리 | 제안 |
| [0108](0108-receipt-only-recovery.md) | 임시저장 결과만 재전송하는 재시작 복구 | 제안 |
| [0109](0109-mrs-approved-step-save.md) | MRS2 단계별 승인 저장과 미지원 항목 분리 | 제안 |
| [0110](0110-mrs-complex-history.md) | MRS 복합 이력의 필드별 승인과 구조 검증 | 승인 |
| [0111](0111-draft-readonly-recheck.md) | 기존 저장 작업의 읽기 전용 재조회와 상태 정정 | 승인 |
| [0112](0112-mrs-photo-step-boundary.md) | MRS 사진 원본 보존과 저장 확인 후 단계 이동 | 제안 |
| [0113](0113-verified-step-continuation.md) | 검증된 단계 저장에서만 다음 입력 작업 연결 | 제안 |
| [0114](0114-fairy-approved-draft.md) | Fairy 지원서의 단계별 승인 저장 연결 | 제안 |
| [0115](0115-interrupted-input-draft-recovery.md) | 중단 입력 원본을 분리한 승인 저장 복구 | 제안 |
| [0116](0116-search-selection-draft-proof.md) | 검색 선택 코드의 저장 승인과 재조회 검증 | 제안 |
| [0117](0117-recovered-selection-pending-files.md) | 검색 선택 복구와 미전송 첨부 분리 | 제안 |
| [0118](0118-model-driven-dom-actions.md) | 모델 주도 DOM 행동과 공통 실행기 비교 | 승인 |
| [0119](0119-generic-input-program-scope.md) | 범용 입력 프로그램의 자료 범위 승인 | 제안 |
| [0120](0120-shared-action-observation-and-replay.md) | 제품 관찰 공통화와 복합 행동 혼합 학습 | 제안 |
| [0121](0121-generic-search-and-file-set.md) | 범용 검색 선택과 승인 파일 집합의 실행 경계 | 제안 |
| [0122](0122-generic-action-readonly-recovery.md) | 범용 입력 중단 작업의 읽기 재조회 분리 | 제안 |
| [0123](0123-bounded-save-feedback.md) | 저장 전 검증의 제한된 모델 재판단 | 제안 |
| [0124](0124-observed-form-save-readiness.md) | 전체 처리 대상의 미확인 상태에서 최종 임시저장 차단 | 제안 |
| [0125](0125-live-session-same-job-resume.md) | 살아 있는 미저장 세션의 동일 작업 재개 | 보류 시간 정책 대체 (0138) |
| [0126](0126-model-observation-format-binding.md) | 모델별 관찰 직렬화의 검증된 선택 적용 | 제안 |
| [0127](0127-native-form-draft-evidence.md) | 중립 주소 임시저장의 폼과 요청 결합 검증 | 제안 |
| [0128](0128-whole-material-candidate-budget.md) | 자료 선택의 전체 후보 비교와 토큰 한도 검증 | 제안 |
| [0129](0129-action-material-checkpoint-composition.md) | 행동 판단과 자료 선택 체크포인트의 분리 검증 | 제안 |
| [0130](0130-repeated-profile-source-binding.md) | 반복 이력의 원본 묶음과 DOM 범위 연결 | 제안 |
| [0131](0131-conditional-field-inactivity-evidence.md) | 조건부 항목의 비활성 증거와 입력 완료 분리 | 제안 |
| [0132](0132-chromium-redirect-guard.md) | Chromium 리디렉션의 요청·응답별 승인 경계 | 제안 |
| [0133](0133-source-record-allocation.md) | 반복 이력 원본 묶음 배정과 승인 표시순서 | 승인 |
| [0134](0134-bound-profile-exact-field-match.md) | 승인 이력 묶음의 정확한 항목명 우선 연결 | 제안 |
| [0135](0135-occupied-source-group-preservation.md) | 기존 반복 카드의 원본 보존 후 빈 카드 배정 | 제안 |
| [0136](0136-verified-scope-draft-phase.md) | 확인된 입력 범위의 임시저장 판단 단계 분리 | 제안 |
| [0137](0137-generic-site-protocol-evidence.md) | 범용 판단과 사이트 저장 증거의 어댑터 연결 | 제안 |
| [0138](0138-unsaved-view-retention-authorization.md) | 미저장 화면 보존과 쓰기 권한 만료 분리 | 승인 |
| [0139](0139-verified-pending-selection.md) | 확인된 진행 상태에 따른 남은 선택 단계 분리 | 제안 |
| [0140](0140-prior-transfer-draft-recovery.md) | 중단된 전송 증거의 새 승인과 임시저장 복구 | 제안 |
| [0141](0141-language-proof-purpose.md) | 어학 성적표의 명시적 파일 목적 분리 | 제안 |
| [ADR-0085 · signup-email-verification](0085-signup-email-verification.md) | 회원가입 전 이메일 소유 확인 | 승인 |
| [ADR-0086 · cover-letter-openai-gpt-5-4-mini](0086-cover-letter-openai-gpt-5-4-mini.md) | 자소서 생성에 OpenAI GPT-5.4 mini 사용 | 대체됨 (ADR-0091) |
| [ADR-0087 · member-sanctions](0087-member-sanctions.md) | 회원 제재 종류·이력과 기간 정지 자동 해제 | 승인 |
| [ADR-0088 · privacy-access-log](0088-privacy-access-log.md) | 관리자 개인정보 조회 기록 분리·보관·점검 | 승인 |
| [ADR-0089 · member-identity-and-find-email](0089-member-identity-and-find-email.md) | 가입 이름·휴대폰 번호 수집과 아이디(이메일) 찾기 | 승인 |
| [ADR-0090 · admin-levels-and-revocation](0090-admin-levels-and-revocation.md) | 관리자 권한 단계와 관리자 계정 해지 | 승인 |
| [ADR-0091 · cover-letter-ai-ssafy-gms](0091-cover-letter-ai-ssafy-gms.md) | 자소서 AI 호출을 SSAFY GMS로 전환 | 대체됨 (ADR-0176) |
| [0142](0142-service-integration-migration-history.md) | 서비스 통합에서 기존 마이그레이션 이력 보존 | 제안 |
| [0143](0143-authenticated-gpu-outbound-relay.md) | 개발 서비스와 GPU의 외향 인증 추론 연결 | 제안 |
| [0144](0144-question-cache-and-local-login.md) | 지원 문항의 DB 우선 재사용과 PC 로그인 경계 | 승인 |
| [0145](0145-generic-question-model-and-local-preview.md) | 범용 모델의 읽기 전용 문항 수집과 PC 화면 확인 | 승인 |
| [0146](0146-live-browser-handoff.md) | 동일 작업 브라우저의 사용자 조작 전환 | 승인 |
| [0147](0147-nl-recommend-gpu-worker.md) | 자연어 추천 질의의 GPU 모델 해석 연결 | 승인 |
| [0148](0148-daily-posting-analysis-gpu-queue.md) | 개발 공고의 매일 GPU 분석 대기열과 로컬 결과 저장 | 승인 |
| [0149](0149-membership-test-payment.md) | 멤버십 등급별 AI 한도와 토스페이먼츠 테스트 결제 | 부분 대체 (ADR-0157) |
| [0149 · generic-entry-popup-navigation](0149-generic-entry-popup-navigation.md) | 입력 전 새 창 지원 양식의 제한된 진입 처리 | 제안 |
| [0150](0150-mrs-existing-draft-auth-continuation.md) | 기존 지원서 읽기 확인 후 인증 진입 연결 | 제안 |
| [0151](0151-personal-required-material-budget.md) | 누락된 지원 기본정보의 중앙 보관과 승인 자료 총량 | 승인 |
| [0152](0152-generic-mrs-protocol.md) | 범용 입력 실행기와 MRS 저장 프로토콜 연결 | 제안 |
| [0153](0153-optional-review-draft-preservation.md) | 빈 선택 항목 검토와 초안 보존의 분리 | 제안 |
| [0154](0154-saved-stage-read-only-navigation.md) | 저장 완료 단계의 읽기 전용 이동 | 제안 |
| [0155](0155-choice-only-source-allocation.md) | 선택값만 있는 카드와 원본 이력 식별의 분리 | 제안 |
| [0156](0156-recommend-gpu-rerank-worker.md) | AI 정밀 추천 재순위의 GPU 작업자 연결 | 승인 (순위 모델은 ADR-0158) |
| [0157](0157-ai-usage-count-model-called-failures.md) | 자소서 AI 하루 사용량에 모델 호출 후 실패 포함 | 승인 |
| [0157 · develop-demo-material-boundary](0157-develop-demo-material-boundary.md) | 개발 계정 데모 이력의 실지원서 검증 범위 | 승인 |
| [0158](0158-rerank-distilled-ranker-split.md) | AI 정밀 추천의 순위는 증류 리랭커, 설명은 8B로 분리 | 승인 |
| [0158 · paused-form-manual-handoff](0158-paused-form-manual-handoff.md) | 중단된 지원서 화면의 수동 확인과 명시적 재개 분리 | 제안 |
| [0159](0159-desktop-app-frame-and-companion.md) | 데스크톱 앱 화면 구조와 진행 알림 상주 방식 | 승인 |
| [0160](0160-gpu-model-keepalive.md) | GPU 모델 감독기·작업자의 자동 재시작 | 승인 |
| [0161](0161-app-google-login-system-browser.md) | PC 앱의 구글 로그인을 시스템 브라우저와 일회용 코드로 연결 | 대체됨 (ADR-0168) |
| [0162](0162-app-only-work-web-download.md) | 작업은 PC 앱에서만 하고 웹은 앱 다운로드를 안내 | 승인 |
| [0163](0163-pii-column-encryption.md) | 개인정보 컬럼 암호화와 키 관리 | 승인 |
| [0164](0164-login-failure-response-and-ip-limit.md) | 가입 여부를 드러내지 않는 로그인·가입 응답과 접속 주소 기준 로그인 제한 | 승인 |
| [0165](0165-pii-encryption-content-scope.md) | 개인정보 암호화 대상을 문의·자소서·경험 본문과 문의 첨부로 확대 | 승인 |
| [0166](0166-dev-deploy-before-verify.md) | 개발 배포의 선배포·후검사 전환 | 일부 대체됨 (ADR-0178) |
| [0167](0167-pc-request-guard-submit-only.md) | PC 자동 입력 요청 검사를 제출만 막기로 전환 | 승인 (ADR-0054·0080의 요청 본문 건별 대조 범위를 좁힘) |
| [0168](0168-desktop-google-oauth-system-browser.md) | PC 앱 Google OAuth 시스템 브라우저 전환 | 대체됨 (ADR-0169의 client secret 패키징 결정) |
| [0169](0169-desktop-oauth-code-exchange-credential.md) | 데스크톱 OAuth 코드 교환 값 패키징 | 승인 |
| [0170](0170-visible-work-window-and-pet-input.md) | 자동 입력 작업 창 상시 표시와 확인 필요 항목의 말풍선 입력 | 승인 |
| [0171](0171-photo-auto-crop-and-optional-skip.md) | 증명사진 자동 자르기와 이력에 없는 선택 항목 생략 | 승인 |
| [0172](0172-input-job-approval-60-minutes.md) | 자동 입력 작업 승인 시간 60분으로 연장 | 승인 |
| [0173](0173-readback-mismatch-continue.md) | 저장 후 대조 불일치 시 승인 칸이 맞으면 확인 필요로 남기고 계속 진행 | 승인 |
| [0174](0174-collector-public-network-boundary.md) | 수집 HTTP와 브라우저의 공인 IP 연결 경계 | 제안 |
| [0175](0175-ci-artifact-retention.md) | 실행·롤백 버전 보존과 빌드 파일 보관 상한 | 승인 |
| [0176](0176-cover-letter-gpt-6-1-sol-responses.md) | 자소서 AI를 GPT-6.1 Sol Responses API로 전환 | 승인 |
| [0177](0177-verified-documentation-deploy-skip.md) | 개발 문서 변경의 전체 검증 기준 배포 생략 | 대체됨 (ADR-0178) |
| [0178](0178-cicd-post-deploy-and-desktop-inputs.md) | 배포와 후속 검증 분리 및 앱 입력 기준 재사용 | 승인 |
| [0179](0179-hanwha-manual-authentication.md) | 한화인 수동 소셜 인증과 API 세션 전달 범위 | 제안 |
