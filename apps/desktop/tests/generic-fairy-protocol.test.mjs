import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createGenericFairyProtocol,readGenericFairyExpectations } from '../src/generic-fairy-protocol.mjs';
import { captureGenericActionPage } from '../src/generic-action-observer.mjs';
import { executeGenericAction } from '../src/generic-action-executor.mjs';
import { createGenericCoverage } from '../src/generic-action-coverage.mjs';
import { createGenericPausedSessions } from '../src/generic-paused-session.mjs';
import { genericReadbackExpectation } from '../src/generic-action-readback.mjs';
import { createGenericActionPolicy,genericHash,genericPlanDigest } from '../src/generic-action-policy.mjs';
import { fairyBinding,fairyTarget } from '../src/fairy-form.mjs';

const target=fairyTarget('https://kimm.fairy.im/application/application-forms/7?page=2');
const group={id:9,title:'자격증',code:'certificate',desc:'',formId:'certificate_9',limitAppendCount:10,
  sections:[{id:12,title:'자격증명',code:'certificate_name',formType:'certificates',value:'',isRequired:true},
    {id:13,title:'발급기관',formType:'textField',value:'',isRequired:true},
    {id:14,title:'첨부파일',code:'attach_file',formType:'file',value:'',attrs:{guideDesc:{allowedFileFormat:'pdf,image',allowedFileSize:'10'}}}]};
const stored={...structuredClone(group),ctgCode:'skill'};stored.sections[0].value='기존 자격';stored.sections[0].certificates_code='old-code';stored.sections[1].value='기존 발급처';
const form={isSubmitted:false,pages:[{page_idx:2}],forms:[{code:'skill',subCtgs:[group]}],values:{certificate_9:[stored]}};
const before={form,principalSha256:'a'.repeat(64)};
const bytes=Buffer.from('approved synthetic document'),file={name:'synthetic.pdf',mimeType:'application/pdf',sizeBytes:bytes.length,sha256:genericHash(bytes)};
const material={kind:'file',materialRef:'file',sha256:file.sha256,file};
const binding=fairyBinding(form,'certificate_9.1.sections.2.value');
const reference={id:55,filename:file.name,filepath:'private/synthetic.pdf',filesize:bytes.length};
const frame={};
const mockPage={url:()=>target.pageUrl,mainFrame:()=>frame};
const plan={operationId:'op',operation:'upload',pageUrl:target.pageUrl,action:{action:'upload',element_ref:'e1'}};
function journal(){return {protocol:{adapter:'fairy-step.v1',target,before:structuredClone(before),fields:{},uploads:{}}};}
async function metadata(){const form=new FormData();for(const [k,v] of Object.entries({itemId:'14',taskId:'7','filenames[]':file.name,'filetypes[]':file.mimeType,'filesizes[]':String(bytes.length)}))form.append(k,v);
  const response=new Response(form);return {body:Buffer.from(await response.arrayBuffer()),type:response.headers.get('content-type')};}
const request=(url,method,body,type)=>({url:()=>url,method:()=>method,postDataBuffer:()=>body,headers:()=>({'content-type':type}),
  frame:()=>frame,isNavigationRequest:()=>false,redirectedFrom:()=>null});

