-- 어학 성적표를 명시한 증빙 종류로 보관한다. 기존 행·파일·마이그레이션은 변경하지 않는다.
ALTER TABLE career_material
  DROP CHECK chk_career_material_category,
  ADD CONSTRAINT chk_career_material_category CHECK (category IN (
    'CERTIFICATE','PHOTO','AWARD','PORTFOLIO','TRANSCRIPT','GRADUATION',
    'MILITARY','EDUCATION','OTHER','RESUME','CAREER_STATEMENT','COVER_LETTER','EMPLOYMENT_PROOF',
    'LANGUAGE_TEST'
  ));
