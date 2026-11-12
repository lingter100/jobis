# 중복 기록 번호 참조표

2026-11-12 저장소 기준으로 ADR 7개 번호, EXP 7개 번호, TS 9개 번호가 각각 두 문서에 쓰였다. 번호만으로는 대상을 결정할 수 있으므로 아래의 **제목과 전체 파일명**으로 구분한다. 이미 병합된 문서 경로·번호·본문·실험 결과와 기존 외부 인용은 보존했다. 이 표는 새로운 기술 결정이나 실험 결과가 아니다.

인용할 때는 `[ADR-0085: 회원가입 전 이메일 소유 확인](adr/0085-signup-email-verification.md)`처럼 번호·제목·정확한 경로를 함께 쓴다. 번호만 있는 과거 인용은 인용 문맥과 원문을 대조하며, 번호의 크기나 목록 순서로 대상을 추측하지 않는다. 목록에는 같은 번호의 파일명을 함께 표시했다.

새 기록은 최신 develop에서 생성하고 병합 직전에 다시 중복을 확인한다. 아직 병합하지 않은 신규 기록이 충돌하면 그 신규 기록의 번호·제목·목록·본문 참조를 함께 바꾼다. 이 표에 없는 새 중복을 기존 이력으로 취급하지 않는다. 생성 스크립트·CI의 자동 검사는 이번 문서 수정 범위에서 변경하지 않았다.

## ADR

| 기존 번호 | 구분할 제목·파일 |
| --- | --- |
| ADR-0085 | [선고정 평가와 동일 예산 LoRA 비교](adr/0085-prospective-lora-comparison.md) · `0085-prospective-lora-comparison.md` |
| ADR-0085 | [회원가입 전 이메일 소유 확인](adr/0085-signup-email-verification.md) · `0085-signup-email-verification.md` |
| ADR-0086 | [자율 수집용 공개 조작 자료와 로컬 폼 선택](adr/0086-autonomous-browser-data.md) · `0086-autonomous-browser-data.md` |
| ADR-0086 | [자소서 생성에 OpenAI GPT-5.4 mini 사용](adr/0086-cover-letter-openai-gpt-5-4-mini.md) · `0086-cover-letter-openai-gpt-5-4-mini.md` |
| ADR-0087 | [회원 제재 종류·이력과 기간 정지 자동 해제](adr/0087-member-sanctions.md) · `0087-member-sanctions.md` |
| ADR-0087 | [자료 선택의 짧은 참조와 회귀 기준](adr/0087-short-material-references.md) · `0087-short-material-references.md` |
| ADR-0088 | [웹 포함 앱의 자동지원 연결과 출시 검증 기준](adr/0088-integrated-desktop-automation.md) · `0088-integrated-desktop-automation.md` |
| ADR-0088 | [관리자 개인정보 조회 기록 분리·보관·점검](adr/0088-privacy-access-log.md) · `0088-privacy-access-log.md` |
| ADR-0089 | [중앙 답변 원본과 자동입력 승인 버전 연결](adr/0089-central-approved-materials.md) · `0089-central-approved-materials.md` |
| ADR-0089 | [가입 이름·휴대폰 번호 수집과 아이디(이메일) 찾기](adr/0089-member-identity-and-find-email.md) · `0089-member-identity-and-find-email.md` |
| ADR-0090 | [관리자 권한 단계와 관리자 계정 해지](adr/0090-admin-levels-and-revocation.md) · `0090-admin-levels-and-revocation.md` |
| ADR-0090 | [PC 입력 작업의 단일 실행과 중단 상태 관리](adr/0090-pc-input-job-lifecycle.md) · `0090-pc-input-job-lifecycle.md` |
| ADR-0091 | [지원 이력의 버전과 항목별 원문 참조](adr/0091-application-profile-references.md) · `0091-application-profile-references.md` |
| ADR-0091 | [자소서 AI 호출을 SSAFY GMS로 전환](adr/0091-cover-letter-ai-ssafy-gms.md) · `0091-cover-letter-ai-ssafy-gms.md` |

## EXP

