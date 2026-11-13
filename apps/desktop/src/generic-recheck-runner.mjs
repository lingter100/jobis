import { genericDigest,genericOrigin,genericRequire } from './generic-action-policy.mjs';
import { verifyGenericReadback } from './generic-action-readback.mjs';

const pendingKey='generic-recheck-pending',active=new WeakSet();
const uuid=value=>typeof value==='string'&&/^[a-f0-9-]{36}$/.test(value);
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const identity=value=>[value.operationId,value.materialRef,value.sourceSha256].join(':');

/** 이전 입력 journal은 읽기만 하고 재조회 결과를 별도 보호 기록에 남긴다. */
export async function runGenericRecheckCycle({device,client,store,signal,assertOwner,openReadback,assertPublicUrl,
  allowLoopbackForTest=false,readback=verifyGenericReadback,notify=(_state,_message)=>{},now=Date.now}){
  genericRequire(!active.has(store),'PC_GENERIC_RECHECK_BUSY');active.add(store);
  const check=async()=>{signal?.throwIfAborted();await assertOwner();signal?.throwIfAborted();
    genericRequire(now()<Date.parse(device.expiresAt),'PC_GENERIC_RECHECK_DEVICE_EXPIRED');};
  const finish=async(row,phase)=>{const {leaseToken,...safe}=row;await store.write('generic-recheck-'+row.id,{...safe,phase,at:now()});await store.write(pendingKey,null);};
  const deliver=async row=>{
    await check();
    try{const ack=await client.result(device,row.id,{...row.result,leaseToken:row.leaseToken},signal);
      genericRequire(ack.id===row.id&&ack.jobId===row.jobId&&ack.readOnly===true&&['readback_verified','needs_review'].includes(ack.state),'PC_GENERIC_RECHECK_ACK_CHANGED');
      await finish(row,'finished');notify(ack.state,ack.state==='readback_verified'?'이전에 입력한 항목을 다시 읽어 확인했어요. 전체 지원서 완료 여부와는 별개입니다.':'일부 항목을 다시 확인해야 해요. 입력·첨부·저장은 반복하지 않았습니다.');
    }catch(error){if([403,409,422].includes(error.status)){await finish(row,'stopped');notify('needs_review','재조회 권한이 만료되거나 기록이 바뀌어 멈췄어요. 입력·저장은 실행하지 않았습니다.');return;}throw error;}
  };
  try{
    await check();let row=await store.read(pendingKey);
    if(row){
      genericRequire(row.schema==='generic-recheck.v1'&&row.ownerId===device.ownerId&&row.deviceId===device.deviceId&&uuid(row.id)&&uuid(row.jobId)&&hash(row.leaseToken)&&hash(row.snapshotHash),'PC_GENERIC_RECHECK_INVALID');
      if(!row.result){row={...row,result:{snapshotHash:row.snapshotHash,errorCode:'PC_GENERIC_RECHECK_INTERRUPTED',writeAttempted:false,submissionAuthorized:false}};await store.write(pendingKey,row);}
      await deliver(row);return true;
    }
    const {recheck:job}=await client.claim(device,signal);if(!job)return false;
    genericRequire(job.readOnly===true&&job.state==='running'&&job.ownerId===device.ownerId&&job.deviceId===device.deviceId&&
      uuid(job.id)&&uuid(job.jobId)&&uuid(job.programId)&&hash(job.leaseToken)&&hash(job.snapshotHash)&&now()<Date.parse(job.expiresAt)&&
      genericOrigin(job.applicationUrl,allowLoopbackForTest)===job.origin&&Array.isArray(job.expected)&&job.expected.length>0&&job.expected.length<=200,'PC_GENERIC_RECHECK_INVALID');
    row={schema:'generic-recheck.v1',id:job.id,jobId:job.jobId,programId:job.programId,ownerId:device.ownerId,deviceId:device.deviceId,
      snapshotHash:job.snapshotHash,leaseToken:job.leaseToken,expiresAt:job.expiresAt,phase:'reading',at:now()};
    await store.write(pendingKey,row);let result;
    const lease=async()=>{await check();genericRequire(now()<Date.parse(job.expiresAt),'PC_GENERIC_RECHECK_EXPIRED');
      const ack=await client.check(device,job.id,{leaseToken:job.leaseToken},signal);
      genericRequire(ack.id===job.id&&ack.jobId===job.jobId&&ack.state==='running'&&ack.readOnly===true,'PC_GENERIC_RECHECK_LEASE_CHANGED');};
    try{
      await lease();const original=await store.read('generic-job-'+job.jobId);
      genericRequire(original?.schema==='generic-action-job.v1'&&original.ownerId===device.ownerId&&original.deviceId===device.deviceId&&original.programId===job.programId&&
        Array.isArray(original.readbackExpectations),'PC_GENERIC_RECHECK_EVIDENCE_MISSING');
      const originalHash=genericDigest(original),expected=[],missing=[],seen=new Set();
      for(const wanted of job.expected){
        genericRequire(hash(wanted.operationId)&&hash(wanted.sourceSha256)&&typeof wanted.materialRef==='string'&&
          /^e[0-9]{1,4}$/.test(wanted.elementRef)&&['field','file'].includes(wanted.kind)&&!seen.has(identity(wanted)),'PC_GENERIC_RECHECK_EVIDENCE_CHANGED');seen.add(identity(wanted));
        const matches=original.readbackExpectations.filter(item=>identity(item)===identity(wanted));
        if(!matches.length){missing.push(wanted);continue;}
        const item=matches[0],receipt=original.receipts?.find(receipt=>receipt.operationId===item.operationId);
        genericRequire(matches.length===1&&(item.elementRef??receipt?.elementRef)===wanted.elementRef&&!!item.file===(wanted.kind==='file')&&
          genericOrigin(item.pageUrl,allowLoopbackForTest)===job.origin,'PC_GENERIC_RECHECK_EVIDENCE_CHANGED');expected.push(item);
      }
      genericRequire(expected.length>0,'PC_GENERIC_RECHECK_EVIDENCE_MISSING');
      notify('running','이전에 입력한 항목을 새 연결에서 읽고 있어요. 입력·첨부·저장은 하지 않습니다.');
      const context={allowedOrigin:job.origin,ownerId:device.ownerId,jobId:job.jobId,siteSessionId:job.id,
        allowLoopbackForTest,assertCurrent:lease};
      result=await readback({sourcePage:null,expectations:expected,context,signal,assertPublicUrl,openReadback:async args=>{
        await lease();const session=await openReadback({...args,job});genericRequire(session.freshContext===true,'PC_GENERIC_RECHECK_FRESH_CONTEXT_REQUIRED');return session;}});
      for(const item of missing){const value={operationId:item.operationId,materialRef:item.materialRef,sourceSha256:item.sourceSha256,status:'missing'};
        if(item.kind==='file')result.files.push({...value,verificationLevel:'none'});else result.fields.push(value);}
      if(missing.length)result.status=result.fields.some(field=>field.status==='exact_match')||result.files.some(file=>['bytes_match','display_match'].includes(file.status))?'partial':'needs_review';
      genericRequire(genericDigest(await store.read('generic-job-'+job.jobId))===originalHash,'PC_GENERIC_RECHECK_EVIDENCE_CHANGED');await lease();
      row={...row,result:{snapshotHash:job.snapshotHash,readback:result,writeAttempted:false,submissionAuthorized:false}};
    }catch(error){
      if(signal?.aborted||error.status===401||error.message?.startsWith('PC_APP_'))throw error;
      row={...row,result:{snapshotHash:job.snapshotHash,errorCode:/^PC_GENERIC_RECHECK_[A-Z_]+$/.test(error.message)?error.message:
        /LOGIN|AUTHENTICATION/.test(error.message)?'PC_GENERIC_RECHECK_LOGIN_REQUIRED':'PC_GENERIC_RECHECK_UNAVAILABLE',writeAttempted:false,submissionAuthorized:false}};
    }
    await store.write(pendingKey,{...row,phase:'result_pending'});await deliver(row);return true;
  }finally{active.delete(store);}
}
