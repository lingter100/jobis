/** 원본 category를 보존하고 승인 제목에서 명확한 어학 증빙 하위 용도만 해석한다. */
const language=/어학|언어\s*시험|\b(?:TOEIC|TOEFL|OPIC|TOPIK|IELTS|TEPS|G-TELP|HSK|JLPT|JPT)\b|\blanguage\s+(?:test|exam)\b/i;
const evidence=/성적\s*(?:표|증명|증빙|확인)|증빙|\bscore\s*(?:report|certificate)\b|\btest\s*(?:report|certificate)\b/i;
const academic=/학력|학교|대학|학점|졸업|\b(?:academic|university|college|school|gpa|diploma|graduation)\b/i;

export function languageEvidenceStatus(text){
  if(typeof text!=='string'||!language.test(text)||!evidence.test(text))return null;
  return academic.test(text)?'ambiguous':'language_test';
}

export function genericFilePurposeEvidence(material){
  const originalPurpose=material.purpose??null;
  const title=material.title||material.label||'';
  const derived=originalPurpose==='OTHER'&&languageEvidenceStatus(title)==='language_test';
  return {originalPurpose,derivedPurpose:derived?'LANGUAGE_TEST':originalPurpose==='OTHER'?null:originalPurpose,
    basis:derived?'explicit_title':'registered_category'};
}
