import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {prepareGenericMrsRecovery,restoreGenericMrsComplex,completeGenericMrsRecoveryEvidence} from '../src/generic-mrs-recovery.mjs';
import {confirmedMrsComplex} from '../src/mrs-complex-fields.mjs';
import {genericHash,genericPlanDigest,genericDigest} from '../src/generic-action-policy.mjs';
import {mrsTarget} from '../src/mrs-transfer.mjs';
import {createGenericMrsProtocol} from '../src/generic-mrs-protocol.mjs';
import {readGenericMrsExpectations} from '../src/generic-mrs-readback.mjs';

const target=mrsTarget('https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=2');
const config={item:{childrenItemList:[{itemSn:141,sn:71,title:'대학교',activeStatus:'ACTIVE',childrenItemList:[
 {itemSn:1039,title:'재학기간',questionType:'DATE',activeStatus:'ACTIVE',dateQuestion:{questionDateType:'PERIOD',questionDateFormat:'YEAR_MONTH',
  contentList:[{sortOrder:0,placeholder:'입학일'},{sortOrder:1,placeholder:'졸업일'}]}}]}]}};
function fixture(){
 const current={config:structuredClone(config),answer:{recruitNoticeSn:12,stepResumeItemAnswerDto:{collegeGroupAnswers:[],untouched:'keep'}},
  principal:{recruitNoticeSn:12,stepResumeItemAnswerDto:{basicInfoGroupAnswers:{name:'synthetic-owner'}}}};
 const name='collegeGroupAnswers.0.enrollmentPeriod.startDate',text='2020-03',sourceSha256=genericHash(text),
  binding={name,complex:confirmedMrsComplex(config,name),rowIdentity:{sn:71,title:'대학교',index:0},label:'학력 1 대학교 입학일'};
 const receipt={operationId:'a'.repeat(64),status:'input_verified',verified:true,action:'fill',materialRef:'profile:synthetic',sourceSha256,submissionAuthorized:false};
 const row={binding,operationId:receipt.operationId,materialRef:receipt.materialRef,sourceSha256,text,file:false};
 const prior={schema:'generic-action-job.v1',jobId:'prior-job',programId:'prior-program',ownerId:'6',deviceId:'same-device',
  protocol:{adapter:'mrs-step.v1',target,before:structuredClone(current),fields:{[name]:row},uploads:{}},receipts:[receipt],
  actions:{[receipt.operationId]:{status:'completed',receipt}},acknowledgedOperations:[receipt.operationId],
  readbackExpectations:[{operationId:receipt.operationId,pageUrl:target.pageUrl,materialRef:receipt.materialRef,sourceSha256,stateSha256:genericDigest(text),
   protocol:{adapter:'mrs-step.v1',binding}}]};
 const device={ownerId:'6',deviceId:'same-device'},program={jobId:'new-job',ownerId:'6',deviceId:'same-device',
  expiresAt:new Date(Date.now()+3600000).toISOString(),protocolRecoverySourceJobId:prior.jobId,
  approvedMaterials:[{kind:'profile',materialRef:receipt.materialRef,sha256:sourceSha256}]};
 return {prior,program,target,current,device};
}

test('MRS 복구는 같은 원장·승인·빈 서버 기준만 허용하고 원래 영수증은 변경하지 않는다',()=>{
 const f=fixture(),before=structuredClone(f.prior),result=prepareGenericMrsRecovery(f);
 assert.equal(result.entries.length,1);assert.equal(result.evidence.version,'mrs-prepared-draft-recovery.v1');
 assert.deepEqual(f.prior,before);assert.deepEqual(result.evidence.fields[0].receipt,before.receipts[0]);
 for(const mutate of [f=>f.device.ownerId='other',f=>f.device.deviceId='other',f=>f.current.principal.stepResumeItemAnswerDto.basicInfoGroupAnswers.name='other',
  f=>f.current.answer.stepResumeItemAnswerDto.untouched='changed',f=>f.prior.protocol.unverifiedDraft={},f=>f.prior.receipts[0].saveRequested=true,
  f=>f.program.approvedMaterials[0].sha256='b'.repeat(64),f=>f.prior.acknowledgedOperations=[],
  f=>f.prior.protocol.fields[Object.keys(f.prior.protocol.fields)[0]].text='changed',f=>f.prior.actions[f.prior.receipts[0].operationId].receipt={bad:true}]){
  const candidate=fixture();mutate(candidate);assert.throws(()=>prepareGenericMrsRecovery(candidate));
 }
});

