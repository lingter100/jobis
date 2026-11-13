-- 커뮤니티 댓글 알림 (S15P31B103-291, WF-NOT, WF-CMT-02)
-- 내 글에 다른 회원이 댓글을 달면 글쓴이에게 알린다. 안 읽은 동안 같은 글의 댓글은 한 건으로 묶는다.
-- 글은 실제로 지우지 않고 숨김·작성자 삭제로만 처리하므로 post_id에는 외래 키를 두지 않는다(V25의 inquiry_id와 같다).
-- 탈퇴하면 notification은 이미 회원 기준으로 지운다(AccountWithdrawalDataPolicy).

ALTER TABLE notification DROP CHECK ck_notification_type;

ALTER TABLE notification
  ADD COLUMN post_id BIGINT NULL COMMENT '커뮤니티 글 ID. COMMUNITY_COMMENT에서 필수' AFTER inquiry_id,
  ADD KEY idx_notification_member_post (member_id, post_id);

ALTER TABLE notification
  ADD CONSTRAINT ck_notification_type CHECK (
    (notification_type = 'FAVORITE_DEADLINE' AND posting_id IS NOT NULL AND deadline_at IS NOT NULL)
    OR (notification_type = 'INQUIRY_ANSWERED' AND inquiry_id IS NOT NULL)
    OR (notification_type = 'COMMUNITY_COMMENT' AND post_id IS NOT NULL));
