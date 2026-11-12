import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {eligibleMrsEffect,recheckMrsPhotoEffect,recordMrsEffectRecheck} from '../src/generic-mrs-effect-recheck.mjs';
import {genericHash,genericDigest,genericPlanDigest} from '../src/generic-action-policy.mjs';

test('사라진 사진 입력칸은 표시 원본을 읽어 복구하고 실패 영수증·전송 횟수는 유지한다',async t=>{
 const browser=await chromium.launch({headless:true}),context=await browser.newContext(),page=await context.newPage();
 const url='https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=1';let writes=0,gets=0;
 await context.route('**/*',route=>{if(route.request().method()!=='GET')writes++;
  return route.fulfill({contentType:'text/html',body:'<div id="77"><div tabindex="0"><img src="https://files.example.test/photo"><button id="resume-picture-unregister-button">삭제</button></div></div>'});});
 try{
  await page.goto(url);await page.evaluate(()=>localStorage.setItem('nmrs-access-token','synthetic-token'));
  const bytes=Buffer.from('synthetic-photo'),sha=genericHash(bytes),file={name:'photo.png',sizeBytes:bytes.length,mimeType:'image/png',sha256:sha};
  const upload={uid:'test-photo-ref',name:file.name,size:bytes.length,sha256:sha,mimeType:file.mimeType,systemItem:117};
  const material={kind:'file',purpose:'PHOTO',materialRef:'file:photo',sha256:sha,file,revision:'1'};
  const receipt={operationId:'a'.repeat(64),pageRevision:'b'.repeat(64),materialRef:material.materialRef,elementRef:'e0',sourceSha256:sha,
   status:'needs_review',action:'upload',verified:true,uploadCompleteVerified:true,submissionAuthorized:false,
   afterStateSha256:genericDigest([{name:file.name,sizeBytes:file.sizeBytes,mimeType:file.mimeType}]),errorCode:'PC_GENERIC_REQUEST_BLOCKED_OR_EXPIRED',
   protocolUpload:{reusedReference:true,externalUploadRequests:0,sourceSha256:sha,inputSourceSha256:sha,referenceSha256:genericPlanDigest({uid:upload.uid})},
   networkFailure:{blockedReasons:['PC_LOGIN_EXPIRED'],ended:false,expired:false,browserPending:0,pendingRequests:0,blockedExternalRequests:0,blockedAuthenticationRequests:0}};
  const original=structuredClone(receipt),state={adapter:'mrs-step.v1',target:{pageUrl:url},before:{config:{item:{itemSn:11,sn:77,childrenItemList:[{itemSn:117,title:'사진',activeStatus:'ACTIVE'}]}}},uploads:{'basicInfoGroupAnswers.resumePictureFileUid':upload},fields:{}};
  const row={device:{ownerId:'7'},job:{id:'job'},session:{page},sequence:3,journal:{protocol:state,siteSessionId:'session'},protocol:{state},
   knownMaterials:new Map([[material.materialRef,material]]),coverage:{state:{fields:[{fieldKey:'field',elementRef:'e0',lastSeen:3,kind:'file',status:'unprocessed'}]}}};
  const observation={ownerId:'7',jobId:'job',request:{siteSessionId:'session',pageRevision:receipt.pageRevision,sequence:3,
   elements:[{ref:'e0',tag:'input',type:'file',role:'',name:'증명사진',context:''}]}};
  const reference={status:()=>200,json:async()=>({url:'https://files.example.test/photo'}),dispose:async()=>{}};
  t.mock.method(context.request,'get',async(address,options)=>{assert.equal(options.maxRedirects,0);
   if(address.startsWith('https://api-mrs-apl.recruiter.co.kr/')){assert.equal(options.headers.Authorization,'Bearer synthetic-token');return reference;}
   gets++;assert.equal(address,'https://files.example.test/photo');assert.equal(options.headers,undefined);
   return {status:()=>200,body:async()=>Buffer.from(bytes),dispose:async()=>{}};});
  const args={row,receipt,observation,assertOwner:async()=>{},assertPublicUrl:async value=>assert.equal(value,'https://files.example.test/photo')};
  const checked=await recheckMrsPhotoEffect(args);recordMrsEffectRecheck(row,checked);
  recordMrsEffectRecheck(row,await recheckMrsPhotoEffect(args));
  assert.equal(row.journal.effectRechecks.length,1);assert.equal(row.journal.readbackExpectations.length,1);
  assert.equal(row.coverage.state.fields[0].status,'confirmed');assert.equal(writes,0);assert.equal(gets,2);assert.deepEqual(receipt,original);
  for(const changed of [
   {...receipt,saveRequested:true},{...receipt,protocolUpload:{...receipt.protocolUpload,externalUploadRequests:1}},
   {...receipt,networkFailure:{...receipt.networkFailure,pendingRequests:1}},
   {...receipt,networkFailure:{...receipt.networkFailure,blockedReasons:['UNSAFE_URL']}}])assert.equal(eligibleMrsEffect(changed),false);
  t.mock.method(context.request,'get',async address=>address.startsWith('https://api-mrs-apl.recruiter.co.kr/')?reference:
    ({status:()=>200,body:async()=>Buffer.from('wrong-photo'),dispose:async()=>{}}));
  await assert.rejects(recheckMrsPhotoEffect(args),/PC_GENERIC_RESUME_EFFECT_UNCONFIRMED/);
  assert.deepEqual(receipt,original);assert.equal(writes,0);
 }finally{await browser.close();}
});
