-- 새 범위 승인이 이전 완료 기록을 증거로 재사용할 때만 명시한다. 기존 승인/자료는 변경하지 않는다.
ALTER TABLE automation_action_program ADD COLUMN recovery_source_job_id CHAR(36) NULL;
