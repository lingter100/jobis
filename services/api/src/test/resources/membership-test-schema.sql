-- V50의 H2 통합 테스트용 스키마. MySQL 전용 문자셋·정렬·ENGINE·COMMENT만 제외한다.
CREATE TABLE ai_usage (
  id             BIGINT      NOT NULL AUTO_INCREMENT PRIMARY KEY,
  member_id      BIGINT      NOT NULL,
  usage_date     DATE        NOT NULL,
  task_type      VARCHAR(30) NOT NULL,
  request_count  INT         NOT NULL DEFAULT 0,
  created_at     DATETIME    NOT NULL,
  updated_at     DATETIME    NOT NULL,
  CONSTRAINT uk_ai_usage UNIQUE (member_id, usage_date, task_type),
  FOREIGN KEY (member_id) REFERENCES app_member(id)
);
CREATE TABLE membership_order (
  id               CHAR(36)     NOT NULL PRIMARY KEY,
  member_id        BIGINT       NOT NULL,
  plan             VARCHAR(20)  NOT NULL,
  period_days      SMALLINT     NOT NULL,
  order_name       VARCHAR(100) NOT NULL,
  amount           INT          NOT NULL,
  test_payment     BOOLEAN      NOT NULL,
  status           VARCHAR(20)  NOT NULL,
  payment_key      VARCHAR(200) NULL,
  method           VARCHAR(30)  NULL,
  failure_code     VARCHAR(100) NULL,
  failure_message  VARCHAR(500) NULL,
  approved_at      DATETIME(6)  NULL,
  canceled_at      DATETIME(6)  NULL,
  cancel_reason    VARCHAR(200) NULL,
  created_at       DATETIME(6)  NOT NULL,
  updated_at       DATETIME(6)  NOT NULL,
  CONSTRAINT uk_membership_order_payment_key UNIQUE (payment_key),
  CONSTRAINT ck_membership_order_plan CHECK (plan IN ('PLUS')),
  CONSTRAINT ck_membership_order_status CHECK (status IN ('READY', 'PAID', 'FAILED', 'CANCELED')),
  FOREIGN KEY (member_id) REFERENCES app_member(id)
);
CREATE TABLE member_membership (
  id                BIGINT       NOT NULL AUTO_INCREMENT PRIMARY KEY,
  member_id         BIGINT       NOT NULL,
  plan              VARCHAR(20)  NOT NULL,
  source            VARCHAR(20)  NOT NULL,
  order_id          CHAR(36)     NULL,
  starts_at         DATETIME(6)  NOT NULL,
  ends_at           DATETIME(6)  NOT NULL,
  ai_request_count  INT          NOT NULL DEFAULT 0,
  revoked_at        DATETIME(6)  NULL,
  revoke_reason     VARCHAR(30)  NULL,
  created_at        DATETIME(6)  NOT NULL,
  CONSTRAINT uk_member_membership_order UNIQUE (order_id),
  CONSTRAINT ck_member_membership_source CHECK (source IN ('PAYMENT', 'ADMIN')),
  CONSTRAINT ck_member_membership_period CHECK (ends_at > starts_at),
  FOREIGN KEY (member_id) REFERENCES app_member(id),
  FOREIGN KEY (order_id) REFERENCES membership_order(id)
);
