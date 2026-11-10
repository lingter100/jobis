import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createGenericMrsProtocol} from '../src/generic-mrs-protocol.mjs';
import {captureGenericActionPage,describeGenericElement} from '../src/generic-action-observer.mjs';
import {genericReadbackExpectation} from '../src/generic-action-readback.mjs';
import {executeGenericAction} from '../src/generic-action-executor.mjs';
import {createGenericActionPolicy,genericHash,genericPlanDigest} from '../src/generic-action-policy.mjs';

import {createGenericCoverage} from '../src/generic-action-coverage.mjs';
import {eligibleMrsSelection,recheckMrsSelectionEffect,recordMrsSelectionRecheck} from '../src/generic-mrs-selection-recheck.mjs';

// 정책의 continue를 다음 모의 서버 handler로 전달한다. page.route로 정책을 건너뛰지 않는다.
function routedContext(context){
 const handlers=new Map();
 return new Proxy(context,{get(target,key){
  if(key==='route')return async(pattern,handler)=>{const wrapped=route=>handler(new Proxy(route,{get(r,k){
   if(k==='continue')return options=>r.fallback(options);const v=r[k];return typeof v==='function'?v.bind(r):v;
  }}));handlers.set(handler,wrapped);await target.route(pattern,wrapped);};
  if(key==='unroute')return(pattern,handler)=>target.unroute(pattern,handlers.get(handler)??handler);
  const value=target[key];return typeof value==='function'?value.bind(target):value;
 }});
}

