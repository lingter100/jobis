-- 공지 삭제 (WF-ADM-10). 삭제는 deleted_at만 기록하고, 10일 뒤 정리 작업이 실제로 지운다

ALTER TABLE notice
  ADD COLUMN deleted_at DATETIME NULL COMMENT '삭제 시각 (UTC). NULL이 아니면 삭제 대기로 목록·조회에서 빠지고 보관 기간 뒤 실제 삭제' AFTER updated_at,
  ADD KEY idx_notice_deleted (deleted_at);
