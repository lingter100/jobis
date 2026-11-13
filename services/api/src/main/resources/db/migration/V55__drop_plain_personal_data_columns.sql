-- 개인정보 컬럼 암호화 3/3: 변환 확인 뒤 평문 컬럼 삭제 (S15P31B103-319, ADR-0163)
-- 이 마이그레이션을 적용하면 이전 API 이미지는 시작하지 못한다. 되돌리려면 적용 전 DB 백업을 복원해야 한다.

-- 1) 변환 확인. V54가 옮기지 않은 행이 하나라도 있으면 CHECK 추가가 실패해 아래 삭제까지 가지 않는다.
ALTER TABLE app_member
  ADD CONSTRAINT ck_member_identity_converted CHECK (
    (real_name IS NULL OR real_name_enc IS NOT NULL)
    AND (phone_number IS NULL OR (phone_number_enc IS NOT NULL AND phone_number_hash IS NOT NULL)));

ALTER TABLE admin_profile
  ADD CONSTRAINT ck_admin_profile_converted CHECK (
    (real_name IS NULL OR real_name_enc IS NOT NULL)
    AND (work_phone IS NULL OR work_phone_enc IS NOT NULL));

ALTER TABLE inquiry
  ADD CONSTRAINT ck_inquiry_reply_email_converted CHECK (reply_email IS NULL OR reply_email_enc IS NOT NULL);

ALTER TABLE application_profile
  ADD CONSTRAINT ck_application_profile_converted CHECK (rows_enc IS NOT NULL);

-- 2) 확인용 CHECK를 빼고 평문 컬럼과 평문 인덱스를 지운다.
ALTER TABLE app_member DROP CHECK ck_member_identity_converted;
ALTER TABLE app_member
  DROP INDEX idx_member_phone,
  DROP COLUMN real_name,
  DROP COLUMN phone_number;

ALTER TABLE admin_profile DROP CHECK ck_admin_profile_converted;
ALTER TABLE admin_profile
  DROP COLUMN real_name,
  DROP COLUMN work_phone;

ALTER TABLE inquiry DROP CHECK ck_inquiry_reply_email_converted;
ALTER TABLE inquiry
  DROP COLUMN reply_email;

ALTER TABLE application_profile DROP CHECK ck_application_profile_converted;
ALTER TABLE application_profile
  DROP COLUMN rows_json,
  MODIFY rows_enc MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '지원용 이력 전체(JSON) 암호문. 수정할 때마다 전체를 다시 잠가 덮어쓴다 (ADR-0163)';

-- 3) 암호문 컬럼에는 'v1:' 형식만 들어가게 한다. 평문이 잘못 저장되는 것을 DB에서도 막는다.
ALTER TABLE app_member
  ADD CONSTRAINT ck_member_identity_encrypted CHECK (
    (real_name_enc IS NULL OR real_name_enc LIKE 'v1:%')
    AND (phone_number_enc IS NULL OR phone_number_enc LIKE 'v1:%')),
  ADD CONSTRAINT ck_member_phone_hash CHECK ((phone_number_enc IS NULL) = (phone_number_hash IS NULL));

ALTER TABLE admin_profile
  ADD CONSTRAINT ck_admin_profile_encrypted CHECK (
    (real_name_enc IS NULL OR real_name_enc LIKE 'v1:%')
    AND (work_phone_enc IS NULL OR work_phone_enc LIKE 'v1:%'));

ALTER TABLE inquiry
  ADD CONSTRAINT ck_inquiry_reply_email_encrypted CHECK (reply_email_enc IS NULL OR reply_email_enc LIKE 'v1:%');

ALTER TABLE application_profile
  ADD CONSTRAINT ck_application_profile_encrypted CHECK (rows_enc LIKE 'v1:%');
