import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {fairyBinding,fairyTarget} from '../src/fairy-form.mjs';
import {fairyFilePurpose,fairyUploadPolicy} from '../src/fairy-upload.mjs';
import {createGenericFairyProtocol,readGenericFairyExpectations} from '../src/generic-fairy-protocol.mjs';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {executeGenericAction,genericFilePurposes} from '../src/generic-action-executor.mjs';
import {genericReadbackExpectation} from '../src/generic-action-readback.mjs';
import {createGenericActionPolicy,genericHash,genericPlanDigest} from '../src/generic-action-policy.mjs';
import {genericFileSelection} from '../src/generic-file-selection.mjs';

const target=fairyTarget('https://kimm.fairy.im/application/application-forms/7?page=3');
const group={id:8,title:'공인외국어시험',code:'certificate',desc:'',formId:'certificate_8',limitAppendCount:10,
 sections:[{id:11,title:'시험명',code:'certificate_name',formType:'languageTests',value:'',isRequired:true},
  {id:12,title:'파일첨부',code:'attach_file',formType:'file',value:'',isRequired:true,
   attrs:{guideDesc:{allowedFileFormat:'doc,pdf,image',allowedFileSize:'100'}},rules:{minCount:{value:0},maxCount:{value:100}}}]};
const form={isSubmitted:false,pages:[{page_idx:3}],forms:[{code:'skill',subCtgs:[group]}],values:{}};
const name='certificate_8.0.sections.0.value',codeName='certificate_8.0.sections.0.languageTests_code';

test('어학 검색과 첨부를 서버 양식 종류로 구분하고 다른 자격증 자료를 섞지 않는다',()=>{
 const search=fairyBinding(form,name);assert.deepEqual(search.search,{route:'certificate_name',codeKey:'languageTests_code',dialog:'자격증 선택'});
 const binding=fairyBinding(form,'certificate_8.0.sections.1.value');assert.equal(fairyFilePurpose(binding),'LANGUAGE_TEST');
 assert.equal(binding.required,true);assert.equal(fairyUploadPolicy(group.sections[1],{accept:''},'LANGUAGE_TEST').maxBytes,10485760);
 assert.equal(fairyUploadPolicy({attrs:{guideDesc:{}}},{accept:''},'LANGUAGE_TEST'),null);
 const changed=structuredClone(form);changed.forms[0].subCtgs[0].sections[0].code='other';assert.equal(fairyBinding(changed,name).search,undefined);
 changed.forms[0].subCtgs[0].sections[0].formType='certificates';
 assert.equal(fairyFilePurpose(fairyBinding(changed,binding.name)),'CERTIFICATE');
});

