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

/** 중앙에서 읽은 본인 작업만 조회하며 원문·자료 참조·파일 경로를 화면에 반환하지 않는다. */
export async function readInputInterruption({store,device,job}) {
  if(!device||job?.ownerId!==device.ownerId||job.deviceId!==device.deviceId||
    !/^[a-f0-9-]{36}$/.test(job.id)||!['needs_review','failed','cancelled','expired'].includes(job.state))
    throw Error('PC_INPUT_CHECKPOINT_UNAVAILABLE');
  const record=await store.read('input-interrupted-'+job.id);
  const legacy=record?null:await store.read('input-job-'+job.id);
  if(record&&(record.schema!=='input-interrupted.v1'||record.ownerId!==device.ownerId||record.deviceId!==device.deviceId||record.inputJobId!==job.id)||
    legacy&&(legacy.ownerId!==device.ownerId||legacy.jobId!==job.id))throw Error('PC_INPUT_CHECKPOINT_UNAVAILABLE');
  const source=record??legacy,receipts=record?record.rounds.flatMap(r=>r.fields.map(f=>f.receipt)):legacy?.receipts??[];
  if(receipts.length>800||receipts.some(r=>r.inputVerified!==true||r.persisted!==false||r.submissionAuthorized!==false))throw Error('PC_INPUT_CHECKPOINT_UNAVAILABLE');
  return {source:record?'protected_values':legacy?'receipts_only':'none',
    confirmedFieldCount:receipts.length,transferredFileCount:source?.transferredUploads?.length??0,
    valuesPreserved:!!record,automaticReplayAllowed:false,persistence:'unverified'};
}
