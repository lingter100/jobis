-- 공지사항 (WF-ADM-10, SC-31). 게시·내림 이력은 admin_audit_log(NOTICE_PUBLISH·NOTICE_UNPUBLISH)에 남긴다

CREATE TABLE notice (
  id            BIGINT        NOT NULL AUTO_INCREMENT COMMENT '공지사항 ID',
  title         VARCHAR(200)  NOT NULL COMMENT '제목',
  body          MEDIUMTEXT    NOT NULL COMMENT '본문. HTML 없이 일반 텍스트로 저장하고 화면은 줄바꿈만 살린다',
  pinned        BOOLEAN       NOT NULL COMMENT '목록 상단 고정 여부',
  published_at  DATETIME      NULL     COMMENT '게시 시각 (UTC). NULL이면 작성 중(비공개). 현재 시각 이후면 예약 게시',
  created_by    BIGINT        NOT NULL COMMENT '작성한 관리자 회원 ID',
  created_at    DATETIME      NOT NULL COMMENT '생성 시각 (UTC)',
  updated_at    DATETIME      NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  KEY idx_notice_published (published_at),
  CONSTRAINT fk_notice_creator FOREIGN KEY (created_by) REFERENCES app_member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='서비스 공지사항. 관리자만 작성한다. 내리면 published_at을 NULL로 바꾼다';
