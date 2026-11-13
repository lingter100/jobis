import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {confirmMrsSmallUpload} from '../src/mrs-upload-confirmation.mjs';
import {createGenericMrsProtocol} from '../src/generic-mrs-protocol.mjs';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {executeGenericAction} from '../src/generic-action-executor.mjs';
import {createGenericActionPolicy,genericHash,genericPlanDigest} from '../src/generic-action-policy.mjs';
import {genericReadbackExpectation} from '../src/generic-action-readback.mjs';
import {createGenericCoverage} from '../src/generic-action-coverage.mjs';
import {createGenericPausedSessions} from '../src/generic-paused-session.mjs';
import {eligibleMrsUntransferred,recheckMrsUntransferred,recordMrsUntransferred} from '../src/generic-mrs-untransferred-recheck.mjs';

const origin='https://wins21.recruiter.co.kr',api='https://api-mrs-apl.recruiter.co.kr',url=origin+'/v1/applicant/resume-form/12?step=2';
const config={item:{sn:2,childrenItemList:[{itemSn:143,sn:143,title:'성적증명서 첨부',questionType:'ATTACH_FILE',activeStatus:'ACTIVE'}]}};
const initial={recruitNoticeSn:12,stepResumeItemAnswerDto:{additionalAttachFileGroupAnswer:{resumeTranscriptFile:null}}};
const html=`<meta charset="utf-8"><fieldset id="143"><label>성적증명서 첨부<input type="file" onchange="pick(this)"></label><span id="attached"></span></fieldset><button type="button">임시저장</button>
<script>function pick(input){const file=input.files[0];input.value='';const dialog=document.createElement('div');dialog.role='alert';
dialog.innerHTML='<p>파일이 손상되었을 수 있어요</p><p>파일 용량이 매우 작습니다. 그대로 업로드하시겠어요?</p><button>취소</button><button>업로드</button>';
dialog.querySelector('button').onclick=()=>dialog.remove();dialog.querySelectorAll('button')[1].onclick=async()=>{const data=new FormData();data.append('file',file);
const r=await fetch('${api}/applicant/v1/attach-file/upload/resume?systemResumeItemSn=143',{method:'POST',body:data});if(r.ok){const name=(await r.json()).originalFileName;setTimeout(()=>{document.querySelector('#attached').textContent=name;input.remove();dialog.remove()},150)}};document.body.append(dialog)};</script>`;

test('작은 파일 확인을 허가된 전송 안에서 처리하고 빈 FileList 대신 표시·원본 바이트를 대조한다',async()=>{
 const browser=await chromium.launch({headless:true});let snapshot,policy,pauses;
 try{
  const page=await browser.newPage(),source=Buffer.from('%PDF-1.4 synthetic transcript'),sha=genericHash(source),events=[];
  const material={ownerId:'1',jobId:'job',approved:true,materialRef:'file:transcript',revision:'1',kind:'file',purpose:'TRANSCRIPT',sha256:sha,
   file:{name:'synthetic-transcript.pdf',mimeType:'application/pdf',sizeBytes:source.length,sha256:sha}};
  const journal={siteSessionId:'session',actions:{},receipts:[],acknowledgedOperations:[],readbackExpectations:[]},coverage=createGenericCoverage();
  let protocol,plan,transfers=0;
  const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'authorization,content-type'};
  await page.route('**/*',async route=>{const r=route.request();
   if(r.method()==='POST'){
    const proof=await protocol.verifyRequest({request:r,plan,evidence:{mrs:true}});
    assert.equal(proof.proof.sourceSha256,sha);events.push('body_verified');
    await protocol.dispatchAuthorized({request:r,plan,verified:proof,route:{fetch:async()=>{
     transfers++;return{ok:()=>true,body:async()=>Buffer.from(JSON.stringify({fileUid:'synthetic-uid',originalFileName:material.file.name}))};
    },fulfill:async({body})=>route.fulfill({body,contentType:'application/json',headers})}});return;
   }
   if(r.method()==='OPTIONS')return route.fulfill({status:204,headers});
   if(r.url().includes('/attach-file/presigned-url'))return route.fulfill({json:{url:'https://files.example.test/transcript'},headers});
   if(r.url()==='https://files.example.test/transcript')return route.fulfill({body:source,contentType:'application/pdf',headers});
   if(r.url().startsWith(api))return route.fulfill({json:r.url().includes('/resume/item?')?config:initial,headers});
   return route.fulfill({body:html,contentType:'text/html'});
  });
  await page.goto(url);await page.evaluate(()=>localStorage.setItem('nmrs-access-token','synthetic'));
  protocol=await createGenericMrsProtocol({page,journal,persist:async()=>{},assertCurrent:async()=>{},assertPublicUrl:async()=>{}});
  const context={ownerId:'1',jobId:'job',siteSessionId:'session',allowedOrigin:origin,assertCurrent:async()=>{},protocol};
  const expiresAt=new Date(Date.now()+60000).toISOString();
  policy=await createGenericActionPolicy({context:page.context(),page,allowedOrigin:origin,readOrigins:protocol.readOrigins,
   assertPublicUrl:async()=>{},assertCurrent:async()=>{},authorize:async p=>{plan=p;return{leaseId:'lease',requestSha256:genericPlanDigest(p),requests:[],expiresAt};}});
  snapshot=await captureGenericActionPage(page,context);await coverage.observe(snapshot,1);
  const target=[...snapshot.targets.values()].find(t=>t.meta.type==='file');assert.ok(target);
  const receipt=await executeGenericAction({page,snapshot,action:{action:'upload',element_ref:target.element.ref},checkAction:policy.checkAction,
   resolveMaterial:async()=>material,resolveFile:async()=>Buffer.from(source),journal:{begin:async()=>({fresh:true,status:'reserved'}),complete:async()=>{}}});
  assert.equal(receipt.uploadCompleteVerified,true);assert.equal(receipt.protocolUpload.multipartSourceSha256,sha);
  assert.equal(transfers,1);assert.equal(await page.locator('input').count(),0);
  const expected=await genericReadbackExpectation(snapshot,receipt,material);expected.fieldKey=coverage.field(snapshot,receipt.elementRef).fieldKey;
  journal.readbackExpectations.push(expected);journal.receipts.push(receipt);journal.acknowledgedOperations.push(receipt.operationId);
  journal.actions[receipt.operationId]={status:'completed',receipt};await coverage.receipt(snapshot,receipt);await protocol.record(snapshot,receipt,material);
  assert.equal((await protocol.verifyRetainedFile(target,expected))[0].sha256,sha);
  await snapshot.close();snapshot=null;
  const device={ownerId:'1',deviceId:'device',expiresAt},job={id:'job',ownerId:'1',deviceId:'device',state:'needs_review'},program={id:'program',origin,expiresAt,materialScopeHash:'a'.repeat(64)};
  pauses=createGenericPausedSessions({store:{write:async()=>{}}});await pauses.retain({device,job,program,journal,sequence:1,receipts:journal.receipts,session:{page,close:async()=>{}},coverage,protocol,knownMaterials:new Map([[material.materialRef,material]])});
  assert.equal((await pauses.inspect({device,job,assertOwner:async()=>{}})).proof.verifiedOperations.length,1);
  assert.equal(transfers,1);
  await page.locator('#attached').textContent();await page.locator('#attached').evaluate(e=>e.textContent='wrong.pdf');
  await assert.rejects(pauses.inspect({device,job,assertOwner:async()=>{}}),/UPLOAD_UNCONFIRMED/);
 }finally{await snapshot?.close();await pauses?.close();await policy?.close();await browser.close();}
});

