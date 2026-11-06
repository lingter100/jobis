import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {prepareGenericFairyRecovery,composeGenericFairyRecovery} from '../src/generic-fairy-recovery.mjs';
import {createGenericFairyProtocol} from '../src/generic-fairy-protocol.mjs';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {executeGenericAction} from '../src/generic-action-executor.mjs';
import {createGenericActionPolicy,genericHash,genericPlanDigest} from '../src/generic-action-policy.mjs';
import {fairyTarget,fairyBinding,fairyPrincipal} from '../src/fairy-form.mjs';
import {draftManifestHash} from '../src/draft-save-runner.mjs';

const target=fairyTarget('https://kimm.fairy.im/application/application-forms/7?page=2');
const group={id:9,title:'자격증',code:'certificate',desc:'',formId:'certificate_9',limitAppendCount:10,
  sections:[{id:12,title:'자격증명',code:'certificate_name',formType:'certificates',value:'',isRequired:true},
    {id:13,title:'발급기관',formType:'textField',value:'',isRequired:true},
    {id:14,title:'자격번호',formType:'textField',value:'',isRequired:true},
    {id:15,title:'발급일',formType:'date',value:'',isRequired:true},
    {id:16,title:'증빙파일',code:'attach_file',formType:'file',value:'',attrs:{guideDesc:{allowedFileFormat:'pdf',allowedFileSize:'10'}}}]};
const row=()=>({...structuredClone(group),ctgCode:'skill'}),name=i=>`certificate_9.1.sections.${i}.value`;
const stored=row();stored.sections[0].value='원래 저장 자격';stored.sections[0].certificates_code='old-code';
stored.sections[1].value='원래 저장 발급기관';
const form={isSubmitted:false,pages:[{page_idx:2}],forms:[{code:'skill',subCtgs:[group]}],values:{certificate_9:[stored]}};
const principal={isSubmitted:false,pages:[{page_idx:0}],forms:[],values:{basic:[{sections:[{title:'이메일',value:'synthetic@example.test'}]}]}};
const before={form,principalSha256:fairyPrincipal(principal)};
const fileBytes=Buffer.from('already transferred synthetic bytes'),sourceFileSha=genericHash(fileBytes);
const reference={id:55,filename:'synthetic.pdf',filepath:'private/unique.pdf',filesize:fileBytes.length};
const originals=['','새 발급기관','TEST-51','2025-01-02'];
function fixture(){
  const prior={schema:'generic-action-job.v1',jobId:'old-job',programId:'old-program',ownerId:'owner',deviceId:'device',
    actions:{},receipts:[],acknowledgedOperations:[],protocol:{adapter:'fairy-step.v1',target,before:structuredClone(before),fields:{},uploads:{}}};
  const materials=[];
  for(let i=1;i<=4;i++){
    const file=i===4,materialRef='material-'+i,sha256=file?sourceFileSha:genericHash(originals[i]),operationId=genericHash('original-'+i),binding=fairyBinding(form,name(i));
    const receipt={operationId,ownerId:'owner',jobId:prior.jobId,action:file?'upload':'fill',materialRef,sourceSha256:sha256,
      status:file?'file_input_verified':'input_verified',verified:true,submissionAuthorized:false,writeAttempted:true,
      ...(file?{uploadCompleteVerified:true,protocolUpload:{sourceSha256:sha256,referenceSha256:genericPlanDigest(reference)}}:{})};
    prior.receipts.push(receipt);prior.actions[operationId]={status:'completed',receipt};prior.acknowledgedOperations.push(operationId);
    prior.protocol.fields[name(i)]={binding,operationId,materialRef,sourceSha256:sha256,text:file?null:originals[i],file,selection:null};
    materials.push({materialRef,sha256,kind:file?'file':'profile'});
    if(file)prior.protocol.uploads[name(i)]={reference,sha256,size:fileBytes.length,name:reference.filename,fieldName:name(i),sectionId:16};
  }
  const program={id:'new-program',jobId:'new-job',ownerId:'owner',deviceId:'device',expiresAt:new Date(Date.now()+60000).toISOString(),
    protocolRecoverySourceJobId:prior.jobId,approvedMaterials:materials};
  return {prior,program,target,current:structuredClone(before),device:{ownerId:'owner',deviceId:'device'}};
}
const checked=recovery=>({accepted:true,recoverySha256:genericPlanDigest(recovery),entries:recovery.fields.map(field=>({
  operationId:field.operationId,materialRef:field.materialRef,sourceSha256:field.sourceSha256,kind:field.fileReferenceSha256?'file':'field'}))});
function captured(){const added=row();added.sections[0].value='새 자격';
  return {btnMode:'tempSave',certificate_9:[structuredClone(stored),added],fileCount:{certificate_9:{1:{sections:{4:{value:'0'}}}}}};}

