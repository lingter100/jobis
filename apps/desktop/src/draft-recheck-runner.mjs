import {readDraftRecheck,readDraftNextUrl} from './draft-readback.mjs';

const active=new WeakSet();
const require=(ok)=>{if(!ok)throw Error('PC_DRAFT_RECHECK_INVALID');};
const uuid=v=>typeof v==='string'&&/^[a-f0-9-]{36}$/.test(v);
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const terminal=new Set(['readback_verified','readback_reference_verified','needs_review']);
const pendingKey='draft-recheck-pending';
const safeError=error=>/PC_(?:LOGIN_REQUIRED|DRAFT_RECHECK_LOGIN_REQUIRED)/.test(error.message||'')
  ?'PC_DRAFT_RECHECK_LOGIN_REQUIRED':/PC_DRAFT_RECHECK_UNSUPPORTED/.test(error.message||'')
    ?'PC_DRAFT_RECHECK_UNSUPPORTED':'PC_DRAFT_RECHECK_UNAVAILABLE';

/** 재시작 시 보존한 관찰 결과만 전달한다. 입력·업로드·저장 함수는 받지 않는다. */
export async function runDraftRecheckCycle({device,client,store,signal,assertOwner,openReadback,
  read=readDraftRecheck,readNextUrl=readDraftNextUrl,notify=(_state,_message)=>{},now=Date.now}){
  require(!active.has(store));active.add(store);
  const check=async()=>{signal.throwIfAborted();await assertOwner();signal.throwIfAborted();require(now()<Date.parse(device.expiresAt));};
  const finish=async(row,phase)=>{
    const {leaseToken:_lease,...safe}=row;
    await store.write('draft-recheck-'+row.id,{...safe,phase,at:now()});
    await store.write(pendingKey,null);
  };
  const deliver=async row=>{
    await check();
    try{
      const ack=await client.result(device,row.id,{...row.result,leaseToken:row.leaseToken});
      require(ack?.id===row.id&&ack.draftId===row.draftId&&ack.readOnly===true&&terminal.has(ack.state));
      await finish(row,'finished');
      notify(ack.state,ack.state==='needs_review'?'재조회에서 일치를 확인하지 못했어요. 입력·저장은 반복하지 않았습니다.':
        '승인한 항목을 다시 읽어 확인했어요. 기존 작업의 표시를 갱신했습니다.');
    }catch(error){
      if([403,409,422].includes(error.status)){await finish(row,'recheck_stopped');notify('needs_review','재조회 요청이 취소되거나 만료됐어요. 입력·저장은 실행하지 않았습니다.');return;}
      throw error;
    }
  };
  try{
    await check();let row=await store.read(pendingKey);
    if(row){
      require(row.schema==='draft-recheck.v1'&&row.ownerId===device.ownerId&&row.deviceId===device.deviceId&&uuid(row.id)&&uuid(row.draftId)&&hash(row.leaseToken));
      if(!row.result){row={...row,result:{approvalHash:row.approvalHash,observation:null,errorCode:'PC_DRAFT_RECHECK_INTERRUPTED',writeAttempted:false,submissionAuthorized:false}};await store.write(pendingKey,row);}
      await deliver(row);return true;
    }
    const queue=await client.claim(device);if(!queue.recheck)return false;
    const job=queue.recheck;
    require(job.readOnly===true&&job.state==='running'&&job.ownerId===device.ownerId&&job.deviceId===device.deviceId&&
      uuid(job.id)&&uuid(job.draftId)&&hash(job.leaseToken)&&hash(job.approvalHash)&&now()<Date.parse(job.expiresAt));
    row={schema:'draft-recheck.v1',id:job.id,draftId:job.draftId,ownerId:device.ownerId,deviceId:device.deviceId,
      approvalHash:job.approvalHash,leaseToken:job.leaseToken,expiresAt:job.expiresAt,at:now()};
    await store.write(pendingKey,row);
    let session,observation=null,errorCode=null,nextUrl=null;
    const lease=async()=>{await check();require(now()<Date.parse(job.expiresAt));await client.check(device,job.id,{leaseToken:job.leaseToken});};
    try{
      await lease();notify('running','저장된 항목을 새 연결에서 읽고 있어요. 입력·업로드·저장은 하지 않습니다.');
      session=await openReadback({applicationUrl:job.applicationUrl,signal});
      await lease();observation=await read(session,job);nextUrl=await readNextUrl(session,job);await lease();
      require(session.audit()?.readOnly===true&&session.audit()?.allowedWriteRequests===0);
    }catch(error){
      if(signal.aborted||error.status===401||error.message?.startsWith('PC_APP_'))throw error;
      errorCode=safeError(error);observation=null;nextUrl=null;
    }finally{if(session?.audit)row={...row,audit:session.audit()};await session?.close();}
    row={...row,result:{approvalHash:job.approvalHash,observation,errorCode,...(nextUrl?{nextUrl}:{}),writeAttempted:false,submissionAuthorized:false}};
    await store.write(pendingKey,row);await deliver(row);return true;
  }finally{active.delete(store);}
}
