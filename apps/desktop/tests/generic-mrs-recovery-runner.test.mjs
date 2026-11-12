import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {runGenericActionJob} from '../src/generic-action-runner.mjs';
import {genericDigest,genericHash,genericPlanDigest} from '../src/generic-action-policy.mjs';
import {confirmedMrsComplex} from '../src/mrs-complex-fields.mjs';
import {mrsTarget} from '../src/mrs-transfer.mjs';

// 실제 주소로 요청하지 않도록 정책의 continue를 전부 아래 모의 서버로 연결한다.
function routedContext(context){
 const handlers=new Map();
 return new Proxy(context,{get(target,key){
  if(key==='route')return async(pattern,handler)=>{const wrapped=route=>handler(new Proxy(route,{get(r,k){
   if(k==='continue')return options=>r.fallback(options);const value=r[k];return typeof value==='function'?value.bind(r):value;
  }}));handlers.set(handler,wrapped);await target.route(pattern,wrapped);};
  if(key==='unroute')return(pattern,handler)=>target.unroute(pattern,handlers.get(handler)??handler);
  const value=target[key];return typeof value==='function'?value.bind(target):value;
 }});
}

async function runRecovery({action='save',changeValue=false,extraField=false,uncertainSave=false,duplicateSave=false}={}){
 const target=mrsTarget('https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=2'),origin=new URL(target.pageUrl).origin,
  expiresAt=new Date(Date.now()+120000).toISOString(),device={ownerId:'6',deviceId:'same-device',expiresAt},
  job={id:'new-job',...device,state:'observing',executionMode:'generic-action.v1',applicationUrl:target.pageUrl},
  config={item:{childrenItemList:[{itemSn:141,sn:71,title:'대학교',activeStatus:'ACTIVE',childrenItemList:[
   {itemSn:1039,title:'재학기간',questionType:'DATE',activeStatus:'ACTIVE',dateQuestion:{questionDateType:'PERIOD',questionDateFormat:'YEAR_MONTH',
    contentList:[{sortOrder:0,placeholder:'입학일'},{sortOrder:1,placeholder:'졸업일'}]}}]}]}},
  current={config,answer:{recruitNoticeSn:12,stepResumeItemAnswerDto:{collegeGroupAnswers:[],untouched:'keep'}},
   principal:{recruitNoticeSn:12,stepResumeItemAnswerDto:{basicInfoGroupAnswers:{name:'synthetic-owner'}}}},
  name='collegeGroupAnswers.0.enrollmentPeriod.startDate',text='2020-03',sourceSha256=genericHash(text),
  binding={name,complex:confirmedMrsComplex(config,name),rowIdentity:{sn:71,title:'대학교',index:0},label:'학력 1 대학교 입학일'},
  receipt={operationId:'a'.repeat(64),status:'input_verified',verified:true,action:'fill',materialRef:'profile:synthetic',sourceSha256,submissionAuthorized:false},
  row={binding,operationId:receipt.operationId,materialRef:receipt.materialRef,sourceSha256,text,file:false},
  prior={schema:'generic-action-job.v1',jobId:'prior-job',programId:'prior-program',ownerId:device.ownerId,deviceId:device.deviceId,
   protocol:{adapter:'mrs-step.v1',target,before:structuredClone(current),fields:{[name]:row},uploads:{}},receipts:[receipt],
   actions:{[receipt.operationId]:{status:'completed',receipt}},acknowledgedOperations:[receipt.operationId],
   readbackExpectations:[{operationId:receipt.operationId,pageUrl:target.pageUrl,materialRef:receipt.materialRef,sourceSha256,stateSha256:genericDigest(text),
    protocol:{adapter:'mrs-step.v1',binding}}]},
  program={id:'new-program',jobId:job.id,...device,origin,inputAuthorized:true,submissionAuthorized:false,materialScopeHash:'b'.repeat(64),
   maxSteps:5,allowedActions:['fill','select','check','upload','click','done','needs_user_input'],protocolRecoverySourceJobId:prior.jobId,
   approvedMaterials:[{kind:'profile',materialRef:receipt.materialRef,sha256:sourceSha256}]};
 const browser=await chromium.launch({headless:true}),records=new Map([['generic-job-'+prior.jobId,structuredClone(prior)]]),reports=[];
 let page,liveJournal,saved=structuredClone(current.answer),writes=0,resolves=0,authorizations=0,suggestions=0,readbacks=0,result,error;
 const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'authorization,content-type'};
 const html=`<meta charset="utf-8"><section id="71"><button type="button" onclick="add()">대학교</button></section>
  <label>아직 미입력<input required name="missing"></label><button type="button" onclick="window.newRows=(window.newRows??0)+1">행 추가</button>
  <button type="button" onclick="save()">임시저장</button>${duplicateSave?'<button type="button">임시저장</button>':''}<button type="button">다음</button><script>
  localStorage.setItem('nmrs-access-token','synthetic');
  function add(){document.querySelector('section').innerHTML='<div><div><p mandatorytype="OPTION">- 대학교</p></div><div><span aria-hidden="true">재학기간</span><div><p>재학기간</p></div><div><input placeholder="입학일"><input placeholder="졸업일"></div></div></div>'}
  async function save(){const body=${JSON.stringify(current.answer)};body.stepResumeItemAnswerDto.collegeGroupAnswers=[{enrollmentPeriod:{startDate:document.querySelector('[placeholder="입학일"]').value.replaceAll('.','-')+'-01T09:00'}}];
   window.saved=await fetch('${target.saveUrl}',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(r=>r.status);}
  </script>`;
 const routeHandler=route=>{const r=route.request();
  if(r.method()==='OPTIONS')return route.fulfill({status:204,headers});
  if(r.method()==='PUT'&&r.url()===target.saveUrl){writes++;saved=JSON.parse(r.postData());return route.fulfill({json:{},headers});}
  if(r.method()!=='GET'){writes++;return route.abort();}
  if(r.url()===target.configUrl)return route.fulfill({json:config,headers});
  if(r.url()===target.readUrl)return route.fulfill({json:saved,headers});
  if(r.url().includes('/resume/step1?'))return route.fulfill({json:current.principal,headers});
  if(r.url()===target.pageUrl)return route.fulfill({contentType:'text/html',body:html});
  return route.abort();
 };
 const open=async readback=>{const context=await browser.newContext();await context.route('**/*',routeHandler);
  const p=await context.newPage();await p.goto(target.pageUrl);const wrapped=routedContext(context);p.context=()=>wrapped;
  if(readback)readbacks++;else page=p;
  return {page:p,audit:()=>({readOnly:true,allowedWriteRequests:0,blockedWriteRequests:0}),close:()=>context.close()};};
 const transport={program:async()=>program,
  recoveryEvidence:async(_d,_j,{recovery})=>({accepted:true,inputAuthorized:true,recoverySha256:genericPlanDigest(recovery),
   entries:recovery.fields.map(entry=>({operationId:entry.operationId,materialRef:entry.materialRef,sourceSha256:entry.sourceSha256,kind:'field'}))}),
  suggest:async(_d,_j,request)=>{suggestions++;
   if(changeValue)await page.locator('[placeholder="입학일"]').fill('1999.01');
   if(extraField)liveJournal.protocol.fields.unapproved={...row};
   if(uncertainSave)liveJournal.protocol.unverifiedDraft={writeAuthorized:false};
   const element=request.elements.find(e=>e.name===(action==='fill'?'아직 미입력':action==='add'?'행 추가':'임시저장'));
   return {contractVersion:'web-action-suggestion.v1',jobId:job.id,sequence:request.sequence,siteSessionId:request.siteSessionId,
    pageRevision:request.pageRevision,observationHash:genericDigest(request.elements),inputAuthorized:false,submissionAuthorized:false,
    suggestion:['needs_user_input','done'].includes(action)?{action,element_ref:null}:{action:action==='fill'?'fill':'click',element_ref:element.ref}};
  },
  resolve:async()=>{resolves++;throw Error('recovery must not resolve new material');},
  authorize:async(_d,_j,input)=>{authorizations++;return {leaseId:'save-lease',requestSha256:input.requestSha256,requests:[],expiresAt:new Date(Date.now()+20000).toISOString()};},
  authorizeRequest:async(_d,_j,input)=>{assert.equal(writes,0);assert.equal(input.proof.protocol.currentDomVerified,true);
   return {leaseId:input.leaseId,method:input.request.method,url:input.request.url,bodySha256:input.request.bodySha256,
    maxBytes:input.request.sizeBytes,count:1,proofSha256:input.proof.proofSha256,expiresAt:new Date(Date.now()+10000).toISOString()};},
  receipt:async(_d,_j,{receipt})=>({accepted:true,operationId:receipt.operationId,receiptSha256:genericPlanDigest(receipt),persisted:false,submissionAuthorized:false}),
  result:async(_d,_j,report)=>{reports.push(structuredClone(report));return {accepted:true};}};
 try{
  try{result=await runGenericActionJob({job,device,transport,store:{read:async key=>structuredClone(records.get(key)??null),
    write:async(key,value)=>{if(key==='generic-job-'+job.id)liveJournal=value;records.set(key,structuredClone(value));}},
   jobs:{event:async()=>({id:job.id,ownerId:device.ownerId,deviceId:device.deviceId,state:'observing'})},
   openPage:()=>open(false),openReadback:()=>open(true),assertOwner:async()=>{},assertPublicUrl:async()=>{}});
  }catch(caught){error=caught;}
  assert.deepEqual(records.get('generic-job-'+prior.jobId),prior);
  return {result,error,writes,resolves,authorizations,suggestions,readbacks,reports,journal:records.get('generic-job-'+job.id)};
 }finally{await browser.close();}
}

