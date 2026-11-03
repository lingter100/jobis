import {readDraftRecheck,readDraftNextUrl} from './draft-readback.mjs';
import {mrsTarget} from './mrs-transfer.mjs';
import {fairyTarget} from './fairy-form.mjs';
import {captureInputState,inputSessionPolicy} from './input-site-session.mjs';
import {draftManifestHash,canonicalDraftManifest} from './draft-save-runner.mjs';

const require=(ok,code='PC_INPUT_PREVIOUS_STEP_INVALID')=>{if(!ok)throw Error(code);};

/** 다음 단계도 새 입력 승인 대상이다. 여기서는 이전 저장을 새 읽기 연결로 확인만 한다. */
export async function verifyPreviousStep({job,session,openReadback,check,signal,read=readDraftRecheck,readNextUrl=readDraftNextUrl}){
  if(!job.continuation)return;
  const proof=job.continuation;
  require(proof.schema==='verified-step.v1'&&proof.nextUrl===job.applicationUrl);
  const fairy=proof.preparation?.adapterId==='fairy-step.v1';
  const previous=fairy?fairyTarget(proof.applicationUrl):mrsTarget(proof.applicationUrl),next=fairy?fairyTarget(job.applicationUrl):mrsTarget(job.applicationUrl);
  if(fairy)require(previous.project===next.project&&Number(next.step)===Number(previous.step)+1&&proof.preparation.sectorId===previous.sectorId);
  else require(Number(previous.step)<4&&Number(next.step)===Number(previous.step)+1&&
    proof.applicationUrl.slice(0,-1)===job.applicationUrl.slice(0,-1)&&
    proof.preparation?.adapterId==='mrs-step.v1'&&proof.preparation.sectorId===previous.step);
  require(proof.approval?.ownerId===job.ownerId&&draftManifestHash(proof.approval)===proof.approvalHash);
  let readback;
  try{
    await check();signal.throwIfAborted();
    const storageState=fairy?await captureInputState(session.page,inputSessionPolicy(job.applicationUrl)):await session.page.context().storageState({indexedDB:true});
    readback=await openReadback({applicationUrl:proof.applicationUrl,signal,storageState});
    await check();signal.throwIfAborted();
    const actual=canonicalDraftManifest(await read(readback,proof)),expected=canonicalDraftManifest(proof.approval.after);
    require(actual?.state==='draft'&&expected?.state==='draft'&&
      actual.principalSha256===expected.principalSha256&&actual.targetSha256===expected.targetSha256&&
      draftManifestHash(actual.fields)===draftManifestHash(expected.fields), 'PC_INPUT_PREVIOUS_STEP_DIFFERS');
    if(fairy)require(await readNextUrl(readback,proof)===job.applicationUrl,'PC_INPUT_PREVIOUS_STEP_CHANGED');
    const audit=readback.audit();
    require(audit.readOnly===true&&audit.allowedWriteRequests===0,'PC_INPUT_PREVIOUS_STEP_NOT_READONLY');
    await check();signal.throwIfAborted();
  }catch(error){
    if(error.message?.startsWith('PC_INPUT_')||signal.aborted||error.message?.startsWith('PC_APP_'))throw error;
    throw Error('PC_INPUT_PREVIOUS_STEP_UNAVAILABLE');
  }finally{await readback?.close();}
}
