-- 커뮤니티 주제 (WF-CMT-07). 기준: docs/requirements.md 5.14.1절, docs/database/server-erd.md ④절
-- 글당 주제는 0~1개다. 같은 주제 판단은 공백을 뺀 소문자 이름(normalized_name)으로 하고 표시는 처음 만든 이름을 쓴다.

CREATE TABLE community_topic (
  id               BIGINT       NOT NULL AUTO_INCREMENT COMMENT '주제 ID',
  name             VARCHAR(30)  NOT NULL COMMENT '표시 이름. 처음 만든 회원이 입력한 이름(공백 정리 후)',
  normalized_name  VARCHAR(30)  NOT NULL COMMENT '같은 주제 판단용 이름. 공백을 빼고 소문자로 바꾼 값',
  created_by       BIGINT       NOT NULL COMMENT '처음 만든 회원 ID. 도배 대응용',
  created_at       DATETIME     NOT NULL COMMENT '생성 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_topic_normalized (normalized_name),
  CONSTRAINT fk_topic_creator FOREIGN KEY (created_by) REFERENCES app_member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='커뮤니티 주제 (WF-CMT-07). 기업·직무·면접 등 자유 주제. 글 수는 저장하지 않고 조회할 때 보이는 글만 센다';

ALTER TABLE community_post
  ADD COLUMN topic_id BIGINT NULL COMMENT '주제 ID. 주제가 없으면 NULL',
  ADD KEY idx_post_topic (topic_id, created_at),
  ADD CONSTRAINT fk_post_topic FOREIGN KEY (topic_id) REFERENCES community_topic (id);
