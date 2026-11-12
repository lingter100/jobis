import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createGenericMrsProtocol} from '../src/generic-mrs-protocol.mjs';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {executeGenericAction} from '../src/generic-action-executor.mjs';
import {createGenericCoverage} from '../src/generic-action-coverage.mjs';
import {inspectGenericCompletion} from '../src/generic-action-completion.mjs';
import {genericReadbackExpectation} from '../src/generic-action-readback.mjs';
import {readGenericMrsExpectations} from '../src/generic-mrs-readback.mjs';
import {createGenericActionPolicy,genericHash,genericPlanDigest} from '../src/generic-action-policy.mjs';
import {mrsTarget} from '../src/mrs-transfer.mjs';
import {mrsComplexProjection} from '../src/mrs-complex-fields.mjs';
import {captureGenericSourceGroup} from '../src/generic-source-group.mjs';
import {describeMrsRepeatElement,prepareGenericMrsRepeat} from '../src/generic-mrs-complex.mjs';
import {mrsComplexCatalog} from '../src/mrs-complex-fields.mjs';

const target=mrsTarget('https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=2');
const item=(id,title,type,extra={})=>({itemSn:id,title,questionType:type,activeStatus:'ACTIVE',...extra});
const dates=(id,title,format,start,end)=>item(id,title,'DATE',{dateQuestion:{questionDateType:'PERIOD',questionDateFormat:format,
 contentList:[{sortOrder:0,placeholder:start},{sortOrder:1,placeholder:end}]}});
const config={item:{childrenItemList:[{...item(141,'대학교'),sn:71,childrenItemList:[
 item(1042,'학교명','SEARCH',{searchQuestion:{placeholder:'학교 검색'}}),dates(1039,'재학기간','YEAR_MONTH','입학일','졸업일'),
 item(1041,'졸업구분','SINGLE_SELECT',{singleSelectQuestion:{questionSelectType:'TAB',contentList:[['졸업','A'],['재학','B']].map(([label,value])=>({label,value,activeStatus:'ACTIVE'}))}}),
 ]},{...item(153,'직장경력'),sn:72,childrenItemList:[
 item(1117,'회사명','SEARCH',{searchQuestion:{placeholder:'회사 검색',directInputStatus:'ACTIVE'}}),
 dates(110805,'근무기간','YEAR_MONTH_DAY','입사일','퇴사일'),item(1119,'부서','TEXT',{textQuestion:{placeholder:'부서명'}}),
 ]}]}};
const initial={recruitNoticeSn:12,stepResumeItemAnswerDto:{collegeGroupAnswers:[],careerGroupAnswers:[],untouched:{uid:'preserved-file'}}};
const principal={recruitNoticeSn:12,stepResumeItemAnswerDto:{basicInfoGroupAnswers:{name:'synthetic'}}};
const box=(label,body)=>`<div><span aria-hidden="true">${label}</span><div><p>${label}</p></div><div>${body}</div></div>`;
const row=(kind,index)=>`<div class="row"><div><p mandatorytype="OPTION">- ${kind} ${index+1}</p></div>${kind==='대학교'?
 box('학교정보',`<input placeholder="학교 검색" oninput="search(this)">`)+box('재학기간','<input placeholder="입학일"><input placeholder="졸업일">')+
 box('졸업구분','<li><button type="button" onclick="tab(this)" class="ats-b1-bold">재학</button></li><li><button type="button" onclick="tab(this)">졸업</button></li>'):
 box('회사명','<input placeholder="회사 검색" oninput="search(this)">')+box('근무기간','<input placeholder="입사일"><input placeholder="퇴사일">')+box('부서','<input placeholder="부서명">')}</div>`;
const html=`<meta charset="utf-8"><section id="71">${[0,1].map(i=>row('대학교',i)).join('')}</section><section id="72">${[0,1].map(i=>row('직장경력',i)).join('')}</section><button onclick="save()">임시저장</button><script>
function search(input){const parent=input.parentElement;parent.querySelector('#dropdown-body')?.remove();const d=document.createElement('div');d.id='dropdown-body';
 const b=document.createElement('button');b.type='button';b.textContent=input.value;const name=input.value;b.onclick=()=>{const chip=document.createElement('div');chip.innerHTML='<p></p><svg></svg>';chip.querySelector('p').textContent=name;parent.replaceChildren(chip)};d.append(b);parent.append(d)}
function tab(b){for(const p of b.parentElement.parentElement.querySelectorAll('button'))p.classList.remove('ats-b1-bold');b.classList.add('ats-b1-bold')}
function date(row,name,month,end){const v=row.querySelector('input[placeholder="'+name+'"]').value.replaceAll('.','-');if(!month)return v+'T09:00';
 return v+'-'+(end?String(new Date(Date.UTC(Number(v.slice(0,4)),Number(v.slice(5,7)),0)).getUTCDate()):'01')+'T09:00'}
async function save(){const p=${JSON.stringify(initial)};p.stepResumeItemAnswerDto.collegeGroupAnswers=[...document.querySelectorAll('[id="71"]>.row')].map((r,i)=>({
 academy:{academyCodeName:{code:String(i+1),name:r.querySelector('div>p+svg').previousElementSibling.textContent}},
 enrollmentPeriod:{startDate:date(r,'입학일',true),endDate:date(r,'졸업일',true,true)},graduationTypeCode:r.querySelector('.ats-b1-bold').textContent==='졸업'?'A':'B'}));
 p.stepResumeItemAnswerDto.careerGroupAnswers=[...document.querySelectorAll('[id="72"]>.row')].map(r=>({company:{code:'0',name:r.querySelector('div>p+svg').previousElementSibling.textContent},
 workingPeriodAnswer:{workingPeriod:{startDate:date(r,'입사일'),endDate:date(r,'퇴사일')}},department:r.querySelector('input[placeholder="부서명"]').value}));
 await fetch('${target.saveUrl}',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(p)})}
</script>`;

