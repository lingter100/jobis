-- FK 검사를 끄거나 시험 트랜잭션으로 동시성 검증을 가리지 않고 다음 시험에 빈 DB를 제공한다.
DELETE FROM experience_skill;
DELETE FROM experience;
DELETE FROM attachment_file;
DELETE FROM interest_company;
DELETE FROM interest_job_category;
DELETE FROM career_interest;
DELETE FROM application_profile;
DELETE FROM cover_letter;
DELETE FROM member_session;
DELETE FROM member_credential;
DELETE FROM app_member;