for(const lookupStatus of [200,401])test(`학교 검색 ${lookupStatus}: 승인 조회와 인증 만료를 구분하고 저장·다른 검색은 차단한다`,{timeout:30000},async()=>{
 const browser=await chromium.launch({headless:true});let policy,snapshot;
 try{
  const context=await browser.newContext(),page=await context.newPage(),origin='https://wins21.recruiter.co.kr';
  const url=origin+'/v1/applicant/resume-form/12?step=2',api='https://api-mrs-apl.recruiter.co.kr';
  const config={item:{childrenItemList:[{itemSn:140,sn:71,title:'고등학교',activeStatus:'ACTIVE',childrenItemList:[
   {itemSn:1031,title:'학교명',questionType:'SEARCH',activeStatus:'ACTIVE',searchQuestion:{placeholder:'학교 검색'}}]}]}};
  const answer={recruitNoticeSn:12,stepResumeItemAnswerDto:{highSchoolGroupAnswers:[]}};
  let lookups=0,unexpected=0;
  const html=`<meta charset="utf-8"><section id="71"><div><div><p mandatorytype="OPTION">- 고등학교</p></div>
  <div><span aria-hidden="true">학교정보</span><div><p>학교정보</p></div><div><input placeholder="학교 검색"></div></div></div></section>
  <script>document.querySelector('input').oninput=function(){const input=this,name=this.value,box=input.parentElement;
   clearTimeout(window.queryTimer);window.queryTimer=setTimeout(async()=>{
   if(window.lastQuery===name)return;window.lastQuery=name;if(!name)return;
   try{const response=await fetch('${api}/applicant/v1/search-filter/high-school',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({highschoolName:name})});
    if(!response.ok)throw Error();const result=await response.json();const list=document.createElement('div');list.id='dropdown-body';
    const button=document.createElement('button');button.type='button';button.textContent=result.name;
    button.onclick=()=>{window.selectedCount=(window.selectedCount??0)+1;setTimeout(()=>{const chip=document.createElement('div');chip.innerHTML='<p></p><svg></svg>';chip.querySelector('p').textContent=result.name;box.replaceChildren(chip)},180)};
    list.append(button);box.append(list);
   }catch{document.body.dataset.lookupFailed='true';}},300);}
  </script>`;
  const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'content-type,authorization'};
  await context.route('**/*',async route=>{
   const r=route.request();if(r.method()==='OPTIONS')return route.fulfill({status:204,headers});
   if(r.method()==='POST'&&r.url()===api+'/applicant/v1/search-filter/high-school'){
    lookups++;assert.deepEqual(JSON.parse(r.postData()),{highschoolName:'합성학교'});return route.fulfill({status:lookupStatus,json:{name:'합성학교'},headers});
   }
   if(r.method()!=='GET'){unexpected++;return route.abort();}
   if(r.url().startsWith(api))return route.fulfill({json:r.url().includes('/resume/item?')?config:answer,headers});
   return route.fulfill({body:html,contentType:'text/html'});
  });
  await page.goto(url);await page.evaluate(()=>localStorage.setItem('nmrs-access-token','synthetic'));
  if(lookupStatus===200)await page.locator('input').evaluate(input=>{input.value='합성학교';window.lastQuery='합성학교';});
  const protocol=await createGenericMrsProtocol({page,journal:{},persist:async()=>{},assertCurrent:async()=>{}});
  policy=await createGenericActionPolicy({context:routedContext(context),page,allowedOrigin:origin,readOrigins:protocol.readOrigins,
   allowProtocolRead:protocol.allowProtocolRead,assertPublicUrl:async()=>{},assertCurrent:async()=>{},
   authorize:async plan=>({leaseId:'lease',requestSha256:genericPlanDigest(plan),requests:[],expiresAt:new Date(Date.now()+25000).toISOString()})});
  snapshot=await captureGenericActionPage(page,{allowedOrigin:origin,ownerId:'1',jobId:'job',siteSessionId:'session',assertCurrent:async()=>{},protocol});
  const field=[...snapshot.targets.values()].find(t=>t.meta.name==='학력 1 고등학교 학교명');assert.ok(field);
  const coverage=createGenericCoverage();await coverage.observe(snapshot,1);
  const sourceScopeKey=coverage.scope(snapshot,field.element.ref);
  const material={kind:'profile',sourceRecordRef:'profile:demo',ownerId:'1',jobId:'job',approved:true,materialRef:'profile:demo:school',revision:'1',text:'합성학교',sha256:genericHash('합성학교')};
  const execution=executeGenericAction({page,snapshot,action:{action:'fill',element_ref:field.element.ref},checkAction:policy.checkAction,
   sourceScopeKey,resolveMaterial:async()=>material,journal:{begin:async()=>({status:'reserved',fresh:true}),complete:async()=>{}}});
  if(lookupStatus===401){
   await assert.rejects(execution,e=>e.message==='PC_INPUT_SEARCH_REQUIRES_REVIEW'&&e.cause?.message==='PC_LOGIN_EXPIRED');
   assert.equal(protocol.state.searchAuthenticationFailure.code,'PC_LOGIN_EXPIRED');
   assert.equal(lookups,1);assert.equal(unexpected,0);assert.equal(await page.evaluate(()=>window.selectedCount??0),0);
   assert.equal(await page.locator('input').inputValue(),material.text);await coverage.close();return;
  }
  const receipt=await execution;
  assert.equal(receipt.verified,true);assert.equal(lookups,1);assert.equal(receipt.network.writeRequests,0);
  assert.equal(await page.evaluate(()=>window.selectedCount),1);
  assert.equal(await page.locator('input').count(),0);assert.equal(await page.locator('[id="71"]').innerText().then(s=>s.includes('합성학교')),true);
  const failed={operationId:receipt.operationId,action:'fill',status:'needs_review',sourceScopeKey,materialRef:material.materialRef,
   sourceSha256:material.sha256,pageRevision:snapshot.observation.pageRevision,elementRef:field.element.ref,
   writeAttempted:true,submissionAuthorized:false,errorCode:'PC_EXACT_FILL_MISMATCH'};
  const row={session:{page},journal:{protocol:protocol.state,siteSessionId:'session'},protocol,coverage,knownMaterials:new Map([[material.materialRef,material]]),device:{ownerId:'1'},job:{id:'job'}};
  const observation={ownerId:'1',jobId:'job',request:{siteSessionId:'session',sequence:1,pageRevision:failed.pageRevision,elements:snapshot.observation.elements}};
  assert.ok(eligibleMrsSelection(failed));assert.ok(!eligibleMrsSelection({...failed,network:{writeRequests:1}}));
  const proof=await recheckMrsSelectionEffect({row,receipt:failed,observation,assertOwner:async()=>{}});
  assert.equal(proof.proof.verification,'same_live_selected_value');assert.equal(proof.proof.writeAttempted,false);
  recordMrsSelectionRecheck(row,proof);assert.equal(row.journal.effectRechecks.length,1);assert.equal(failed.status,'needs_review');
  assert.equal(await page.evaluate(()=>window.selectedCount),1);
  await protocol.record(snapshot,receipt,material);
  const expected=await genericReadbackExpectation(snapshot,receipt,material);
  const previous={handle:field.handle,meta:await field.handle.evaluate(describeGenericElement)};
  const restored=await protocol.restoreRetained(previous,expected);
  assert.equal(restored.meta.role,'combobox');assert.equal(restored.meta.state,'합성학교');
  assert.equal(restored.binding.name,expected.protocol.binding.name);
  await assert.rejects(()=>protocol.restoreRetained(previous,{...expected,sourceSha256:'0'.repeat(64)}),/RESUME_PROTOCOL_CHANGED/);
  await field.handle.evaluate(e=>[...e.querySelectorAll('p')].find(p=>p.textContent==='합성학교').textContent='다른 학교');
  await assert.rejects(()=>protocol.restoreRetained(previous,expected),/RESUME_VALUE_CHANGED/);
  await assert.rejects(()=>recheckMrsSelectionEffect({row,receipt:failed,observation,assertOwner:async()=>{}}),/RESUME_SELECTION_UNCONFIRMED/);
  await coverage.close();
  for(const [path,body] of [['high-school',{highschoolName:'다른 학교'}],['register',{highschoolName:'합성학교'}]])
   assert.equal(await page.evaluate(async({endpoint,body})=>{try{await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});return true;}catch{return false;}},{endpoint:api+'/applicant/v1/search-filter/'+path,body}),false);
  assert.equal(lookups,1);assert.equal(unexpected,0);
 }finally{await snapshot?.close();await policy?.close();await browser.close();}
});