test('원실패와 승인된 별도 재대조가 있으면 복구하며 실패 상태는 보존한다',()=>{
 const f=fixture(),receipt=f.prior.receipts[0];receipt.status='needs_review';receipt.verified=false;
 assert.throws(()=>prepareGenericMrsRecovery(f));
 const proof={receipt:structuredClone(receipt),verification:'same_live_selected_value',writeAttempted:false};
 f.prior.effectRechecks=[proof];f.prior.acceptedEffectRechecks=[genericPlanDigest(proof)];
 const result=prepareGenericMrsRecovery(f);assert.equal(result.evidence.fields[0].receipt.status,'needs_review');
 assert.equal(f.prior.receipts[0].verified,false);
});

test('첨부 복구 증거는 실제 바이트 일치 결과 없이 완성되지 않는다',()=>{
 const recovery={entries:[{file:true,operationId:'upload',sourceSha256:'a'.repeat(64)}],evidence:{fields:[{operationId:'upload'}]}};
 assert.throws(()=>completeGenericMrsRecoveryEvidence(recovery,new Map()));
 assert.throws(()=>completeGenericMrsRecoveryEvidence(recovery,new Map([['upload',{status:'missing'}]])));
 assert.equal(completeGenericMrsRecoveryEvidence(recovery,new Map([['upload',{status:'bytes_match'}]])).fields[0].uploadEvidence.currentBytesSha256,'a'.repeat(64));
});

test('복구는 지연 렌더 학력 행을 한 번만 추가하고 재호출해도 날짜를 중복 입력하지 않는다',{timeout:30000},async()=>{
 const f=fixture(),entry=prepareGenericMrsRecovery(f).entries[0],browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage();await page.route('**/*',async route=>{
   const u=route.request().url();let body;
   if(u===target.configUrl)body=f.current.config;else if(u===target.readUrl)body=f.current.answer;
   else if(u.includes('/applicant/v1/resume/step1'))body=f.current.principal;
   if(body)return route.fulfill({json:body});
   if(u===target.pageUrl)return route.fulfill({contentType:'text/html',body:`<meta charset="utf-8"><section id="71"><button type="button" onclick="add()">대학교</button></section><script>
    localStorage.setItem('nmrs-access-token','synthetic');window.adds=0;window.inputs=0;
    function add(){window.adds++;setTimeout(()=>{document.querySelector('section').innerHTML='<div class="row"><div><p mandatorytype="OPTION">- 대학교 1</p></div><div><span aria-hidden="true">재학기간</span><div><p>재학기간</p></div><div><input placeholder="입학일" oninput="window.inputs++"><input placeholder="졸업일"></div></div></div>'},120)}
   </script>`});
   return route.abort();
  });
  await page.goto(target.pageUrl);await restoreGenericMrsComplex(page,entry,async()=>{});
  assert.deepEqual(await page.evaluate(()=>({adds,inputs,value:document.querySelector('input').value})),{adds:1,inputs:1,value:'2020.03'});
  await restoreGenericMrsComplex(page,entry,async()=>{});
  assert.deepEqual(await page.evaluate(()=>({adds,inputs})),{adds:1,inputs:1});
  await page.locator('[placeholder="입학일"]').fill('1999.01');
  await assert.rejects(restoreGenericMrsComplex(page,entry,async()=>{}),/PC_GENERIC_RECOVERY_VALUE_CONFLICT/);
  assert.equal(await page.locator('[placeholder="입학일"]').inputValue(),'1999.01');
 }finally{await browser.close();}
});

