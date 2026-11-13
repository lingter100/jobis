-- 지정된 빈 시험 DB에서만 실행한다. MySQL 8.0.46 네이티브 회귀 통과 (2026-10-21 서버 실행·관리자 제약 추가).
-- 세 설계 DDL 적용 후 mysql --batch의 표준 입력으로 실행한다 (--force 사용 금지).
DELIMITER //
CREATE PROCEDURE jobis_test_assert(IN ok BOOLEAN, IN msg VARCHAR(128))
BEGIN
  IF ok IS NULL OR NOT ok THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = msg; END IF;
END//
CREATE PROCEDURE jobis_test_reject(IN statement_text TEXT, IN expected_errno INT)
BEGIN
  DECLARE actual_errno INT DEFAULT 0;
  SET @jobis_test_sql = statement_text;
  PREPARE jobis_test_statement FROM @jobis_test_sql;
  BEGIN
    DECLARE CONTINUE HANDLER FOR SQLEXCEPTION
      GET DIAGNOSTICS CONDITION 1 actual_errno = MYSQL_ERRNO;
    EXECUTE jobis_test_statement;
  END;
  DEALLOCATE PREPARE jobis_test_statement;
  CALL jobis_test_assert(actual_errno = expected_errno, 'Expected constraint error was not observed');
END//
DELIMITER ;

CALL jobis_test_assert(DATABASE() = 'jobis_erd_test', 'Use jobis_erd_test only');
CALL jobis_test_assert((SELECT COUNT(*) = 0 FROM app_member), 'Use empty test data only');
CALL jobis_test_assert(@@SESSION.foreign_key_checks = 1, 'Foreign key checks must be enabled');
-- TEMPORARY TABLE의 ALTER도 암묵적 COMMIT을 유발할 수 있어 fixture 트랜잭션 전에 구성한다.
CREATE TEMPORARY TABLE jobis_test_source AS SELECT source_posting_key FROM job_posting WHERE FALSE;
ALTER TABLE jobis_test_source ADD UNIQUE KEY (source_posting_key);
START TRANSACTION;
INSERT INTO app_member (id,email,nickname,role,status,terms_agreed_at,privacy_agreed_at,created_at,updated_at)
VALUES (94101,'test-a@example.com','test-A','USER','ACTIVE',NOW(),NOW(),NOW(),NOW()),
       (94102,'test-b@example.com','test-B','USER','ACTIVE',NOW(),NOW(),NOW(),NOW());

INSERT INTO attachment_file (id,member_id,file_type,display_name,storage_key,mime_type,size_bytes,content_hash,upload_status,created_at,updated_at)
VALUES ('file-a',94101,'RESUME','synthetic.pdf','synthetic/a','application/pdf',1,REPEAT('a',64),'READY',NOW(),NOW());
INSERT INTO experience (id,member_id,title,content_enc,source,source_file_id,source_file_hash,created_at,updated_at)
VALUES ('experience-a',94101,'synthetic','v1:k:c','EXTRACTED','file-a',REPEAT('a',64),NOW(),NOW());
CALL jobis_test_reject(
  'UPDATE experience SET member_id=94102 WHERE id=''experience-a''',1452);
UPDATE experience SET source_file_id=NULL WHERE id='experience-a';
DELETE FROM attachment_file WHERE id='file-a';
CALL jobis_test_assert(
  (SELECT source='EXTRACTED' AND source_file_id IS NULL AND source_file_hash=REPEAT('a',64)
   FROM experience WHERE id='experience-a'),'Extracted provenance must survive file deletion');

INSERT INTO application (id,member_id,job_posting_id,job_posting_version,position_id,company_name,position_name,process_status,created_at,updated_at)
VALUES ('app-a',94101,1,1,1,'synthetic','IT','UNCONFIRMED',NOW(),NOW()),
       ('app-b',94101,2,1,2,'synthetic','IT','UNCONFIRMED',NOW(),NOW());
