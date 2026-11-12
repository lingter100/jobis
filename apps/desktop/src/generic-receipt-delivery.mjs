import {setTimeout as wait} from 'node:timers/promises';
import {genericPlanDigest,genericRequire} from './generic-action-policy.mjs';

/** 결과 전송만 재시도한다. 브라우저 행동·입력·파일 전송은 이 함수에 없다. */
export async function deliverGenericReceipt({transport,device,job,program,receipt,journal,signal,persist,delayMs=250}){
  const receiptSha256=genericPlanDigest(receipt),payload=structuredClone(receipt);
  for(let attempt=1;attempt<=3;attempt++){
    try{
      signal?.throwIfAborted();
      const ack=await transport.receipt(device,job,{programId:program.id,receipt:structuredClone(payload)},signal);
      genericRequire(ack?.accepted===true&&ack.operationId===receipt.operationId&&ack.receiptSha256===receiptSha256&&
        ack.persisted===false&&ack.submissionAuthorized===false,'PC_INPUT_RECEIPT_UNCONFIRMED');
      genericRequire(genericPlanDigest(receipt)===receiptSha256,'PC_INPUT_RECEIPT_CHANGED');
      journal.acknowledgedOperations=[...new Set([...(journal.acknowledgedOperations??[]),receipt.operationId])];
      journal.receiptDeliveries??=[];journal.receiptDeliveries.push({operationId:receipt.operationId,receiptSha256,attempt,accepted:true});
      await persist();return ack;
    }catch(error){
      const status=Number.isSafeInteger(error?.status)?error.status:null;
      const code=error?.code??error?.message;
      const errorCode=/^[A-Z][A-Z0-9_]{2,100}$/.test(code??'')?code:'PC_INPUT_RECEIPT_UNCONFIRMED';
      journal.receiptDeliveries??=[];journal.receiptDeliveries.push({operationId:receipt.operationId,receiptSha256,attempt,
        accepted:false,errorCode,status,errorName:['Error','TypeError','TimeoutError','AbortError','AgentError'].includes(error?.name)?error.name:'Error'});
      await persist();
      const retryable=status===429||status!==null&&status>=500&&status<=599||status===null&&
        (error?.name==='TypeError'||error?.name==='TimeoutError'||['ECONNRESET','ECONNREFUSED','ETIMEDOUT'].includes(error?.code));
      if(!retryable||attempt===3||signal?.aborted)throw error;
      await wait(delayMs*attempt,undefined,{signal});
    }
  }
}