test('다른 안내나 이미 전송한 첨부는 자동 확인하지 않는다',async()=>{
 const browser=await chromium.launch({headless:true});try{const page=await browser.newPage();
  await page.setContent('<div role="dialog">파일이 손상되었을 수 있어요 파일 용량이 매우 작습니다. 그대로 업로드하시겠어요? 개인정보 동의<button>취소</button><button>업로드</button></div>');
  await assert.rejects(confirmMrsSmallUpload(page,{},async()=>{}),/CONFIRMATION_CHANGED/);
  assert.equal(await confirmMrsSmallUpload(page,{dispatched:true},async()=>assert.fail()),false);
 }finally{await browser.close();}
});

test('미전송 실패는 빈 첨부 상태로만 재개하고 원래 실패를 성공으로 바꾸지 않는다',async()=>{
 const browser=await chromium.launch({headless:true});let snapshot;
 try{const page=await browser.newPage(),journal={siteSessionId:'session',actions:{},readbackExpectations:[]},coverage=createGenericCoverage();
  const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'authorization'};
  await page.route('**/*',r=>r.fulfill(r.request().url().startsWith(api)?{json:r.request().url().includes('/resume/item?')?config:initial,headers}:{body:html,contentType:'text/html'}));
  await page.goto(url);await page.evaluate(()=>localStorage.setItem('nmrs-access-token','synthetic'));
  const protocol=await createGenericMrsProtocol({page,journal,persist:async()=>{},assertCurrent:async()=>{}}),context={ownerId:'1',jobId:'job',siteSessionId:'session',allowedOrigin:origin,assertCurrent:async()=>{},protocol};
  snapshot=await captureGenericActionPage(page,context);await coverage.observe(snapshot,1);
  const target=[...snapshot.targets.values()].find(t=>t.meta.type==='file'),material={kind:'file',approved:true,materialRef:'file:transcript',sha256:'a'.repeat(64),revision:'1',purpose:'TRANSCRIPT',file:{name:'test.pdf',sizeBytes:20,mimeType:'application/pdf',sha256:'a'.repeat(64)}};
  const receipt={operationId:'b'.repeat(64),elementRef:target.element.ref,pageRevision:snapshot.observation.pageRevision,materialRef:material.materialRef,sourceSha256:material.sha256,
   action:'upload',status:'needs_review',errorCode:'PC_GENERIC_PROTOCOL_UPLOAD_UNCONFIRMED',writeAttempted:true,submissionAuthorized:false};
  const pending={binding:target.protocolBinding,materialRef:material.materialRef,sourceSha256:material.sha256,prepared:false,dispatched:false,uploaded:false};
  journal.protocol.untransferredUploads={[receipt.operationId]:pending};
  const row={device:{ownerId:'1'},job:{id:'job'},program:{origin},journal,protocol,coverage,session:{page},knownMaterials:new Map([[material.materialRef,material]])};
  const observation={ownerId:'1',jobId:'job',request:{...snapshot.observation,siteSessionId:'session',sequence:1}};await snapshot.close();snapshot=null;
  const before=JSON.stringify(receipt);assert.equal(eligibleMrsUntransferred(receipt),true);
  const result=await recheckMrsUntransferred({row,receipt,observation,assertOwner:async()=>{}});recordMrsUntransferred(row,result);
  assert.equal(result.expected.notApplied,true);assert.equal(result.field.status,'unprocessed');assert.equal(JSON.stringify(receipt),before);
  pending.dispatched=true;await assert.rejects(recheckMrsUntransferred({row,receipt,observation,assertOwner:async()=>{}}),/EFFECT_UNCONFIRMED/);
 }finally{await snapshot?.close();await browser.close();}
});
