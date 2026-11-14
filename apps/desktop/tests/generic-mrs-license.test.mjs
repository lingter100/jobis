import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createGenericMrsProtocol} from '../src/generic-mrs-protocol.mjs';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {executeGenericAction} from '../src/generic-action-executor.mjs';
import {genericReadbackExpectation} from '../src/generic-action-readback.mjs';
import {readGenericMrsExpectations} from '../src/generic-mrs-readback.mjs';
import {createGenericActionPolicy,genericHash,genericPlanDigest} from '../src/generic-action-policy.mjs';
import {mrsTarget} from '../src/mrs-transfer.mjs';
import {mrsComplexCatalog,mrsRowElements} from '../src/mrs-complex-fields.mjs';
import {describeMrsRepeatElement,prepareGenericMrsRepeat} from '../src/generic-mrs-complex.mjs';

const target=mrsTarget('https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=3');
const item=(itemSn,title,questionType,extra={})=>({itemSn,title,questionType,activeStatus:'ACTIVE',...extra});
const config={item:{childrenItemList:[{...item(1000005,'자격증'),sn:71,childrenItemList:[
 item(1136,'자격증명','SEARCH',{searchQuestion:{placeholder:'자격 검색',directInputStatus:'ACTIVE'}}),
 item(1137,'발급기관','TEXT',{textQuestion:{placeholder:'발급기관',maxLengthActiveStatus:'ACTIVE',maxLength:100}}),
 item(1138,'등록번호','TEXT',{textQuestion:{placeholder:'등록번호',maxLengthActiveStatus:'ACTIVE',maxLength:100}}),
 item(1139,'취득일자','DATE',{dateQuestion:{questionDateType:'SINGLE',questionDateFormat:'YEAR_MONTH',contentList:[{placeholder:'취득일',sortOrder:0}]}}),
]}]}};
const initial={recruitNoticeSn:12,stepResumeItemAnswerDto:{licenseGroupAnswer:{licenseAnswers:[]},untouched:'보존'}};
const principal={recruitNoticeSn:12,stepResumeItemAnswerDto:{basicInfoGroupAnswers:{name:'합성'}}};
const row=index=>`<div class="row"><div><span><input placeholder="자격 검색" oninput="offer(this)"><div id="dropdown-body"></div></span>
<input name="licenseGroupAnswer.licenseAnswers.${index}.organization" placeholder="발급기관"><input placeholder="취득일">
<input name="licenseGroupAnswer.licenseAnswers.${index}.registNumber" placeholder="등록번호"></div><button type="button"><svg></svg></button></div>`;
const html=`<meta charset="utf-8"><div id="71"><div><span aria-hidden="true">자격증</span><div><p>자격증</p></div><div><div id="rows">${row(0)}</div>
<button type="button" id="add">추가하기</button></div></div></div><button id="save">임시저장</button>`;