test('공통 실행기가 어학 정확선택·직접입력의 코드와 저장본문·새 연결 조회를 구분한다',{timeout:25000},async()=>{
 const browser=await chromium.launch({headless:true});
 try{for(const selectedCode of ['TEST_2','']){
  const page=await browser.newPage();let current=structuredClone(form),writes=0;
  const html=`<meta charset="utf-8"><label>시험명<input id="exam" name="${name}" readonly onclick="openSearch()"></label><input name="${codeName}" hidden type="text">
   <div><input id="file" type="file" hidden multiple><input name="fileCount.certificate_8.0.sections.1.value" hidden type="text" value="0"><label for="file">파일 첨부하기</label></div>
   <script>function openSearch(){const d=document.createElement('div');d.role='dialog';d.innerHTML='<h2>자격증 선택</h2><input placeholder="검색어를 입력해주세요."><div></div>';document.body.append(d);
   d.querySelector('input').onkeydown=async e=>{if(e.key!=='Enter')return;const t=e.target.value,data=await fetch('https://app.fairy.im/api/myPage/application/dialog/7/certificate_name?itemId=11&page=1&search='+encodeURIComponent(t)).then(r=>r.json());
   const b=document.createElement('button');b.textContent='['+t+']'+(data.data.length?'':'으로 직접 입력하기');b.onclick=()=>{document.getElementById('exam').value=t;document.getElementsByName('${codeName}')[0].value=data.data[0]?.code??'';d.remove();};d.lastElementChild.append(b);};}</script>`;
  await page.route('**/*',route=>{const req=route.request();if(req.method()!=='GET'){writes++;return route.abort();}
   const headers={'Access-Control-Allow-Origin':'*'};
   if(req.url().includes('/dialog/'))return route.fulfill({headers,json:{data:selectedCode?[{name:'합성 어학시험',code:selectedCode}]:[],last_page:1}});
   if(req.url().includes('/api/project/'))return route.fulfill({headers,json:req.url().includes('/0/forms')?
    {isSubmitted:false,pages:[{page_idx:0}],forms:[],values:{basic:[{sections:[{title:'이메일',value:'synthetic@example.test'}]}]}}:current});
   return route.fulfill({contentType:'text/html',body:html});});
  await page.goto(target.pageUrl);await page.evaluate(()=>{sessionStorage.setItem('access_token','"synthetic"');sessionStorage.setItem('workspace','"synthetic"')});
  const journal={protocol:{adapter:'fairy-step.v1',target,before:{form:structuredClone(form),principalSha256:'a'.repeat(64)},fields:{},uploads:{}}};
  const protocol=await createGenericFairyProtocol({page,journal,persist:async()=>{},assertCurrent:async()=>{},assertPublicUrl:async()=>{}});
  const context={allowedOrigin:'https://kimm.fairy.im',ownerId:'owner',jobId:'job',siteSessionId:'session',assertCurrent:async()=>{},protocol};
  const snapshot=await captureGenericActionPage(page,context),t=[...snapshot.targets.values()].find(t=>t.protocolBinding?.name===name);
  const upload=[...snapshot.targets.values()].find(t=>t.protocolBinding?.mode==='file');
  assert.deepEqual(genericFilePurposes(upload.meta),['LANGUAGE_TEST']);
  const bytes=Buffer.from('synthetic language score'),file={approved:true,ownerId:'owner',jobId:'job',revision:'1',materialRef:'score',kind:'file',purpose:'OTHER',title:'어학 시험 성적표',
   sha256:genericHash(bytes),file:{name:'score.pdf',mimeType:'application/pdf',sizeBytes:bytes.length,sha256:genericHash(bytes)}};
  assert.equal(genericFileSelection(file,upload.meta,context,genericFilePurposes(upload.meta)).length,1);
  assert.throws(()=>genericFileSelection({...file,purpose:'CERTIFICATE'},upload.meta,context,genericFilePurposes(upload.meta)),/PURPOSE_UNCONFIRMED/);
  const policy=await createGenericActionPolicy({context:page.context(),page,allowedOrigin:context.allowedOrigin,assertCurrent:async()=>{},assertPublicUrl:async()=>{},readOrigins:protocol.readOrigins,
   authorize:async plan=>({requestSha256:genericPlanDigest(plan),expiresAt:new Date(Date.now()+30000).toISOString(),requests:[]})});
  const material={approved:true,ownerId:'owner',jobId:'job',revision:'1',kind:'profile',materialRef:'exam',text:'합성 어학시험',sha256:genericHash('합성 어학시험')};
  const receipt=await executeGenericAction({page,snapshot,action:{action:'select',element_ref:t.element.ref},checkAction:p=>policy.checkAction(p),resolveMaterial:async()=>material,
   journal:{begin:async()=>({status:'reserved',fresh:true}),complete:async()=>{}}});
  assert.equal(receipt.selection.serverCodeVerified,!!selectedCode);await protocol.record(snapshot,receipt,material);
  const expected=await genericReadbackExpectation(snapshot,receipt,material),row={...structuredClone(group),ctgCode:'skill'};
  row.sections[0].value=material.text;row.sections[0].languageTests_code=selectedCode;
  const values={certificate_8:[row]},plan={operationId:'save',operation:'click',pageUrl:target.pageUrl,action:{action:'click',element_ref:'save'}};
  const make=value=>protocol.verifyRequest({request:{url:()=>target.apiUrl,method:()=> 'POST',postDataBuffer:()=>Buffer.from(JSON.stringify({btnMode:'tempSave',...value})),
   headers:()=>({'content-type':'application/json'}),frame:()=>page.mainFrame(),isNavigationRequest:()=>false,redirectedFrom:()=>null},plan,evidence:{fairy:true,fairyDraft:true}});
  const proof=await make(values);assert.equal(proof.proof.protocol.beforeFormSha256,proof.proof.protocol.afterFormSha256);
  const wrong=structuredClone(values);wrong.certificate_8[0].sections[0].languageTests_code='OTHER';await assert.rejects(make(wrong),/SEARCH_SELECTION/);
  current={...form,values};await policy.close();await snapshot.close();
  const fresh=await browser.newPage();await fresh.route('**/*',r=>{const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,workspace'};
   if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});
   if(r.request().method()!=='GET'){writes++;return r.abort();}
   return r.fulfill(r.request().url().includes('/api/project/')?
    {headers,json:r.request().url().includes('/0/forms')?{isSubmitted:false,pages:[{page_idx:0}],forms:[],values:{basic:[{sections:[{title:'이메일',value:'synthetic@example.test'}]}]}}:current}:{contentType:'text/html',body:''});});
  await fresh.goto(target.pageUrl);await fresh.evaluate(()=>{sessionStorage.setItem('access_token','"synthetic"');sessionStorage.setItem('workspace','"synthetic"')});
  assert.equal((await readGenericFairyExpectations(fresh,[expected])).fields[0].status,'exact_match');
  current.values.certificate_8[0].sections[0].languageTests_code='OTHER';assert.equal((await readGenericFairyExpectations(fresh,[expected])).fields[0].status,'mismatch');
  assert.equal(writes,0);await fresh.close();await page.close();
 }}finally{await browser.close();}
});
