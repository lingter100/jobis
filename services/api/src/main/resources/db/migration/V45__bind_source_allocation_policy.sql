-- 기존 승인에는 기본 순서 정책을 소급하지 않는다. 새 승인에서만 원본 표시순서를 고정한다.
ALTER TABLE automation_action_program ADD COLUMN source_allocation_policy_json MEDIUMTEXT NULL;