test('공통 실행에서 반복 학력·경력 검색/날짜/선택을 저장하고 새 연결에서 순서까지 대조한다',{timeout:60000},async()=>{
 const browser=await chromium.launch({headless:true});let policy,snapshot,coverage;
 try{
  const page=await browser.newPage(),journal={};coverage=createGenericCoverage();let saved=structuredClone(initial),writes=0,protocol,plan,serverError;
  const headers={'Access-Control-Allow-Origin':'https://wins21.recruiter.co.kr','Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'authorization,content-type'};
  await page.route('**/*',async route=>{const r=route.request();
   if(r.method()==='PUT'){try{await protocol.verifyRequest({request:r,plan,evidence:{mrs:true,mrsDraft:true}});writes++;saved=JSON.parse(r.postData());return route.fulfill({json:{},headers});}
    catch(error){serverError=error;return route.fulfill({status:400,json:{},headers});}}
   if(r.method()!=='GET')return route.abort();
   if(r.url().startsWith('https://api-mrs-apl.recruiter.co.kr'))return route.fulfill({json:r.url().includes('/resume/item?')?config:r.url().includes('/step1?')?principal:saved,headers});
   return route.fulfill({body:html,contentType:'text/html'});
  });
  await page.goto(target.pageUrl);await page.evaluate(()=>localStorage.setItem('nmrs-access-token','synthetic'));
  protocol=await createGenericMrsProtocol({page,journal,persist:async()=>{},assertCurrent:async()=>{}});
  const context={ownerId:'1',jobId:'job',siteSessionId:'session',allowedOrigin:'https://wins21.recruiter.co.kr',assertCurrent:async()=>{},protocol};
  policy=await createGenericActionPolicy({context:page.context(),page,allowedOrigin:context.allowedOrigin,readOrigins:protocol.readOrigins,assertPublicUrl:async()=>{},assertCurrent:async()=>{},
   authorize:async p=>{plan=p;return {leaseId:'lease',requestSha256:genericPlanDigest(p),requests:[],expiresAt:new Date(Date.now()+55000).toISOString()};}});
  const expectations=[],steps=[];
  for(let i=0;i<2;i++)steps.push([`학력 ${i+1} 대학교 학교명`,'select','합성학교 '+i],[`학력 ${i+1} 대학교 입학일`,'fill','2020-03-15'],
   [`학력 ${i+1} 대학교 졸업일`,'fill','2024-02-28'],[`졸업`,'check','졸업',`학력 ${i+1} 대학교 졸업구분`]);
  for(let i=0;i<2;i++)steps.push([`경력 ${i+1} 직장경력 회사명`,'select','합성회사 '+i],[`경력 ${i+1} 직장경력 입사일`,'fill','2024-03-15'],
   [`경력 ${i+1} 직장경력 퇴사일`,'fill','2025-02-28'],[`경력 ${i+1} 직장경력 부서`,'fill','개발팀 '+i]);
  steps.push(['임시저장','click',null]);
  for(const [sequence,[name,action,text,group]] of steps.entries()){
   snapshot=await captureGenericActionPage(page,context);await coverage.observe(snapshot,sequence+1);
   const matches=[...snapshot.targets.values()].filter(t=>t.meta.name===name&&(!group||t.meta.context===group));assert.equal(matches.length,1,name);
   const t=matches[0],material=text===null?null:{kind:'profile',ownerId:'1',jobId:'job',approved:true,materialRef:'m'+sequence,revision:'1',sha256:genericHash(text),text};
   const receipt=await executeGenericAction({page,snapshot,action:{action,element_ref:t.element.ref},checkAction:policy.checkAction,resolveMaterial:async()=>material,
    journal:{begin:async()=>({status:'reserved',fresh:true}),complete:async()=>{}}});
   if(material){expectations.push(await genericReadbackExpectation(snapshot,receipt,material));await coverage.receipt(snapshot,receipt);}
   await protocol.record(snapshot,receipt,material);await snapshot.close();snapshot=null;
  }
  assert.ifError(serverError);assert.equal(writes,1);assert.equal(expectations.length,16);
  assert.equal(saved.stepResumeItemAnswerDto.collegeGroupAnswers[0].enrollmentPeriod.endDate,'2024-02-29T09:00');
  assert.equal(saved.stepResumeItemAnswerDto.untouched.uid,'preserved-file');assert.equal(coverage.summary().ambiguousFields,0,JSON.stringify(coverage.summary().items.filter(f=>f.status==='ambiguous')));
  const fresh=await browser.newContext();try{
   const p=await fresh.newPage();let unexpectedWrites=0;
   await p.route('**/*',route=>{const r=route.request();if(r.method()!=='GET'){unexpectedWrites++;return route.abort();}
    if(r.url().startsWith('https://api-mrs-apl.recruiter.co.kr'))return route.fulfill({json:r.url().includes('/resume/item?')?config:r.url().includes('/step1?')?principal:saved,headers});
    return route.fulfill({body:'<body>read only</body>',contentType:'text/html'});});
   await p.goto(target.pageUrl);await p.evaluate(()=>localStorage.setItem('nmrs-access-token','synthetic'));
   const result=await readGenericMrsExpectations(p,expectations);assert.ok(result.fields.every(f=>f.status==='exact_match'));assert.equal(unexpectedWrites,0);
   protocol.verifyReadbackPreservation(result.current);
   const altered=structuredClone(result.current);altered.answer.stepResumeItemAnswerDto.collegeGroupAnswers.reverse();assert.throws(()=>protocol.verifyReadbackPreservation(altered));
   altered.answer=structuredClone(saved);altered.answer.stepResumeItemAnswerDto.collegeGroupAnswers[0].academy.academyCodeName.code='999';assert.throws(()=>protocol.verifyReadbackPreservation(altered));
  }finally{await fresh.close();}
 }finally{await snapshot?.close();await policy?.close();await coverage?.close();await browser.close();}
});

test('잘못된 날짜를 자르지 않고 거절하며 월 표시만 투영한다',()=>{
 assert.equal(mrsComplexProjection('2024-02-29',{mode:'month',part:1}),'2024-02');
 assert.throws(()=>mrsComplexProjection('2023-02-29',{mode:'month',part:1}));
 assert.equal(mrsComplexProjection('본문 원문',{mode:'text'}),'본문 원문');
});

test('전공 추가는 해당 학력의 하위 행만 늘리고 학교 행 교체·기존 전공 제거를 거절한다',async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage();
  const cfg={item:{childrenItemList:[{...item(142,'대학원'),sn:73,childrenItemList:[
   item(120006,'평점','NUMBER',{numberQuestion:{placeholder:'평점'}}),
   item(120008,'석차','NUMBER',{numberQuestion:{placeholder:''}}),
   item(120009,'전체인원','NUMBER',{numberQuestion:{placeholder:'전체인원'}}),
  ]}]}};
  const catalog=mrsComplexCatalog(cfg);
  assert.deepEqual(catalog[0].majorFields.map(s=>s.path),['majorGrade.score','rankingAndHeadCount.ranking','rankingAndHeadCount.headcount']);
  await page.setContent(`<section id="73"><div class="school"><div><p mandatorytype="OPTION">- 대학원</p></div>${box('전공','<div id="majors"></div><button type="button" id="add">추가하기</button>')}</div></section>`);
  await page.evaluate(()=>document.querySelector('#add').onclick=()=>document.querySelector('#majors').insertAdjacentHTML('beforeend','<div class="major"><div><input placeholder="전공명"></div><button type="button"><svg></svg></button></div>'));
  const handle=await page.$('#add');
  for(let i=0;i<2;i++){
   const repeat=await handle.evaluate(describeMrsRepeatElement,catalog);
   assert.equal(repeat.nested,true);assert.equal(repeat.index,0);assert.equal(repeat.count,i);assert.equal(repeat.label,'대학원 1 전공');
   const proof=await prepareGenericMrsRepeat(page,{handle,protocolBinding:{repeat}});
   try{await handle.click();await proof.verify();}finally{await proof.close();}
  }
  let repeat=await handle.evaluate(describeMrsRepeatElement,catalog);
  let proof=await prepareGenericMrsRepeat(page,{handle,protocolBinding:{repeat}});
  try{await handle.click();await page.locator('.major').first().evaluate(e=>e.remove());await assert.rejects(()=>proof.verify(),/ROW_CHANGED/);}finally{await proof.close();}
  repeat=await handle.evaluate(describeMrsRepeatElement,catalog);
  proof=await prepareGenericMrsRepeat(page,{handle,protocolBinding:{repeat}});
  try{await handle.click();await page.locator('.school').evaluate(e=>e.replaceWith(e.cloneNode(true)));await assert.rejects(()=>proof.verify(),/ROW_CHANGED/);}finally{await proof.close();await handle.dispose();}
 }finally{await browser.close();}
});

