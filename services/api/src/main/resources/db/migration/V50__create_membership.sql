-- 멤버십 등급별 하루 AI 한도와 이용권 테스트 결제 (S15P31B103-341, ADR-0149).
-- 설계 DDL(docs/database/server-schema.sql ③)과 같다. 결제 코드는 S15P31B103-342에서 연결한다.
-- 탈퇴 시 membership_order는 보존하고 ai_usage·member_membership은 삭제한다(AccountWithdrawalDataPolicy).

-- 회원·KST 날짜·작업별 AI 요청 수. 한도 값은 서버 설정(jobis.membership)으로 관리한다.
CREATE TABLE ai_usage (
  id             BIGINT      NOT NULL AUTO_INCREMENT,
  member_id      BIGINT      NOT NULL,
  usage_date     DATE        NOT NULL COMMENT 'KST 날짜',
  task_type      VARCHAR(30) NOT NULL COMMENT 'DRAFT | REVISION 등 AI 작업 종류',
  request_count  INT         NOT NULL DEFAULT 0,
  created_at     DATETIME    NOT NULL,
  updated_at     DATETIME    NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_ai_usage (member_id, usage_date, task_type),
  CONSTRAINT fk_ai_usage_member FOREIGN KEY (member_id) REFERENCES app_member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='회원별 AI 요청 한도 확인용 일별 집계. 요청 본문은 저장하지 않는다';

-- 이용권 주문·결제 원장. 토스페이먼츠 테스트 키로만 결제하며 실제 청구는 없다.
CREATE TABLE membership_order (
  id               CHAR(36)     CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '주문 ID(UUID), 토스 orderId',
  member_id        BIGINT       NOT NULL,
  plan             VARCHAR(20)  NOT NULL,
  period_days      SMALLINT     NOT NULL,
  order_name       VARCHAR(100) NOT NULL,
  amount           INT          NOT NULL COMMENT '서버가 정한 금액(원)',
  test_payment     BOOLEAN      NOT NULL,
  status           VARCHAR(20)  NOT NULL COMMENT 'READY | PAID | FAILED | CANCELED',
  payment_key      VARCHAR(200) NULL,
  method           VARCHAR(30)  NULL,
  failure_code     VARCHAR(100) NULL,
  failure_message  VARCHAR(500) NULL,
  approved_at      DATETIME(6)  NULL,
  canceled_at      DATETIME(6)  NULL,
  cancel_reason    VARCHAR(200) NULL,
  created_at       DATETIME(6)  NOT NULL,
  updated_at       DATETIME(6)  NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_membership_order_payment_key (payment_key),
  KEY idx_membership_order_member (member_id, created_at),
  CONSTRAINT ck_membership_order_plan CHECK (plan IN ('PLUS')),
  CONSTRAINT ck_membership_order_amount CHECK (amount > 0 AND period_days > 0),
  CONSTRAINT ck_membership_order_status CHECK (status IN ('READY', 'PAID', 'FAILED', 'CANCELED')),
  CONSTRAINT ck_membership_order_paid CHECK (status NOT IN ('PAID', 'CANCELED') OR (payment_key IS NOT NULL AND approved_at IS NOT NULL)),
  CONSTRAINT ck_membership_order_canceled CHECK ((status = 'CANCELED') = (canceled_at IS NOT NULL)),
  CONSTRAINT fk_membership_order_member FOREIGN KEY (member_id) REFERENCES app_member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='멤버십 이용권 주문. 탈퇴해도 운영 기록으로 보존한다';

-- PLUS 이용 기간. 지금 시각이 기간 안이고 회수되지 않은 행이 있으면 PLUS, 없으면 FREE다.
CREATE TABLE member_membership (
  id                BIGINT       NOT NULL AUTO_INCREMENT,
  member_id         BIGINT       NOT NULL,
  plan              VARCHAR(20)  NOT NULL,
  source            VARCHAR(20)  NOT NULL COMMENT 'PAYMENT | ADMIN',
  order_id          CHAR(36)     CHARACTER SET ascii COLLATE ascii_bin NULL,
  starts_at         DATETIME(6)  NOT NULL,
  ends_at           DATETIME(6)  NOT NULL,
  ai_request_count  INT          NOT NULL DEFAULT 0 COMMENT '이 기간에 결과를 받은 AI 요청 수(환불 판단)',
  revoked_at        DATETIME(6)  NULL,
  revoke_reason     VARCHAR(30)  NULL COMMENT 'REFUND | ADMIN_REVOKE',
  created_at        DATETIME(6)  NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_member_membership_order (order_id),
  KEY idx_member_membership_period (member_id, ends_at),
  CONSTRAINT ck_member_membership_plan CHECK (plan IN ('PLUS')),
  CONSTRAINT ck_member_membership_source CHECK (source IN ('PAYMENT', 'ADMIN')),
  CONSTRAINT ck_member_membership_order CHECK ((source = 'PAYMENT') = (order_id IS NOT NULL)),
  CONSTRAINT ck_member_membership_period CHECK (ends_at > starts_at),
  CONSTRAINT ck_member_membership_revoke CHECK ((revoked_at IS NULL) = (revoke_reason IS NULL) AND (revoke_reason IS NULL OR revoke_reason IN ('REFUND', 'ADMIN_REVOKE'))),
  CONSTRAINT fk_member_membership_member FOREIGN KEY (member_id) REFERENCES app_member (id),
  CONSTRAINT fk_member_membership_order FOREIGN KEY (order_id) REFERENCES membership_order (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='멤버십 PLUS 이용 기간. 탈퇴 시 계정과 함께 삭제한다';
