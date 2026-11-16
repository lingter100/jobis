-- V59(실행 동작 임대의 not_selected 상태 허용)와 같은 내용이다. H2는 MySQL의 DROP CHECK 문법을 읽지 못해 시험용으로 따로 둔다.
ALTER TABLE automation_action_lease DROP CONSTRAINT chk_action_lease_state;
ALTER TABLE automation_action_lease
  ADD CONSTRAINT chk_action_lease_state CHECK (state IN ('prepared','issued','verified','needs_review','not_selected'));
