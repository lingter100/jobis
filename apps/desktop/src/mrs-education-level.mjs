import {createHash} from 'node:crypto';

/**
 * 승인 학력 이력이 고등학교·대학교·대학원 중 어느 묶음에 들어갈지 가린다(2026-11-14 윈스 2단계).
 * PC는 승인 원문을 받지 않고 해시만 받으므로, 흔히 쓰는 학위 표기의 해시와 비교한다. 모르는 표기는 판단하지 않는다(null).
 */
const WORDS={
  highSchool:['고졸','고등학교','고등학교 졸업','고등학교졸업','고교','고교 졸업','검정고시','High School','high school'],
  college:['학사','전문학사','학사 졸업','학사졸업','대학교','대학','대졸','대학교 졸업','전문대','전문대학','초대졸','Bachelor','bachelor',"Bachelor's",'Associate','BS','BA','B.S.','B.A.'],
  graduate:['석사','박사','석박사','석사 졸업','박사 졸업','석사과정','박사과정','석박사통합','대학원','Master','master',"Master's",'MS','MA','M.S.','MBA','PhD','Ph.D.','Doctor'],
};
const hash=text=>createHash('sha256').update(text).digest('hex');
const LEVELS=new Map(Object.entries(WORDS).flatMap(([level,words])=>words.map(word=>[hash(word),level])));
export const MRS_EDUCATION_GROUPS={highSchoolGroupAnswers:'highSchool',collegeGroupAnswers:'college',graduateSchoolGroupAnswers:'graduate'};

/** 승인 학력 이력별 구분. 돌려주는 값: Map(이력 참조 → 'highSchool'|'college'|'graduate'|null). */
export function mrsEducationLevels(materials){
  const levels=new Map();
  for(const material of materials){
    if(material.kind!=='profile'||!material.sourceRecordRef||typeof material.label!=='string'||!material.label.startsWith('학력 · '))continue;
    if(!levels.has(material.sourceRecordRef))levels.set(material.sourceRecordRef,null);
    if(material.sourceFieldKey==='degree'&&LEVELS.has(material.sha256))levels.set(material.sourceRecordRef,LEVELS.get(material.sha256));
  }
  return levels;
}
