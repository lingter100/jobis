import {restoreFairyDraftPlan,verifyFairyPreparedPlan} from './fairy-draft-state.mjs';
import {runLiveDraftJob} from './live-draft-job.mjs';

/** 소유자가 명시적으로 이어가는 미전송 저장 준비. 로그인·입력·업로드를 다시 수행하지 않는다. */
export async function resumeFairyDraftPreparation(options){
 const {store,device,job,session}=options;
 const record=await store.read('input-unsaved-'+job.id);
 if(record?.ownerId!==device.ownerId||record.deviceId!==device.deviceId||record.inputJobId!==job.id||
  job.ownerId!==device.ownerId||job.deviceId!==device.deviceId||job.state!=='input_verified')throw Error('PC_DRAFT_RECOVERY_INVALID');
 const plan=await restoreFairyDraftPlan(session.page,record.checkpoint);
 if(plan.private.searchRechecks.length)await store.write('input-search-recheck-'+job.id,{
  ownerId:device.ownerId,deviceId:device.deviceId,inputJobId:job.id,bodySha256:record.checkpoint.bodySha256,
  rechecks:plan.private.searchRechecks,originalCheckpointChanged:false});
 await verifyFairyPreparedPlan(session.page,plan);
 return runLiveDraftJob({...options,session:{...session,prepareDraft:async()=>plan},snapshot:null,receipts:record.checkpoint.receipts,
  verify:async()=>verifyFairyPreparedPlan(session.page,plan)});
}
