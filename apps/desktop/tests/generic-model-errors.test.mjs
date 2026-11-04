import test from 'node:test';
import assert from 'node:assert/strict';
import { genericActionFailureCode } from '../src/generic-action-runner.mjs';

test('모델 호출 전 분량 초과와 tokenizer 장애를 각각 보존한다',()=>{
  assert.equal(genericActionFailureCode(Error('WEB_ACTION_MODEL_CONTEXT_EXCEEDED')),'PC_INPUT_MODEL_CONTEXT_EXCEEDED');
  assert.equal(genericActionFailureCode({code:'WEB_ACTION_TOKENIZER_UNAVAILABLE'}),'PC_INPUT_TOKENIZER_UNAVAILABLE');
  assert.equal(genericActionFailureCode(Error('PC_LOGIN_EXPIRED')),'PC_LOGIN_EXPIRED');
  assert.equal(genericActionFailureCode(Error('untrusted raw output')),'PC_INPUT_ACTION_UNCONFIRMED');
});
