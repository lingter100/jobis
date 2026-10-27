-- 커뮤니티 (WF-CMT-01·02·04·05·06). 기준: docs/requirements.md 5.14.1절, docs/database/server-erd.md ④절
-- 페르소나 작성(persona_id)은 페르소나 기능 구현 때 별도 마이그레이션으로 추가한다.

CREATE TABLE community_post (
  id             BIGINT       NOT NULL AUTO_INCREMENT COMMENT '게시글 ID',
  member_id      BIGINT       NOT NULL COMMENT '작성 회원 ID',
  post_type      VARCHAR(20)  NOT NULL COMMENT '글 종류. NORMAL(일반) | POLL(투표)',
  title          VARCHAR(100) NOT NULL COMMENT '제목. 투표 글은 질문',
  body           TEXT         NOT NULL COMMENT '본문',
  view_count     INT          NOT NULL DEFAULT 0 COMMENT '조회 수. 상세 조회마다 1 증가',
  like_count     INT          NOT NULL DEFAULT 0 COMMENT '좋아요 수. 인기순 정렬 기준',
  comment_count  INT          NOT NULL DEFAULT 0 COMMENT '댓글 수. 댓글순 정렬 기준',
  created_at     DATETIME     NOT NULL COMMENT '작성 시각 (UTC)',
  updated_at     DATETIME     NOT NULL COMMENT '수정 시각 (UTC). 사용자 수정 기능은 없고 집계 수 갱신 시 바뀐다',
  deleted_at     DATETIME     NULL     COMMENT '숨김 시각 (UTC). 관리자 신고 처리로만 숨기며 숨긴 글은 조회에서 제외한다',
  PRIMARY KEY (id),
  KEY idx_post_latest (deleted_at, created_at),
  KEY idx_post_like (deleted_at, like_count),
  KEY idx_post_view (deleted_at, view_count),
  KEY idx_post_comment (deleted_at, comment_count),
  KEY idx_post_member (member_id, created_at),
  CONSTRAINT fk_post_member FOREIGN KEY (member_id) REFERENCES app_member (id),
  CONSTRAINT ck_post_type CHECK (post_type IN ('NORMAL', 'POLL'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='커뮤니티 게시글. 작성 후 수정·삭제 기능은 없고 작성자는 닉네임(가명)으로만 표시한다';

CREATE TABLE community_comment (
  id          BIGINT    NOT NULL AUTO_INCREMENT COMMENT '댓글 ID',
  post_id     BIGINT    NOT NULL COMMENT '게시글 ID',
  member_id   BIGINT    NOT NULL COMMENT '작성 회원 ID',
  body        TEXT      NOT NULL COMMENT '댓글 내용',
  created_at  DATETIME  NOT NULL COMMENT '작성 시각 (UTC)',
  updated_at  DATETIME  NOT NULL COMMENT '수정 시각 (UTC). 사용자 수정 기능은 없다',
  deleted_at  DATETIME  NULL     COMMENT '숨김 시각 (UTC). 관리자 신고 처리로만 숨긴다',
  PRIMARY KEY (id),
  KEY idx_comment_post (post_id, created_at),
  CONSTRAINT fk_comment_post FOREIGN KEY (post_id) REFERENCES community_post (id),
  CONSTRAINT fk_comment_member FOREIGN KEY (member_id) REFERENCES app_member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='게시글 댓글. 작성만 가능하고 수정·삭제와 대댓글은 없다';

CREATE TABLE community_post_like (
  post_id     BIGINT    NOT NULL COMMENT '게시글 ID',
  member_id   BIGINT    NOT NULL COMMENT '좋아요한 회원 ID',
  created_at  DATETIME  NOT NULL COMMENT '좋아요 시각 (UTC)',
  PRIMARY KEY (post_id, member_id),
  CONSTRAINT fk_like_post FOREIGN KEY (post_id) REFERENCES community_post (id),
  CONSTRAINT fk_like_member FOREIGN KEY (member_id) REFERENCES app_member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='게시글 좋아요. 1인 1회이며 취소하면 행을 삭제한다';

CREATE TABLE community_poll_option (
  id          BIGINT       NOT NULL AUTO_INCREMENT COMMENT '투표 선택지 ID',
  post_id     BIGINT       NOT NULL COMMENT '투표 게시글 ID (post_type = POLL)',
  sort_order  SMALLINT     NOT NULL COMMENT '선택지 순서',
  label       VARCHAR(100) NOT NULL COMMENT '선택지 문구',
  created_at  DATETIME     NOT NULL COMMENT '생성 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_poll_option_order (post_id, sort_order),
  CONSTRAINT fk_poll_option_post FOREIGN KEY (post_id) REFERENCES community_post (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='투표 글의 선택지. 글당 2~5개이며 득표 수는 community_poll_vote에서 센다';

CREATE TABLE community_poll_vote (
  post_id         BIGINT    NOT NULL COMMENT '투표 게시글 ID',
  member_id       BIGINT    NOT NULL COMMENT '투표한 회원 ID',
  poll_option_id  BIGINT    NOT NULL COMMENT '고른 선택지 ID. 같은 post_id의 선택지인지 애플리케이션에서 검증한다',
  created_at      DATETIME  NOT NULL COMMENT '투표 시각 (UTC)',
  PRIMARY KEY (post_id, member_id),
  KEY idx_vote_option (poll_option_id),
  CONSTRAINT fk_vote_post FOREIGN KEY (post_id) REFERENCES community_post (id),
  CONSTRAINT fk_vote_member FOREIGN KEY (member_id) REFERENCES app_member (id),
  CONSTRAINT fk_vote_option FOREIGN KEY (poll_option_id) REFERENCES community_poll_option (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='투표 기록. 1인 1표이며 PK로 중복 투표를 막는다. 변경·취소는 없다';

CREATE TABLE community_member_block (
  blocker_id  BIGINT    NOT NULL COMMENT '차단한 회원 ID',
  blocked_id  BIGINT    NOT NULL COMMENT '차단된 회원 ID',
  created_at  DATETIME  NOT NULL COMMENT '차단 시각 (UTC)',
  PRIMARY KEY (blocker_id, blocked_id),
  KEY idx_block_blocked (blocked_id),
  CONSTRAINT fk_block_blocker FOREIGN KEY (blocker_id) REFERENCES app_member (id),
  CONSTRAINT fk_block_blocked FOREIGN KEY (blocked_id) REFERENCES app_member (id),
  CONSTRAINT ck_block_not_self CHECK (blocker_id <> blocked_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='커뮤니티 사용자 차단. 단방향이며 차단한 회원에게만 상대의 글·댓글을 숨긴다';

CREATE TABLE content_report (
  id           BIGINT       NOT NULL AUTO_INCREMENT COMMENT '신고 ID',
  target_type  VARCHAR(20)  NOT NULL COMMENT '신고 대상 종류. POST | COMMENT | MEMBER',
  target_id    BIGINT       NOT NULL COMMENT '신고 대상 ID. 대상이 여러 테이블이라 FK를 걸지 않는다',
  reporter_id  BIGINT       NOT NULL COMMENT '신고한 회원 ID',
  reason       VARCHAR(500) NOT NULL COMMENT '신고 사유',
  status       VARCHAR(20)  NOT NULL COMMENT '처리 상태. RECEIVED(접수) | RESOLVED(조치 완료) | REJECTED(조치 없음)',
  handled_by   BIGINT       NULL     COMMENT '처리한 운영자 회원 ID (role = ADMIN)',
  handled_at   DATETIME     NULL     COMMENT '처리 시각 (UTC)',
  created_at   DATETIME     NOT NULL COMMENT '신고 시각 (UTC)',
  updated_at   DATETIME     NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_report_once (target_type, target_id, reporter_id),
  KEY idx_report_status (status, created_at),
  CONSTRAINT fk_report_reporter FOREIGN KEY (reporter_id) REFERENCES app_member (id),
  CONSTRAINT fk_report_handler FOREIGN KEY (handled_by) REFERENCES app_member (id),
  CONSTRAINT ck_report_target CHECK (target_type IN ('POST', 'COMMENT', 'MEMBER')),
  CONSTRAINT ck_report_status CHECK (status IN ('RECEIVED', 'RESOLVED', 'REJECTED'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='게시글·댓글·사용자 신고. 같은 회원이 같은 대상을 두 번 신고할 수 없다. 관리자 신고 관리에서 조회한다';