INSERT INTO runner_instance (id,host,max_concurrency,status,started_at,created_at,updated_at)
VALUES ('runner-1','synthetic-host',1,'ONLINE',NOW(),NOW(),NOW());
INSERT INTO application_run (id,member_id,application_id,status,queued_at,lease_owner,created_at,updated_at)
VALUES ('run-a',94101,'app-a','RUNNING',NOW(),'runner-1',NOW(),NOW());
INSERT INTO submission_payload (id,member_id,application_id,schema_version,capture_basis,payload_json,content_hash,created_at)
VALUES ('payload-a',94101,'app-a',1,'SITE_VERIFIED',
        JSON_OBJECT('schemaVersion',1,'fields',JSON_OBJECT('name','synthetic'),'consents',JSON_ARRAY()),
        REPEAT('b',64),NOW());
-- fixture 해시는 DB 제약 시험용이다. canonical JSON 해시 검증은 API/runner 계약 시험에서 수행한다.
INSERT INTO submission_approval (id,member_id,application_id,run_id,payload_id,approved_at,expires_at,created_at,updated_at)
VALUES ('approval-a',94101,'app-a','run-a','payload-a',
        '2026-10-20 00:00:00','2026-10-20 00:10:00',NOW(),NOW());
CALL jobis_test_reject(
  'UPDATE submission_approval SET expires_at=''2026-10-20 00:10:01'' WHERE id=''approval-a''',3819);
CALL jobis_test_reject(
  'UPDATE submission_approval SET application_id=''app-b'' WHERE id=''approval-a''',1452);
INSERT INTO submission_record
  (id,member_id,application_id,run_id,payload_id,approval_id,submit_method,idempotency_key,submitted_at,result,created_at,updated_at)
VALUES ('submission-a',94101,'app-a','run-a','payload-a','approval-a',
        'AUTO','request-a',NOW(),'INTENT_RECORDED',NOW(),NOW());
CALL jobis_test_reject(
  'INSERT INTO submission_record (id,member_id,application_id,run_id,payload_id,approval_id,submit_method,idempotency_key,submitted_at,result,created_at,updated_at)
   SELECT ''submission-b'',member_id,application_id,run_id,payload_id,approval_id,submit_method,''request-b'',submitted_at,result,created_at,updated_at
   FROM submission_record WHERE id=''submission-a''',1062);
CALL jobis_test_reject(
  'UPDATE submission_record SET result=''CONFIRMED'' WHERE id=''submission-a''',3819);
UPDATE submission_record
SET result='CONFIRMED',evidence_type='RECEIPT_NO',receipt_no='synthetic-receipt',evidence_verified_at=NOW()
WHERE id='submission-a';
CALL jobis_test_assert(
  (SELECT result='CONFIRMED' FROM submission_record WHERE id='submission-a'),'Evidence-backed result must be accepted');

