import test from 'node:test';
import assert from 'node:assert/strict';
import {genericOptionAlias,genericOptionAliasEquals} from '../src/generic-option-alias.mjs';

// 윈스 "관계" 실제 선택지(2026-11-13 단계 시험에서 확인).
const relation=['선택안함','부','모','조부','조모','외조부','외조모','형제','자매','남매','배우자','자녀','직접입력'];

test('같은 뜻의 표기는 선택지 하나로 정해질 때만 대응한다',()=>{
  assert.equal(genericOptionAlias('어머니',relation),'모');
  assert.equal(genericOptionAlias('부친',relation),'부');
  assert.equal(genericOptionAlias('할머니',relation),'조모');
  assert.equal(genericOptionAlias('남편',relation),'배우자');
  assert.equal(genericOptionAlias('자녀',relation),'자녀');
  // '부모'는 '부'·'모' 둘 다라 정하지 않는다. 대응표에 없는 값도 추측하지 않는다.
  assert.equal(genericOptionAlias('부모',relation),null);
  assert.equal(genericOptionAlias('친구',relation),null);
});

test('라디오처럼 선택지 하나와 비교할 때도 같은 대응을 쓴다',()=>{
  assert.equal(genericOptionAliasEquals('남성','남'),true);
  assert.equal(genericOptionAliasEquals('남성','여'),false);
  assert.equal(genericOptionAliasEquals('대한민국','한국'),true);
  assert.equal(genericOptionAlias('여성',['남','여']),'여');
});
