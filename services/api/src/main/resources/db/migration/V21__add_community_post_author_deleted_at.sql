-- 커뮤니티 본인 글 삭제(숨김). 기준: docs/requirements.md 5.14.1절, docs/database/server-erd.md ④절
-- 관리자 숨김(deleted_at)과 구분한다. 관리자가 신고를 복구해도 작성자가 삭제한 글은 계속 숨긴다.

ALTER TABLE community_post
  ADD COLUMN author_deleted_at DATETIME NULL
    COMMENT '작성자 삭제 시각 (UTC). 행은 지우지 않고 목록·상세에서 제외한다. 되돌리기 없음';
