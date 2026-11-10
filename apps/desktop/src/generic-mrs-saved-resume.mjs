import {genericPlanDigest,genericRequire} from './generic-action-policy.mjs';
import {verifyGenericMrsStepReadback} from './generic-mrs-readback.mjs';

/** 현재 미저장 화면을 떠나지 않고 이전 저장 단계를 새 읽기 연결에서 확인한다. */
export async function recheckSavedMrsSteps(row,{openReadback,check,readback=verifyGenericMrsStepReadback}){
 const steps=[],operations=new Set(),pages=new Set();
 for(const [url,state] of Object.entries(row.journal.protocolSteps??{})){
  genericRequire(state?.adapter==='mrs-step.v1'&&state.target.pageUrl===url&&state.readbackConfirmed&&state.draft&&
   state.target.notice===row.journal.protocol?.target.notice&&Number(state.target.step)<Number(row.journal.protocol.target.step),
   'PC_GENERIC_RESUME_SAVED_STEP_CHANGED');
  const receipt=row.receipts.find(r=>r.operationId===state.readbackConfirmed.operationId);
  genericRequire(receipt?.stepSaveRequested&&!receipt.saveRequested&&receipt.submissionAuthorized===false&&
   row.journal.acknowledgedOperations?.includes(receipt.operationId)&&typeof openReadback==='function','PC_GENERIC_RESUME_SAVED_STEP_CHANGED');
  const result=await readback({sourcePage:row.session.page,openReadback,state,check});
  genericRequire(result.status==='verified'&&result.freshContext===true&&result.writeRequests===0&&
   result.manifestSha256===genericPlanDigest(state.draft.after)&&genericPlanDigest(result.manifest)===result.manifestSha256,
   'PC_GENERIC_RESUME_SAVED_STEP_CHANGED');
  for(const expected of row.journal.readbackExpectations.filter(e=>e.pageUrl===url)){
   if(expected.notApplied)continue;
   const field=state.fields[expected.protocol?.binding?.name];
   genericRequire(field&&field.operationId===expected.operationId&&field.materialRef===expected.materialRef&&
    field.sourceSha256===expected.sourceSha256&&genericPlanDigest(field.binding)===genericPlanDigest(expected.protocol.binding),
    'PC_GENERIC_RESUME_SAVED_STEP_CHANGED');operations.add(expected.operationId);
  }
  steps.push({receipt:structuredClone(receipt),readback:result});pages.add(url);
 }
 return {steps,operations,pages};
}
