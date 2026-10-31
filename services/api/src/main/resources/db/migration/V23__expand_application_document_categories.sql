-- V13에서 명명한 제약만 넓힌다. 기존 자료의 종류와 파일은 변경하지 않는다.
ALTER TABLE career_material
  DROP CHECK chk_career_material_category,
  ADD CONSTRAINT chk_career_material_category CHECK (category IN (
    'CERTIFICATE','PHOTO','AWARD','PORTFOLIO','TRANSCRIPT','GRADUATION',
    'MILITARY','EDUCATION','OTHER','RESUME','CAREER_STATEMENT'
  ));
