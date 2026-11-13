-- 개인정보 암호화 대상 확대 3/3: 변환 확인 뒤 평문 컬럼 삭제 (S15P31B103-362, ADR-0165)
-- 이 마이그레이션을 적용하면 이전 API 이미지는 시작하지 못한다. 되돌리려면 평문 컬럼을 다시 만들고 키로 풀어 채우는
-- 반대 방향 마이그레이션을 새로 만들어야 한다.

-- 1) 변환 확인. V57이 옮기지 않은 행이 하나라도 있으면 CHECK 추가가 실패해 아래 삭제까지 가지 않는다.
ALTER TABLE inquiry
  ADD CONSTRAINT ck_inquiry_content_converted CHECK (content_enc IS NOT NULL);

ALTER TABLE inquiry_message
  ADD CONSTRAINT ck_inquiry_message_body_converted CHECK (body_enc IS NOT NULL);

ALTER TABLE inquiry_attachment
  ADD CONSTRAINT ck_inquiry_attachment_content_converted CHECK (content_enc IS NOT NULL);

ALTER TABLE cover_letter
  ADD CONSTRAINT ck_cover_letter_items_converted CHECK (items_enc IS NOT NULL);

ALTER TABLE experience
  ADD CONSTRAINT ck_experience_content_converted CHECK (
    content_enc IS NOT NULL
    AND (role IS NULL OR role_enc IS NOT NULL)
    AND (action IS NULL OR action_enc IS NOT NULL)
    AND (result IS NULL OR result_enc IS NOT NULL));

-- 2) 확인용 CHECK를 빼고 평문 컬럼을 지운다. 본문 암호문은 비어 있을 수 없게 한다.
ALTER TABLE inquiry DROP CHECK ck_inquiry_content_converted;
ALTER TABLE inquiry
  DROP COLUMN content,
  MODIFY content_enc MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '문의 내용 암호문. 중앙 개인 자료가 자동으로 첨부되지 않는다 (ADR-0165)';

ALTER TABLE inquiry_message DROP CHECK ck_inquiry_message_body_converted;
ALTER TABLE inquiry_message
  DROP COLUMN body,
  MODIFY body_enc MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '글 내용 암호문. 원문 1~5,000자 (ADR-0165)';

ALTER TABLE inquiry_attachment DROP CHECK ck_inquiry_attachment_content_converted;
ALTER TABLE inquiry_attachment
  DROP COLUMN content,
  MODIFY content_enc MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '이미지 파일 내용 암호문. 원본 크기의 약 1.33배. 중앙 DB에 저장해 ADR-0018 DB 교체·백업과 함께 움직인다 (ADR-0072, ADR-0165). 문의 삭제 시 함께 삭제';

ALTER TABLE cover_letter DROP CHECK ck_cover_letter_items_converted;
ALTER TABLE cover_letter
  DROP COLUMN items_json,
  MODIFY items_enc MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '문항·답변 전체(JSON) 암호문. 수정할 때마다 전체를 다시 잠가 덮어쓴다 (ADR-0165)';

ALTER TABLE experience DROP CHECK ck_experience_content_converted;
ALTER TABLE experience
  DROP COLUMN content,
  DROP COLUMN role,
  DROP COLUMN action,
  DROP COLUMN result,
  MODIFY content_enc MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '경험 내용 암호문 (ADR-0165)';

-- 3) 암호문 컬럼에는 'v1:' 형식만 들어가게 한다. 평문이 잘못 저장되는 것을 DB에서도 막는다.
ALTER TABLE inquiry
  ADD CONSTRAINT ck_inquiry_content_encrypted CHECK (content_enc LIKE 'v1:%');

ALTER TABLE inquiry_message
  ADD CONSTRAINT ck_inquiry_message_body_encrypted CHECK (body_enc LIKE 'v1:%');

ALTER TABLE inquiry_attachment
  ADD CONSTRAINT ck_inquiry_attachment_content_encrypted CHECK (content_enc LIKE 'v1:%');

ALTER TABLE cover_letter
  ADD CONSTRAINT ck_cover_letter_items_encrypted CHECK (items_enc LIKE 'v1:%');

ALTER TABLE experience
  ADD CONSTRAINT ck_experience_content_encrypted CHECK (
    content_enc LIKE 'v1:%'
    AND (role_enc IS NULL OR role_enc LIKE 'v1:%')
    AND (action_enc IS NULL OR action_enc LIKE 'v1:%')
    AND (result_enc IS NULL OR result_enc LIKE 'v1:%'));
