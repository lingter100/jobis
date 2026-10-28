-- V11의 MySQL 자동 생성 제약 이름을 조회하여 종류 제약만 교체한다.
SET @career_category_check = (
  SELECT tc.CONSTRAINT_NAME
  FROM information_schema.TABLE_CONSTRAINTS tc
  JOIN information_schema.CHECK_CONSTRAINTS cc
    ON cc.CONSTRAINT_SCHEMA=tc.CONSTRAINT_SCHEMA AND cc.CONSTRAINT_NAME=tc.CONSTRAINT_NAME
  WHERE tc.TABLE_SCHEMA=DATABASE() AND tc.TABLE_NAME='career_material'
    AND tc.CONSTRAINT_TYPE='CHECK'
    AND cc.CHECK_CLAUSE LIKE '%CERTIFICATE%' AND cc.CHECK_CLAUSE LIKE '%PORTFOLIO%'
);
SET @career_category_sql = CONCAT(
  'ALTER TABLE career_material DROP CHECK `', REPLACE(@career_category_check, '`', '``'),
  '`, ADD CONSTRAINT chk_career_material_category CHECK (category IN (',
  '''CERTIFICATE'',''PHOTO'',''AWARD'',''PORTFOLIO'',''TRANSCRIPT'',''GRADUATION'',''MILITARY'',''EDUCATION'',''OTHER''))'
);
PREPARE career_category_statement FROM @career_category_sql;
EXECUTE career_category_statement;
DEALLOCATE PREPARE career_category_statement;
