import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {runGenericActionJob} from '../src/generic-action-runner.mjs';
import {genericHash,genericDigest,genericPlanDigest} from '../src/generic-action-policy.mjs';
import {genericCompletedAction,genericProgressHistory} from '../src/generic-action-progress.mjs';
import {normalizeModelObservation} from '../src/generic-action-observation.mjs';

// 행동·매칭 응답은 계약 시험용이다. 실제 모델 정확도나 채용 사이트 성공으로 세지 않는다.
test('독립 반복행 자료를 묶고 남은 필드·첨부를 처리하며 완료 행동은 재전송하지 않는다',{timeout:40000},async()=>{
 const html='<script>window.changes={};document.addEventListener("input",e=>{window.changes[e.target.name]=(window.changes[e.target.name]??0)+1})</script>'+
  [0,1].map(i=>`<fieldset><legend>Education</legend><label>School<input name="school${i}" required></label><label>Start<input name="start${i}"></label></fieldset>`).join('')+
  '<fieldset><legend>Document</legend><label>자격증 증빙<input name="file" type="file" accept="application/pdf"></label></fieldset><button type="button">Save draft</button>';
 let siteWrites=0;const server=createServer((request,response)=>{if(request.method!=='GET')siteWrites++;response.setHeader('content-type','text/html;charset=utf-8');response.end(html);});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
 try{for(const mode of ['valid','wrong_record','changed_file','uncertain_allocation']){
  const expiresAt=new Date(Date.now()+120000).toISOString(),device={ownerId:'7',deviceId:randomUUID(),expiresAt};
  const job={id:randomUUID(),deviceId:device.deviceId,ownerId:'7',state:'observing',executionMode:'generic-action.v1',applicationUrl:origin+'/form',expiresAt};
  const common={approved:true,ownerId:'7',jobId:job.id,revision:'original-v1'};
  const materials=[0,1].flatMap(i=>['school','start'].map((field,j)=>({...common,kind:'profile',materialRef:`profile:row${i}:${field}`,
    sourceRecordRef:'profile:row'+i,sourceFieldKey:field,sourceGroupAlias:'g'+i,label:j?'Start':'School',
    text:j?'202'+i+'-03-01':'Approved School '+i,sha256:genericHash(j?'202'+i+'-03-01':'Approved School '+i)})));
  const bytes=Buffer.from('%PDF-1.7 synthetic exact file'),file={...common,kind:'file',materialRef:'file:cert',purpose:'CERTIFICATE',label:'자격증 증빙',sha256:genericHash(bytes),
    file:{name:'certificate.pdf',mimeType:'application/pdf',sizeBytes:bytes.length,sha256:genericHash(bytes)}};materials.push(file);
  const program={id:randomUUID(),ownerId:'7',deviceId:device.deviceId,jobId:job.id,origin,expiresAt,inputAuthorized:true,submissionAuthorized:false,
    ...(['valid','uncertain_allocation'].includes(mode)?{sourceAllocationContract:'source-record-allocation.v1'}:{}),
    materialScopeHash:'b'.repeat(64),allowedActions:['fill','upload','click','done'],maxSteps:30,
    approvedMaterials:materials.map(({text,file,approved,ownerId,jobId,...metadata})=>metadata)};
  const actions=[['click','Save draft',0],['fill','School',0],['fill','Start',0],['click','Save draft',0],
    ['fill','School',1],['fill','Start',1],['click','Save draft',0],['upload','자격증 증빙',0],['upload','자격증 증빙',0],['fill','School',0],['done',null,0]];
  let step=0,last,authorizes=0,loads=0,allocations=0;const entries=new Map(),results=[],requests=[],acks=[];let surface;
  const transport={program:async()=>program,
   suggest:async(_d,_j,request)=>{requests.push(structuredClone(request));const spec=actions[step++];assert.ok(spec,'bounded test action list');
    if(mode==='changed_file'&&step===9)await surface.locator('input[type=file]').evaluate(element=>{
      const prior=element.files[0],transfer=new DataTransfer();transfer.items.add(new File([new Uint8Array(prior.size).fill(120)],prior.name,{type:prior.type}));element.files=transfer.files;
    });
    last={spec,request};return {contractVersion:'web-action-suggestion.v1',jobId:job.id,sequence:request.sequence,siteSessionId:request.siteSessionId,
     pageRevision:request.pageRevision,observationHash:genericDigest(request.elements),inputAuthorized:false,submissionAuthorized:false,
     suggestion:{action:spec[0],element_ref:spec[1]?request.elements.filter(row=>row.name===spec[1])[spec[2]].ref:null}};},
   allocateSource:async(_d,_j,body)=>{allocations++;const index=last.spec[2],group=body.sourceGroupObservation;
    if(mode==='uncertain_allocation')throw Object.assign(Error('WEB_ACTION_SOURCE_RECORD_UNCERTAIN'),{code:'WEB_ACTION_SOURCE_RECORD_UNCERTAIN'});
    assert.equal(last.spec[1],'School');assert.equal(group.fieldRefs.length,2);assert.equal(group.repeatEvidence.kind,'sibling_structure');
    assert.equal(JSON.stringify(group).includes('Approved School'),false);
    return {contractVersion:'source-record-allocation.v1',status:'allocated',programId:program.id,allocationId:'allocation-'+index,
     sequence:body.sequence,sourceRecordRef:'profile:row'+index,sourceGroupAlias:'g'+index,sourceScopeKey:body.sourceScopeKey,
     eligibleSourceRecordRefs:['profile:row'+index],
     siteSessionId:body.siteSessionId,groupObservationSha256:genericPlanDigest(group),materialScopeHash:program.materialScopeHash,
     selectionMode:'model_unique',expiresAt,inputAuthorized:false,submissionAuthorized:false};},
   resolve:async(_d,_j,body)=>{const [action,label,index]=last.spec;if(action==='upload')return file;
    let selected=materials[index*2+(label==='Start'?1:0)];
    assert.match(body.sourceScopeKey,/^[a-f0-9]{64}$/);
    if(label==='Start'){
     assert.equal(body.sourceBinding.sourceRecordRef,'profile:row'+index);
     assert.equal(body.sourceBinding.sourceScopeKey,body.sourceScopeKey);
     assert.ok(acks.some(receipt=>genericPlanDigest(receipt)===genericPlanDigest(body.sourceBinding.receipt)));
     if(mode==='wrong_record')selected=materials[3];
    }else {assert.equal(body.sourceBinding,undefined);if(mode==='valid')assert.equal(body.sourceAllocationId,'allocation-'+index);}
    return selected;},
   file:async()=>{loads++;return Buffer.from(bytes);},
   authorize:async(_d,_j,{plan})=>{authorizes++;assert.notEqual(plan.operation,'click','blocked save is never dispatched');
    if(plan.operation==='fill')assert.match(plan.sourceScopeKey,/^[a-f0-9]{64}$/);
    if(mode==='valid'&&last.spec[1]==='School')assert.equal(plan.sourceAllocationId,'allocation-'+last.spec[2]);
    return {leaseId:plan.operationId,requestSha256:genericPlanDigest(plan),expiresAt:new Date(Date.now()+10000).toISOString(),requests:[]};},
   receipt:async(_d,_j,{receipt})=>{acks.push(structuredClone(receipt));return {accepted:true,operationId:receipt.operationId,
    receiptSha256:genericPlanDigest(receipt),persisted:false,submissionAuthorized:false};},
   result:async(_d,_j,result)=>{results.push(result);return {accepted:true};}};
  const args={job,device,transport,allowLoopbackForTest:true,assertOwner:async()=>{},
   store:{read:async key=>structuredClone(entries.get(key)??null),write:async(key,value)=>entries.set(key,structuredClone(value))},
   jobs:{event:async()=>({...job,state:'observing'})},
   openPage:async()=>{const context=await browser.newContext(),page=await context.newPage();surface=page;await page.goto(job.applicationUrl);
    return {page,close:async()=>{entries.set('actualInputs',await page.evaluate(()=>window.changes));await context.close();}};}};
  if(mode==='uncertain_allocation'){
   await assert.rejects(runGenericActionJob(args),/WEB_ACTION_SOURCE_RECORD_UNCERTAIN/);
   assert.equal(authorizes,0);assert.equal(loads,0);assert.equal(acks.length,0);assert.equal(allocations,1);
   const stopped=entries.get('generic-job-'+job.id);assert.equal(stopped.errorCode,'PC_INPUT_SOURCE_RECORD_UNCERTAIN');
   assert.equal(stopped.sourceGroupAttempts[0].state,'needs_review');assert.equal(stopped.completion.coverage.ambiguousFields,1);
  }
  else if(mode==='wrong_record'){await assert.rejects(runGenericActionJob(args),/PC_GENERIC_SOURCE_RECORD_CHANGED/);assert.equal(authorizes,1);assert.equal(loads,0);}
  else if(mode==='changed_file'){await assert.rejects(runGenericActionJob(args),/PC_GENERIC_EXISTING_FILE_REQUIRES_REVIEW/);assert.equal(authorizes,5);assert.equal(loads,1);assert.equal(acks.length,5);}
  else{
   const result=await runGenericActionJob(args),journal=entries.get('generic-job-'+job.id);
   assert.equal(result.status,'model_stopped_unverified');assert.equal(authorizes,5);assert.equal(loads,1);assert.equal(acks.length,5);
   assert.equal(journal.receipts.length,5);assert.equal(journal.readbackExpectations.length,5);assert.equal(journal.completedActionChecks.length,2);
   assert.equal(journal.saveRecoveries.length,3);assert.equal(new Set(journal.saveRecoveries.map(row=>row.progressVersion)).size,3);
   assert.equal(Object.keys(journal.sourceBindings).length,2);
   assert.equal(allocations,2);assert.equal(journal.sourceGroupAttempts.length,2);
   assert.equal(journal.sourceGroupAttempts.every(row=>row.state==='allocated'&&row.writeDispatched===false),true);
   assert.equal(journal.receipts.filter(row=>row.sourceAllocationId).length,2);
   assert.equal(results[0].completion.coverage.confirmedFields,5);assert.equal(results[0].completion.coverage.ambiguousFields,0);
   assert.equal(results[0].completion.blocked,false);assert.equal(results[0].completion.coverage.wholeFormComplete,false);
   const initial=JSON.parse(requests[0].history[0]);assert.equal(new Set(initial.fields.filter(row=>row.scope).map(row=>row.scope)).size,3);
   assert.deepEqual(initial.records.map(row=>[row.record,row.target_not_confirmed]),[['g0',2],['g1',2]]);
   const afterFirstRecord=JSON.parse(requests[3].history[0]);assert.deepEqual(afterFirstRecord.records.map(row=>row.confirmed_fields),[2,0]);
   assert.equal(afterFirstRecord.attachments.confirmed,0);assert.equal(afterFirstRecord.attachments.approved,1);
   assert.equal(JSON.stringify(requests).includes('Approved School'),false);assert.equal(JSON.stringify(requests).includes('profile:row'),false);
   assert.deepEqual(entries.get('actualInputs'),{school0:1,start0:1,school1:1,start1:1,file:1});
  }
  assert.equal(surface.isClosed(),true);assert.equal(siteWrites,0);
 }}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
});