test('발급 응답 등록 ACK 뒤에만 파일 원본 전송을 허용하고 다른 URL·bytes를 거절한다',{timeout:10000},async()=>{
  const events=[],state=journal(),issuedUrl='https://objects.example.test/private/file?signature=synthetic';
  const protocol=await createGenericFairyProtocol({page:mockPage,journal:state,persist:async()=>{},assertCurrent:async()=>{},assertPublicUrl:async()=>{},
    registerResponse:async data=>{events.push('registered');return {accepted:true,leaseId:'lease',responseSha256:data.responseSha256,
      issuedUrlSha256:genericHash(data.issuedUrl),fileReferenceSha256:data.fileReferenceSha256};}});
  const evidence={};await protocol.prepare({target:{protocolBinding:binding,handle:{evaluate:async fn=>fn.name==='describeFairyUpload'?{accept:'.pdf'}:'0'}},material,uploadMaterials:[material],payloads:[{buffer:bytes}],plan,evidence});
  const payload=await metadata(),req=request('https://app.fairy.im/api/project/uploadStorage/7','POST',payload.body,payload.type);
  const verified=await protocol.verifyRequest({request:req,plan,evidence});
  assert.equal(verified.proof.protocol.stage,'upload_metadata');
  assert.equal(await protocol.verifyRequest({request:request(issuedUrl,'PUT',bytes,file.mimeType),plan,evidence}),null);
  const response={ok:()=>true,status:()=>200,body:async()=>Buffer.from(JSON.stringify({uploads:[{...reference,presignedUrl:issuedUrl}]}))};
  await protocol.dispatchAuthorized({route:{fetch:async options=>{assert.equal(options.maxRedirects,0);return response;},fulfill:async()=>events.push('fulfilled')},
    request:req,plan,leaseId:'lease',verified});
  assert.deepEqual(events,['registered','fulfilled']);
  const put=request(issuedUrl,'PUT',bytes,file.mimeType),putProof=await protocol.verifyRequest({request:put,plan,evidence});
  assert.equal(putProof.request.bodySha256,file.sha256);assert.equal(putProof.proof.protocol.issuedUrlSha256,genericHash(issuedUrl));
  assert.equal(Object.hasOwn(putProof.proof.protocol,'priorRequestProofSha256'),false);
  await assert.rejects(protocol.verifyRequest({request:request(issuedUrl,'PUT',Buffer.from('changed'),file.mimeType),plan,evidence}),/FILE_CHANGED/);
  await protocol.dispatchAuthorized({route:{fetch:async()=>response,fulfill:async()=>{}},request:put,plan,leaseId:'lease',verified:putProof});
  await assert.rejects(protocol.verifyRequest({request:put,plan,evidence}),/FILE_CHANGED/);
  assert.equal(state.protocol.uploads[binding.name].sha256,file.sha256);
});

test('임시저장 원본 보존 본문만 증명하고 기존 행 변경·최종 제출을 거절한다',{timeout:10000},async()=>{
  const state=journal(),name='certificate_9.1.sections.1.value',b=fairyBinding(form,name),text='새 발급처';
  state.protocol.fields[name]={binding:b,operationId:'field',materialRef:'profile',sourceSha256:genericHash(text),text,file:false,selection:null};
  const protocol=await createGenericFairyProtocol({page:mockPage,journal:state,persist:async()=>{},assertCurrent:async()=>{},assertPublicUrl:async()=>{},registerResponse:async()=>{}});
  const added={...structuredClone(group),ctgCode:'skill'};added.sections[1].value=text;
  const values={certificate_9:[structuredClone(stored),added]},p={...plan,operation:'click',action:{action:'click',element_ref:'e2'}},evidence={fairy:true,fairyDraft:true};
  const send=value=>protocol.verifyRequest({request:request(target.apiUrl,'POST',Buffer.from(JSON.stringify(value)),'application/json'),plan:p,evidence});
  const proof=await send({btnMode:'tempSave',...values});
  assert.equal(proof.proof.protocol.beforeFormSha256,proof.proof.protocol.afterFormSha256);
  assert.equal(protocol.preservation().wholeFormComplete,false);
  await assert.rejects(send({btnMode:'submit',...values}),/FINAL_SUBMISSION/);
  const changed=structuredClone(values);changed.certificate_9[0].sections[1].value='altered';
  await assert.rejects(send({btnMode:'tempSave',...changed}),/UNAPPROVED_CHANGE/);
  assert.equal(state.protocol.unverifiedDraft.writeAuthorized,false);
});