test('모델이 관찰한 추가 제어로만 반복 행을 늘리고 첫 행과 원본 묶음 연결을 보존한다',{timeout:30000},async()=>{
 const browser=await chromium.launch({headless:true});let policy,snapshot,coverage;
 try{
  const page=await browser.newPage(),journal={};coverage=createGenericCoverage();let writes=0;
  await page.route('**/*',route=>{const r=route.request();if(r.method()!=='GET'){writes++;return route.abort();}
   if(r.url().startsWith('https://api-mrs-apl.recruiter.co.kr'))return route.fulfill({json:r.url().includes('/resume/item?')?config:r.url().includes('/step1?')?principal:initial,
    headers:{'Access-Control-Allow-Origin':'https://wins21.recruiter.co.kr','Access-Control-Allow-Credentials':'true'}});
   return route.fulfill({body:`<meta charset="utf-8"><section id="71"><button type="button" aria-required="true">대학교</button></section>`,contentType:'text/html'});
  });
  await page.goto(target.pageUrl);await page.evaluate(({templates})=>{
   localStorage.setItem('nmrs-access-token','synthetic');const root=document.getElementById('71');let count=0;
   function add(){root.querySelector(':scope > button,:scope > .add')?.remove();const box=document.createElement('div');box.innerHTML=templates[count++];root.append(box.firstElementChild);
    if(count===1)root.querySelector('p[mandatorytype]').textContent='- 대학교';else [...root.querySelectorAll('p[mandatorytype]')].forEach((p,i)=>p.textContent='- 대학교 '+(i+1));
    const footer=document.createElement('div');footer.className='add';footer.setAttribute('aria-required','true');footer.innerHTML='<div><svg></svg><p>대학교</p></div>';footer.addEventListener('click',add);root.append(footer);
   }
   root.querySelector('button').addEventListener('click',add);
  },{templates:[row('대학교',0),row('대학교',1)]});
  const protocol=await createGenericMrsProtocol({page,journal,persist:async()=>{},assertCurrent:async()=>{}});
  const context={ownerId:'1',jobId:'job',siteSessionId:'session',allowedOrigin:'https://wins21.recruiter.co.kr',assertCurrent:async()=>{},protocol};
  policy=await createGenericActionPolicy({context:page.context(),page,allowedOrigin:context.allowedOrigin,readOrigins:protocol.readOrigins,assertPublicUrl:async()=>{},assertCurrent:async()=>{},
   authorize:async p=>({leaseId:'lease',requestSha256:genericPlanDigest(p),requests:[],expiresAt:new Date(Date.now()+55000).toISOString()})});
  let original;
  for(let i=0;i<2;i++){
   snapshot=await captureGenericActionPage(page,context);await coverage.observe(snapshot,i+1);
   const adds=[...snapshot.targets.values()].filter(t=>t.meta.name==='대학교 추가');assert.equal(adds.length,1);assert.equal(adds[0].protocolBinding.repeat.count,i);
   assert.equal(adds[0].meta.required,i===0,'첫 필수 행과 추가 행 버튼을 구분한다');
   const completion=await inspectGenericCompletion({snapshot});
   assert.equal(completion.missingRequired.some(f=>f.label==='대학교 추가'),i===0);
   if(i===1){const school=[...snapshot.targets.values()].find(t=>t.protocolBinding?.complex?.mode==='school');
    const source=await captureGenericSourceGroup(snapshot,coverage,school);assert.equal(source.label,'대학교');assert.equal(source.repeatEvidence.kind,'explicit_add_control');}
   const receipt=await executeGenericAction({page,snapshot,action:{action:'click',element_ref:adds[0].element.ref},checkAction:policy.checkAction,
    journal:{begin:async()=>({status:'reserved',fresh:true}),complete:async()=>{}}});
   await protocol.record(snapshot,receipt,null);await snapshot.close();snapshot=null;
   if(!original)original=await page.locator('[id="71"]>.row').first().elementHandle();
  }
  assert.equal(await page.locator('[id="71"]>.row').count(),2);assert.equal(await original.evaluate(e=>e.isConnected&&e.parentElement.firstElementChild===e),true);
  assert.deepEqual(journal.protocol.repeatedRows.map(r=>r.count),[0,1]);assert.equal(writes,0);await original.dispose();
 }finally{await snapshot?.close();await policy?.close();await coverage?.close();await browser.close();}
});