test('같은 원문 해시라도 승인 자료 버전이 달라지면 완료 건너뛰기로 승인하지 않는다',async()=>{
 const receipt={operationId:'op',action:'fill',materialRef:'p',sourceSha256:'a'.repeat(64),verified:true,status:'input_verified'};
 await assert.rejects(genericCompletedAction({action:{action:'fill',element_ref:'e0'},
  snapshot:{targets:new Map([['e0',{meta:{state:'same original'}}]])},coverage:{field:()=>({status:'confirmed',operationId:'op',fieldKey:'field'})},
  receipts:[receipt],acknowledged:['op'],expectations:[{operationId:'op',fieldKey:'field',materialRef:'p',sourceRevision:'before',stateSha256:genericDigest('same original')}],
  knownMaterials:new Map([['p',{approved:true,revision:'after',sha256:receipt.sourceSha256}]]),approvedMaterials:[{materialRef:'p',sha256:receipt.sourceSha256}]
 }),/PC_GENERIC_COMPLETED_MATERIAL_CHANGED/);
});

test('하나의 첨부 영역에 확인한 여러 원본 파일도 각각 진행 요약에 보존한다',()=>{
 const result=JSON.parse(genericProgressHistory({snapshot:{},bindings:{},
  coverage:{state:{fields:[{fieldKey:'f',status:'confirmed',materialRef:'file:a',materialRefs:['file:a','file:b']}]},
   summary:()=>({observedFields:1,confirmedFields:1,unprocessedFields:0,ambiguousFields:0,unavailableFields:0,existingUnverifiedFields:0,overflow:false}),
   currentFields:()=>[],scope:()=>null},approvedMaterials:[{kind:'file',materialRef:'file:a'},{kind:'file',materialRef:'file:b'}]}));
 assert.deepEqual(result.attachments,{approved:2,confirmed:2});
});