test('자격증 검색 등록·발급기관·단일 연월·번호를 저장하고 새 연결에서 같은 원본을 확인한다',{timeout:45000},async()=>{
 const browser=await chromium.launch({headless:true});let snapshot,policy;
 try{
  const page=await browser.newPage(),journal={};let saved=structuredClone(initial),writes=0,protocol,plan,serverError;
  const headers={'Access-Control-Allow-Origin':target.origin,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'authorization,content-type'};
  headers['Access-Control-Allow-Origin']='https://wins21.recruiter.co.kr';
  await page.route('**/*',async route=>{
   const r=route.request();if(r.method()==='PUT'){
    try{await protocol.verifyRequest({request:r,plan,evidence:{mrs:true,mrsDraft:true}});saved=r.postDataJSON();writes++;return route.fulfill({json:{},headers});}
    catch(e){serverError=e;return route.fulfill({status:400,json:{},headers});}
   }
   if(r.method()!=='GET')return route.abort();
   if(r.url().startsWith('https://api-mrs-apl.recruiter.co.kr'))return route.fulfill({json:r.url().includes('/resume/item?')?config:r.url().includes('/step1?')?principal:saved,headers});
   return route.fulfill({body:html,contentType:'text/html'});
  });
  await page.goto(target.pageUrl);await page.evaluate(({initial,url})=>{
   localStorage.setItem('nmrs-access-token','synthetic');
   window.offer=input=>{const list=input.nextElementSibling;list.replaceChildren();const button=document.createElement('button');button.type='button';
    button.textContent="'"+input.value+"'등록하기";button.onclick=()=>{const chip=document.createElement('div'),label=document.createElement('p'),svg=document.createElementNS('http://www.w3.org/2000/svg','svg');label.textContent=input.value;chip.append(label,svg);input.parentElement.replaceChildren(chip);};list.append(button);};
   document.querySelector('#save').onclick=async()=>{
    const data=structuredClone(initial);data.stepResumeItemAnswerDto.licenseGroupAnswer.licenseAnswers=[...document.querySelectorAll('.row')].map(row=>({
     licenseInfo:{code:'0',name:row.querySelector('p').textContent},organization:row.querySelector('[placeholder="발급기관"]').value,
     registNumber:row.querySelector('[placeholder="등록번호"]').value,directInputRegistNumberNoneYn:false,
     acquireDate:row.querySelector('[placeholder="취득일"]').value.replaceAll('.','-')+'-01T09:00'}));
    await fetch(url,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
   };
  },{initial,url:target.saveUrl});
  protocol=await createGenericMrsProtocol({page,journal,persist:async()=>{},assertCurrent:async()=>{}});
  const context={ownerId:'1',jobId:'j',siteSessionId:'s',allowedOrigin:'https://wins21.recruiter.co.kr',assertCurrent:async()=>{},protocol};
  policy=await createGenericActionPolicy({context:page.context(),page,allowedOrigin:context.allowedOrigin,readOrigins:protocol.readOrigins,assertPublicUrl:async()=>{},assertCurrent:async()=>{},
   authorize:async p=>{plan=p;return{leaseId:'l',requestSha256:genericPlanDigest(p),requests:[],expiresAt:new Date(Date.now()+30000).toISOString()};}});
  const steps=[['자격 1 자격증 자격증명','합성자격','select'],['자격 1 자격증 발급기관','시험기관','fill'],
   ['자격 1 자격증 등록번호','DEMO-214','fill'],['자격 1 자격증 취득일','2024-02-29','fill'],['임시저장',null,'click']],expectations=[];
  for(const [sequence,[name,value,action]] of steps.entries()){
   snapshot=await captureGenericActionPage(page,context);const matches=[...snapshot.targets.values()].filter(t=>t.meta.name===name);assert.equal(matches.length,1,name);const t=matches[0];
   const material=value===null?null:{kind:'profile',ownerId:'1',jobId:'j',approved:true,materialRef:'m'+sequence,revision:'1',sha256:genericHash(value),text:value};
   const receipt=await executeGenericAction({page,snapshot,action:{action,element_ref:t.element.ref},checkAction:policy.checkAction,resolveMaterial:async()=>material,
    journal:{begin:async()=>({status:'reserved',fresh:true}),complete:async()=>{}}});
   if(material)expectations.push(await genericReadbackExpectation(snapshot,receipt,material));
   await protocol.record(snapshot,receipt,material);await snapshot.close();snapshot=null;
  }
  assert.ifError(serverError);assert.equal(writes,1);assert.equal(expectations.length,4);
  const fresh=await browser.newContext();try{
   const p=await fresh.newPage();let rejected=0;await p.route('**/*',r=>{
    const q=r.request();if(q.method()!=='GET'){rejected++;return r.abort();}
    return q.url().startsWith('https://api-mrs-apl.recruiter.co.kr')?r.fulfill({json:q.url().includes('/resume/item?')?config:q.url().includes('/step1?')?principal:saved,headers}):r.fulfill({body:'read only',contentType:'text/html'});});
   await p.goto(target.pageUrl);await p.evaluate(()=>localStorage.setItem('nmrs-access-token','synthetic'));
   const result=await readGenericMrsExpectations(p,expectations);assert.ok(result.fields.every(f=>f.status==='exact_match'));assert.equal(rejected,0);protocol.verifyReadbackPreservation(result.current);
   saved.stepResumeItemAnswerDto.licenseGroupAnswer.licenseAnswers[0].organization='다른 기관';
   const changed=await readGenericMrsExpectations(p,expectations);assert.ok(changed.fields.some(f=>f.status!=='exact_match'));
   saved.stepResumeItemAnswerDto.licenseGroupAnswer.licenseAnswers[0].organization='시험기관';
   saved.stepResumeItemAnswerDto.licenseGroupAnswer.licenseAnswers[0].directInputRegistNumberNoneYn=true;
   const toggled=await readGenericMrsExpectations(p,expectations);assert.ok(toggled.fields.every(f=>f.status==='exact_match'));
   // 승인 칸은 맞고 승인하지 않은 칸만 저장 후 달라졌으면 멈추지 않는다(ADR-0173). 확인 필요로 남기는지는 generic-mrs-protocol 테스트가 본다.
   assert.doesNotThrow(()=>protocol.verifyReadbackPreservation(toggled.current));
  }finally{await fresh.close();}
  const add=await page.locator('#add').elementHandle(),repeat=await add.evaluate(describeMrsRepeatElement,mrsComplexCatalog(config));assert.equal(repeat.count,1);
  const prepared=await prepareGenericMrsRepeat(page,{handle:add,protocolBinding:{repeat}});
  await page.evaluate(html=>document.querySelector('#rows').insertAdjacentHTML('beforeend',html),row(1));
  try{await prepared.verify();assert.equal(await page.locator('[id="71"]').evaluate(mrsRowElements,'자격증').then(x=>x.length),2);}finally{await prepared.close();}
 }finally{await snapshot?.close();await policy?.close();await browser.close();}
});
