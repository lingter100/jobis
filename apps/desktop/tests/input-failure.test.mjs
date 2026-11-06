import{test}from'node:test';import assert from'node:assert/strict';
import{safeInputFailure}from'../src/input-failure.mjs';
test('브라우저 안에서 발생한 확인된 오류 코드만 보존하고 원문·스택은 제외한다',()=>{
 const e=Object.assign(Error('page.evaluate: Error: PC_LOGIN_REQUIRED\n at secret.example/private?token=secret'),{inputStage:'check_before_resolve'});
 assert.deepEqual(safeInputFailure(e),{reason:'PC_LOGIN_REQUIRED',type:'Error',httpStatus:0,inputStage:'check_before_resolve'});
 assert.equal(JSON.stringify(safeInputFailure(e)).includes('secret'),false);
 assert.equal(safeInputFailure(Error('page.evaluate: Error: PC_LOGIN_REQUIRED secret')).reason,'UNEXPECTED_ERROR');
 assert.equal(safeInputFailure(Object.assign(Error('private text'),{inputStage:'private text'})).inputStage,undefined);
 assert.equal(safeInputFailure(Object.assign(Error('failed'),{code:'PC_NETWORK_UNAVAILABLE',status:503})).httpStatus,503);
});