-- 서버 실행 기준(2026-10-21): 대기열·취소 주체·승인-실행 연결
CALL jobis_test_reject(
  'INSERT INTO application_run (id,member_id,application_id,status,queued_at,created_at,updated_at)
   VALUES (''run-b'',94101,''app-b'',''QUEUED'',NOW(),NOW(),NOW())',1062);
CALL jobis_test_reject('UPDATE application_run SET status=''CANCELED'' WHERE id=''run-a''',3819);
CALL jobis_test_reject(
  'INSERT INTO submission_approval (id,member_id,application_id,run_id,payload_id,approved_at,expires_at,created_at,updated_at)
   VALUES (''approval-x'',94101,''app-a'',''run-missing'',''payload-a'',''2026-10-20 00:00:00'',''2026-10-20 00:05:00'',NOW(),NOW())',1452);

-- 자동 지원 동의·사이트 세션 메타데이터
INSERT INTO apply_site (site_key,display_name,auto_apply_supported,created_at,updated_at)
VALUES ('synthetic.example','synthetic',FALSE,NOW(),NOW());
INSERT INTO auto_apply_consent (id,member_id,consent_version,agreed_at,created_at,updated_at)
VALUES ('consent-a',94101,'v1',NOW(),NOW(),NOW());
CALL jobis_test_reject(
  'INSERT INTO auto_apply_consent (id,member_id,consent_version,agreed_at,created_at,updated_at)
   VALUES (''consent-b'',94101,''v1'',NOW(),NOW(),NOW())',1062);
INSERT INTO site_session (id,member_id,site_key,status,last_used_at,expires_at,created_at,updated_at)
VALUES ('session-a',94101,'synthetic.example','ACTIVE','2026-10-20 00:00:00','2026-11-19 00:00:00',NOW(),NOW());
CALL jobis_test_reject(
  'INSERT INTO site_session (id,member_id,site_key,status,last_used_at,expires_at,created_at,updated_at)
   VALUES (''session-b'',94101,''synthetic.example'',''ACTIVE'',NOW(),NOW(),NOW(),NOW())',1062);
CALL jobis_test_reject('UPDATE site_session SET expires_at=''2026-11-19 00:00:01'' WHERE id=''session-a''',3819);
CALL jobis_test_reject('UPDATE site_session SET status=''REVOKED'' WHERE id=''session-a''',3819);
UPDATE site_session SET status='REVOKED',revoked_at=NOW(),revoke_reason='USER_DISCONNECT' WHERE id='session-a';
INSERT INTO site_session (id,member_id,site_key,status,last_used_at,expires_at,created_at,updated_at)
VALUES ('session-c',94101,'synthetic.example','ACTIVE',NOW(),NOW(),NOW(),NOW());

-- 관리자: 회원 정지 사유·수동 공고·게시 상태
CALL jobis_test_reject('UPDATE app_member SET status=''SUSPENDED'' WHERE id=94102',3819);
INSERT INTO company (id,name,normalized_name,created_at,updated_at) VALUES (94101,'synthetic','synthetic',NOW(),NOW());
CALL jobis_test_reject(
  'INSERT INTO job_posting (company_id,origin,registered_by,source_posting_key,source_url,normalized_source_url,title,status,first_collected_at,last_collected_at,created_at,updated_at)
   VALUES (94101,''MANUAL'',94101,''m'',''m'',''m'',''synthetic'',''PUBLISHED'',NOW(),NOW(),NOW(),NOW())',3819);
INSERT INTO job_posting (company_id,origin,registered_by,manual_reason,source_posting_key,source_url,normalized_source_url,title,status,first_collected_at,last_collected_at,created_at,updated_at)
VALUES (94101,'MANUAL',94101,'synthetic','m','m','m','synthetic','PUBLISHED',NOW(),NOW(),NOW(),NOW());
CALL jobis_test_reject(
  'INSERT INTO job_posting (company_id,origin,registered_by,manual_reason,source_posting_key,source_url,normalized_source_url,title,status,first_collected_at,last_collected_at,created_at,updated_at)
   VALUES (94101,''MANUAL'',94101,''synthetic'',''m2'',''m'',''m'',''synthetic'',''PUBLISHED'',NOW(),NOW(),NOW(),NOW())',1062);
CALL jobis_test_reject('UPDATE job_posting SET visibility=''DELETED'' WHERE company_id=94101',3819);

-- 개인정보 컬럼 암호화 (ADR-0159): 암호문 컬럼은 'v1:' 형식만 받고, 휴대폰 번호 암호문과 검색용 해시는 함께 있거나 함께 없다.
CALL jobis_test_reject('UPDATE app_member SET real_name_enc=''plain name'' WHERE id=94101',3819);
CALL jobis_test_reject('UPDATE app_member SET phone_number_enc=''01012345678'',phone_number_hash=''k:h'' WHERE id=94101',3819);
CALL jobis_test_reject('UPDATE app_member SET phone_number_enc=''v1:k:c'' WHERE id=94101',3819);
CALL jobis_test_reject('UPDATE app_member SET phone_number_hash=''k:h'' WHERE id=94101',3819);
UPDATE app_member SET real_name_enc='v1:k:c',phone_number_enc='v1:k:c',phone_number_hash='k:h' WHERE id=94101;
CALL jobis_test_assert((SELECT COUNT(*)=1 FROM app_member WHERE phone_number_hash='k:h'),'Encrypted identity must be stored');
UPDATE app_member SET real_name_enc=NULL,phone_number_enc=NULL,phone_number_hash=NULL WHERE id=94101;
CALL jobis_test_reject(
  'INSERT INTO admin_profile (member_id,admin_level,real_name_enc,created_at,updated_at) VALUES (94101,''OPERATOR'',''plain name'',NOW(),NOW())',3819);
CALL jobis_test_reject(
  'INSERT INTO admin_profile (member_id,admin_level,work_phone_enc,created_at,updated_at) VALUES (94101,''OPERATOR'',''02-123-4567'',NOW(),NOW())',3819);
CALL jobis_test_reject(
  'INSERT INTO inquiry (inquiry_no,member_id,client_request_id,inquiry_type,content_enc,reply_email_enc,status,privacy_agreed_at,created_at,updated_at)
   VALUES (''INQ-T-0001'',94101,''00000000-0000-0000-0000-000000000001'',''SERVICE'',''v1:k:c'',''owner@example.com'',''RECEIVED'',NOW(),NOW(),NOW())',3819);

-- 본문·첨부 암호화 (ADR-0161): 문의·대화·첨부·경험의 암호문 컬럼도 'v1:' 형식만 받는다. 평문은 CHECK가 거절한다.
CALL jobis_test_reject(
  'INSERT INTO inquiry (inquiry_no,member_id,client_request_id,inquiry_type,content_enc,status,privacy_agreed_at,created_at,updated_at)
   VALUES (''INQ-T-0002'',94101,''00000000-0000-0000-0000-000000000002'',''SERVICE'',''plain inquiry content'',''RECEIVED'',NOW(),NOW(),NOW())',3819);
INSERT INTO inquiry (id,inquiry_no,member_id,client_request_id,inquiry_type,content_enc,reply_email_enc,status,privacy_agreed_at,created_at,updated_at)
VALUES (94101,'INQ-T-0003',94101,'00000000-0000-0000-0000-000000000003','SERVICE','v1:k:c','v1:k:c','RECEIVED',NOW(),NOW(),NOW());
CALL jobis_test_reject(
  'INSERT INTO inquiry_message (inquiry_id,author_type,author_member_id,body_enc,client_request_id,created_at)
   VALUES (94101,''USER'',94101,''plain message body'',''00000000-0000-0000-0000-000000000004'',NOW())',3819);
INSERT INTO inquiry_message (id,inquiry_id,author_type,author_member_id,body_enc,client_request_id,created_at)
VALUES (94101,94101,'USER',94101,'v1:k:c','00000000-0000-0000-0000-000000000005',NOW());
CALL jobis_test_reject(
  'INSERT INTO inquiry_attachment (inquiry_id,message_id,content_enc,original_name,content_type,size_bytes,created_at)
   VALUES (94101,94101,''PNG plain bytes'',''a.png'',''image/png'',1,NOW())',3819);
INSERT INTO inquiry_attachment (inquiry_id,message_id,content_enc,original_name,content_type,size_bytes,created_at)
VALUES (94101,94101,'v1:k:c','a.png','image/png',1,NOW());
CALL jobis_test_assert(
  (SELECT COUNT(*)=1 FROM inquiry_attachment a JOIN inquiry_message m ON m.id=a.message_id JOIN inquiry i ON i.id=m.inquiry_id
   WHERE i.content_enc LIKE 'v1:%' AND m.body_enc LIKE 'v1:%' AND a.content_enc LIKE 'v1:%'),'Encrypted inquiry conversation must be stored');
CALL jobis_test_reject('UPDATE experience SET content_enc=''plain experience'' WHERE id=''experience-a''',3819);
CALL jobis_test_reject('UPDATE experience SET role_enc=''backend'' WHERE id=''experience-a''',3819);
CALL jobis_test_reject('UPDATE experience SET action_enc=''built pipeline'' WHERE id=''experience-a''',3819);
CALL jobis_test_reject('UPDATE experience SET result_enc=''faster deploy'' WHERE id=''experience-a''',3819);
UPDATE experience SET role_enc='v1:k:c',action_enc='v1:k:c',result_enc='v1:k:c' WHERE id='experience-a';
CALL jobis_test_assert(
  (SELECT COUNT(*)=1 FROM experience WHERE id='experience-a' AND role_enc='v1:k:c' AND result_enc='v1:k:c'),'Encrypted experience must be stored');

-- 실제 컬럼 타입을 복사해 대소문자와 동일 값 중복 거부를 시험한다.
INSERT INTO jobis_test_source VALUES ('CaseSensitive'),('casesensitive');
CALL jobis_test_reject('INSERT INTO jobis_test_source VALUES (''CaseSensitive'')',1062);
CALL jobis_test_assert((SELECT COUNT(*)=2 FROM jobis_test_source),'Case-sensitive IDs must remain distinct');
ROLLBACK;
DROP TEMPORARY TABLE jobis_test_source;
DROP PROCEDURE jobis_test_reject;
DROP PROCEDURE jobis_test_assert;
SELECT 'PASS' AS mysql_regression;
