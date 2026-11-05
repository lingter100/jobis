import test from 'node:test';
import assert from 'node:assert/strict';
import { genericActionFailureCode } from '../src/generic-action-runner.mjs';

test('모델 호출 전 분량 초과와 tokenizer 장애를 각각 보존한다',()=>{
  assert.equal(genericActionFailureCode(Error('WEB_ACTION_MODEL_CONTEXT_EXCEEDED')),'PC_INPUT_MODEL_CONTEXT_EXCEEDED');
  assert.equal(genericActionFailureCode({code:'WEB_ACTION_TOKENIZER_UNAVAILABLE'}),'PC_INPUT_TOKENIZER_UNAVAILABLE');
  assert.equal(genericActionFailureCode(Error('PC_LOGIN_EXPIRED')),'PC_LOGIN_EXPIRED');
  assert.equal(genericActionFailureCode(Error('untrusted raw output')),'PC_INPUT_ACTION_UNCONFIRMED');
});

test('자료 비교의 분량·토크나이저·요청 크기 오류를 모델 오답으로 바꾸지 않는다',()=>{
  for(const [source,expected] of [
    ['MATERIAL_MODEL_CONTEXT_EXCEEDED','PC_INPUT_MODEL_CONTEXT_EXCEEDED'],
    ['MATERIAL_TOKENIZER_UNAVAILABLE','PC_INPUT_TOKENIZER_UNAVAILABLE'],
    ['MATERIAL_REQUEST_TOO_LARGE','PC_INPUT_MATERIAL_REQUEST_TOO_LARGE'],
    ['WEB_ACTION_MATERIAL_UNCERTAIN','PC_INPUT_MATERIAL_UNCERTAIN'],
  ]) {
    assert.equal(genericActionFailureCode({code:source,message:'private-provider-body'}),expected);
    assert.equal(genericActionFailureCode(Error(source)),expected);
  }
  assert.equal(genericActionFailureCode({code:'MATERIAL_UNTRUSTED_RAW_ERROR'}),'PC_INPUT_ACTION_UNCONFIRMED');
});
