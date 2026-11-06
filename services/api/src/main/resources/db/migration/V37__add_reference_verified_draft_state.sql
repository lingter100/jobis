-- 파일 전체 재다운로드 검증과 서버 첨부 참조 검증을 구분한다. 기존 행은 변경하지 않는다.
ALTER TABLE automation_draft_preparation DROP CHECK chk_draft_state, ADD CONSTRAINT chk_draft_state
  CHECK(state IN ('awaiting_approval','approved','consumed','saved_verified','saved_reference_verified','needs_review','revoked','expired'));