test('복구 범위는 필수 빈칸을 남긴 채 한 번 저장·새 연결 대조하고 미완료 진단을 보존한다',{timeout:30000},async()=>{
 const result=await runRecovery();assert.ifError(result.error);
 assert.equal(result.writes,1);assert.equal(result.authorizations,1);assert.equal(result.resolves,0);assert.equal(result.suggestions,1);assert.equal(result.readbacks,1);
 assert.equal(result.result.status,'save_requested_unverified');assert.equal(result.result.readback.status,'verified');
 const report=result.reports.at(-1);assert.equal(report.completion.blocked,true);assert.ok(report.completion.missingRequired.some(e=>e.label==='아직 미입력'));
 assert.equal(report.completion.coverage.wholeFormComplete,false);assert.equal(report.completion.coverage.confirmedFields,0);
 assert.equal(report.receipts.length,1);assert.equal(report.receipts[0].saveRequested,true);assert.equal(report.receipts[0].protocolRecovery.restoredFields,1);
 assert.equal(result.journal.recoveryDraftReview.wholeFormComplete,false);assert.equal(result.journal.saveRecoveries,undefined);
});

for(const [label,options,code] of [['현재 값 변경',{changeValue:true},'PC_GENERIC_BASELINE_VALUE_CHANGED'],
 ['복구 범위 밖 기록',{extraField:true},'PC_GENERIC_RECOVERY_SCOPE_CHANGED'],['미확정 저장',{uncertainSave:true},'PC_GENERIC_RECOVERY_SAVE_UNCERTAIN'],
 ['중복 저장 버튼',{duplicateSave:true},'PC_GENERIC_RECOVERY_TARGET_CHANGED'],['모델 새 입력',{action:'fill'},'PC_GENERIC_RECOVERY_USE_DRAFT_SAVE'],
 ['모델 새 행',{action:'add'},'PC_GENERIC_RECOVERY_USE_DRAFT_SAVE'],['전체 완료 제안',{action:'done'},'PC_GENERIC_RECOVERY_USE_DRAFT_SAVE']])
 test(`부분복구 저장은 ${label}을 쓰기·새 자료 조회 전에 차단한다`,{timeout:30000},async()=>{
  const result=await runRecovery(options);assert.equal(result.error?.message,code);assert.equal(result.writes,0);assert.equal(result.resolves,0);
  assert.equal(result.authorizations,0);assert.equal(result.readbacks,0);
 });

test('복구 중 확인 필요는 새 입력을 재판단하도록 유도하지 않고 그대로 멈춘다',{timeout:30000},async()=>{
 const result=await runRecovery({action:'needs_user_input'});assert.ifError(result.error);
 assert.equal(result.result.status,'needs_user_input');assert.equal(result.suggestions,1);assert.equal(result.writes,0);assert.equal(result.resolves,0);
 assert.equal(result.reports.at(-1).completion.blocked,true);assert.equal(result.reports.at(-1).completion.coverage.wholeFormComplete,false);
});
