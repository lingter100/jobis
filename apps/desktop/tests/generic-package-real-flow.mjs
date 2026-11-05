// 승인된 실사이트와 자료만 기존 제품 흐름으로 실행한다. 사이트 응답·양식·모델 결과를 대체하지 않는다.
import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {readFile,writeFile} from 'node:fs/promises';
import {dirname,resolve,basename,join,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {packageFailureBoundary} from './generic-package-flow-ui.mjs';
import {packageRecheckJobHash} from './generic-package-recheck.mjs';
import {genericPlanDigest} from '../src/generic-action-policy.mjs';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const hash=value=>createHash('sha256').update(value).digest('hex');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const active=new Set(['queued','observing','waiting_auth','awaiting_approval','input_queued','applying']);
/** Node fetch 본문은 스트림일 수 있다. 요청 전 검사 뒤 같은 bytes를 보내며 원문을 기록하지 않는다. */
export async function collectRealFlowRequestBody(stream,maxBytes=2*1024*1024){
  const chunks=[];let size=0;
  for await(const chunk of stream){const bytes=Buffer.from(chunk);size+=bytes.length;
    assert.ok(size<=maxBytes,'PACKAGE_REAL_FLOW_REQUEST_TOO_LARGE');chunks.push(bytes);}
  return Buffer.concat(chunks,size);
}
export function selectedRealMaterialRefs(selection){
  assert.deepEqual(selection.answers,[],'REAL_FLOW_ANSWERS_NOT_AUTHORIZED');
  return [...(selection.profile??[]).map(row=>'profile:'+row.rowId+':'+row.fieldKey),
    ...(selection.files??[]).map(row=>'file:'+row.materialId)].sort();
}
export function verifyRealFlowPreview(preview,config){
  assert.equal(preview.status,'ready_for_field_review');assert.equal(preview.inputAuthorized,false);
  assert.equal(preview.submissionAuthorized,false);
  assert.deepEqual(preview.materials.map(row=>row.materialRef).sort(),[...config.materialRefs].sort());
  for(const expected of config.materials){
    const actual=preview.materials.find(row=>row.materialRef===expected.materialRef);
    assert.equal(actual?.kind,expected.kind,'REAL_FLOW_MATERIAL_KIND_CHANGED');
    assert.equal(actual.kind==='file'?actual.file?.sha256:actual.sha256,expected.sha256,'REAL_FLOW_MATERIAL_ORIGINAL_CHANGED');
  }
}
export function realFlowPreservation(config,receipts){
  const bytes=readFileSync(config.baselinePath),baseline=JSON.parse(bytes);
  const saves=receipts.filter(row=>row.saveRequested===true),proof=saves[0]?.protocolPreservation;
  const verified=hash(bytes)===config.baselineSha256&&saves.length===1&&proof?.adapter==='fairy-step.v1'&&proof.originalPreserved===true&&proof.wholeFormComplete===false&&
    proof.baselineSha256===genericPlanDigest(baseline.current)&&proof.principalSha256===baseline.current.principalSha256&&
    /^[a-f0-9]{64}$/.test(proof.beforeFormSha256??'')&&proof.beforeFormSha256===proof.afterFormSha256;
  return {verified,status:verified?'approved_changes_only_preserved':'baseline_preservation_unconfirmed',proof:proof??null};
}

/** 제품 UI가 보낸 복구 출처를 검사만 한다. 요청을 고쳐 보이지 않는 승인 범위를 추가하지 않는다. */
export function realFlowApprovalBody(config,body){
  const input=JSON.parse(typeof body==='string'?body:Buffer.from(body??[]).toString());
  if(config.protocolRecoverySourceJobId){
    assert.match(config.protocolRecoverySourceJobId,uuid,'REAL_FLOW_RECOVERY_SOURCE_INVALID');
    assert.equal(input.protocolRecoverySourceJobId,config.protocolRecoverySourceJobId,'REAL_FLOW_RECOVERY_SOURCE_CHANGED');return body;
  }
  assert.ok(input.protocolRecoverySourceJobId==null,'REAL_FLOW_RECOVERY_NOT_AUTHORIZED');return body;
}

export function realFlowRecovery(config,receipts){
  if(!config.protocolRecoverySourceJobId)return {required:false,verified:true};
  const saves=receipts.filter(row=>row.saveRequested===true),proof=saves[0]?.protocolRecovery;
  const newUploads=receipts.filter(row=>row.action==='upload').length;
  const methodsFor=row=>Array.isArray(row.network?.requestMethods)?row.network.requestMethods:
    Array.isArray(row.network?.requestHashes)?row.network.requestHashes.map(request=>request.method):null;
  const networkComplete=receipts.length>0&&receipts.every(row=>Number.isSafeInteger(row.network?.writeRequests)&&
    row.network.writeRequests>=0&&Array.isArray(methodsFor(row))&&row.network.writeRequests===methodsFor(row).length&&
    methodsFor(row).every(method=>['POST','PUT','PATCH'].includes(method)));
  const methods=receipts.flatMap(row=>methodsFor(row)??[]),putRequests=methods.filter(method=>method==='PUT').length;
  const postRequests=methods.filter(method=>method==='POST').length;
  const verified=saves.length===1&&proof?.version==='fairy-prepared-draft-recovery.v1'&&
    proof.priorJobId===config.protocolRecoverySourceJobId&&/^[a-f0-9]{64}$/.test(proof.recoverySha256??'')&&
    proof.restoredFields===config.expectedRecovery.restoredFields&&proof.restoredFiles===config.expectedRecovery.restoredFiles&&
    proof.domInputs===0&&proof.fileTransfers===0&&proof.currentDomVerified===false&&
    newUploads===0&&networkComplete&&methods.length===1&&postRequests===1&&putRequests===0;
  return {required:true,verified,proof:proof??null,newUploads,networkComplete,putRequests,postRequests,
    responseStatusVerified:false,freshReadbackRequired:true,restoredEvidenceIsNewDomInput:false,restoredEvidenceIsNewUpload:false};
}

export function validatePackageRealFlow(config,root){
  root=resolve(root);
  assert.equal(config.schema,'generic-package-real-flow.v1');assert.equal(config.ready,true,'REAL_FLOW_APPROVAL_NOT_READY');
  assert.equal(config.submissionAuthorized,false);assert.equal(config.responseMocking,false);
  assert.equal(config.ownerId,'2');assert.match(config.deviceId,uuid);
  assert.equal(config.origin,'https://kimm.fairy.im');assert.equal(config.applicationUrl,config.origin+'/application/application-forms/294?page=3');
  assert.equal(config.postingId,'native-fairy-294');assert.equal(config.positionId,'native-position');
  assert.match(config.packageSourceRevision,/^[a-f0-9]{40}$/);assert.match(config.expectedModelRef,/^[A-Za-z0-9._:-]{1,160}$/);
  assert.equal(config.maxSteps,200);assert.equal(config.saveRetryAuthorized,false);
  assert.ok(config.manualResumeAuthorized===undefined||typeof config.manualResumeAuthorized==='boolean');
  if(config.protocolRecoverySourceJobId!==undefined){
    assert.match(config.protocolRecoverySourceJobId,uuid,'REAL_FLOW_RECOVERY_SOURCE_INVALID');
    assert.ok(config.expectedRecovery&&Object.keys(config.expectedRecovery).sort().join(',')==='restoredFields,restoredFiles',
      'REAL_FLOW_RECOVERY_COUNTS_REQUIRED');
    for(const key of ['restoredFields','restoredFiles'])assert.ok(Number.isSafeInteger(config.expectedRecovery[key])&&config.expectedRecovery[key]>=0);
    assert.ok(config.expectedRecovery.restoredFields+config.expectedRecovery.restoredFiles>0);
  }else assert.equal(config.expectedRecovery,undefined,'REAL_FLOW_RECOVERY_NOT_AUTHORIZED');
  assert.ok(Array.isArray(config.materialRefs)&&config.materialRefs.length>0&&config.materialRefs.length<=101);
  assert.equal(new Set(config.materialRefs).size,config.materialRefs.length);
  for(const ref of config.materialRefs)assert.match(ref,/^(?:profile:[a-f0-9-]{36}:[a-zA-Z][a-zA-Z0-9_]*|file:[a-f0-9-]{36})$/);
  assert.ok(Array.isArray(config.checkboxes));assert.deepEqual(config.checkboxes.map(row=>row.materialRef).sort(),[...config.materialRefs].sort());
  for(const item of config.checkboxes)assert.ok(typeof item.name==='string'&&item.name.trim().length>0&&item.name.length<=500);
  assert.ok(Array.isArray(config.materials));assert.deepEqual(config.materials.map(row=>row.materialRef).sort(),[...config.materialRefs].sort());
  for(const item of config.materials){assert.ok(['profile','file'].includes(item.kind));assert.match(item.sha256,/^[a-f0-9]{64}$/);}
  for(const [pathKey,hashKey]of [['baselinePath','baselineSha256'],['candidateMarkerPath','candidateMarkerSha256']]){
    assert.ok(resolve(config[pathKey]).startsWith(root+sep),'REAL_FLOW_PROOF_PATH_OUT_OF_SCOPE');assert.match(config[hashKey],/^[a-f0-9]{64}$/,'REAL_FLOW_PROOF_HASH_INVALID');
    assert.equal(hash(readFileSync(config[pathKey])),config[hashKey],pathKey+'_CHANGED');
  }
  assert.equal(JSON.parse(readFileSync(config.candidateMarkerPath,'utf8')).ready,true,'REAL_FLOW_CANDIDATE_NOT_READY');
  const baseline=JSON.parse(readFileSync(config.baselinePath,'utf8'));
  assert.equal(baseline.schema,'fairy-current-readonly-baseline.v1');assert.equal(baseline.target?.pageUrl,config.applicationUrl);
  assert.match(baseline.current?.principalSha256??'',/^[a-f0-9]{64}$/);
  assert.ok(baseline.current?.form&&typeof baseline.current.form==='object'&&!Array.isArray(baseline.current.form));
  assert.equal(dirname(resolve(config.checkpointPath)),root,'REAL_FLOW_CHECKPOINT_ROOT_MISMATCH');
  assert.match(basename(config.checkpointPath),/^package-real-flow-once-[a-z0-9-]+\.json$/,'REAL_FLOW_CHECKPOINT_NAME_INVALID');
  if(existsSync(config.checkpointPath))throw Error('PACKAGE_REAL_FLOW_ALREADY_ATTEMPTED');
}

/** 새 승인 1회와 그 작업의 제품 프로토콜만 통과시킨다. 재시작·불확실 저장의 자동 재실행은 없다. */
export function createPackageRealFlowGuard(config){
  let jobId=null,created=false,claimed=false,saveAuthorizationAttempted=false,resumeAttempted=false;
  const device='/api/v1/pc-question-agent/devices/'+config.deviceId;
  return {get jobId(){return jobId;},created(){created=true;},decide(path,method,body){
    if(method==='GET'&&path===device+'/input/drafts')return 'empty_claim';
    if(['GET','HEAD'].includes(method))return 'allow';
    if(method==='POST'&&['/api/v1/auth/login','/api/v1/automation-material-previews'].includes(path))return 'allow';
    if(method==='POST'&&[device+'/input/action-rechecks/claim',device+'/input/drafts/rechecks/claim'].includes(path))return 'empty_recheck';
    if(method==='POST'&&[device+'/claim',device+'/input/drafts/claim'].includes(path))return 'empty_claim';
    if(method==='POST'&&path===device+'/input/jobs/claim'){
      if(!created||claimed)return 'empty_claim';claimed=true;return 'allow';
    }
    const program=path.match(/^\/api\/v1\/automation-input\/jobs\/([a-f0-9-]{36})\/action-program$/);
    if(method==='POST'&&program){
      if(jobId||existsSync(config.checkpointPath))throw Error('PACKAGE_REAL_FLOW_ALREADY_ATTEMPTED');
      const input=JSON.parse(typeof body==='string'?body:Buffer.from(body??[]).toString());assert.match(input.id,uuid);
      assert.equal(input.protocolRecoverySourceJobId??null,config.protocolRecoverySourceJobId??null,'REAL_FLOW_RECOVERY_SOURCE_CHANGED');
      assert.notEqual(program[1],config.protocolRecoverySourceJobId,'REAL_FLOW_RECOVERY_SOURCE_REEXECUTION');
      assert.equal(input.deviceId,config.deviceId);assert.equal(input.expectedOwnerId,config.ownerId);assert.equal(input.maxSteps,config.maxSteps);
      assert.equal(input.selection.expectedOwnerId,config.ownerId);assert.equal(input.selection.postingId,config.postingId);
      assert.equal(input.selection.positionId,config.positionId);assert.match(input.previewHash,/^[a-f0-9]{64}$/);
      assert.deepEqual(selectedRealMaterialRefs(input.selection),[...config.materialRefs].sort(),'REAL_FLOW_MATERIAL_SCOPE_CHANGED');
      writeFileSync(config.checkpointPath,JSON.stringify({schema:'generic-package-real-flow-checkpoint.v1',jobId:program[1],programId:input.id,
        ownerId:config.ownerId,deviceId:config.deviceId,applicationUrl:config.applicationUrl,materialRefs:config.materialRefs,
        baselineSha256:config.baselineSha256,previewHash:input.previewHash,bodySha256:hash(JSON.stringify(input)),
        phase:'create_dispatched',submissionAuthorized:false,saveRetryAuthorized:false,
        protocolRecoverySourceJobId:config.protocolRecoverySourceJobId??null,expectedRecovery:config.expectedRecovery??null,
        manualResumeAuthorized:config.manualResumeAuthorized===true,at:new Date().toISOString()},null,2),{flag:'wx'});
      jobId=program[1];return 'allow';
    }
    if(method==='POST'&&jobId&&['heartbeat','auth-required','auth-resumed','failed'].some(action=>path===device+'/input/jobs/'+jobId+'/'+action))return 'allow';
    if(method==='DELETE'&&jobId&&path==='/api/v1/automation-input/jobs/'+jobId+'/action-program')return 'allow';
    if(method==='POST'&&jobId&&path===device+'/input/jobs/'+jobId+'/actions/resume'){
      if(config.manualResumeAuthorized!==true||!created||saveAuthorizationAttempted||resumeAttempted)
        throw Error('PACKAGE_REAL_FLOW_MUTATION_FORBIDDEN');
      const checkpoint=JSON.parse(readFileSync(config.checkpointPath,'utf8'));
      assert.equal(checkpoint.jobId,jobId);
      if(checkpoint.manualResumeAttempted===true)throw Error('PACKAGE_REAL_FLOW_MUTATION_FORBIDDEN');
      writeFileSync(config.checkpointPath,JSON.stringify({...checkpoint,manualResumeAttempted:true,manualResumeAt:new Date().toISOString()},null,2));
      resumeAttempted=true;return 'allow'; // 서버의 소유자·program·ACK 재검증은 그대로 통과해야 한다.
    }
    if(method==='POST'&&jobId&&path===device+'/input/jobs/'+jobId+'/actions/request-authorize'){
      const input=JSON.parse(typeof body==='string'?body:Buffer.from(body??[]).toString());
      if(config.protocolRecoverySourceJobId&&(input.proof?.effect==='file_upload'||
        ['upload_metadata','upload_bytes'].includes(input.proof?.protocol?.stage)||input.request?.method==='PUT'))
        throw Error('PACKAGE_REAL_FLOW_RECOVERY_REUPLOAD_FORBIDDEN');
      if(input.proof?.effect==='draft_save'){
        if(saveAuthorizationAttempted)throw Error('PACKAGE_REAL_FLOW_SAVE_RETRY_FORBIDDEN');
        saveAuthorizationAttempted=true; // 응답이 유실돼도 저장을 다시 승인하지 않는다.
      }
    }
    if(method==='POST'&&jobId&&path===device+'/input/jobs/'+jobId+'/actions/recovery-evidence'){
      if(!config.protocolRecoverySourceJobId)throw Error('PACKAGE_REAL_FLOW_RECOVERY_NOT_AUTHORIZED');
      const input=JSON.parse(typeof body==='string'?body:Buffer.from(body??[]).toString());
      const checkpoint=JSON.parse(readFileSync(config.checkpointPath,'utf8'));
      assert.equal(input.expectedOwnerId,config.ownerId,'REAL_FLOW_RECOVERY_OWNER_CHANGED');
      assert.equal(input.programId,checkpoint.programId,'REAL_FLOW_RECOVERY_PROGRAM_CHANGED');
      assert.equal(input.recovery?.priorJobId,config.protocolRecoverySourceJobId,'REAL_FLOW_RECOVERY_SOURCE_CHANGED');return 'allow';
    }
    if(method==='POST'&&jobId&&['program','suggest','authorize','request-authorize','protocol-response','resolve','allocate-source','file','receipt','result']
      .some(action=>path===device+'/input/jobs/'+jobId+'/actions/'+action))return 'allow';
    throw Error('PACKAGE_REAL_FLOW_MUTATION_FORBIDDEN');
  }};
}

export async function runPackageRealFlow(page,{outDir,config}){
  const get=async path=>page.evaluate(async path=>{const response=await fetch('/api/v1'+path,{credentials:'include',cache:'no-store'});
    if(!response.ok)throw Error('REAL_FLOW_READ_UNAVAILABLE');return response.json();},path);
  const before=await get('/automation-input/jobs');assert.equal(before.some(row=>active.has(row.state)),false,'EXISTING_ACTIVE_JOB_MUST_BE_PRESERVED');
  const recoverySource=config.protocolRecoverySourceJobId?before.find(row=>row.id===config.protocolRecoverySourceJobId):null;
  if(config.protocolRecoverySourceJobId){
    assert.ok(recoverySource,'REAL_FLOW_RECOVERY_SOURCE_MISSING');
    assert.equal(recoverySource.deviceId,config.deviceId,'REAL_FLOW_RECOVERY_DEVICE_CHANGED');
    assert.equal(recoverySource.applicationUrl,config.applicationUrl,'REAL_FLOW_RECOVERY_TARGET_CHANGED');
    assert.equal((recoverySource.result?.receipts??[]).some(row=>row.saveRequested===true),false,'REAL_FLOW_RECOVERY_SAVE_UNCERTAIN');
  }
  await writeFile(join(outDir,'real-flow-existing-jobs-before.json'),JSON.stringify(before,null,2));
  await page.goto(new URL(page.url()).origin+'/auto-apply/',{waitUntil:'domcontentloaded'});
  const posting=page.getByRole('combobox',{name:'지원 공고',exact:true});
  await posting.locator('option[value="'+config.postingId+'"]').waitFor({state:'attached'});await posting.selectOption(config.postingId);
  const position=page.getByRole('combobox',{name:'지원 직무',exact:true});
  await position.locator('option[value="'+config.positionId+'"]').waitFor({state:'attached'});await position.selectOption(config.positionId);
  assert.equal(await page.getByRole('combobox',{name:'저장된 자기소개서',exact:true}).inputValue(),'');
  const materials=page.getByRole('region',{name:'저장된 자소서와 첨부 선택',exact:true});
  for(const item of config.checkboxes){const box=materials.getByRole('checkbox',{name:item.name,exact:true});
    await box.first().waitFor({state:'attached'});assert.equal(await box.count(),1,'REAL_FLOW_CHECKBOX_AMBIGUOUS');await box.check();}
  const previewPromise=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/automation-material-previews'&&r.request().method()==='POST');
  await page.getByRole('button',{name:'최신 저장본 확인',exact:true}).click();const response=await previewPromise;assert.equal(response.status(),200);
  const preview=await response.json();verifyRealFlowPreview(preview,config);
  const panel=page.getByRole('region',{name:'PC 지원 양식 작업',exact:true}),pc=panel.getByRole('combobox',{name:'작업할 PC',exact:true});
  await pc.locator('option[value="'+config.deviceId+'"]').waitFor({state:'attached'});await pc.selectOption(config.deviceId);
  const approval=panel.getByRole('region',{name:'선택 자료 자동 입력 승인',exact:true});
  if(config.protocolRecoverySourceJobId){
    const recovery=panel.getByRole('combobox',{name:'이전 전송 기록 재사용',exact:true});
    await recovery.locator('option[value="'+config.protocolRecoverySourceJobId+'"]').waitFor({state:'attached'});
    await recovery.selectOption(config.protocolRecoverySourceJobId);
  }
  await approval.getByRole('checkbox').check();
  // root가 확정한 원본 기준값·후보·자료 범위를 승인 직전에 다시 확인한다.
  const root=dirname(resolve(config.checkpointPath));
  validatePackageRealFlow(config,root);
  const ready=JSON.parse(await readFile(join(root,'model-ready.json'),'utf8'));
  assert.equal(ready.ready,true);assert.equal(ready.modelRef,config.expectedModelRef);
  const created=page.waitForResponse(r=>r.request().method()==='POST'&&/\/automation-input\/jobs\/[a-f0-9-]{36}\/action-program$/.test(new URL(r.url()).pathname));
  await approval.getByRole('button',{name:'이 자료로 PC 자동 입력 승인',exact:true}).click();
  const creation=await created;assert.equal(creation.status(),200);const program=await creation.json();
  const checkpoint=JSON.parse(await readFile(config.checkpointPath,'utf8'));
  assert.equal(program.jobId,checkpoint.jobId);assert.equal(program.id,checkpoint.programId);
  assert.equal(program.origin,config.origin);assert.equal(program.submissionAuthorized,false);
  assert.equal(program.protocolRecoverySourceJobId??null,config.protocolRecoverySourceJobId??null,'REAL_FLOW_RECOVERY_SOURCE_CHANGED');
  process.stdout.write(JSON.stringify({event:'package-real-flow-created',jobId:program.jobId,outDir})+'\n');
  let latest=null,lastState=null;
  // 같은 요청을 새로 만들거나 저장을 재시도하지 않는다. 로그인·작업 중에는 타임아웃으로 창을 닫지 않는다.
  while(!page.isClosed()){
    try{latest=await get('/automation-input/jobs/'+program.jobId);
      if(latest.applicationUrl!==config.applicationUrl||latest.submissionAuthorized!==false)throw Error('REAL_FLOW_JOB_SCOPE_CHANGED');
      await writeFile(join(outDir,'real-flow-latest.json'),JSON.stringify(latest,null,2));
      if(latest.state!==lastState){lastState=latest.state;process.stdout.write(JSON.stringify({event:'package-real-flow-state',jobId:program.jobId,state:lastState,outDir})+'\n');}
      if(!active.has(latest.state))break;
    }catch(error){await writeFile(join(outDir,'real-flow-read-error.json'),JSON.stringify({code:error.message==='REAL_FLOW_JOB_SCOPE_CHANGED'?error.message:'REAL_FLOW_READ_UNCONFIRMED',retryWrite:false,at:Date.now()}));
      if(error.message==='REAL_FLOW_JOB_SCOPE_CHANGED')throw error;}
    await wait(1500);
  }
  const readback=latest?.result?.readback,receipts=latest?.result?.receipts??[];
  const preservation=realFlowPreservation(config,receipts);
  const recovery=realFlowRecovery(config,receipts);
  let existingJobsUnchanged=false;
  try{const after=await get('/automation-input/jobs');
    existingJobsUnchanged=before.every(original=>after.some(row=>row.id===original.id&&packageRecheckJobHash(row)===packageRecheckJobHash(original)));
    await writeFile(join(outDir,'real-flow-existing-jobs-after.json'),JSON.stringify(after,null,2));
  }catch{/* 기존 작업 조회 실패는 성공으로 처리하지 않는다. */}
  const result={schema:'generic-package-real-flow-result.v1',jobId:program.jobId,state:latest?.state??null,
    applicationUrl:config.applicationUrl,modelRef:config.expectedModelRef,materialRefs:config.materialRefs,baselineSha256:config.baselineSha256,
    responseMocking:false,syntheticOnly:false,errorCode:latest?.errorCode??null,errorBoundary:packageFailureBoundary(latest?.errorCode),
    receipts,saveRequests:receipts.filter(row=>row.saveRequested===true).length,readback:readback??null,completion:latest?.result?.completion??null,
    baselinePreservationVerified:preservation.verified,baselinePreservationStatus:preservation.status,protocolPreservation:preservation.proof,
    protocolRecovery:recovery,protocolRecoverySourceJobId:config.protocolRecoverySourceJobId??null,
    protocolRecoverySourceJobSha256:recoverySource?packageRecheckJobHash(recoverySource):null,
    existingJobsUnchanged,
    saveRetryAuthorized:false,finalSubmissionAuthorized:false,wholeFeatureComplete:false,
    success:preservation.verified&&recovery.verified&&existingJobsUnchanged&&readback?.status==='verified'&&readback.freshContext===true&&readback.writeRequests===0};
  await writeFile(join(outDir,'flow-result.json'),JSON.stringify(result,null,2));
  await writeFile(config.checkpointPath,JSON.stringify({...checkpoint,phase:'terminal_observed',state:result.state,
    resultPath:join(outDir,'flow-result.json'),saveRetryAuthorized:false},null,2));
  return result;
}
