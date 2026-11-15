import test from 'node:test';
import assert from 'node:assert/strict';
import { genericContextSection } from '../src/generic-action-runner.mjs';

// '항목 추가'가 속한 묶음의 저장 구분을 가린다(2026-11-15 그리팅 AXA: 넣을 이력이 없는 묶음에 빈 행을 스무 개 넘게 만듦).
test('묶음 이름으로 저장 구분을 가리고 저장 구분이 없는 묶음은 따로 알린다',()=>{
  for(const [context,section] of [['교육이수사항 항목 추가','교육'],['자격증 / 면허증 항목 추가','자격'],['공인외국어시험 항목 추가','어학'],
    ['학내외활동 항목 추가','활동'],['경력사항 추가','경력'],['수상내역 추가','수상'],['대학교 전공 추가','학력'],
    ['프로젝트 항목 추가','UNSAVED'],['봉사활동 항목 추가','UNSAVED'],['해외경험 항목 추가','UNSAVED'],['외국어활용능력 항목 추가','UNSAVED'],
    ['가족사항 추가',null],['',null]])
    assert.equal(genericContextSection(context),section,context);
});
