-- 문의 접수·대화·첨부 (WF-SUP-02~04, WF-ADM-09, ADR-0060·0061). 첨부는 중앙 DB에 저장하고 문의 종료 30일 후 함께 삭제한다

CREATE TABLE inquiry (
  id                 BIGINT       NOT NULL AUTO_INCREMENT COMMENT '문의 ID',
  inquiry_no         VARCHAR(20)  NOT NULL COMMENT '접수번호. INQ-YYYYMMDD-NNNN 형식. 접수 결과로 사용자에게 보여준다 (WF-SUP-03)',
  member_id          BIGINT       NOT NULL COMMENT '문의한 회원 ID. 회원만 문의할 수 있다. 로그인할 수 없는 사람의 문의 경로는 TD-03 결정 전까지 보류',
  client_request_id  CHAR(36)     NOT NULL COMMENT '웹이 문의 창을 열 때 만든 요청 ID(UUID). 같은 요청을 다시 보내면 새로 접수하지 않고 처음 접수번호를 돌려준다 (WF-SUP-03)',
  inquiry_type       VARCHAR(30)  NOT NULL COMMENT '문의 유형. SERVICE(서비스 이용) | COVER_LETTER(자기소개서 작성·관리) | AUTO_APPLY(지원서 자동 입력) | JOB_POSTING(채용공고) | ACCOUNT(계정·로그인) | BUG_REPORT(오류 신고) | OTHER(기타)',
  content            TEXT         NOT NULL COMMENT '문의 내용. 중앙 개인 자료가 자동으로 첨부되지 않는다',
  reply_email        VARCHAR(255) NOT NULL COMMENT '답변 받을 이메일',
  posting_id         VARCHAR(191) COLLATE utf8mb4_bin NULL COMMENT '공고 오류 신고일 때 공개 공고 API의 문자열 ID (WF-JOB-09). 중앙 공고 표가 없어 FK를 두지 않는다 (ADR-0060). 그 외에는 NULL',
  posting_url        VARCHAR(2048) NULL    COMMENT '공고 오류 신고일 때 신고한 공고 상세 주소. 그 외에는 NULL',
  status             VARCHAR(20)  NOT NULL COMMENT '처리 상태. RECEIVED(접수) | IN_PROGRESS(처리 중) | ANSWERED(답변 완료) | CLOSED(종료). 관리자 답변 → ANSWERED, 사용자 추가 질문 → RECEIVED, 관리자 사유 종료 또는 답변 후 7일 무응답 자동 종료 → CLOSED. CLOSED에는 더 쓸 수 없다 (WF-ADM-09, ADR-0061)',
  answered_at        DATETIME     NULL     COMMENT '첫 관리자 답변 시각 (UTC). 답변 본문은 inquiry_message에 둔다',
  last_answered_at   DATETIME     NULL     COMMENT '마지막 관리자 답변 시각 (UTC). 7일 무응답 자동 종료의 기준',
  closed_at          DATETIME     NULL     COMMENT '종료(CLOSED) 처리 시각 (UTC). 보관 기간 계산의 기준',
  closed_reason      VARCHAR(500) NULL     COMMENT '종료 사유. 관리자가 적은 사유 또는 "자동 종료"',
  privacy_agreed_at  DATETIME     NOT NULL COMMENT '문의용 개인정보 수집·이용 동의 시각 (UTC). 동의 없이 접수하지 않는다 (WF-SUP-04)',
  created_at         DATETIME     NOT NULL COMMENT '접수 시각 (UTC)',
  updated_at         DATETIME     NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_inquiry_no (inquiry_no),
  UNIQUE KEY uk_inquiry_request (member_id, client_request_id),
  KEY idx_inquiry_closed (closed_at),
  KEY idx_inquiry_status (status, last_answered_at),
  CONSTRAINT fk_inquiry_member FOREIGN KEY (member_id) REFERENCES app_member (id),
  CONSTRAINT ck_inquiry_closed CHECK ((status = 'CLOSED') = (closed_at IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='서비스 문의 (WF-SUP-02~04). 첫 질문은 content, 이후 대화는 inquiry_message에 둔다 (ADR-0061).
보관: 종료(closed_at) 후 30일이 지나면 배치로 대화·첨부와 행을 실제 삭제한다. deleted_at은 두지 않는다.
보관 기간은 기술 기본값이며 외부 공개 전 TD-03에서 확정한다 (확인 필요). 화면 안내문은 30일로 맞춘다.';

CREATE TABLE inquiry_message (
  id                 BIGINT       NOT NULL AUTO_INCREMENT COMMENT '문의 대화 글 ID',
  inquiry_id         BIGINT       NOT NULL COMMENT '문의 ID',
  author_type        VARCHAR(10)  NOT NULL COMMENT '작성자 종류. USER(문의한 회원의 추가 질문) | ADMIN(관리자 답변)',
  author_member_id   BIGINT       NOT NULL COMMENT '작성한 회원 ID. USER면 문의한 회원, ADMIN이면 답변한 관리자',
  body               TEXT         NOT NULL COMMENT '글 내용. 1~5,000자',
  client_request_id  CHAR(36)     NOT NULL COMMENT '화면이 글 입력란을 열 때 만든 요청 ID(UUID). 같은 요청을 다시 보내면 새로 저장하지 않는다',
  created_at         DATETIME     NOT NULL COMMENT '작성 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_inquiry_message_request (inquiry_id, client_request_id),
  KEY idx_inquiry_message_order (inquiry_id, created_at),
  CONSTRAINT fk_message_inquiry FOREIGN KEY (inquiry_id) REFERENCES inquiry (id),
  CONSTRAINT fk_message_author FOREIGN KEY (author_member_id) REFERENCES app_member (id),
  CONSTRAINT ck_message_author_type CHECK (author_type IN ('USER', 'ADMIN'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='문의 대화 (ADR-0061). 첫 질문 뒤의 추가 질문·관리자 답변을 시간순으로 쌓는다. 수정·삭제하지 않고 문의와 함께 삭제한다';

CREATE TABLE inquiry_attachment (
  id             BIGINT       NOT NULL AUTO_INCREMENT COMMENT '문의 첨부 ID',
  inquiry_id     BIGINT       NOT NULL COMMENT '문의 ID',
  message_id     BIGINT       NULL     COMMENT '첨부가 달린 대화 글 ID. NULL이면 첫 문의의 첨부 (ADR-0061)',
  content        MEDIUMBLOB   NOT NULL COMMENT '이미지 파일 내용. 중앙 DB에 저장해 ADR-0018 DB 교체·백업과 함께 움직인다 (ADR-0060). 문의 삭제 시 함께 삭제',
  original_name  VARCHAR(255) NOT NULL COMMENT '사용자가 올린 파일 이름',
  content_type   VARCHAR(50)  NOT NULL COMMENT '파일 MIME 형식. 이미지만 허용 (예: image/png, image/jpeg). 영상은 받지 않는다',
  size_bytes     INT          NOT NULL COMMENT '파일 크기(바이트). 2MiB(2,097,152) 이하',
  created_at     DATETIME     NOT NULL COMMENT '업로드 시각 (UTC)',
  PRIMARY KEY (id),
  CONSTRAINT fk_attachment_inquiry FOREIGN KEY (inquiry_id) REFERENCES inquiry (id),
  CONSTRAINT fk_attachment_message FOREIGN KEY (message_id) REFERENCES inquiry_message (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='문의 첨부 이미지. 글(첫 문의·추가 질문·관리자 답변)당 최대 3개, 각 2MiB 이하, 문의당 10개까지 (ADR-0061). 사용자가 직접 선택한 파일만 받는다 (WF-SUP-04).
화면 안내도 이 기준(글당 3개, 각 2MB)으로 표시한다.';