test('이전 ACK·원본·baseline을 새 승인과 대조하고 미확정 전송·충돌 본문을 차단한다',()=>{
  const data=fixture(),original=draftManifestHash(data.prior),recovery=prepareGenericFairyRecovery(data),body=Buffer.from(JSON.stringify(captured()));
  assert.throws(()=>composeGenericFairyRecovery(body,recovery),/NOT_AUTHORIZED/);recovery.accepted=true;
  const composed=JSON.parse(composeGenericFairyRecovery(body,recovery));
  assert.equal(composed.certificate_9[1].sections[1].value,originals[1]);
  assert.deepEqual(composed.certificate_9[1].sections[4].value,[reference]);assert.equal(composed.fileCount.certificate_9[1].sections[4].value,'1');
  assert.deepEqual(composed.certificate_9[0],stored);assert.equal(draftManifestHash(data.prior),original);
  for(const mutate of [d=>d.current.form.values.certificate_9[0].sections[1].value='changed',
    d=>d.prior.acknowledgedOperations.pop(),d=>d.prior.protocol.uploads[name(4)].reference={...reference,filepath:'different.pdf'},
    d=>d.program.approvedMaterials[0].sha256='0'.repeat(64),d=>d.prior.protocol.unverifiedDraft={writeAuthorized:false},
    d=>d.prior.actions.uncertain={status:'uncertain'}]){const changed=structuredClone(data);mutate(changed);assert.throws(()=>prepareGenericFairyRecovery(changed));}
  for(const mutate of [v=>v.btnMode='submit',v=>v.certificate_9[1].sections[1].value='not blank',
    v=>v.certificate_9[1].sections[4].value=[reference],v=>v.fileCount.certificate_9[1].sections[4].value='1']){
    const changed=captured();mutate(changed);assert.throws(()=>composeGenericFairyRecovery(Buffer.from(JSON.stringify(changed)),recovery));}
});

