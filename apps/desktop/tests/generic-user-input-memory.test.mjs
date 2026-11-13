import test from 'node:test';
import assert from 'node:assert/strict';
import {genericInputMemoryKey,recallGenericUserInputs,rememberGenericUserInputs} from '../src/generic-user-input-memory.mjs';

const memoryStore=()=>{const rows=new Map();return {rows,read:async key=>rows.get(key)??null,write:async(key,value)=>{rows.set(key,structuredClone(value));}};};

test('사용자가 준 답을 계정별로 기억했다가 같은 이름의 칸에 먼저 넣는다',async()=>{
  const store=memoryStore();
  const asked=[{fieldKey:'a',label:'총 경력 기간',kind:'text',options:[]},{fieldKey:'b',label:'채용 공고를 접한 경로',kind:'select',options:['지인 추천','채용 사이트']},
    {fieldKey:'c',label:'담당 직무명',kind:'text',options:[]},{fieldKey:'d',label:'포트폴리오',kind:'file',options:[]}];
  // 실제로 칸에 들어간 것(a,b)만 기억한다. 들어가지 않은 c, 파일 칸 d는 기억하지 않는다.
  await rememberGenericUserInputs({store,ownerId:'7',items:asked,filledKeys:['a','b'],
    inputs:[{fieldKey:'a',text:' 2년 6개월 '},{fieldKey:'b',text:'채용 사이트'},{fieldKey:'c',text:'서버 개발자'},{fieldKey:'d',text:'x'}]});
  // 다른 지원서: 칸 키는 다르고 이름 표기(공백·필수 표시)만 조금 다르다.
  const next=[{fieldKey:'x1',label:'총 경력기간 *',kind:'text',options:[]},{fieldKey:'x2',label:'채용 공고를 접한 경로 (필수)',kind:'select',options:['채용 사이트','기타']},
    {fieldKey:'x3',label:'담당 직무명',kind:'text',options:[]}];
  assert.deepEqual(await recallGenericUserInputs({store,ownerId:'7',items:next}),[{fieldKey:'x1',text:'2년 6개월'},{fieldKey:'x2',text:'채용 사이트'}]);
  // 이번 작업에서 이미 시도한 칸은 다시 넣지 않는다.
  assert.deepEqual(await recallGenericUserInputs({store,ownerId:'7',items:next,tried:['x1']}),[{fieldKey:'x2',text:'채용 사이트'}]);
  // 고르는 칸은 지금 선택지에 같은 글자가 없으면 쓰지 않는다.
  assert.deepEqual(await recallGenericUserInputs({store,ownerId:'7',items:[{fieldKey:'y',label:'채용 공고를 접한 경로',kind:'select',options:['지인 추천']}]}),[]);
  // 다른 계정에는 주지 않는다.
  assert.deepEqual(await recallGenericUserInputs({store,ownerId:'8',items:next}),[]);
  // 다른 계정이 기억을 쓰면 이전 계정의 답은 남기지 않는다.
  await rememberGenericUserInputs({store,ownerId:'8',items:asked,filledKeys:['a'],inputs:[{fieldKey:'a',text:'신입'}]});
  assert.deepEqual(Object.keys(store.rows.get('user-input-memory').answers),['text:총경력기간']);
  assert.equal(store.rows.get('user-input-memory').ownerId,'8');
});

test('칸 이름이 없으면 기억 키를 만들지 않는다',()=>{
  assert.equal(genericInputMemoryKey({label:' * ',kind:'text'}),'');
  assert.equal(genericInputMemoryKey({label:'연락처 (필수)',kind:'text'}),'text:연락처');
});
