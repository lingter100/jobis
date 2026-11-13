import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {recheckMrsTransferred} from '../src/generic-mrs-transferred-recheck.mjs';
import {recordMrsEffectRecheck} from '../src/generic-mrs-effect-recheck.mjs';
import {genericHash,genericPlanDigest} from '../src/generic-action-policy.mjs';

test('전송 완료 뒤 사라진 선택기는 같은 칸·원본 바이트로만 복구하고 기존 실패는 보존한다',async t=>{
 const browser=await chromium.launch({headless:true}),context=await browser.newContext(),page=await context.newPage();
 const url='https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=2';let writes=0,gets=0;
 await context.route('**/*',r=>{if(r.request().method()!=='GET')writes++;return r.fulfill({contentType:'text/html',
  body:'<meta charset="utf-8"><div id="54"><span aria-hidden="true">성적증명서 첨부</span><div><p>성적증명서 첨부</p></div><p id="proof">proof.pdf</p></div><div id="other"><p>proof.pdf</p></div>'});});
 try{
  await page.goto(url);await page.evaluate(()=>localStorage.setItem('nmrs-access-token','synthetic'));
  const bytes=Buffer.from('synthetic proof'),sha=genericHash(bytes),file={name:'proof.pdf',mimeType:'application/pdf',sizeBytes:bytes.length,sha256:sha};
  const material={kind:'file',approved:true,purpose:'TRANSCRIPT',materialRef:'file:proof',sha256:sha,file,revision:'1'};
  const binding={systemItem:143,path:['additionalAttachFileGroupAnswer','resumeTranscriptFile'],name:'additionalAttachFileGroupAnswer.resumeTranscriptFile',
   field:{kind:'FILE',label:'성적증명서 첨부',filePurpose:'TRANSCRIPT'}};
  const upload={uid:'synthetic-uid',name:file.name,size:file.sizeBytes,mimeType:file.mimeType,sha256:sha,systemItem:143};
  const receipt={operationId:'a'.repeat(64),pageRevision:'b'.repeat(64),materialRef:material.materialRef,elementRef:'e1',sourceSha256:sha,
   status:'needs_review',action:'upload',errorCode:'PC_GENERIC_PROTOCOL_UPLOAD_UNCONFIRMED',writeAttempted:true,submissionAuthorized:false};
  const original=structuredClone(receipt),completed={binding,materialRef:material.materialRef,sourceSha256:sha,prepared:true,dispatched:true,uploaded:true};
  const state={adapter:'mrs-step.v1',target:{pageUrl:url},before:{config:{item:{childrenItemList:[{sn:143,itemSn:143,title:binding.field.label,
   questionType:'ATTACH_FILE',activeStatus:'ACTIVE'}]}}},uploads:{[binding.name]:upload},fields:{},completedUploadFailures:{[receipt.operationId]:completed}};
  const row={device:{ownerId:'7'},job:{id:'job'},session:{page},journal:{protocol:state,siteSessionId:'session'},protocol:{state},
   knownMaterials:new Map([[material.materialRef,material]]),coverage:{state:{fields:[{fieldKey:'field',elementRef:'e1',lastSeen:3,kind:'file',status:'ambiguous'}]}}};
  const observation={ownerId:'7',jobId:'job',request:{siteSessionId:'session',pageRevision:receipt.pageRevision,sequence:3,
   elements:[{ref:'e1',tag:'input',type:'file',role:'',name:binding.field.label,context:'학력',valuePresent:false}]}};
  const ref={status:()=>200,json:async()=>({url:'https://files.example.test/proof'}),dispose:async()=>{}};
  t.mock.method(context.request,'get',async(address,options)=>{
   assert.equal(options.maxRedirects,0);
   if(address.startsWith('https://api-mrs-apl.recruiter.co.kr/')){assert.equal(options.headers.Authorization,'Bearer synthetic');return ref;}
   gets++;assert.equal(address,'https://files.example.test/proof');assert.equal(options.headers,undefined);
   return {status:()=>200,body:async()=>Buffer.from(bytes),dispose:async()=>{}};
  });
  const args={row,receipt,observation,assertOwner:async()=>{},assertPublicUrl:async u=>assert.equal(u,'https://files.example.test/proof')};
  const result=await recheckMrsTransferred(args);recordMrsEffectRecheck(row,result);
  recordMrsEffectRecheck(row,await recheckMrsTransferred(args));
  assert.equal(result.proof.verification,'same_live_transferred_file_bytes');assert.equal(result.proof.fieldBindingSha256,genericPlanDigest(binding));
  assert.equal(result.proof.fileReferenceSha256,genericPlanDigest({uid:upload.uid}));assert.equal(result.proof.writeAttempted,false);
  assert.equal(row.journal.effectRechecks.length,1);assert.equal(row.journal.readbackExpectations.length,1);assert.equal(writes,0);assert.equal(gets,2);
  assert.deepEqual(receipt,original);assert.equal(row.coverage.state.fields[0].status,'confirmed');
  await page.locator('#proof').evaluate(e=>e.textContent='wrong.pdf');
  await assert.rejects(recheckMrsTransferred(args),/EFFECT_UNCONFIRMED/);assert.equal(gets,2);
  await page.locator('#proof').evaluate(e=>e.textContent='proof.pdf');
  completed.dispatched=false;await assert.rejects(recheckMrsTransferred(args),/EFFECT_UNCONFIRMED/);completed.dispatched=true;
  t.mock.method(context.request,'get',async u=>u.startsWith('https://api-mrs-apl.recruiter.co.kr/')?ref:
   ({status:()=>200,body:async()=>Buffer.from('wrong proof'),dispose:async()=>{}}));
  await assert.rejects(recheckMrsTransferred(args),/EFFECT_UNCONFIRMED/);assert.deepEqual(receipt,original);assert.equal(writes,0);
 }finally{await browser.close();}
});
