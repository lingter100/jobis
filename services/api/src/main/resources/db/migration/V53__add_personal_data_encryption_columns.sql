-- 개인정보 컬럼 암호화 1/3: 암호문·검색용 해시 컬럼 추가 (S15P31B103-319, ADR-0159)
-- 값은 API가 AES-256-GCM으로 잠가 'v1:<키 ID>:<Base64URL>' 형식으로 넣는다. MySQL 함수로는 만들 수 없어
-- 기존 값은 V54(Java 마이그레이션)가 옮기고, 평문 컬럼은 V55가 지운다.

ALTER TABLE app_member
  ADD COLUMN real_name_enc     VARCHAR(400) CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '실명 암호문. 아이디 찾기 본인 확인용. 탈퇴 시 비운다 (ADR-0089, ADR-0159)' AFTER phone_number,
  ADD COLUMN phone_number_enc  VARCHAR(160) CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '휴대폰 번호 암호문. 숫자만 남긴 값을 잠근다. 인증하지 않은 값이며 탈퇴 시 비운다 (ADR-0089, ADR-0159)' AFTER real_name_enc,
  ADD COLUMN phone_number_hash VARCHAR(73)  CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '휴대폰 번호 검색용 해시. <키 ID>:<HMAC-SHA256 64자>. 아이디 찾기 조회에만 쓰고 탈퇴 시 비운다 (ADR-0159)' AFTER phone_number_enc,
  ADD KEY idx_member_phone_hash (phone_number_hash);

ALTER TABLE admin_profile
  ADD COLUMN real_name_enc  VARCHAR(400) CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '실명 암호문. 새로 발급할 때는 필수이며, 이 표 도입 전 관리자만 NULL일 수 있다 (ADR-0159)' AFTER real_name,
  ADD COLUMN work_phone_enc VARCHAR(160) CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '업무 연락처 암호문 (선택). 해지하면 지운다 (ADR-0159)' AFTER work_phone;

ALTER TABLE inquiry
  ADD COLUMN reply_email_enc VARCHAR(1500) CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '답변 등록 안내를 받을 이메일 암호문 (선택). 안내 메일에는 답변 본문을 넣지 않는다 (ADR-0159)' AFTER reply_email;

ALTER TABLE application_profile
  ADD COLUMN rows_enc MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '지원용 이력 전체(JSON) 암호문. 수정할 때마다 전체를 다시 잠가 덮어쓴다 (ADR-0159)' AFTER rows_json;