| 기존 번호 | 구분할 제목·파일 |
| --- | --- |
| EXP-0079 | [원본 재사용과 전체 지원 양식 결과 검증](records/experiments/0079-outcome-application-dataset.md) · `0079-outcome-application-dataset.md` |
| EXP-0079 | [기본 Qwen3 VL 8B의 개발 공고 전체 항목 검증](records/experiments/0079-posting-qwen-v4-validation.md) · `0079-posting-qwen-v4-validation.md` |
| EXP-0081 | [다중 기업 지원 흐름 수집 확대](records/experiments/0081-multi-company-workflow-collection.md) · `0081-multi-company-workflow-collection.md` |
| EXP-0081 | [H200 팀 8B 모델의 공고 전체 항목 검증](records/experiments/0081-posting-h200-v4-validation.md) · `0081-posting-h200-v4-validation.md` |
| EXP-0082 | [팀 8B 공고 항목 분류·누락 검증 개선](records/experiments/0082-posting-v41-semantic-validation.md) · `0082-posting-v41-semantic-validation.md` |
| EXP-0082 | [지원 단계와 실제 Trace 호출 연결](records/experiments/0082-workflow-trace-alignment.md) · `0082-workflow-trace-alignment.md` |
| EXP-0083 | [팀 8B 근거 연결과 중복 분류 보정 검증](records/experiments/0083-posting-field-repair.md) · `0083-posting-field-repair.md` |
| EXP-0083 | [화면 행동 모델의 기본 성능과 학습 비교](records/experiments/0083-visual-action-model-pilot.md) · `0083-visual-action-model-pilot.md` |
| EXP-0084 | [균형 배치 자료의 추가 학습과 견고성 평가](records/experiments/0084-balanced-visual-action-resume.md) · `0084-balanced-visual-action-resume.md` |
| EXP-0084 | [팀 8B 나머지 항목 분류와 누락 보정 검증](records/experiments/0084-posting-completeness.md) · `0084-posting-completeness.md` |
| EXP-0085 | [공개 브라우저 행동의 모델 계약 재실행 검증](records/experiments/0085-miniwob-material-replay.md) · `0085-miniwob-material-replay.md` |
| EXP-0085 | [공용 GPU 실행기 갱신과 기존 공고 재분석](records/experiments/0085-posting-gpu-rollout.md) · `0085-posting-gpu-rollout.md` |
| EXP-0178 | [커뮤니티 검색의 자판·띄어쓰기·오타 보완](records/experiments/0178-community-search-typing-tolerance.md) · `0178-community-search-typing-tolerance.md` |
| EXP-0178 | [동시 사용자 100명 수용 설계](records/experiments/0178-concurrent-100-users.md) · `0178-concurrent-100-users.md` |

## TS

| 기존 번호 | 구분할 제목·파일 |
| --- | --- |
| TS-0047 | [업로드 성공 응답과 실제 저장 첨부 불일치](records/troubleshooting/0047-attachment-save-readback.md) · `0047-attachment-save-readback.md` |
| TS-0047 | [로컬 JSON 제약과 공고 근거 계약 실패 구분](records/troubleshooting/0047-local-qwen-json-evidence.md) · `0047-local-qwen-json-evidence.md` |
| TS-0048 | [달력 애니메이션으로 인한 행동 재실행 오판](records/troubleshooting/0048-miniwob-calendar-observation.md) · `0048-miniwob-calendar-observation.md` |
| TS-0048 | [공고 근거 검사에서 분류 오류·누락 통과 수정](records/troubleshooting/0048-posting-semantic-validation.md) · `0048-posting-semantic-validation.md` |
| TS-0049 | [DOM 행동 계약과 편집기 재조회 보완](records/troubleshooting/0049-dom-action-contract.md) · `0049-dom-action-contract.md` |
| TS-0049 | [공고 묶음 실행의 허위 완료와 재분석 게시 경합 수정](records/troubleshooting/0049-posting-batch-publication.md) · `0049-posting-batch-publication.md` |
| TS-0050 | [AI 시험 이미지의 공용 실행기 누락](records/troubleshooting/0050-ai-test-image-serving-runner.md) · `0050-ai-test-image-serving-runner.md` |
| TS-0050 | [구조화 출력과 의미 대응 오답 분리](records/troubleshooting/0050-semantic-selection-failure.md) · `0050-semantic-selection-failure.md` |
| TS-0051 | [기업정보 API 프록시 누락으로 인한 인증 오류](records/troubleshooting/0051-company-api-proxy-routing.md) · `0051-company-api-proxy-routing.md` |
| TS-0051 | [웹 포함 앱의 실제 인증 검증 안정화](records/troubleshooting/0051-integrated-app-auth-smoke.md) · `0051-integrated-app-auth-smoke.md` |
| TS-0052 | [로그인 상태 조회 중 CSRF 토큰 변경으로 승인 요청 실패](records/troubleshooting/0052-csrf-read-rotation.md) · `0052-csrf-read-rotation.md` |
| TS-0052 | [공지 더 보기 실패 재시도의 페이지 중복](records/troubleshooting/0052-notice-retry-page.md) · `0052-notice-retry-page.md` |
| TS-0053 | [저장 요청 리다이렉트와 라우팅 검증 범위](records/troubleshooting/0053-draft-write-redirect.md) · `0053-draft-write-redirect.md` |
| TS-0053 | [Flyway 마이그레이션 번호 변경·충돌로 인한 로컬 체크섬 불일치](records/troubleshooting/0053-flyway-migration-renumber-checksum.md) · `0053-flyway-migration-renumber-checksum.md` |
| TS-0054 | [MySQL 날짜 반환형 차이로 저장 준비 목록 실패](records/troubleshooting/0054-draft-mysql-datetime.md) · `0054-draft-mysql-datetime.md` |
| TS-0054 | [회원 FK 추가 시 탈퇴 정책 누락으로 CI 테스트 실패](records/troubleshooting/0054-withdrawal-policy-member-fk.md) · `0054-withdrawal-policy-member-fk.md` |
| TS-0055 | [자소서 AI 실패 원인 피드백 누락](records/troubleshooting/0055-cover-letter-ai-error-feedback.md) · `0055-cover-letter-ai-error-feedback.md` |
| TS-0055 | [커스텀 입력칸의 표시와 역할 오인](records/troubleshooting/0055-custom-input-surface-role.md) · `0055-custom-input-surface-role.md` |
