-- 개인정보 암호화 대상 확대 1/3: 본문·첨부 암호문 컬럼 추가 (S15P31B103-362, ADR-0161)
-- 값은 API가 ADR-0159와 같은 방식으로 잠가 'v1:<키 ID>:<Base64URL>' 형식으로 넣는다. 첨부 이미지도 같은 글자 형식이다.
-- 기존 값은 V57(Java 마이그레이션)이 옮기고, 평문 컬럼은 V58이 지운다.

ALTER TABLE inquiry
  ADD COLUMN content_enc MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '문의 내용 암호문. 중앙 개인 자료가 자동으로 첨부되지 않는다 (ADR-0161)' AFTER content;

ALTER TABLE inquiry_message
  ADD COLUMN body_enc MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '글 내용 암호문. 원문 1~5,000자 (ADR-0161)' AFTER body;

ALTER TABLE inquiry_attachment
  ADD COLUMN content_enc MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '이미지 파일 내용 암호문. 원본 크기의 약 1.33배. 중앙 DB에 저장해 ADR-0018 DB 교체·백업과 함께 움직인다 (ADR-0072, ADR-0161). 문의 삭제 시 함께 삭제' AFTER content;

ALTER TABLE cover_letter
  ADD COLUMN items_enc MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '문항·답변 전체(JSON) 암호문. 수정할 때마다 전체를 다시 잠가 덮어쓴다 (ADR-0161)' AFTER items_json;

ALTER TABLE experience
  ADD COLUMN content_enc MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '경험 내용 암호문 (ADR-0161)' AFTER content,
  ADD COLUMN role_enc    MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '역할 암호문 (선택, ADR-0161)' AFTER role,
  ADD COLUMN action_enc  MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '행동 암호문 (선택, ADR-0161)' AFTER action,
  ADD COLUMN result_enc  MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '결과 암호문 (선택, ADR-0161)' AFTER result;