test('실제 누락 선택·임시저장 요청만 실행하고 완료 텍스트/FileList 재입력·metadata·PUT은 0이다',{timeout:20000},async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage(),data=fixture();let sitePosts=0,authorizedDrafts=0,sentBody;
    const html=`<meta charset="utf-8"><div id="rows"></div><button type="button" id="add">새 행 추가</button><button type="button" id="save">임시저장</button>
      <script>const original=${JSON.stringify(stored)},blank=${JSON.stringify(row())};let addCount=0,events=0;
      add.onclick=()=>{if(addCount++)throw Error('duplicate');rows.innerHTML=${JSON.stringify(`<label>자격명<input id="search-target" name="${name(0)}" readonly onclick="openSearch()"></label><input type="text" hidden name="certificate_9.1.sections.0.certificates_code">`+
        [1,2,3].map(i=>`<label>복구 대기 ${i}<input name="${name(i)}" ${i===3?'type="date"':''} oninput="events++" onchange="events++"></label>`).join('')+
        `<div><input type="file" id="file" accept=".pdf" oninput="events++" onchange="events++"><input hidden name="fileCount.${name(4)}" value="0"><label for="file">파일 첨부하기</label></div>`)};add.hidden=true};
      function openSearch(){const d=document.createElement('div');d.setAttribute('role','dialog');d.innerHTML='<h2>자격증 선택</h2><input placeholder="검색어를 입력해주세요."><div id="choice"></div>';document.body.append(d);d.querySelector('input').onkeydown=async e=>{if(e.key!=='Enter')return;const t=e.target.value;await fetch('https://app.fairy.im/api/myPage/application/dialog/7/certificate_name?itemId=12&search='+encodeURIComponent(t)+'&page=1');const b=document.createElement('button');b.textContent='['+t+']으로 직접 입력하기';b.onclick=()=>{document.getElementById('search-target').value=t;d.remove()};choice.append(b)}}
      save.onclick=async()=>{const next=structuredClone(blank);for(let i=0;i<4;i++)next.sections[i].value=document.getElementsByName('certificate_9.1.sections.'+i+'.value')[0].value;
      await fetch(${JSON.stringify(target.apiUrl)},{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({btnMode:'tempSave',certificate_9:[original,next],fileCount:{certificate_9:{1:{sections:{4:{value:'0'}}}}}})}).catch(()=>{})};</script>`;
    await page.route('**/*',async route=>{const req=route.request(),headers={'Access-Control-Allow-Origin':'https://kimm.fairy.im','Access-Control-Allow-Headers':'authorization,workspace,content-type'};
      if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
      if(req.method()!=='GET')return route.fallback();
      if(req.url().includes('/dialog/'))return route.fulfill({json:{data:[],last_page:1},headers});
      if(req.url().includes('/api/project/7/'))return route.fulfill({json:req.url().includes('/0/forms')?principal:form,headers});
      return route.fulfill({contentType:'text/html',body:html});});
    await page.goto(target.pageUrl);await page.evaluate(()=>{sessionStorage.setItem('access_token','"synthetic"');sessionStorage.setItem('workspace','"synthetic"')});
    const journal={},protocol=await createGenericFairyProtocol({page,journal,persist:async()=>{},assertCurrent:async()=>{},assertPublicUrl:async()=>{},
      registerResponse:async()=>{throw Error('metadata forbidden')},recoverySource:data.prior,program:data.program,device:data.device,checkRecovery:async evidence=>checked(evidence)});
    for(const [method,url] of [['POST','https://app.fairy.im/api/project/uploadStorage/7'],['PUT','https://objects.example.test/file']])
      await assert.rejects(protocol.verifyRequest({request:{method:()=>method,url:()=>url},plan:{operationId:'forbidden'},evidence:{fairy:true}}),/REUPLOAD_FORBIDDEN/);
    const context={allowedOrigin:'https://kimm.fairy.im',ownerId:'owner',jobId:'new-job',siteSessionId:'new-session',assertCurrent:async()=>{},protocol};
    const policy=await createGenericActionPolicy({context:page.context(),page,allowedOrigin:context.allowedOrigin,assertCurrent:async()=>{},assertPublicUrl:async()=>{},readOrigins:protocol.readOrigins,
      verifyRequest:args=>protocol.verifyRequest(args),
      authorize:async plan=>({leaseId:'lease',requestSha256:genericPlanDigest(plan),expiresAt:new Date(Date.now()+30000).toISOString(),requests:[]}),
      authorizeRequest:async ({request,proof,...rest})=>{assert.equal(Object.hasOwn(rest,'replacementBody'),false);assert.equal(request.method,'POST');
        assert.equal(proof.protocol.stage,'draft_save');assert.equal(proof.protocol.recovery.fields.length,4);authorizedDrafts++;
        return {leaseId:'lease',...request,proofSha256:proof.proofSha256,count:1,maxBytes:request.sizeBytes,expiresAt:new Date(Date.now()+25000).toISOString()};},
      dispatchAuthorized:args=>protocol.dispatchAuthorized({...args,route:{fetch:async options=>{sentBody=JSON.parse(options.postData.toString());
        return {ok:()=>true,status:()=>200};},fulfill:async()=>args.route.fulfill({status:200,body:'{}',contentType:'application/json',headers:{'Access-Control-Allow-Origin':'https://kimm.fairy.im'}})}})});
    const source={approved:true,ownerId:'owner',jobId:'new-job',revision:'v1',kind:'profile',materialRef:'missing-name',text:'새 자격',sha256:genericHash('새 자격')};
    const receipts=[];let selected;
    for(const action of ['add','select','draft']){
      const snapshot=await captureGenericActionPage(page,context),element=snapshot.observation.elements.find(e=>
        action==='add'?e.name==='새 행 추가':action==='select'?e.role==='combobox':e.name==='임시저장');assert.ok(element);
      if(action!=='add')assert.equal([...snapshot.targets.values()].filter(t=>t.protocolBinding).length,1);
      const receipt=await executeGenericAction({page,snapshot,action:{action:action==='select'?'select':'click',element_ref:element.ref},
        checkAction:plan=>policy.checkAction(plan),resolveMaterial:async()=>source,knownMaterials:action==='draft'?[source]:[],
        journal:{begin:async()=>({status:'reserved',fresh:true}),complete:async r=>receipts.push(r)}});
      if(action==='select'){await protocol.record(snapshot,receipt,source);selected=receipt;}
      await snapshot.close();
    }
    assert.equal(selected.selection.labelVerified,true);assert.equal(authorizedDrafts,1);assert.equal(sitePosts,0);
    assert.equal(sentBody.certificate_9[1].sections[0].value,source.text);
    for(let i=1;i<=3;i++)assert.equal(sentBody.certificate_9[1].sections[i].value,originals[i]);
    assert.deepEqual(sentBody.certificate_9[1].sections[4].value,[reference]);assert.deepEqual(sentBody.certificate_9[0],stored);
    assert.deepEqual(await page.evaluate(()=>({events,files:file.files.length,values:[1,2,3].map(i=>document.getElementsByName('certificate_9.1.sections.'+i+'.value')[0].value)})),
      {events:0,files:0,values:['','','']});
    assert.deepEqual(receipts.at(-1).protocolRecovery,{version:'fairy-prepared-draft-recovery.v1',priorJobId:'old-job',
      recoverySha256:genericPlanDigest(journal.protocol.recovery.evidence),restoredFields:3,restoredFiles:1,domInputs:0,fileTransfers:0,currentDomVerified:false});
    assert.equal(protocol.recoveryExpectations(receipts.at(-1).operationId).length,4);
    assert.equal(receipts.at(-1).protocolPreservation.originalPreserved,true);
    await policy.close();
  }finally{await browser.close();}
});
