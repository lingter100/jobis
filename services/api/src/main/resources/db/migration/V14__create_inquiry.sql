-- 문의 접수·첨부 (WF-SUP-02~04, ADR-0060). 첨부는 중앙 DB에 저장하고 문의 종료 30일 후 함께 삭제한다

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
  status             VARCHAR(20)  NOT NULL COMMENT '처리 상태. RECEIVED(접수) | IN_PROGRESS(처리 중) | ANSWERED(답변 완료) | CLOSED(종료). 관리자 화면의 접수·처리 중·완료는 RECEIVED·IN_PROGRESS·ANSWERED에 대응한다. 답변 작성·수정 이력은 감사 로그에 남긴다 (WF-ADM-09)',
  answer             TEXT         NULL     COMMENT '운영자 답변. 앱 안에서 조회한다. 문의 1건에 답변 1건',
  answered_by        BIGINT       NULL     COMMENT '답변한 운영자 회원 ID (role = ADMIN)',
  answered_at        DATETIME     NULL     COMMENT '답변 시각 (UTC)',
  closed_at          DATETIME     NULL     COMMENT '종료 시각 (UTC). 보관 기간 계산의 기준. 답변 완료(ANSWERED) 시 answered_at과 같은 값, 답변 없이 종료(CLOSED)하면 그 처리 시각',
  privacy_agreed_at  DATETIME     NOT NULL COMMENT '문의용 개인정보 수집·이용 동의 시각 (UTC). 동의 없이 접수하지 않는다 (WF-SUP-04)',
  created_at         DATETIME     NOT NULL COMMENT '접수 시각 (UTC)',
  updated_at         DATETIME     NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_inquiry_no (inquiry_no),
  UNIQUE KEY uk_inquiry_request (member_id, client_request_id),
  KEY idx_inquiry_closed (closed_at),
  CONSTRAINT fk_inquiry_member FOREIGN KEY (member_id) REFERENCES app_member (id),
  CONSTRAINT fk_inquiry_answered_by FOREIGN KEY (answered_by) REFERENCES app_member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='서비스 문의 (WF-SUP-02~04).
보관: 종료(closed_at) 후 30일이 지나면 배치로 첨부 파일과 행을 실제 삭제한다. deleted_at은 두지 않는다.
보관 기간은 기술 기본값이며 외부 공개 전 TD-03에서 확정한다 (확인 필요). 화면 안내문은 30일로 맞춘다.';

CREATE TABLE inquiry_attachment (
  id             BIGINT       NOT NULL AUTO_INCREMENT COMMENT '문의 첨부 ID',
  inquiry_id     BIGINT       NOT NULL COMMENT '문의 ID',
  content        MEDIUMBLOB   NOT NULL COMMENT '이미지 파일 내용. 중앙 DB에 저장해 ADR-0018 DB 교체·백업과 함께 움직인다 (ADR-0060). 문의 삭제 시 함께 삭제',
  original_name  VARCHAR(255) NOT NULL COMMENT '사용자가 올린 파일 이름',
  content_type   VARCHAR(50)  NOT NULL COMMENT '파일 MIME 형식. 이미지만 허용 (예: image/png, image/jpeg). 영상은 받지 않는다',
  size_bytes     INT          NOT NULL COMMENT '파일 크기(바이트). 5MiB(5,242,880) 이하',
  created_at     DATETIME     NOT NULL COMMENT '업로드 시각 (UTC)',
  PRIMARY KEY (id),
  CONSTRAINT fk_attachment_inquiry FOREIGN KEY (inquiry_id) REFERENCES inquiry (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='문의 첨부 이미지. 문의 1건에 최대 3개, 각 5MiB 이하 (구현 기준 2.3). 사용자가 직접 선택한 파일만 받는다 (WF-SUP-04).
화면 안내도 이 기준(이미지 3개, 각 5MiB)으로 표시한다.';
