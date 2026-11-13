-- 문의 답변 알림과 답변 이메일 선택 입력 (WF-SUP-03, WF-NOT, ADR-0073)
-- 알림 표는 공고 마감 알림 전용이었으므로 공고 칼럼을 NULL 허용으로 바꾸고 종류별 필수 칼럼을 CHECK로 지킨다

ALTER TABLE notification DROP CHECK ck_notification_type;

ALTER TABLE notification
  MODIFY posting_id  VARCHAR(191) COLLATE utf8mb4_bin NULL COMMENT '공고 ID. FAVORITE_DEADLINE에서 필수',
  MODIFY deadline_at DATETIME(6) NULL COMMENT '공고 마감 시각. FAVORITE_DEADLINE에서 필수',
  ADD COLUMN inquiry_id BIGINT NULL COMMENT '문의 ID. INQUIRY_ANSWERED에서 필수. 문의를 지울 때 알림도 함께 지우므로 FK를 두지 않는다' AFTER deadline_at,
  ADD KEY idx_notification_inquiry (inquiry_id);

ALTER TABLE notification
  ADD CONSTRAINT ck_notification_type CHECK (
    (notification_type = 'FAVORITE_DEADLINE' AND posting_id IS NOT NULL AND deadline_at IS NOT NULL)
    OR (notification_type = 'INQUIRY_ANSWERED' AND inquiry_id IS NOT NULL));

ALTER TABLE inquiry
  MODIFY reply_email VARCHAR(255) NULL COMMENT '답변 등록 안내를 받을 이메일 (선택). 안내 메일에는 답변 본문을 넣지 않는다';