test('실제 DOM에서 기존 저장 행을 보존하고 공통 실행기로 새 readonly 검색을 선택한다',{timeout:25000},async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage();let current=structuredClone(form),posts=0;
    const name='certificate_9.1.sections.0.value',code='certificate_9.1.sections.0.certificates_code';
    const html=`<meta charset="utf-8"><label>기존<input name="certificate_9.0.sections.0.value" readonly value="기존 자격"></label><input type="text" hidden name="certificate_9.0.sections.0.certificates_code" value="old-code"><label>발급<input name="certificate_9.0.sections.1.value" value="기존 발급처"></label>
      <label>검색<input id="search-target" name="${name}" readonly onclick="openSearch()"></label><input type="text" hidden name="${code}">
      <button>임시저장</button><script>function openSearch(){const d=document.createElement('div');d.setAttribute('role','dialog');d.innerHTML='<h2>자격증 선택</h2><input placeholder="검색어를 입력해주세요."><div id="choice"></div>';document.body.append(d);d.querySelector('input').onkeydown=async e=>{if(e.key!=='Enter')return;const t=e.target.value;await fetch('https://app.fairy.im/api/myPage/application/dialog/7/certificate_name?itemId=12&search='+encodeURIComponent(t)+'&page=1');const b=document.createElement('button');b.textContent='['+t+']으로 직접 입력하기';b.onclick=()=>{document.getElementById('search-target').value=t;d.remove()};d.querySelector('#choice').append(b)}};</script>`;
    await page.route('**/*',async route=>{const req=route.request();if(req.method()!=='GET'){posts++;return route.abort();}
      if(req.url().includes('/dialog/'))return route.fulfill({json:{data:[],last_page:1},headers:{'Access-Control-Allow-Origin':'*'}});
      if(req.url().includes('/api/project/7/'))return route.fulfill({json:req.url().includes('/0/forms')?{isSubmitted:false,pages:[{page_idx:0}],forms:[],values:{basic:[{sections:[{title:'이메일',value:'synthetic@example.test'}]}]}}:current});
      return route.fulfill({contentType:'text/html',body:html});});
    await page.goto(target.pageUrl);await page.evaluate(()=>{sessionStorage.setItem('access_token','"synthetic"');sessionStorage.setItem('workspace','"synthetic"')});
    const state=journal(),protocol=await createGenericFairyProtocol({page,journal:state,persist:async()=>{},assertCurrent:async()=>{},assertPublicUrl:async()=>{},registerResponse:async()=>{}});
    const context={allowedOrigin:'https://kimm.fairy.im',ownerId:'owner',jobId:'job',siteSessionId:'session',assertCurrent:async()=>{},protocol};
    const snapshot=await captureGenericActionPage(page,context);
    const coverage=createGenericCoverage();await coverage.observe(snapshot,1);
    const t=[...snapshot.targets.values()].find(t=>t.protocolBinding?.name===name);assert.ok(t);assert.equal(t.meta.role,'combobox');assert.equal(t.meta.readonly,true);
    assert.equal(snapshot.observation.elements.some(e=>e.name==='기존'),false);
    const policy=await createGenericActionPolicy({context:page.context(),page,allowedOrigin:context.allowedOrigin,
      assertCurrent:async()=>{},assertPublicUrl:async()=>{},readOrigins:protocol.readOrigins,
      authorize:async plan=>({requestSha256:genericPlanDigest(plan),expiresAt:new Date(Date.now()+30000).toISOString(),requests:[]})});
    const source={approved:true,ownerId:'owner',jobId:'job',revision:'v1',kind:'profile',materialRef:'name',text:'새 합성 자격',sha256:genericHash('새 합성 자격')};
    const receipt=await executeGenericAction({page,snapshot,action:{action:'select',element_ref:t.element.ref},checkAction:p=>policy.checkAction(p),
      resolveMaterial:async()=>source,journal:{begin:async()=>({status:'reserved',fresh:true}),complete:async()=>{}}});
    const selected=receipt.selection;assert.equal(selected.labelVerified,true);assert.equal(selected.serverCodeVerified,false);
    assert.equal(JSON.stringify(selected).includes('새 합성 자격'),false);
    await protocol.record(snapshot,receipt,source);await coverage.receipt(snapshot,receipt);
    assert.ok(await protocol.selection(t,'새 합성 자격'));assert.equal(posts,0);
    const expected=await genericReadbackExpectation(snapshot,receipt,source);
    expected.fieldKey=coverage.field(snapshot,t.element.ref).fieldKey;
    const expiresAt=new Date(Date.now()+60000).toISOString(),device={ownerId:'owner',deviceId:'device',expiresAt};
    const job={id:'job',ownerId:'owner',deviceId:'device',state:'needs_review'};
    Object.assign(state,{actions:{[receipt.operationId]:{status:'completed',receipt}},receipts:[receipt],
      acknowledgedOperations:[receipt.operationId],siteSessionId:'session',readbackExpectations:[expected]});
    const pauses=createGenericPausedSessions({store:{write:async()=>{}}}),row={device,job,program:{id:'program',origin:context.allowedOrigin,expiresAt,materialScopeHash:'b'.repeat(64)},
      protocol,journal:state,coverage,sequence:1,receipts:[receipt],session:{page,close:async()=>{}}};
    await policy.close();await pauses.retain(row);
    const proof=(await pauses.inspect({device,job,assertOwner:async()=>{}})).proof;
    assert.equal(proof.verifiedOperations.length,1);
    row.protocol=null;await assert.rejects(pauses.inspect({device,job,assertOwner:async()=>{}}),/RESUME_PROTOCOL_UNAVAILABLE/);row.protocol=protocol;
    await t.handle.evaluate(e=>e.style.display='none');
    assert.equal((await pauses.inspect({device,job,assertOwner:async()=>{}})).proof.verifiedOperations.length,1);
    assert.equal(state.pause.retainedFieldChecks.length,1);assert.equal(posts,0);
    await page.locator('[name="certificate_9.0.sections.1.value"]').evaluate(e=>e.value='changed');
    await assert.rejects(captureGenericActionPage(page,context),/BASELINE_VALUE_CHANGED/);
    await pauses.close('test_finished');
    await snapshot.close();
  }finally{await browser.close();}
});