test('256개 현재 항목의 완료 정보는 상세 생략과 2000자 정규화 뒤에도 빠지지 않는다',()=>{
 const elements=Array.from({length:256},(_,i)=>({ref:'e'+i,tag:'input',role:i===1?'combobox':'',name:'Field '+i,
  context:'Current group',type:'text',stateSha256:genericDigest('synthetic-state-'+i)}));
 const fields=elements.map((element,i)=>({fieldKey:'field'+i,elementRef:element.ref,status:i===1?'existing_unverified':i===255?'unprocessed':'confirmed'}));
 const coverage={state:{fields},summary:()=>({observedFields:256,confirmedFields:254,unprocessedFields:1,ambiguousFields:0,
  unavailableFields:0,existingUnverifiedFields:1,overflow:false}),currentFields:()=>fields,scope:()=>null};
 const snapshot={observation:{elements},targets:new Map(elements.map(element=>[element.ref,{meta:{role:element.role}}]))};
 const source=genericProgressHistory({coverage,snapshot}),progress=JSON.parse(source);
 assert.ok(source.length<=2000);assert.equal(progress.confirmed_ref_mask.length,256);
 assert.equal(progress.confirmed_ref_mask.split('1').length-1,254);
 assert.equal(progress.confirmed_ref_mask[12],'1');assert.equal(progress.confirmed_ref_mask[1],'0');assert.equal(progress.confirmed_ref_mask[255],'0');
 assert.ok(progress.omitted_fields>0);assert.equal(progress.fields.some(row=>row.ref==='e200'),false);assert.equal(progress.confirmed_ref_mask[200],'1');
 assert.ok(progress.fields.some(row=>row.ref==='e1'&&row.selection_pending===true));
 const normalized=normalizeModelObservation({goal:'Continue',history:[source],elements});
 assert.equal(normalized.history[0],source);
 const original=progress.snapshot_sha256;
 elements[12]={...elements[12],context:'Different current group'};
 assert.notEqual(JSON.parse(genericProgressHistory({coverage,snapshot})).snapshot_sha256,original);
 elements[12]={...elements[12],context:'Current group',stateSha256:genericDigest('changed-state')};
 assert.notEqual(JSON.parse(genericProgressHistory({coverage,snapshot})).snapshot_sha256,original);
});
