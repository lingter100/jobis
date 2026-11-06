-- 근무 이력 증빙을 본인이 작성한 경력기술서와 구분한다. 기존 자료·파일은 유지한다.
ALTER TABLE career_material
  DROP CHECK chk_career_material_category,
  ADD CONSTRAINT chk_career_material_category CHECK (category IN (
    'CERTIFICATE','PHOTO','AWARD','PORTFOLIO','TRANSCRIPT','GRADUATION',
    'MILITARY','EDUCATION','OTHER','RESUME','CAREER_STATEMENT','COVER_LETTER','EMPLOYMENT_PROOF'
  ));
