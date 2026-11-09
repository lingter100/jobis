import test from 'node:test';
import assert from 'node:assert/strict';
import {deliverGenericReceipt} from '../src/generic-receipt-delivery.mjs';
import {genericPlanDigest} from '../src/generic-action-policy.mjs';
const receipt={operationId:'a'.repeat(64),sourceSha256:'b'.repeat(64),status:'input_verified',verified:true};
const accepted=()=>({accepted:true,operationId:receipt.operationId,receiptSha256:genericPlanDigest(receipt),persisted:false,submissionAuthorized:false});
test('결과 응답 단절은 같은 원본으로 재전송하고 ACK는 한 번만 보존한다',async()=>{
  const calls=[],journal={};let saves=0;
  const args={device:{},job:{},program:{id:'p'},receipt,journal,persist:async()=>saves++,delayMs:0,
    transport:{receipt:async(_d,_j,body)=>{calls.push(body);if(calls.length===1)throw new TypeError('private URL and token must not be recorded');return accepted();}}};
  await deliverGenericReceipt(args);await deliverGenericReceipt(args);
  assert.equal(calls.length,3);assert.deepEqual(calls[0],calls[1]);assert.deepEqual(journal.acknowledgedOperations,[receipt.operationId]);
  assert.equal(saves,3);assert.equal(journal.receiptDeliveries[0].accepted,false);
  assert.ok(!JSON.stringify(journal).includes('private URL'));
});
test('거절·잘못된 ACK는 재시도하거나 접수 성공으로 바꾸지 않는다',async()=>{
  for(const failure of [Object.assign(Error('INPUT_JOB_STATE_CHANGED'),{code:'INPUT_JOB_STATE_CHANGED',status:409}),null]){
    let calls=0;const journal={};
    await assert.rejects(deliverGenericReceipt({device:{},job:{},program:{id:'p'},receipt,journal,persist:async()=>{},delayMs:0,
      transport:{receipt:async()=>{calls++;if(failure)throw failure;return {...accepted(),receiptSha256:'f'.repeat(64)};}}}));
    assert.equal(calls,1);assert.equal(journal.acknowledgedOperations,undefined);
  }
});
test('서버 장애가 지속되면 3회에서 멈추고 원래 영수증을 보존한다',async()=>{
  let calls=0;const journal={},original=structuredClone(receipt);
  await assert.rejects(deliverGenericReceipt({device:{},job:{},program:{id:'p'},receipt,journal,persist:async()=>{},delayMs:0,
    transport:{receipt:async()=>{calls++;throw Object.assign(Error('POSTING_CATALOG_UNAVAILABLE'),{status:503});}}}));
  assert.equal(calls,3);assert.deepEqual(receipt,original);assert.equal(journal.receiptDeliveries.length,3);
});