test('새 연결의 파일 참조·표시 확인은 bytes_match로 승격하지 않는다',{timeout:10000},async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage();let writes=0;
    const saved=structuredClone(form),added={...structuredClone(group),ctgCode:'skill'};
    added.sections[1].value='새 발급처';added.sections[2].value=[reference];saved.values.certificate_9.push(added);
    await page.route('**/*',async route=>{const r=route.request();
      const headers={'Access-Control-Allow-Origin':'https://kimm.fairy.im','Access-Control-Allow-Headers':'authorization,workspace'};
      if(r.method()==='OPTIONS')return route.fulfill({status:204,headers});
      if(r.method()!=='GET'){writes++;return route.abort();}
      if(r.url().includes('/api/project/7/'))return route.fulfill({headers,json:r.url().includes('/0/forms')?
        {isSubmitted:false,pages:[{page_idx:0}],forms:[],values:{basic:[{sections:[{title:'이메일',value:'synthetic@example.test'}]}]}}:saved});
      return route.fulfill({contentType:'text/html',body:`<div><input hidden name="fileCount.${binding.name}" value="1"><span>${file.name}</span></div>`});});
    await page.goto(target.pageUrl);await page.evaluate(()=>{sessionStorage.setItem('access_token','"synthetic"');sessionStorage.setItem('workspace','"synthetic"')});
    const name='certificate_9.1.sections.1.value',textBinding=fairyBinding(form,name);
    const result=await readGenericFairyExpectations(page,[{operationId:'field',materialRef:'profile',sourceSha256:genericHash('새 발급처'),
      pageUrl:target.pageUrl,stateSha256:genericHash(JSON.stringify('새 발급처')),protocol:{adapter:'fairy-step.v1',binding:textBinding}},
    {operationId:'upload',materialRef:'file',sourceSha256:file.sha256,pageUrl:target.pageUrl,file,
      protocol:{adapter:'fairy-step.v1',binding,reference}}]);
    assert.equal(result.fields[0].status,'exact_match');assert.equal(result.files[0].status,'display_match');
    assert.equal(result.files[0].verificationLevel,'display');assert.equal(writes,0);
  }finally{await browser.close();}
});
