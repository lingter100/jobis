import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {validatePackageRealFlow,createPackageRealFlowGuard,verifyRealFlowPreview,realFlowPreservation,collectRealFlowRequestBody,
  realFlowApprovalBody,realFlowRecovery} from './generic-package-real-flow.mjs';
import {genericPlanDigest} from '../src/generic-action-policy.mjs';

const device='22222222-2222-4222-8222-222222222222',job='11111111-1111-4111-8111-111111111111';
const row='33333333-3333-4333-8333-333333333333',file='44444444-4444-4444-8444-444444444444';
const hash=value=>createHash('sha256').update(value).digest('hex');
async function config(t){
  const root=await mkdtemp(join(tmpdir(),'jobis-real-flow-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const applicationUrl='https://kimm.fairy.im/application/application-forms/294?page=3';
  const baseline=JSON.stringify({schema:'fairy-current-readonly-baseline.v1',target:{pageUrl:applicationUrl},
    current:{form:{existing:'unchanged'},principalSha256:'a'.repeat(64)}}),candidate=JSON.stringify({ready:true});
  const baselinePath=join(root,'baseline.private.json'),candidateMarkerPath=join(root,'candidate.json');
  await writeFile(baselinePath,baseline);await writeFile(candidateMarkerPath,candidate);
  const materialRefs=['profile:'+row+':name','file:'+file];
  return {root,scope:{schema:'generic-package-real-flow.v1',ready:true,submissionAuthorized:false,responseMocking:false,
    ownerId:'2',deviceId:device,origin:'https://kimm.fairy.im',applicationUrl,postingId:'native-fairy-294',positionId:'native-position',
    packageSourceRevision:'a'.repeat(40),expectedModelRef:'C1-test',maxSteps:200,saveRetryAuthorized:false,materialRefs,
    materials:materialRefs.map((materialRef,i)=>({materialRef,kind:i?'file':'profile',sha256:'c'.repeat(64)})),
    checkboxes:materialRefs.map((materialRef,i)=>({materialRef,name:'승인 목업 '+i})),baselinePath,baselineSha256:hash(baseline),
    candidateMarkerPath,candidateMarkerSha256:hash(candidate),checkpointPath:join(root,'package-real-flow-once-kimm-294.json')}};
}
const body=scope=>({id:'55555555-5555-4555-8555-555555555555',deviceId:device,expectedOwnerId:'2',maxSteps:200,
  previewHash:'b'.repeat(64),selection:{expectedOwnerId:'2',postingId:scope.postingId,positionId:scope.positionId,answers:[],
    profile:[{rowId:row,fieldKey:'name',revision:1}],files:[{materialId:file,fileId:file,revision:1}]}});

test('실사이트 준비는 승인 대기·기준 원본 변경·다른 URL이면 실행 전에 차단한다',async t=>{
  const {root,scope}=await config(t);validatePackageRealFlow(scope,root);
  assert.throws(()=>validatePackageRealFlow({...scope,ready:false},root),/APPROVAL_NOT_READY/);
  assert.throws(()=>validatePackageRealFlow({...scope,submissionAuthorized:true},root));
  assert.throws(()=>validatePackageRealFlow({...scope,saveRetryAuthorized:true},root));
  assert.throws(()=>validatePackageRealFlow({...scope,applicationUrl:scope.applicationUrl+'&x=1'},root));
  await writeFile(scope.baselinePath,'{}');
  assert.throws(()=>validatePackageRealFlow(scope,root),/baselinePath_CHANGED/);
  assert.throws(()=>validatePackageRealFlow({...scope,baselineSha256:hash('{}')},root));
});

test('Windows 정방향 구분자 설정도 승인 직전 동일한 범위로 정규화한다',async t=>{
  const {root,scope}=await config(t),forward=structuredClone(scope);
  for(const key of ['baselinePath','candidateMarkerPath','checkpointPath'])forward[key]=forward[key].replaceAll('\\','/');
  const before=JSON.stringify(forward);
  validatePackageRealFlow(forward,root.replaceAll('\\','/'));
  assert.equal(JSON.stringify(forward),before);
  assert.throws(()=>validatePackageRealFlow({...forward,checkpointPath:join(root,'nested','package-real-flow-once-other.json')},root),
    /REAL_FLOW_CHECKPOINT_ROOT_MISMATCH/);
});

test('승인 자료 집합과 소유자 일치 뒤 한 작업만 생성하고 같은 작업 전송만 허용한다',async t=>{
  const {root,scope}=await config(t),guard=createPackageRealFlowGuard(scope),prefix='/api/v1/pc-question-agent/devices/'+device;
  const path='/api/v1/automation-input/jobs/'+job+'/action-program',input=body(scope);
  assert.equal(guard.decide(prefix+'/input/jobs/claim','POST','{}'),'empty_claim');
  assert.throws(()=>guard.decide(path,'POST',JSON.stringify({...input,expectedOwnerId:'1'})));
  assert.throws(()=>guard.decide(path,'POST',JSON.stringify({...input,selection:{...input.selection,files:[]}})),/MATERIAL_SCOPE_CHANGED/);
  assert.throws(()=>guard.decide(path,'POST',JSON.stringify({...input,selection:{...input.selection,answers:[{id:job}]}})),/ANSWERS_NOT_AUTHORIZED/);
  assert.equal(guard.jobId,null);
  assert.equal(guard.decide(path,'POST',Buffer.from(JSON.stringify(input))),'allow');
  const checkpoint=JSON.parse(await readFile(scope.checkpointPath));
  assert.equal(checkpoint.jobId,job);assert.equal(checkpoint.baselineSha256,scope.baselineSha256);
  assert.equal(checkpoint.submissionAuthorized,false);assert.equal(checkpoint.saveRetryAuthorized,false);
  assert.equal(guard.decide(prefix+'/input/jobs/claim','POST','{}'),'empty_claim');guard.created();
  assert.equal(guard.decide(prefix+'/input/jobs/claim','POST','{}'),'allow');
  assert.equal(guard.decide(prefix+'/input/jobs/claim','POST','{}'),'empty_claim');
  for(const action of ['program','suggest','authorize','request-authorize','protocol-response','resolve','allocate-source','file','receipt','result'])
    assert.equal(guard.decide(prefix+'/input/jobs/'+job+'/actions/'+action,'POST','{}'),'allow');
  const savePath=prefix+'/input/jobs/'+job+'/actions/request-authorize',save=JSON.stringify({proof:{effect:'draft_save'}});
  assert.equal(guard.decide(savePath,'POST',save),'allow');
  assert.throws(()=>guard.decide(savePath,'POST',save),/SAVE_RETRY_FORBIDDEN/);
  assert.equal(guard.decide(path,'DELETE'),'allow');
  assert.throws(()=>guard.decide(path,'POST',JSON.stringify(input)),/ALREADY_ATTEMPTED/);
  assert.throws(()=>validatePackageRealFlow(scope,root),/ALREADY_ATTEMPTED/);
  for(const forbidden of [prefix+'/input/jobs/'+job+'/actions/resume',prefix+'/input/jobs/'+row+'/actions/file',prefix+'/input/jobs/'+row+'/actions/protocol-response',
    prefix+'/input/jobs/'+job+'/begin',prefix+'/input/jobs/'+job+'/actions/submit',prefix+'/input/drafts',
    '/api/v1/automation-input/jobs','/api/v1/automation-input/jobs/'+job+'/action-rechecks'])
    assert.throws(()=>guard.decide(forbidden,'POST','{}'),/MUTATION_FORBIDDEN/);
});

test('Node fetch의 비동기 본문을 절단 없이 같은 bytes로 검사하고 크기 초과를 전송 전에 거절한다',async()=>{
  const bytes=Buffer.from(JSON.stringify({proof:{effect:'draft_save'}}));
  const stream=async function*(){yield bytes.subarray(0,7);yield bytes.subarray(7);};
  assert.deepEqual(await collectRealFlowRequestBody(stream()),bytes);
  await assert.rejects(collectRealFlowRequestBody(stream(),bytes.length-1),/REQUEST_TOO_LARGE/);
});

test('미리보기는 같은 참조라도 원문·파일 해시가 달라지면 승인하지 않는다',async t=>{
  const {scope}=await config(t),preview={status:'ready_for_field_review',inputAuthorized:false,submissionAuthorized:false,
    materials:scope.materials.map(row=>row.kind==='file'?{...row,file:{sha256:row.sha256}}:{...row})};
  verifyRealFlowPreview(preview,scope);preview.materials[1].file.sha256='d'.repeat(64);
  assert.throws(()=>verifyRealFlowPreview(preview,scope),/ORIGINAL_CHANGED/);
});

test('기존 값 보존은 같은 기준 원본과 한 번의 저장 마스킹 해시로만 확인한다',async t=>{
  const {scope}=await config(t),baseline=JSON.parse(await readFile(scope.baselinePath));
  const receipt={saveRequested:true,protocolPreservation:{adapter:'fairy-step.v1',baselineSha256:genericPlanDigest(baseline.current),
    principalSha256:baseline.current.principalSha256,beforeFormSha256:'c'.repeat(64),afterFormSha256:'c'.repeat(64),
    originalPreserved:true,wholeFormComplete:false}};
  assert.equal(realFlowPreservation(scope,[receipt]).verified,true);
  assert.equal(realFlowPreservation(scope,[receipt,receipt]).verified,false);
  receipt.protocolPreservation.afterFormSha256='d'.repeat(64);assert.equal(realFlowPreservation(scope,[receipt]).verified,false);
  receipt.protocolPreservation.afterFormSha256='c'.repeat(64);receipt.protocolPreservation.baselineSha256='e'.repeat(64);
  assert.equal(realFlowPreservation(scope,[receipt]).verified,false);
});

test('같은 생성 작업의 수동 재개만 명시 승인 시 한 번 허용하며 저장 시도 후에는 막는다',async t=>{
  for(const authorized of [undefined,false,true]){
    const {scope}=await config(t);if(authorized!==undefined)scope.manualResumeAuthorized=authorized;
    const guard=createPackageRealFlowGuard(scope),prefix='/api/v1/pc-question-agent/devices/'+device+'/input/jobs/';
    const resume=prefix+job+'/actions/resume';
    guard.decide('/api/v1/automation-input/jobs/'+job+'/action-program','POST',JSON.stringify(body(scope)));
    assert.throws(()=>guard.decide(resume,'POST','{}'),/MUTATION_FORBIDDEN/);guard.created();
    assert.throws(()=>guard.decide(prefix+row+'/actions/resume','POST','{}'),/MUTATION_FORBIDDEN/);
    if(authorized===true){
      assert.equal(guard.decide(resume,'POST','{}'),'allow');
      assert.equal(JSON.parse(await readFile(scope.checkpointPath)).manualResumeAttempted,true);
      assert.throws(()=>guard.decide(resume,'POST','{}'),/MUTATION_FORBIDDEN/);
    }else assert.throws(()=>guard.decide(resume,'POST','{}'),/MUTATION_FORBIDDEN/);
  }
  const {scope}=await config(t);scope.manualResumeAuthorized=true;
  const guard=createPackageRealFlowGuard(scope),prefix='/api/v1/pc-question-agent/devices/'+device+'/input/jobs/'+job+'/actions/';
  guard.decide('/api/v1/automation-input/jobs/'+job+'/action-program','POST',JSON.stringify(body(scope)));guard.created();
  guard.decide(prefix+'request-authorize','POST',JSON.stringify({proof:{effect:'draft_save'}}));
  assert.throws(()=>guard.decide(prefix+'resume','POST','{}'),/MUTATION_FORBIDDEN/);
});

test('복구 출처는 제품 UI의 명시 승인 본문과 같아야 하며 하네스가 주입하거나 변경하지 않는다',async t=>{
  const {root,scope}=await config(t),input=body(scope),source='66666666-6666-4666-8666-666666666666';
  const original=Buffer.from(JSON.stringify(input));
  assert.equal(realFlowApprovalBody(scope,original),original);
  assert.throws(()=>realFlowApprovalBody(scope,JSON.stringify({...input,protocolRecoverySourceJobId:source})),/RECOVERY_NOT_AUTHORIZED/);
  scope.protocolRecoverySourceJobId=source;
  assert.throws(()=>validatePackageRealFlow(scope,root),/RECOVERY_COUNTS_REQUIRED/);
  scope.expectedRecovery={restoredFields:1,restoredFiles:1};validatePackageRealFlow(scope,root);
  assert.throws(()=>realFlowApprovalBody(scope,original),/RECOVERY_SOURCE_CHANGED/);
  assert.throws(()=>realFlowApprovalBody(scope,JSON.stringify({...input,protocolRecoverySourceJobId:job})),/RECOVERY_SOURCE_CHANGED/);
  const approved=Buffer.from(JSON.stringify({...input,protocolRecoverySourceJobId:source}));
  assert.equal(realFlowApprovalBody(scope,approved),approved);
  const guard=createPackageRealFlowGuard(scope),path='/api/v1/automation-input/jobs/'+job+'/action-program';
  assert.throws(()=>guard.decide(path,'POST',original),/RECOVERY_SOURCE_CHANGED/);
  assert.throws(()=>guard.decide('/api/v1/automation-input/jobs/'+source+'/action-program','POST',approved),/RECOVERY_SOURCE_REEXECUTION/);
  assert.equal(guard.decide(path,'POST',approved),'allow');guard.created();
  const checkpoint=JSON.parse(await readFile(scope.checkpointPath));assert.equal(checkpoint.protocolRecoverySourceJobId,source);
  assert.deepEqual(checkpoint.expectedRecovery,scope.expectedRecovery);
  const actions='/api/v1/pc-question-agent/devices/'+device+'/input/jobs/'+job+'/actions/';
  const evidence={expectedOwnerId:scope.ownerId,programId:input.id,recovery:{priorJobId:source}};
  assert.equal(guard.decide(actions+'recovery-evidence','POST',JSON.stringify(evidence)),'allow');
  assert.throws(()=>guard.decide(actions+'recovery-evidence','POST',JSON.stringify({...evidence,recovery:{priorJobId:job}})),/RECOVERY_SOURCE_CHANGED/);
  assert.throws(()=>guard.decide(actions+'recovery-evidence','POST',JSON.stringify({...evidence,expectedOwnerId:'1'})),/RECOVERY_OWNER_CHANGED/);
  assert.throws(()=>guard.decide(actions+'recovery-evidence','POST',JSON.stringify({...evidence,programId:job})),/RECOVERY_PROGRAM_CHANGED/);
  for(const request of [{proof:{effect:'file_upload'}},{proof:{protocol:{stage:'upload_metadata'}}},
    {proof:{protocol:{stage:'upload_bytes'}}},{request:{method:'PUT'}}])
    assert.throws(()=>guard.decide(actions+'request-authorize','POST',JSON.stringify(request)),/RECOVERY_REUPLOAD_FORBIDDEN/);
  assert.equal(guard.decide(actions+'request-authorize','POST',JSON.stringify({request:{method:'POST'},proof:{effect:'draft_save'}})),'allow');
  assert.throws(()=>guard.decide(actions+'request-authorize','POST',JSON.stringify({proof:{effect:'draft_save'}})),/SAVE_RETRY_FORBIDDEN/);
  assert.throws(()=>guard.decide('/api/v1/automation-input/jobs/'+source+'/action-program','DELETE'),/MUTATION_FORBIDDEN/);
});

test('복구 본문 결합 증거는 새 입력·업로드와 분리하고 실제 저장 요청 1개와 전송 0을 검사한다',async t=>{
  const {scope}=await config(t);scope.protocolRecoverySourceJobId=job;scope.expectedRecovery={restoredFields:1,restoredFiles:1};
  const proof={version:'fairy-prepared-draft-recovery.v1',priorJobId:job,recoverySha256:'e'.repeat(64),
    restoredFields:1,restoredFiles:1,domInputs:0,fileTransfers:0,currentDomVerified:false};
  const receipt={saveRequested:true,action:'click',protocolRecovery:proof,network:{writeRequests:1,
    requestHashes:[{method:'POST',responseReceived:true,httpStatus:200}]}};
  const verified=realFlowRecovery(scope,[receipt]);assert.equal(verified.verified,true);
  assert.equal(verified.restoredEvidenceIsNewUpload,false);assert.equal(verified.newUploads,0);assert.equal(verified.putRequests,0);
  assert.equal(realFlowRecovery(scope,[]).verified,false);
  for(const field of ['domInputs','fileTransfers'])
    assert.equal(realFlowRecovery(scope,[{...receipt,protocolRecovery:{...proof,[field]:1}}]).verified,false);
  assert.equal(realFlowRecovery(scope,[{...receipt,protocolRecovery:{...proof,priorJobId:row}}]).verified,false);
  assert.equal(realFlowRecovery(scope,[{...receipt,protocolRecovery:{...proof,restoredFields:2}}]).verified,false);
  assert.equal(realFlowRecovery(scope,[{...receipt,network:undefined}]).verified,false);
  assert.equal(realFlowRecovery(scope,[{...receipt,network:{writeRequests:1,requestHashes:[{method:'PUT',responseReceived:true,httpStatus:200}]}}]).verified,false);
  assert.equal(realFlowRecovery(scope,[{action:'upload',network:{writeRequests:0,requestHashes:[]}},receipt]).verified,false);
  assert.equal(realFlowRecovery(scope,[receipt,receipt]).verified,false);
  const projected={...receipt,network:{writeRequests:1,requestMethods:['POST']}};
  const result=realFlowRecovery(scope,[{action:'select',network:{writeRequests:0,requestMethods:[]}},projected]);
  assert.equal(result.verified,true);assert.equal(result.responseStatusVerified,false);assert.equal(result.freshReadbackRequired,true);
  assert.equal(realFlowRecovery(scope,[{...projected,network:{writeRequests:2,requestMethods:['POST']}}]).verified,false);
  assert.equal(realFlowRecovery(scope,[{...projected,network:{writeRequests:1,requestMethods:['GET']}}]).verified,false);
});
