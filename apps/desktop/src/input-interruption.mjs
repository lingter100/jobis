/** 중단 전 확인한 값만 PC 보호 저장소에 남긴다. 현재 값·저장 성공·재실행 권한을 뜻하지 않는다. */
export async function preserveInputInterruption({store,device,job,phase,rounds,transferredUploads}) {
  const key='input-interrupted-'+job.id;
  if(await store.read(key))return;
  const confirmed=rounds.filter(r=>r.receipts.length).map(({snapshot,receipts})=>({
    observationId:snapshot.input.id,pageRevision:snapshot.input.pageRevision,
    fields:receipts.map(receipt=>{
      const target=snapshot.targets.get(receipt.fieldRef);
      if(!target||receipt.inputVerified!==true||receipt.persisted!==false||receipt.submissionAuthorized!==false)
        throw Error('PC_INPUT_CHECKPOINT_INVALID');
      return {receipt:structuredClone(receipt),field:structuredClone(target.field),
        lastVerifiedState:structuredClone(target.state),
        ...(target.meta?.platformBinding?{platformBinding:structuredClone(target.meta.platformBinding)}:{}),
        ...(target.fairySelection?{selectionProof:structuredClone(target.fairySelection)}:{})};
    }),
  }));
  if(!confirmed.length&&!transferredUploads.length)return;
  await store.write(key,{schema:'input-interrupted.v1',ownerId:device.ownerId,deviceId:device.deviceId,
    inputJobId:job.id,phase,at:Date.now(),rounds:confirmed,transferredUploads:structuredClone(transferredUploads),
    currentValuesVerified:false,persisted:false,automaticReplayAllowed:false,submissionAuthorized:false});
}
