-- 실행 동작 임대에 '아무것도 고르지 않은 고르기' 상태를 추가한다 (S15P31B103-214).
-- 승인 값과 같은 선택지가 없어 고르지 않은 동작을 needs_review로 남기면 이후 입력이 모두 거절된다.
-- 허용 값을 넓히기만 하므로 이전 API 이미지도 그대로 동작한다.
ALTER TABLE automation_action_lease DROP CHECK chk_action_lease_state;
ALTER TABLE automation_action_lease
  ADD CONSTRAINT chk_action_lease_state CHECK (state IN ('prepared','issued','verified','needs_review','not_selected'));
