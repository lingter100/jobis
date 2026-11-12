-- 커뮤니티 조회 수 하루 1회 집계 (S15P31B103-288, 요구사항 5.14.1절).
-- 설계 DDL(docs/database/server-schema.sql ④)과 같다.
-- 탈퇴 시 조회 기록은 삭제한다(AccountWithdrawalDataPolicy). 글의 view_count는 그대로 남는다.

CREATE TABLE community_post_view (
  post_id     BIGINT      NOT NULL COMMENT '게시글 ID',
  member_id   BIGINT      NOT NULL COMMENT '조회한 회원 ID',
  view_date   DATE        NOT NULL COMMENT '조회한 날짜 (KST)',
  created_at  DATETIME    NOT NULL COMMENT '그날 첫 조회 시각 (UTC)',
  PRIMARY KEY (post_id, member_id, view_date),
  KEY idx_post_view_date (view_date),
  KEY idx_post_view_member (member_id),
  CONSTRAINT fk_post_view_post FOREIGN KEY (post_id) REFERENCES community_post (id),
  CONSTRAINT fk_post_view_member FOREIGN KEY (member_id) REFERENCES app_member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='글 조회 기록. 회원·글·KST 날짜당 1행이며 그날 첫 조회에만 조회 수를 올린다. 작성자 본인 조회는 기록하지 않는다.
보관 기간(기본 7일)이 지나면 정리 작업이 지운다';
