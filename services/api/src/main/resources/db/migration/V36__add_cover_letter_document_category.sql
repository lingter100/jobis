-- 자기소개서 첨부 파일을 이력서와 구분한다. 기존 행과 파일 원본은 변경하지 않는다.
ALTER TABLE career_material
  DROP CHECK chk_career_material_category,
  ADD CONSTRAINT chk_career_material_category CHECK (category IN (
    'CERTIFICATE','PHOTO','AWARD','PORTFOLIO','TRANSCRIPT','GRADUATION',
    'MILITARY','EDUCATION','OTHER','RESUME','CAREER_STATEMENT','COVER_LETTER'
  ));
