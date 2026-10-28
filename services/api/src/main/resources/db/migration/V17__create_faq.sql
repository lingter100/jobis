-- FAQ (WF-ADM-10, WF-SUP-01). 편집 이력은 admin_audit_log(FAQ_EDIT)에 남긴다

CREATE TABLE faq (
  id          BIGINT       NOT NULL AUTO_INCREMENT COMMENT 'FAQ ID',
  category    VARCHAR(20)  NOT NULL COMMENT '분류. NEW_FEATURE(신규 기능 가이드) | TROUBLESHOOTING(문제 해결 가이드) | CUSTOM_USE(맞춤 이용 가이드) | SELF_SERVICE(셀프 이용 가이드)',
  question    VARCHAR(300) NOT NULL COMMENT '질문',
  answer      TEXT         NOT NULL COMMENT '답변. 실제 보관·백업·사이트 세션 정책과 맞게 쓴다 (WF-SUP-01)',
  sort_order  SMALLINT     NOT NULL COMMENT '분류 안에서의 표시 순서',
  published   BOOLEAN      NOT NULL DEFAULT FALSE COMMENT '사용자 화면 노출 여부',
  created_by  BIGINT       NOT NULL COMMENT '작성한 관리자 회원 ID',
  created_at  DATETIME     NOT NULL COMMENT '생성 시각 (UTC)',
  updated_at  DATETIME     NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  KEY idx_faq_category_order (category, sort_order),
  CONSTRAINT fk_faq_creator FOREIGN KEY (created_by) REFERENCES app_member (id),
  CONSTRAINT ck_faq_category CHECK (category IN ('NEW_FEATURE', 'TROUBLESHOOTING', 'CUSTOM_USE', 'SELF_SERVICE'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='FAQ 항목 (WF-ADM-10). 관리자가 편집하며 삭제 대신 숨김으로 내린다';
