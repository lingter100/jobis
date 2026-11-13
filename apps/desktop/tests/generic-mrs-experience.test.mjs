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

const target=mrsTarget('https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=3');
const item=(itemSn,title,questionType,extra={})=>({itemSn,title,questionType,activeStatus:'ACTIVE',...extra});
const text=(id,title,placeholder)=>item(id,title,'TEXT',{textQuestion:{placeholder,maxLengthActiveStatus:'INACTIVE'}});
const date=(id,title,format,type,placeholders)=>item(id,title,'DATE',{dateQuestion:{questionDateType:type,questionDateFormat:format,
 contentList:placeholders.map((placeholder,sortOrder)=>({placeholder,sortOrder}))}});
const config={item:{childrenItemList:[{...item(171,'교육이수사항'),sn:71,childrenItemList:[
 text(1183,'교육명','교육 이름'),date(1184,'이수기간','YEAR_MONTH','PERIOD',['이수기간','이수기간']),
 ]},{...item(170,'수상경력'),sn:72,childrenItemList:[text(1179,'상훈명','수상 이름'),date(1181,'발급일','YEAR_MONTH_DAY','SINGLE',['발급일'])]}]}};
const initial={recruitNoticeSn:12,stepResumeItemAnswerDto:{educationAnswers:[],awardAnswers:[],untouched:{value:'보존'}}};
const principal={recruitNoticeSn:12,stepResumeItemAnswerDto:{basicInfoGroupAnswers:{name:'합성'}}};
const box=(label,content)=>`<div><span aria-hidden="true">${label}</span><div><p>${label}</p></div><div>${content}</div></div>`;
const html=`<meta charset="utf-8"><section id="71"><div><div><p mandatorytype="OPTION">- 교육이수사항</p></div>
${box('교육명','<input placeholder="교육 이름">')}${box('이수기간','<input placeholder="이수기간"><input placeholder="이수기간">')}</div></section>
<section id="72"><div><div><p mandatorytype="OPTION">- 수상경력</p></div>${box('상훈명','<input placeholder="수상 이름">')}${box('발급일','<input placeholder="발급일">')}</div></section>
<button id="save">임시저장</button>`;

test('동일 표기의 교육 시작/종료와 수상 일자를 각각 저장하고 새 연결에서도 대조한다',{timeout:45000},async()=>{
 const browser=await chromium.launch({headless:true});let snapshot,policy;
 try{
  const page=await browser.newPage(),journal={};let saved=structuredClone(initial),writes=0,protocol,plan,serverError;
  const headers={'Access-Control-Allow-Origin':'https://wins21.recruiter.co.kr','Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'authorization,content-type'};
  await page.route('**/*',async route=>{
   const r=route.request();
   if(r.method()==='PUT'){
    try{await protocol.verifyRequest({request:r,plan,evidence:{mrs:true,mrsDraft:true}});saved=r.postDataJSON();writes++;return route.fulfill({json:{},headers});}
    catch(e){serverError=e;return route.fulfill({status:400,json:{},headers});}
   }
   if(r.method()!=='GET')return route.abort();
   if(r.url().startsWith('https://api-mrs-apl.recruiter.co.kr'))return route.fulfill({json:r.url().includes('/resume/item?')?config:r.url().includes('/step1?')?principal:saved,headers});
   return route.fulfill({body:html,contentType:'text/html'});
  });
  await page.goto(target.pageUrl);await page.evaluate(({initial,url})=>{
   localStorage.setItem('nmrs-access-token','synthetic');
   document.querySelector('#save').onclick=async()=>{
    const get=p=>document.querySelector('input[placeholder="'+p+'"]').value;
    const periods=[...document.querySelectorAll('input[placeholder="이수기간"]')].map(e=>e.value.replaceAll('.','-'));
    const data=structuredClone(initial);data.stepResumeItemAnswerDto.educationAnswers=[{educationName:get('교육 이름'),educationPeriod:{startDate:periods[0]+'-01T09:00',endDate:periods[1]+'-29T09:00'}}];
    data.stepResumeItemAnswerDto.awardAnswers=[{awardName:get('수상 이름'),awardDate:get('발급일').replaceAll('.','-')+'T09:00'}];
    await fetch(url,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
   };
  },{initial,url:target.saveUrl});
  protocol=await createGenericMrsProtocol({page,journal,persist:async()=>{},assertCurrent:async()=>{}});
  const context={ownerId:'1',jobId:'j',siteSessionId:'s',allowedOrigin:'https://wins21.recruiter.co.kr',assertCurrent:async()=>{},protocol};
  policy=await createGenericActionPolicy({context:page.context(),page,allowedOrigin:context.allowedOrigin,readOrigins:protocol.readOrigins,assertPublicUrl:async()=>{},assertCurrent:async()=>{},
   authorize:async p=>{plan=p;return {leaseId:'l',requestSha256:genericPlanDigest(p),requests:[],expiresAt:new Date(Date.now()+30000).toISOString()};}});
  const steps=[['교육 1 교육이수사항 교육명','시험 교육'],['교육 1 교육이수사항 이수기간 시작','2023-03'],['교육 1 교육이수사항 이수기간 종료','2024-02'],
   ['수상 1 수상경력 상훈명','시험상'],['수상 1 수상경력 발급일','2024-02-29'],['임시저장',null]],expectations=[];
  for(const [sequence,[name,value]] of steps.entries()){
   snapshot=await captureGenericActionPage(page,context);
   const matches=[...snapshot.targets.values()].filter(t=>t.meta.name===name);assert.equal(matches.length,1,name);const t=matches[0];
   const material=value===null?null:{kind:'profile',ownerId:'1',jobId:'j',approved:true,materialRef:'m'+sequence,revision:'1',sha256:genericHash(value),text:value};
   const receipt=await executeGenericAction({page,snapshot,action:{action:value===null?'click':'fill',element_ref:t.element.ref},checkAction:policy.checkAction,resolveMaterial:async()=>material,
    journal:{begin:async()=>({status:'reserved',fresh:true}),complete:async()=>{}}});
   if(material)expectations.push(await genericReadbackExpectation(snapshot,receipt,material));
   await protocol.record(snapshot,receipt,material);await snapshot.close();snapshot=null;
  }
  assert.ifError(serverError);assert.equal(writes,1);assert.equal(expectations.length,5);
  const fresh=await browser.newContext();try{
   const p=await fresh.newPage();let rejected=0;
   await p.route('**/*',r=>{const q=r.request();if(q.method()!=='GET'){rejected++;return r.abort();}
    return q.url().startsWith('https://api-mrs-apl.recruiter.co.kr')?r.fulfill({json:q.url().includes('/resume/item?')?config:q.url().includes('/step1?')?principal:saved,headers}):r.fulfill({body:'read only',contentType:'text/html'});});
   await p.goto(target.pageUrl);await p.evaluate(()=>localStorage.setItem('nmrs-access-token','synthetic'));
   const result=await readGenericMrsExpectations(p,expectations);assert.ok(result.fields.every(f=>f.status==='exact_match'));assert.equal(rejected,0);protocol.verifyReadbackPreservation(result.current);
   saved.stepResumeItemAnswerDto.educationAnswers[0].educationPeriod.endDate='2024-02-28T09:00';
   await assert.rejects(()=>readGenericMrsExpectations(p,expectations),/NOT_READY/);
  }finally{await fresh.close();}
 }finally{await snapshot?.close();await policy?.close();await browser.close();}
});
