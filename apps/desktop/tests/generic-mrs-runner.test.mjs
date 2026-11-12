import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {runGenericActionJob} from '../src/generic-action-runner.mjs';
import {genericHash,genericDigest,genericPlanDigest} from '../src/generic-action-policy.mjs';

test('MRS 다음 저장을 새 연결로 확인한 뒤 공통 실행기가 다음 단계 기준으로 전환한다',{timeout:30000},async()=>{
 const origin='https://wins21.recruiter.co.kr',url=origin+'/v1/applicant/resume-form/12?step=1';
 const expiresAt=new Date(Date.now()+120000).toISOString(),device={deviceId:randomUUID(),ownerId:'7',expiresAt};
 const job={id:randomUUID(),ownerId:'7',deviceId:device.deviceId,expiresAt,state:'observing',executionMode:'generic-action.v1',applicationUrl:url};
 const text='2000-02-29',material={kind:'profile',approved:true,ownerId:'7',jobId:job.id,revision:'1',materialRef:'profile:birthday',text,sha256:genericHash(text)};
 const program={id:randomUUID(),ownerId:'7',deviceId:device.deviceId,jobId:job.id,origin,expiresAt,inputAuthorized:true,submissionAuthorized:false,
  materialScopeHash:'b'.repeat(64),allowedActions:['fill','click','done'],maxSteps:6,approvedMaterials:[{materialRef:material.materialRef,kind:'profile'}]};
 const config={item:{itemSn:1,sn:9000,title:'기본정보',childrenItemList:[{itemSn:103,sn:1003,title:'생년월일',activeStatus:'ACTIVE',questionType:'DATE',
  dateQuestion:{questionDateType:'SINGLE',questionDateFormat:'YEAR_MONTH_DAY',contentList:[{sortOrder:0,placeholder:'YYYY.MM.DD'}]}}]}};
 let saved={recruitNoticeSn:12,stepResumeItemAnswerDto:{basicInfoGroupAnswers:{name:'preserved',birthday:null}}},writes=0,reads=0,modelCalls=0;
 const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'GET,PUT,OPTIONS'};
 const browser=await chromium.launch({headless:true}),entries=new Map(),events=[];
 const store={read:async key=>structuredClone(entries.get(key)??null),write:async(key,value)=>entries.set(key,structuredClone(value))};
 // 모든 외부 HTTP는 메모리 응답이다. 실제 MRS/모델/중앙 서버에는 접근하지 않는다.
 const fixture=async route=>{const request=route.request(),u=new URL(request.url());
  if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
  if(request.method()==='PUT'){assert.equal(u.pathname,'/applicant/v1/resume/step1');writes++;saved=JSON.parse(request.postData());events.push('saved');return route.fulfill({json:{},headers});}
  assert.equal(request.method(),'GET');
  if(u.origin==='https://api-mrs-apl.recruiter.co.kr'){
   const second=u.searchParams.get('stepItemSn')==='2'||u.pathname.endsWith('/step2');
   return route.fulfill({json:u.pathname.endsWith('/resume/item')?(second?{item:{itemSn:2,sn:9001,childrenItemList:[]}}:config):
    second?{recruitNoticeSn:12,stepResumeItemAnswerDto:{careerGroupAnswers:[]}}:saved,headers});
  }
  const html=u.searchParams.get('step')==='2'?'<button type="button">경력 안내 보기</button>':
   `<div id="9000"><input placeholder="YYYY.MM.DD"></div><button type="button" onclick="save()">다음</button><script>
    async function save(){const d=${JSON.stringify(saved)};d.stepResumeItemAnswerDto.basicInfoGroupAnswers.birthday=document.querySelector('input').value.replaceAll('.','-')+'T09:00';
    const r=await fetch('https://api-mrs-apl.recruiter.co.kr/applicant/v1/resume/step1',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)});if(r.ok){history.pushState({},'', '?step=2');document.body.innerHTML='<button type="button">경력 안내 보기</button>';}}</script>`;
  return route.fulfill({body:'<meta charset="utf-8">'+html,contentType:'text/html'});
 };
 const open=async(applicationUrl,readOnly=false)=>{
  const context=await browser.newContext(),page=await context.newPage(),audit={readOnly,allowedWriteRequests:0,blockedWriteRequests:0};
  const route=context.route.bind(context);await route('**/*',fixture);
  // 실제 요청 경계의 continue만 메모리 HTTP 응답으로 바꾼다. 승인/중복/응답 추적은 실제 실행 코드를 사용한다.
  context.route=async(pattern,handler)=>route(pattern,r=>handler(new Proxy(r,{get(target,key){if(key==='continue')return()=>fixture(r);
   const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;}})));
  if(readOnly)await context.route('**/*',r=>{if(!['GET','HEAD','OPTIONS'].includes(r.request().method())){audit.blockedWriteRequests++;return r.abort();}return r.continue();});
  await context.addInitScript(()=>localStorage.setItem('nmrs-access-token','synthetic'));
  await page.goto(applicationUrl);return{page,audit:()=>audit,close:()=>context.close()};
 };
 const transport={program:async()=>program,suggest:async(_d,_j,body)=>{
  modelCalls++;const field=body.elements.find(e=>e.name==='생년월일'),next=body.elements.find(e=>e.name==='다음');
  const suggestion=field?{action:'fill',element_ref:field.ref}:next?{action:'click',element_ref:next.ref}:{action:'done',element_ref:null};
  return{contractVersion:'web-action-suggestion.v1',jobId:job.id,siteSessionId:body.siteSessionId,sequence:body.sequence,pageRevision:body.pageRevision,
   observationHash:genericDigest(body.elements),inputAuthorized:false,submissionAuthorized:false,suggestion};},
  resolve:async()=>material,
  authorize:async(_d,_j,body)=>({leaseId:'lease-'+body.sequence,requestSha256:genericPlanDigest(body.plan),requests:[],expiresAt:new Date(Date.now()+30000).toISOString()}),
  authorizeRequest:async(_d,_j,body)=>{events.push('authorized');assert.equal(writes,0);assert.equal(body.proof.protocol.stage,'draft_save');
   return{...body.request,leaseId:body.leaseId,proofSha256:body.proof.proofSha256,count:1,maxBytes:body.request.sizeBytes,expiresAt:new Date(Date.now()+10000).toISOString()};},
  receipt:async(_d,_j,{receipt})=>({accepted:true,operationId:receipt.operationId,receiptSha256:genericPlanDigest(receipt),persisted:false,submissionAuthorized:false}),
  result:async()=>({accepted:true})};
 const args={job,device,store,transport,assertOwner:async()=>{},assertPublicUrl:async()=>{},
  jobs:{event:async()=>({id:job.id,ownerId:'7',deviceId:device.deviceId,state:'observing'})},openPage:()=>open(url),
  openReadback:async({applicationUrl})=>{reads++;events.push('fresh-read');return open(applicationUrl,true);}};
 try{
  const result=await runGenericActionJob(args),journal=entries.get('generic-job-'+job.id);
  assert.equal(result.status,'model_stopped_unverified');assert.equal(writes,1);assert.equal(reads,1);assert.equal(modelCalls,3);
  assert.deepEqual(events,['authorized','saved','fresh-read']);assert.equal(journal.protocol.target.step,'2');
  assert.equal(journal.protocolSteps[url].fields['basicInfoGroupAnswers.birthday'].text,text);
  assert.equal(journal.stepReadbacks[0].readback.status,'verified');assert.equal(journal.stepReadbacks[0].readback.writeRequests,0);
  assert.equal(journal.receipts[1].stepSaveRequested,true);assert.equal(journal.receipts[1].saveRequested,false);
  assert.equal(journal.receipts[1].network.writeRequests,1);assert.equal(journal.receipts[1].network.requestHashes[0].responseReceived,true);
  await assert.rejects(()=>runGenericActionJob(args),/RESTART_REQUIRES_REVIEW/);assert.equal(writes,1);assert.equal(modelCalls,3);
 }finally{await browser.close();}
});