test('복구 승인 후 기존 첨부 참조만 연결하고 정상 저장 한 번·새 연결 조회로 원문과 파일을 확인한다',{timeout:30000},async()=>{
 const f=fixture(),bytes=Buffer.from('synthetic approved attachment'),sha=genericHash(bytes),fileName='proof.pdf';
 const fileItem={itemSn:143,sn:72,title:'성적증명서',questionType:'ATTACH_FILE',activeStatus:'ACTIVE'};
 f.current.config.item.childrenItemList.push(fileItem);f.prior.protocol.before=structuredClone(f.current);
 const binding={systemItem:143,path:['additionalAttachFileGroupAnswer','resumeTranscriptFile'],name:'additionalAttachFileGroupAnswer.resumeTranscriptFile',field:{kind:'FILE',label:'성적증명서',filePurpose:'TRANSCRIPT'}};
 const upload={uid:'existing-file-uid',name:fileName,size:bytes.length,sha256:sha,mimeType:'application/pdf',systemItem:143};
 const receipt={operationId:'b'.repeat(64),action:'upload',status:'needs_review',verified:false,materialRef:'file:synthetic',sourceSha256:sha,submissionAuthorized:false};
 const row={binding,operationId:receipt.operationId,materialRef:receipt.materialRef,sourceSha256:sha,text:null,file:true};
 f.prior.protocol.fields[binding.name]=row;f.prior.protocol.uploads[binding.name]=upload;
 f.prior.protocol.completedUploadFailures={[receipt.operationId]:{binding,materialRef:receipt.materialRef,sourceSha256:sha,prepared:true,dispatched:true,uploaded:true}};
 f.prior.receipts.push(receipt);f.prior.actions[receipt.operationId]={status:'completed',receipt};f.prior.acknowledgedOperations.push(receipt.operationId);
 const effect={receipt:structuredClone(receipt),verification:'same_live_transferred_file_bytes',writeAttempted:false};
 f.prior.effectRechecks=[effect];f.prior.acceptedEffectRechecks=[genericPlanDigest(effect)];
 f.prior.readbackExpectations.push({operationId:receipt.operationId,pageUrl:target.pageUrl,materialRef:receipt.materialRef,sourceSha256:sha,
  protocol:{adapter:'mrs-step.v1',binding,upload},file:{sha256:sha,sizeBytes:bytes.length,name:fileName}});
 f.program.approvedMaterials.push({kind:'file',materialRef:receipt.materialRef,sha256:sha,purpose:'TRANSCRIPT'});
 const original=structuredClone(f.prior),browser=await chromium.launch({headless:true});let protocol;
 const headers={'Access-Control-Allow-Origin':'https://wins21.recruiter.co.kr','Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'authorization,content-type'};
 const fileUrl='https://files.example.test/retained-proof',endpoint='https://api-mrs-apl.recruiter.co.kr/applicant/v1/attach-file/upload/resume?systemResumeItemSn=143';
 let saved=structuredClone(f.current.answer),uploads=0,saves=0,savedProof,saveError;
 const html=`<meta charset="utf-8"><section id="71"><button type="button" onclick="add()">대학교</button></section>
 <section id="72"><label>성적증명서<input type="file" onchange="uploadFile(this)"></label></section><button onclick="save()">임시저장</button><button type="button">다음</button><script>
 localStorage.setItem('nmrs-access-token','synthetic');window.adds=0;window.inputs=0;
 function add(){window.adds++;document.querySelector('[id="71"]').innerHTML='<div><div><p mandatorytype="OPTION">- 대학교 1</p></div><div><span aria-hidden="true">재학기간</span><div><p>재학기간</p></div><div><input placeholder="입학일" oninput="window.inputs++"><input placeholder="졸업일"></div></div></div>'}
 async function uploadFile(e){const data=new FormData();data.append('file',e.files[0]);const r=await fetch('${endpoint}',{method:'POST',body:data});const d=await r.json();window.reference={attachFileUid:d.fileUid,attachFileName:d.originalFileName};document.querySelector('[id="72"]').innerHTML='<span>'+d.originalFileName+'</span>'}
 async function save(){const body=${JSON.stringify(f.current.answer)};body.stepResumeItemAnswerDto.collegeGroupAnswers=[{enrollmentPeriod:{startDate:document.querySelector('[placeholder="입학일"]').value.replaceAll('.','-')+'-01T09:00'}}];body.stepResumeItemAnswerDto.additionalAttachFileGroupAnswer={resumeTranscriptFile:window.reference};window.saveStatus=await fetch('${target.saveUrl}',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(r=>r.status)}
 </script>`;
 const routeHandler=async route=>{
  const r=route.request(),u=r.url();
  if(r.method()==='OPTIONS')return route.fulfill({headers,body:''});
  if(r.method()==='POST'){uploads++;return route.abort();}
  if(r.method()==='PUT'){
   try{savedProof=await protocol.verifyRequest({request:r,plan:{action:{element_ref:'save'},pageUrl:target.pageUrl},evidence:{mrs:true,mrsDraft:true}});
    saves++;saved=JSON.parse(r.postData());return route.fulfill({json:{},headers});
   }catch(e){saveError=e;return route.fulfill({status:400,json:{},headers});}
  }
  if(u===fileUrl)return route.fulfill({body:bytes,headers});
  if(u.includes('/attach-file/presigned-url'))return route.fulfill({json:{url:fileUrl},headers});
  if(u===target.configUrl)return route.fulfill({json:f.current.config,headers});
  if(u===target.readUrl)return route.fulfill({json:saved,headers});
  if(u.includes('/resume/step1?'))return route.fulfill({json:f.current.principal,headers});
  if(u===target.pageUrl)return route.fulfill({contentType:'text/html',body:html});
  return route.abort();
 };
 try{
  const context=await browser.newContext();await context.route('**/*',routeHandler);const page=await context.newPage();await page.goto(target.pageUrl);
  protocol=await createGenericMrsProtocol({page,journal:{},persist:async()=>{},assertCurrent:async()=>{},assertPublicUrl:async()=>{},
   recoverySource:f.prior,program:f.program,device:f.device,checkRecovery:async evidence=>({accepted:true,inputAuthorized:true,
    recoverySha256:genericPlanDigest(evidence),entries:evidence.fields.map(e=>({operationId:e.operationId,materialRef:e.materialRef,sourceSha256:e.sourceSha256,kind:e.fileReferenceSha256?'file':'field'}))})});
  assert.equal(await page.locator('[placeholder="입학일"]').count(),0);
  const nextMeta={tag:'button',type:'button',name:'다음'};
  assert.deepEqual(await protocol.describe(null,nextMeta),{nonActionable:true});
  await assert.rejects(protocol.prepare({target:{meta:nextMeta},plan:{operation:'click'},evidence:{}}),/PC_GENERIC_RECOVERY_USE_DRAFT_SAVE/);
  await protocol.restoreRecovery();assert.equal(uploads,0);assert.equal(saves,0);assert.equal(protocol.recoverySummary().currentDomVerified,true);
  assert.deepEqual(f.prior,original);assert.equal(protocol.remainingMaterials(f.program.approvedMaterials).length,0);
  await page.getByRole('button',{name:'임시저장',exact:true}).click();await page.waitForFunction(()=>window.saveStatus!==undefined);
  assert.ifError(saveError);assert.equal(saves,1);assert.equal(uploads,0);assert.equal(savedProof.proof.protocol.currentDomVerified,true);
  assert.equal(saved.stepResumeItemAnswerDto.untouched,'keep');
  const expectations=protocol.recoveryExpectations('save-new');
  const fresh=await browser.newContext();let freshWrites=0;
  await fresh.route('**/*',route=>{if(!['GET','OPTIONS'].includes(route.request().method())){freshWrites++;return route.abort();}return routeHandler(route);});
  const freshPage=await fresh.newPage();await freshPage.goto(target.pageUrl);
  const read=await readGenericMrsExpectations(freshPage,expectations,{allowFile:async()=>{}});
  assert.ok(read.fields.every(v=>v.status==='exact_match'));assert.equal(read.files[0].status,'bytes_match');
  protocol.verifyReadbackPreservation(read.current);assert.equal(freshWrites,0);
 }finally{await browser.close();bytes.fill(0);}
});
