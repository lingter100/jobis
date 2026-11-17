# 작업 기록

트러블슈팅과 실험을 그때그때 남겨 포트폴리오·발표·논문의 근거로 쓴다. 작성 규칙은 [트러블슈팅·실험 기록 규칙](../conventions/engineering-records.md)을 따른다.

새 기록: `sh scripts/new-record.sh troubleshooting|experiment "제목" kebab-slug`

작업 일지: [`worklog/`](worklog/README.md)에 날짜별로 남긴다. `sh scripts/worklog.sh <작성자> "<내용>"`

이미 병합된 동일 EXP·TS 번호는 [중복 기록 번호 참조표](../reference-identifiers.md)로 구분한다. 과거 결과·문서 경로는 보존하며, 목록의 파일명과 제목을 함께 인용한다.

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
| [TS-0047 · attachment-save-readback](troubleshooting/0047-attachment-save-readback.md) | 업로드 성공 응답과 실제 저장 첨부 불일치 | ai | 해결 |
| [TS-0048 · miniwob-calendar-observation](troubleshooting/0048-miniwob-calendar-observation.md) | 달력 애니메이션으로 인한 행동 재실행 오판 | ai | 해결 |
| [TS-0049 · dom-action-contract](troubleshooting/0049-dom-action-contract.md) | DOM 행동 계약과 편집기 재조회 보완 | ai | 완료 (실행 계약) |
| [TS-0050 · semantic-selection-failure](troubleshooting/0050-semantic-selection-failure.md) | 구조화 출력과 의미 대응 오답 분리 | ai | 완료 (원인 범위·계약 보완) |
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
| [TS-0051 · integrated-app-auth-smoke](troubleshooting/0051-integrated-app-auth-smoke.md) | 웹 포함 앱의 실제 인증 검증 안정화 | desktop | 해결 (패키지 검증) |
| [TS-0052 · csrf-read-rotation](troubleshooting/0052-csrf-read-rotation.md) | 로그인 상태 조회 중 CSRF 토큰 변경으로 승인 요청 실패 | api | 해결 확인 (배포 전) |
| [TS-0053 · draft-write-redirect](troubleshooting/0053-draft-write-redirect.md) | 저장 요청 리다이렉트와 라우팅 검증 범위 | desktop | 해결 |
| [TS-0054 · draft-mysql-datetime](troubleshooting/0054-draft-mysql-datetime.md) | MySQL 날짜 반환형 차이로 저장 준비 목록 실패 | api | 해결 |
| [TS-0055 · custom-input-surface-role](troubleshooting/0055-custom-input-surface-role.md) | 커스텀 입력칸의 표시와 역할 오인 | desktop | 해결 (날짜·명시적 파일 라벨 범위) |
| [TS-0056](troubleshooting/0056-broken-group-label.md) | 로그인 양식의 끊긴 라벨 연결로 인한 문항 누락 | desktop | 해결 (단일 textarea 그룹) |
| [TS-0057](troubleshooting/0057-autoever-transfer.md) | 서버 액션 응답과 첨부 저장 검증 | desktop | 해결 (단일 양식) |
| [TS-0058](troubleshooting/0058-mrs-state-transition-verification.md) | MRS 저장 식별자와 업로드 요소 제거에 따른 확인 실패 | desktop | 진행 중 |
| [TS-0059](troubleshooting/0059-mrs-complex-surface.md) | MRS 반복 이력 제목 변화와 사전 조회 차단 | desktop | 해결 (복구 화면은 후속) |
| [TS-0060](troubleshooting/0060-draft-recheck-datetime.md) | MySQL 날짜 반환 차이로 재조회 접수 실패 | api | 해결 |
| [TS-0061](troubleshooting/0061-mrs-photo-session-boundary.md) | MRS 사진 표시 주소와 저장 인증의 분리 | desktop | 미해결 (저장 인증 복구 대기) |
| [TS-0062](troubleshooting/0062-fairy-draft-recovery.md) | Fairy 저장 메타데이터 차이와 미전송 요청 복구 | desktop | 완료 (확인한 차이·미전송 복구) |
| [TS-0063](troubleshooting/0063-conditional-selection-proof.md) | 조건부 재관찰에서 검색 선택 증거 덮어쓰기 | desktop | 완료 |
| [TS-0064](troubleshooting/0064-partial-input-interruption.md) | 부분 입력 중단의 증거 보존과 검색 진단 | desktop | 미해결 |
| [TS-0065](troubleshooting/0065-isolated-protected-key-recovery.md) | 시험 앱 보호 키 불일치와 원본 보존 복구 | desktop | 우회 완료 (원인 미확정) |
| [TS-0066](troubleshooting/0066-fairy-certificate-autofill.md) | 자격증 자동 채움과 첨부 안내 누락 | desktop | 진행 중 |
| [TS-0067](troubleshooting/0067-action-evaluation-transport.md) | 행동 평가 연결 지연과 미완료 재개 | ai | 완료 — 재개 검증, 속도 개선 후속 |
| [TS-0068](troubleshooting/0068-generic-action-mysql-collation.md) | 실제 MySQL에서 범용 실행 원장 외래 키 생성 실패 | api | 해결 |
| [TS-0069](troubleshooting/0069-generic-action-http-body.md) | 내부 AI 요청의 h2c 업그레이드로 본문 유실 | api | 해결 — 전송·계약 검증 |
| [TS-0070](troubleshooting/0070-packaged-draft-polling.md) | 패키지 초안 조회 타이머 누적 | web | 완료 |
| [TS-0071](troubleshooting/0071-check-rerender-readback.md) | 체크 입력 뒤 DOM 교체의 재조회 실패 | ai | 완료 |
| [TS-0072](troubleshooting/0072-vllm-concurrent-profile-interference.md) | 동시 모델 기동의 GPU 메모리 측정 간섭 | ai | 진행 중 |
| [TS-0073](troubleshooting/0073-mind2web-positive-target-loss.md) | Mind2Web 공식 복수 정답 손실과 복구 | ai | 완료 |
| [TS-0074](troubleshooting/0074-chromium-redirect-policy-boundary.md) | 브라우저 리디렉션이 요청 승인 경계를 우회하던 문제 | desktop | 완료 |
| [TS-0075](troubleshooting/0075-packaged-live-hold-read-failure.md) | 통신 단절 중 시험 도구의 미저장 앱 종료 | desktop | 진행 중 |
| [TS-0076](troubleshooting/0076-combobox-query-resume-state.md) | 학교 검색어 ACK를 선택 완료로 오해한 재개 거절 | desktop | 해결 (재개 경계) |
| [TS-0077](troubleshooting/0077-real-form-matching-paused-session.md) | 실제 양식 자료 선택 중단과 미저장 세션 종료 | desktop | 소스 보완 확인 · 실제 후속 대기 |
| [TS-0046](troubleshooting/0046-desktop-preview-7zip-memory.md) | 정적 이미지 증가 후 데스크톱 프리뷰 7za 강제 종료 | infra | 해결 |
| [TS-0047 · local-qwen-json-evidence](troubleshooting/0047-local-qwen-json-evidence.md) | 로컬 JSON 제약과 공고 근거 계약 실패 구분 | ai | 원인 확인 |
| [TS-0048 · posting-semantic-validation](troubleshooting/0048-posting-semantic-validation.md) | 공고 근거 검사에서 분류 오류·누락 통과 수정 | ai | 검증 로직 수정 완료 |
| [TS-0049 · posting-batch-publication](troubleshooting/0049-posting-batch-publication.md) | 공고 묶음 실행의 허위 완료와 재분석 게시 경합 수정 | ai | 해결 |
| [TS-0050 · ai-test-image-serving-runner](troubleshooting/0050-ai-test-image-serving-runner.md) | AI 시험 이미지의 공용 실행기 누락 | ai | 완료 |
| [TS-0051 · company-api-proxy-routing](troubleshooting/0051-company-api-proxy-routing.md) | 기업정보 API 프록시 누락으로 인한 인증 오류 | infra | 배포 확인 대기 |
| [TS-0052 · notice-retry-page](troubleshooting/0052-notice-retry-page.md) | 공지 더 보기 실패 재시도의 페이지 중복 | web | 진행 중 |
| [TS-0053 · flyway-migration-renumber-checksum](troubleshooting/0053-flyway-migration-renumber-checksum.md) | Flyway 마이그레이션 번호 변경·충돌로 인한 로컬 체크섬 불일치 | api | 해결 |
| [TS-0054 · withdrawal-policy-member-fk](troubleshooting/0054-withdrawal-policy-member-fk.md) | 회원 FK 추가 시 탈퇴 정책 누락으로 CI 테스트 실패 | api | 해결 |
| [TS-0055 · cover-letter-ai-error-feedback](troubleshooting/0055-cover-letter-ai-error-feedback.md) | 자소서 AI 실패 원인 피드백 누락 | api | 해결 |
| [TS-0078](troubleshooting/0078-automation-rollout-regressions.md) | 자동입력 통합 배포 회귀 보완 | web | 진행 중 |
| [TS-0079](troubleshooting/0079-generic-question-schema-dom.md) | 문항 모델 스키마 호환성과 일반 양식 원문 연결 보완 | ai | 해결 |
| [TS-0080](troubleshooting/0080-cover-letter-ai-exception-misclassification.md) | 자소서 AI 내부 예외의 요청 검증 오류 오분류 | ai | 해결 |
| [TS-0081](troubleshooting/0081-live-browser-foreground-return.md) | 실제 창 복귀와 자동 클릭의 포커스 차이 | desktop | 해결 |
| [TS-0082](troubleshooting/0082-cover-letter-ai-h2c-body-loss.md) | 자소서 AI h2c 첫 요청 본문 손실 | api | 해결 |
| [TS-0083](troubleshooting/0083-ai-test-image-allowlist.md) | AI 시험 이미지 허용 목록 누락으로 develop 배포 중단 | ai | 해결 |
| [TS-0084](troubleshooting/0084-recommend-index-rebuild-latency.md) | 문장으로 찾기 추천 40초 지연과 추천 색인 재생성 | ai | 해결 |
| [TS-0085](troubleshooting/0085-cover-letter-reasoning-token-exhaustion.md) | 자소서 첨삭 추론 토큰 소진 오류 | ai | 해결 |
| [TS-0085 · electron-checksum-cache](troubleshooting/0085-electron-checksum-cache.md) | Electron 검증 파일 다운로드 장애 복구 | infra | 진행 중 |
| [TS-0086](troubleshooting/0086-cover-letter-hard-trim-content-loss.md) | 자소서 글자 수 강제 절단으로 인한 내용 누락 | ai | 해결 |
| [TS-0086 · mrs-retained-resume](troubleshooting/0086-mrs-retained-resume.md) | 완료 입력을 숨긴 뒤 중단 재조회 실패 | desktop | 진행 중 |
| [TS-0087](troubleshooting/0087-mrs-photo-choice-block.md) | 사진 복구·직무 매칭 중단의 서로 다른 원인 | desktop | 진행 중 |
| [TS-0088](troubleshooting/0088-mrs-optional-auth-recheck.md) | 선택적 인증 실패로 중단된 사진 참조의 읽기 재개 | desktop | 진행 중 |
| [TS-0089](troubleshooting/0089-ci-rate-limit-test-isolation.md) | 배포 시험 간 요청 횟수 누적으로 생긴 429 | api | 해결 |
| [TS-0090](troubleshooting/0090-generic-public-entry-loading.md) | 공개 공고 API 차단으로 생긴 지원서 골격 화면 | desktop | 진행 중 |
| [TS-0091](troubleshooting/0091-generic-pause-heartbeat-race.md) | 미저장 화면의 늦은 상태 응답 종료 경합 | desktop | 진행 중 |
| [TS-0092](troubleshooting/0092-mrs-approved-search-read.md) | 학교 검색 POST가 입력 쓰기로 차단된 문제 | desktop | 진행 중 |
| [TS-0093](troubleshooting/0093-paused-resume-polling-race.md) | 연결 조회 중 미저장 작업 재개 거절 | desktop | 수정·실제 재개 확인 |
| [TS-0094](troubleshooting/0094-unnamed-native-control.md) | 이름 없는 native 버튼의 행 제거 오선택 차단 | desktop | 진행 중 |
| [TS-0095](troubleshooting/0095-owner-outage-unsaved-close.md) | 통신 장애를 계정 변경으로 오인한 미저장 창 종료 | desktop | 진행 중 |
| [TS-0096](troubleshooting/0096-cover-letter-ai-context-guard.md) | 자소서 AI 초안이 본문만 있는 공고에서 계속 거절되는 문제 | ai | 수정 반영, 개발 서버 확인 전 |
| [TS-0097](troubleshooting/0097-companies-missing-provider-key.md) | 기업정보 화면이 개발 서버에서 503으로 비는 문제 | ai | 수정 반영, 개발 서버 확인 전 |
| [TS-0098](troubleshooting/0098-desktop-stale-test-failures.md) | 규칙 변경 뒤 남아 있던 데스크톱 시험 실패 7건 | desktop | 해결 |
| [TS-0099](troubleshooting/0099-notice-test-shared-db-drop.md) | 전체 실행에서만 실패하던 공지 통합 시험 | api | 해결 |
| [TS-0100](troubleshooting/0100-toss-entry-generic-input-stops.md) | 토스 공고에서 자동 입력이 첫 화면을 넘지 못하던 문제 | desktop | 진행 중 |
| [TS-0101](troubleshooting/0101-test-context-eviction-shared-h2.md) | 닫히는 테스트 컨텍스트가 공유 H2 표를 지워 통합 테스트 실패 | api | 해결 |
| [TS-0102](troubleshooting/0102-ci-disk-full.md) | 빌드 서버 디스크 가득 참으로 develop 빌드 실패 | infra | 해결 |
| [TS-0103](troubleshooting/0103-signup-mail-not-sent-no-log.md) | 가입 인증 메일이 발송되지 않고 원인이 로그에 남지 않던 문제 | api | 진행 중 |
| [TS-0104](troubleshooting/0104-signup-link-csrf-token-mismatch.md) | 다른 기기에서 연 가입 인증 링크가 접근 권한 없음으로 실패 | web | 진행 중 |
| [TS-0105](troubleshooting/0105-desktop-google-oauth-callback.md) | PC 앱 Google OAuth 콜백 단절 | desktop | 해결 |
| [TS-0106](troubleshooting/0106-wins-entry-popup-login-chain.md) | 윈스 지원하기 새 창부터 로그인 재개까지 연쇄 중단 | desktop | 해결 |
| [TS-0107](troubleshooting/0107-toss-auto-input-stalls.md) | 토스 지원서 자동 입력의 세 가지 멈춤 | desktop | 일부 해결 |
| [TS-0108](troubleshooting/0108-submit-only-photo-upload-unconfirmed.md) | 제출만 막기 모드에서 윈스 사진 업로드 확인 실패 | desktop | 해결 |
| [TS-0109](troubleshooting/0109-wins-step1-next-and-step2-entry.md) | 윈스 1단계 다음 승인 거절과 2단계 진입 중단 | desktop | 진행 중 |
| [TS-0110](troubleshooting/0110-public-form-toss-greeting-stalls.md) | 로그인 없는 공개 지원서(토스·그리팅) 자동 입력 중단 | desktop | 진행 중 |
| [TS-0111](troubleshooting/0111-security-boundary-remediation.md) | 보안 경계 우회와 운영자 자격 증명 노출 해결 | project | 해결 |
| [TS-0112](troubleshooting/0112-generic-run-ends-early.md) | 자동 입력이 칸을 남기고 중간에 끝나는 문제 | desktop | 진행 중 |
| [TS-0113](troubleshooting/0113-asked-despite-saved-value.md) | 저장 값이 있는 칸을 묻고 다른 묶음에 값이 들어가는 문제 | desktop | 해결 |
| [TS-0114](troubleshooting/0114-ci-desktop-enospc-recurrence.md) | 개발 배포 후 Windows 앱 패키징의 저장 공간 부족 재발 | infra | 해결 |
| [TS-0115](troubleshooting/0115-public-app-local-web-input-stop.md) | 공개 앱 갱신과 로컬 웹 지원 실행 중단 | desktop | 미해결 |
| [TS-0116](troubleshooting/0116-greeting-manual-login-blocked.md) | 그리팅 공식 로그인 API 출처 누락 | desktop | 완료 |
| [TS-0117](troubleshooting/0117-production-career-promotion-blocked.md) | 이력 첨부가 있는 개발 DB의 운영 승격 차단 | infra | 해결 |
| [TS-0119](troubleshooting/0119-cicd-membership-fixture-target.md) | CI 멤버십 AI 합성 응답 목표 분량 불일치 | api | 완료 |
| [TS-0120](troubleshooting/0120-progress-close-double-click.md) | 지원 종료 연속 클릭 중복 요청 | web | 완료 |
| [TS-0121](troubleshooting/0121-local-preview-window-hidden.md) | 격리 로컬 시험 앱 첫 창 숨김과 API 일시 장애 | desktop | 해결 |
| [TS-0122](troubleshooting/0122-application-entry-read-retry.md) | 지원 시작 후 빈 양식 중단과 재시도 경로 누락 | web·desktop | 진행 중 |
| [TS-0123](troubleshooting/0123-hanwha-login-session-loss.md) | 한화인 소셜 이동 차단과 API 인증 쿠키 유실 | desktop | 해결·실계정 후속 미검증 |
| [TS-0124](troubleshooting/0124-naver-manual-captcha.md) | 네이버 수동 인증의 CAPTCHA 통신 차단 | desktop | 진행 중 |
| [TS-0125](troubleshooting/0125-windows-deploy-ssh-key-permissions.md) | Windows SSH 키 권한으로 인한 배포 인증 거부 | infra | 완료 |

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
| [EXP-0079 · outcome-application-dataset](experiments/0079-outcome-application-dataset.md) | 원본 재사용과 전체 지원 양식 결과 검증 | ai | 진행 중 |
| [EXP-0080](experiments/0080-attachment-action-review.md) | 사진·증빙 재조회와 행동 정답 검수 | ai | 완료 |
| [EXP-0055](experiments/0055-outcome-pilot-preparation.md) | GPU 대기 중 자료 확대와 고정 분할 평가 준비 | ai | 완료 (수집 배치·4B/8B 부분 과제 파일럿) |
| [EXP-0056](experiments/0056-public-browser-data.md) | 공개 조작 자료와 로컬 폼 수집 검증 | ai | 완료 |
| [EXP-0081 · multi-company-workflow-collection](experiments/0081-multi-company-workflow-collection.md) | 다중 기업 지원 흐름 수집 확대 | ai | 진행 중 |
| [EXP-0082 · workflow-trace-alignment](experiments/0082-workflow-trace-alignment.md) | 지원 단계와 실제 Trace 호출 연결 | ai | 완료 (호출 연결 인덱스) |
| [EXP-0083 · visual-action-model-pilot](experiments/0083-visual-action-model-pilot.md) | 화면 행동 모델의 기본 성능과 학습 비교 | ai | 완료(파일럿·CPU 보충, 추가 학습 중단) |
| [EXP-0084 · balanced-visual-action-resume](experiments/0084-balanced-visual-action-resume.md) | 균형 배치 자료의 추가 학습과 견고성 평가 | ai | 기준선 완료·추가 학습 대기 |
| [EXP-0085 · miniwob-material-replay](experiments/0085-miniwob-material-replay.md) | 공개 브라우저 행동의 모델 계약 재실행 검증 | ai | 완료 (CPU 변환·재실행) |
| [EXP-0086](experiments/0086-train-only-data-expansion.md) | GPU 대기 중 학습 분할과 첨부 흐름 확대 | ai | 완료 (CPU 수집·검수·포장) |
| [EXP-0087](experiments/0087-attachment-layout-expansion.md) | 입력과 첨부 배치 변화 학습 자료 보충 | ai | 완료 (CPU 수집·재실행·포장) |
| [EXP-0088](experiments/0088-expanded-lora-comparison.md) | 확대 자료의 제한 메모리 LoRA 전후 비교 | ai | 진행 중 (메모리 시험 통과·본 학습) |
| [EXP-0089](experiments/0089-dom-first-form-baseline.md) | DOM 우선 폼 에이전트 무학습 기준선 | ai | 완료 (합성 기준선) |
| [EXP-0090](experiments/0090-dom-matching-data.md) | DOM 의미 매칭 계약과 데이터 분할 비교 | ai | 완료 (합성 학습 전후·실행 검증) |
| [EXP-0091](experiments/0091-scoped-form-flow.md) | 지원 대상 및 반복 조건부 단계 검증 | ai | 완료 |
| [EXP-0076](experiments/0076-heldout-form-model-evaluation.md) | 미학습 양식의 기본 및 LoRA 완주 비교 | ai | 완료 |
| [EXP-0077](experiments/0077-semantic-matching-robustness.md) | 자료 선택의 표현 보충 및 순서 강건성 | ai | 완료 (진단·추론 개선·자료 보충) |
| [EXP-0092](experiments/0092-prospective-594-lora.md) | 선고정 양식과 594건 의미 LoRA 비교 | ai | 완료 (학습·동일 조건 비교) |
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
| [EXP-0093](experiments/0093-integrated-desktop-automation.md) | 웹 포함 앱 연결과 파일 용도 오입력 방어 검증 | desktop | CPU·패키지 검증 완료 |
| [EXP-0094](experiments/0094-central-approved-materials.md) | 중앙 자소서 원본 저장과 승인 무효화 검증 | api · web | 진행 중 |
| [EXP-0095](experiments/0095-pc-input-job-lifecycle.md) | PC 양식 관찰과 승인 입력 작업 연결 검증 | desktop | 현재 페이지 연결 검증 완료 |
| [EXP-0096](experiments/0096-application-profile-input.md) | 지원 반복 이력 저장과 승인 원문 연결 검증 | api · web · desktop | 진행 중 |
| [EXP-0097](experiments/0097-approved-select-input.md) | 선택형 지원 항목 승인과 정확한 선택 검증 | desktop | 완료 (합성 현재 페이지) |
| [EXP-0098](experiments/0098-input-receipt-material-hash.md) | PC 입력 결과와 승인 원본 해시 대조 | api | 완료 |
| [EXP-0099](experiments/0099-approved-radio-input.md) | 라디오 그룹 이력 입력과 변경 감지 | desktop | 완료 (native radio) |
| [EXP-0100](experiments/0100-conditional-input-rounds.md) | 조건부 문항 재관찰과 입력 회차 검증 | api · desktop · web | 로컬 검증 완료 |
| [EXP-0101](experiments/0101-input-site-session-restore.md) | 보호된 사이트 로그인 상태의 입력 브라우저 복원 | desktop | 완료 |
| [EXP-0102](experiments/0102-input-auth-resume.md) | 지원 입력 로그인 대기와 인증 뒤 복귀 검증 | desktop · api · web | 완료 (로컬 검증) |
| [EXP-0103](experiments/0103-input-next-step.md) | 승인 입력 뒤 다음 단계 관찰과 재승인 검증 | desktop · api · web | 완료 (로컬 검증) |
| [EXP-0104](experiments/0104-product-material-match.md) | 제품 관찰과 중앙 자료의 모델 매칭 연결 검증 | ai · api · web | 완료 (연결·합성 평가) |
| [EXP-0105](experiments/0105-product-format-lora.md) | 제품 자료 설명 형식 보강 LoRA 비교 | ai | 완료 (C3 미채택) |
| [EXP-0106](experiments/0106-material-order-consistency.md) | 후보 순서 교차 확인의 오선택과 누락 비교 | ai | 완료 (제안 정책 후보) |
| [EXP-0107](experiments/0107-input-repeat-row.md) | 반복 이력 추가와 기존 입력 보존 검증 | desktop | 완료 (합성 연결 범위) |
| [EXP-0108](experiments/0108-draft-save-readback.md) | 임시저장 응답 유실과 원문 재조회 검증 | desktop | 완료 (합성 범위) |
| [EXP-0109](experiments/0109-central-draft-approval.md) | 중앙 임시저장 승인과 한번 소비 검증 | api / desktop / web | 완료 (합성 연결 범위) |
| [EXP-0110](experiments/0110-non-lg-product-observation.md) | 비LG 공개 양식의 제품 관찰 범위 검증 | desktop | 완료 (공개 읽기·합성·패키지 초기 화면) |
| [EXP-0111](experiments/0111-autoever-authenticated-observation.md) | 로그인한 비LG 양식의 원문 재조회와 제품 관찰 | desktop | 완료 (관찰 회귀, 저장 미검증) |
| [EXP-0112](experiments/0112-live-model-app-flow.md) | 현재 모델과 PC 앱의 실제 지원 양식 완주 | desktop | 단일 양식 확인·확장 진행 중 |
| [EXP-0113](experiments/0113-live-draft-recovery.md) | 앱 재시작 후 임시저장 결과 복구 | desktop | 완료 (복구·OS 저장소·중앙 계약) |
| [EXP-0114](experiments/0114-isolated-input-label.md) | 연결되지 않은 일반 입력 라벨의 범용 관찰 | desktop | 완료 (합성 입력·실제 공개 읽기) |
| [EXP-0115](experiments/0115-alternate-platform-draft.md) | 다른 플랫폼의 모델 PC 앱 복합 이력 저장 검증 | desktop | 일부 원문 저장 확인·전체 기능 진행 중 |
| [EXP-0116](experiments/0116-mrs-complex-history.md) | MRS 복합 이력 입력과 새 연결 저장 검증 | desktop | 완료 (한 표본 34항목, 전체 기능 미완료) |
| [EXP-0117](experiments/0117-draft-readonly-recheck.md) | 기존 저장 작업의 읽기 재검증과 화면 상태 정정 | desktop | 완료 (기존 4건 읽기·화면 정정) |
| [EXP-0118](experiments/0118-mrs-photo-education-steps.md) | MRS 사진·학력 세부·단계 저장 검증 | desktop | 진행 중 (입력 일부 확인·저장 미완료) |
| [EXP-0119](experiments/0119-verified-step-continuation.md) | 저장 검증 후 단계 연결과 중복 요청 차단 | desktop | 완료 (합성 통합·회귀, 실제 완주 미확인) |
| [EXP-0120](experiments/0120-fairy-live-input.md) | Fairy 기존 앱 입력과 저장 재조회 검증 | desktop | 교육 2행 저장 확인·전체 기능 진행 중 |
| [EXP-0121](experiments/0121-fairy-search-material-coverage.md) | Fairy 검색 선택과 미검증 자료 연결 | desktop | 진행 중 |
| [EXP-0122](experiments/0122-mind2web-action-comparison.md) | 미학습 양식의 현재 모델과 Mind2Web 행동 학습 비교 | ai | 1차 비교 완료·전체 흐름 보완 진행 중 |
| [EXP-0123](experiments/0123-action-mixed-v3.md) | 공통 관찰의 복합 행동 혼합 학습 | ai | 학습 진행 중 |
| [EXP-0124](experiments/0124-isolated-linear-kernels.md) | 분리 환경의 선형 주의 학습 커널 비교 | ai | 커널·축소 LoRA 완료, 전체4B 대기 |
| [EXP-0125](experiments/0125-generic-observation-capacity.md) | 큰 양식 관찰 계약과 모델 토큰 한도 비교 | ai | CPU 길이 비교·경계 보완 완료, 압축 정확도 미검증 |
| [EXP-0126](experiments/0126-lossless-observation-v4.md) | 무손실 관찰 v4와 복합 행동 보충 비교 준비 | ai | CPU 자료 준비 완료·모델 비교 대기 |
| [EXP-0127](experiments/0127-packaged-draft-polling.md) | 패키지 초안 조회 수명 전후 비교 | web | 완료 |
| [EXP-0128](experiments/0128-cached-eightb-practical-comparison.md) | 4B 학습 후보와 캐시 8B 실용 비교 준비 | ai | 계획 |
| [EXP-0129](experiments/0129-complex-material-supervision.md) | 복합 이력 영수증 기반 자료 매칭 감독 추출 | ai | CPU 자료 검증 완료·모델 효과 미측정 |
| [EXP-0130](experiments/0130-complex-material-refinement-4b.md) | 복합 자료 감독과 행동 개발셋 선택을 포함한 4B 보충 학습 | ai | 계획 |
| [EXP-0131](experiments/0131-balanced-dev-model-selection.md) | 탐색·양식·자료를 분리한 개발 후보 선정 기준 | ai | 가중치 비교 완료 · 앱 후보 검증 대기 |
| [EXP-0132](experiments/0132-packaged-repeat-material-flow.md) | 웹 포함 PC 앱의 복합 자료 연결과 새 연결 재조회 | ai | 실험 중 |
| [EXP-0079 · posting-qwen-v4-validation](experiments/0079-posting-qwen-v4-validation.md) | 기본 Qwen3 VL 8B의 개발 공고 전체 항목 검증 | ai | 완료 (대체 실패) |
| [EXP-0081 · posting-h200-v4-validation](experiments/0081-posting-h200-v4-validation.md) | H200 팀 8B 모델의 공고 전체 항목 검증 | ai | 완료 (의미 정확도 미충족) |
| [EXP-0082 · posting-v41-semantic-validation](experiments/0082-posting-v41-semantic-validation.md) | 팀 8B 공고 항목 분류·누락 검증 개선 | ai | 검증 완료 (품질 미충족) |
| [EXP-0083 · posting-field-repair](experiments/0083-posting-field-repair.md) | 팀 8B 근거 연결과 중복 분류 보정 검증 | ai | 표본 검증 완료 (잔여 품질 문제) |
| [EXP-0084 · posting-completeness](experiments/0084-posting-completeness.md) | 팀 8B 나머지 항목 분류와 누락 보정 검증 | ai | 회귀 표본 검증 완료 |
| [EXP-0085 · posting-gpu-rollout](experiments/0085-posting-gpu-rollout.md) | 공용 GPU 실행기 갱신과 기존 공고 재분석 | ai | 진행 중 |
| [EXP-0150](experiments/0150-posting-extract-8b-soup-gold-weight.md) | 공고 분석 8B 가중치 평균과 정답 가중 학습 | ai | 완료 |
| [EXP-0151](experiments/0151-posting-extract-8b-soup-mix.md) | 공고 분석 8B 정답 가중 모델의 가중치 평균 | ai | 완료 |
| [EXP-0152](experiments/0152-posting-extract-soup5-serve-speed.md) | 공고 분석 후보 soup5의 서비스 처리 속도와 실패 | ai | 완료 |
| [EXP-0153](experiments/0153-posting-extract-registered-start.md) | 공고 분석 고용24 등록일시의 접수 시작 오인 후처리 | ai | 완료 |
| [EXP-0155](experiments/0155-posting-extract-8b-epoch-rank.md) | 공고 분석 8B 학습 반복 횟수와 LoRA rank | ai | 완료 (미채택) |
| [EXP-0156](experiments/0156-posting-extract-job-name-suffix.md) | 공고 분석 직무명의 인원·경력·채용 꼬리 제거 후처리 | ai | 완료 (미채택) |
| [EXP-0157](experiments/0157-cover-letter-ai-generation.md) | 자소서 AI 초안 생성과 첨삭 계약 검증 | ai | 완료 (계약·합성, 실모델 후속) |
| [EXP-0158](experiments/0158-cover-letter-ai-gms-migration.md) | 자소서 AI GMS 전환 계약 검증 | ai | 완료 (계약·회귀, 실모델 후속) |
| [EXP-0159](experiments/0159-question-cache-reuse.md) | 저장 문항 재사용과 중복 PC 요청 검증 | api | 계획 |
| [EXP-0160](experiments/0160-generic-question-model-preview.md) | 범용 문항 수집과 로컬 작업 화면 연결 검증 | desktop | 로컬·모델 검증 완료 |
| [EXP-0161](experiments/0161-live-browser-handoff.md) | 실제 작업 브라우저 인계와 입력 보존 검증 | desktop | 진행 중 |
| [EXP-0162](experiments/0162-posting-extract-long-image-limits.md) | 공고 분석 긴 이미지 공고의 입력 타일·출력 한도 확대 | ai | 완료 (채택) |
| [EXP-0163](experiments/0163-dev-site-analysis-coverage.md) | 개발 사이트 공고 분석 커버리지 채우기 | ai | 완료 (개발 반영) |
| [EXP-0164](experiments/0164-posting-extract-8b-less-training.md) | 공고 분석 8B 학습량 조절(1 epoch, lr 5e-5, lr 2e-4) | ai | 완료 (미채택) |
| [EXP-0165](experiments/0165-nl-query-rule-vs-model.md) | 자연어 추천 질의 해석의 규칙과 GPU 모델 프롬프트 비교 | ai | 완료 (규칙 우선 + 모델 v2 채택) |
| [EXP-0166](experiments/0166-dev-site-e2e-nl-daily-analysis.md) | 개발 사이트 자연어 추천·매일 공고 분석 E2E 검증 | ai | 완료 (전 항목 통과, 배치 활성화) |
| [EXP-0167](experiments/0167-recommend-index-latency.md) | 맞춤 추천 색인 재생성 지연 제거 | ai | 완료 (추천 API 최대 1.5초) |
| [EXP-0168](experiments/0168-nl-recommend-keyword-relevance.md) | 문장으로 찾기 추천의 핵심어 기반 관련성 개선 | ai | 완료 (개발 사이트 관련 비율 1.0) |
| [EXP-0169](experiments/0169-cover-letter-length-target.md) | 자소서 AI 목표 분량 충족률 개선 | ai | 완료 (합성 계약·웹 검증, API CI 대기) |
| [EXP-0170](experiments/0170-recommend-gpu-rerank.md) | AI 정밀 추천(GPU 8B 재순위)의 실제 사이트 질의 품질·지연 | ai | 완료 (nDCG@10 0.638 → 0.774, 사이트 p95 2.82초) |
| [EXP-0171](experiments/0171-reanalyze-v35-idle-gpu.md) | 개발 사이트 옛 후처리(v3.5) 분석의 유휴 GPU 재분석 | ai | 계획 |
| [EXP-0172](experiments/0172-cover-letter-auto-expansion.md) | 자소서 분량 미달 자동 확장 보정 | ai | 완료 (합성 계약, 실제 GMS 후속) |
| [EXP-0173](experiments/0173-cover-letter-posting-context.md) | 자소서 실제 공고 문맥 연결 | ai | 계획 |
| [EXP-0173 · develop-demo-real-application](experiments/0173-develop-demo-real-application.md) | 개발 계정 데모 이력과 공개 앱의 실지원서 완주 | desktop | 자료 등록 완료·실지원서 미완료 |
| [EXP-0174](experiments/0174-rerank-worker-batching.md) | AI 정밀 추천 동시 요청의 묶음 처리 | ai | 완료 (동시 8건 13.6 → 7.7초, 12건 8.6초 이내) |
| [EXP-0175](experiments/0175-cover-letter-reasoning-budget-recovery.md) | 자소서 추론 토큰 소진 복구 예산 비교 | ai | 완료 |
| [EXP-0176](experiments/0176-rerank-score-first.md) | AI 정밀 추천의 점수 우선 2단계 판정 | ai | 진행 (순위·설명 분리 설계, 배포 뒤 측정) |
| [EXP-0177](experiments/0177-cover-letter-coherent-length-rewrite.md) | 자소서 강제 절단 제거와 전체 축약 재작성 | ai | 완료 |
| [EXP-0178 · concurrent-100-users](experiments/0178-concurrent-100-users.md) | 동시 사용자 100명 수용 설계 | ai | 완료 (순위를 증류 리랭커로: 100명분 29 → 2.8초, nDCG@10 0.774 → 0.775. 개발 서버 측정은 후속) |
| [EXP-0178 · community-search-typing-tolerance](experiments/0178-community-search-typing-tolerance.md) | 커뮤니티 검색의 자판·띄어쓰기·오타 보완 | api | 완료 (성공 3/20 → 20/20, 합성 평가) |
| [EXP-0179](experiments/0179-posting-list-dedupe.md) | 공고 전체 목록 동시 요청 합치기 | web | 완료 |
| [EXP-0180](experiments/0180-local-model-concurrency.md) | 자동 입력 모델 호출 동시 실행 전환 | ai | 완료 |
| [EXP-0181](experiments/0181-vllm-max-num-seqs.md) | 자동 입력 모델 서버 동시 처리 수 1→8 전환 | ai | 완료 |
| [EXP-0182](experiments/0182-dev-fast-deploy.md) | 개발 배포 선배포·후검사 전환과 빌드 캐시 개선 | infra | 계획 |
| [EXP-0183](experiments/0183-security-boundary-regressions.md) | 전체 서비스 보안 경계 회귀 검증 | project | 완료 |
| [EXP-0184](experiments/0184-ci-retention-space-recovery.md) | 실행·롤백 이미지와 앱 보존 정리의 용량 회수 검증 | infra | 완료 |
| [EXP-0185](experiments/0185-greeting-manual-login-request-boundary.md) | 그리팅 수동 로그인 요청 허용 경계 검증 | desktop | 완료 |
| [EXP-0186](experiments/0186-in-progress-monitor-regression.md) | 지원중 기본 진입과 기업별 진행 조회 회귀 | web | 완료 |
| [EXP-0187](experiments/0187-cover-letter-gpt-6-1-sol.md) | 자소서 GPT-6.1 Sol Responses 전환 검증 | ai | 완료 |
| [EXP-0188](experiments/0188-cover-letter-requirement-selection.md) | 자소서 AI 공고 항목·경험 선택 지시·목표 분량 95%와 1차 계약 충족 | ai | 계획 |
| [EXP-0189 · jobs-start-progress](experiments/0189-jobs-start-progress-regression.md) | 공고 자동지원 시작과 지원중 연결 회귀 검증 | web | 완료 |
| [EXP-0189 · database-career-promotion](experiments/0189-database-career-promotion.md) | 개발 DB와 암호화 첨부의 운영 전체 이관 검증 | infra | 완료 |
| [EXP-0189 · cicd-web-cache](experiments/0189-cicd-web-cache-and-docs-skip.md) | CI 웹 SHA 계층 분리와 문서 변경 배포 생략 | infra | 완료 |
| [EXP-0190](experiments/0190-cicd-four-improvements.md) | CI CD 네 가지 개선의 격리 검증 | infra | 완료 |
| [EXP-0191](experiments/0191-start-progress-develop-integration.md) | 지원 시작과 최신 develop 통합 회귀 검증 | web | 완료 |
| [EXP-0192](experiments/0192-application-progress-accordion.md) | 지원중 7단계 펼침 화면 회귀 검증 | web | 완료 |
| [EXP-0193](experiments/0193-local-preview-launch-recovery.md) | 로컬 시험 앱 단일 실행과 개발 API 연결 복구 | desktop | 완료 |
| [EXP-0194](experiments/0194-live-start-progress-flow.md) | 실제 개발 API로 지원 시작과 중단 후속 흐름 재현 | web·desktop | 진행 중 |
| [EXP-0195](experiments/0195-current-app-device-selection.md) | 현재 PC 앱 우선 선택과 기기 소유권 검증 | web·desktop | 완료 |
| [EXP-0196](experiments/0196-hanwha-login-context.md) | 한화인 로그인 팝업과 인증 세션 복귀 검증 | desktop | 완료·실계정 후속 미검증 |
| [EXP-0197](experiments/0197-hanwha-naver-captcha.md) | 한화인 네이버 수동 보안 확인 통신 검증 | desktop | 기준선 확인·수정 미실행 |
| [EXP-0198](experiments/0198-closed-position-exclusion-and-relay-fail-fast.md) | 마감 직무 추천 제외와 작업자 없는 중계 즉시 실패 전후 비교 | ai | 완료 |
| [EXP-0199](experiments/0199-collector-sqlite-production-promotion.md) | 공고 SQLite와 공개 자료의 운영 전체 반영 검증 | infra | 완료 |
