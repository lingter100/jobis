-- 가입 시 이름·휴대폰 번호 수집과 아이디(이메일) 찾기 (WF-ACC-02, ADR-0089)
-- 기존 회원·Google 회원·발급한 관리자 계정은 값이 없을 수 있어 NULL을 허용한다

ALTER TABLE app_member
  ADD COLUMN real_name    VARCHAR(50) NULL COMMENT '실명. 아이디 찾기 본인 확인용. 탈퇴 시 비운다' AFTER nickname,
  ADD COLUMN phone_number VARCHAR(20) NULL COMMENT '휴대폰 번호. 숫자만 저장한다 (예: 01012345678). 인증하지 않은 값이며 아이디 찾기 본인 확인용. 탈퇴 시 비운다' AFTER real_name,
  ADD KEY idx_member_phone (phone_number);
