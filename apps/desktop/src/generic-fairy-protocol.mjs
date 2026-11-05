import { setTimeout as wait } from 'node:timers/promises';
import { FAIRY_API, FAIRY_ADAPTER, fairyTarget, fairyBinding, fairyAt, fairyGroups, fairyScope, readFairyState } from './fairy-form.mjs';
import { readFairyField,repeatDescription } from './fairy-fields.mjs';
import { applyFairySearch, readFairySearchCode } from './fairy-search.mjs';
import { describeFairyUpload, fairyFilePurpose, fairyUploadPolicy, verifyFairyUploadRequest,
  fairyFileReference, waitFairyUploadDisplay } from './fairy-upload.mjs';
import { buildFairyDraftPlan, fairyDraftManifest } from './fairy-draft-state.mjs';
import { draftManifestHash } from './draft-save-runner.mjs';
import { genericDigest, genericHash, genericPlanDigest, genericRequire, GENERIC_DRAFT } from './generic-action-policy.mjs';
import {prepareGenericFairyRecovery,composeGenericFairyRecovery,genericFairyRecoveryExpectations} from './generic-fairy-recovery.mjs';

const fail=(ok,code='PC_GENERIC_PROTOCOL_CHANGED')=>genericRequire(ok,code);
const same=(a,b)=>draftManifestHash(a)===draftManifestHash(b);
const nonempty=value=>Array.isArray(value)?value.length>0:value!==null&&value!==undefined&&value!=='';
const textValue=(binding,value)=>binding.mode==='radio'?binding.options.find(o=>o.value===value)?.label:
  binding.mode==='number'?String(value??''):value??'';

/** 새 연결의 서버 원본 조회다. 파일 참조 일치는 바이트 재다운로드 성공으로 승격하지 않는다. */
export async function readGenericFairyExpectations(page,expectations){
  const target=fairyTarget(page.url()),current=await readFairyState(page,target),fields=[],files=[];
  for(const expected of expectations){
    const proof=expected.protocol;
    fail(proof?.adapter===FAIRY_ADAPTER&&expected.pageUrl===target.pageUrl&&
      same(proof.binding,fairyBinding(current.form,proof.binding.name)),'PC_GENERIC_PROTOCOL_READBACK_CHANGED');
    const base={operationId:expected.operationId,materialRef:expected.materialRef,sourceSha256:expected.sourceSha256};
    const value=fairyAt(current.form.values,proof.binding.path);
    if(expected.file){
      const reference=fairyFileReference(value),matches=reference&&same(reference,proof.reference);
      let displayed=false;if(matches)try{await waitFairyUploadDisplay(page,{fieldName:proof.binding.name,name:reference.filename});displayed=true;}catch{}
      files.push({...base,status:displayed?'display_match':matches?'missing':'mismatch',verificationLevel:displayed?'display':'none'});
    }else{
      let actual=textValue(proof.binding,value);
      if(proof.binding.mode==='radio'){
        const option=proof.radioOption;
        fail(option&&proof.binding.options.filter(o=>same(o,option)).length===1&&
          genericHash(option.label)===expected.sourceSha256,'PC_GENERIC_PROTOCOL_READBACK_CHANGED');
        actual=value===option.value;
      }
      const stateSha256=genericDigest(actual);
      const selected=!proof.selection||String(fairyAt(current.form.values,[...proof.binding.path.slice(0,-1),proof.binding.search.codeKey])??'')===proof.selection.code;
      fields.push({...base,stateSha256,status:stateSha256===expected.stateSha256&&selected?'exact_match':'mismatch'});
    }
  }
  return {fields,files,current};
}

/** 플랫폼 프로토콜 선택만 한다. 회사/공고별 문항과 자료의 선택은 여전히 공통 모델이 담당한다. */
export function genericFairyTarget(url){try{return fairyTarget(url);}catch{return null;}}

export function genericFairyRequestProof(request,plan,{stage,binding,material,materials=[],extra={}}){
  const body=request.postDataBuffer()??Buffer.alloc(0);
  const metadata={method:request.method(),url:request.url(),bodySha256:genericHash(body),sizeBytes:body.length,
    contentType:(request.headers()['content-type']??'').split(';')[0].trim().toLowerCase()};
  const proof={verifier:'generic-request.v1',effect:stage==='draft_save'?'draft_save':'file_upload',
    elementRef:plan.action.element_ref,sourceSha256:material?.sha256??null,
    materialHashes:[...new Set(material?[material.sha256]:materials.map(item=>item.sha256))].sort(),
    originalPreserved:true,finalSubmission:false,draftIntentVerified:stage==='draft_save',
    protocol:{adapter:FAIRY_ADAPTER,stage,pageUrl:plan.pageUrl,fieldBindingSha256:draftManifestHash(binding),...extra}};
  return {request:metadata,proof:{...proof,proofSha256:genericPlanDigest({request:metadata,proof})}};
}

/** 원문·발급 URL은 보호 journal과 PC 메모리에만 있다. 중앙에는 원문 대신 검증 해시를 보낸다. */
export async function createGenericFairyProtocol({page,journal,persist,assertCurrent,assertPublicUrl,registerResponse,
  recoverySource,program,device,checkRecovery}){
  const target=genericFairyTarget(page.url());if(!target)return null;
  const state=journal.protocol??={adapter:FAIRY_ADAPTER,target,before:await readFairyState(page,target),fields:{},uploads:{}};
  fail(state.adapter===FAIRY_ADAPTER&&same(state.target,target));
  if(program?.protocolRecoverySourceJobId){
    const recovery=prepareGenericFairyRecovery({prior:recoverySource,program,target,current:state.before,device});
    fail(typeof checkRecovery==='function','PC_GENERIC_RECOVERY_NOT_AUTHORIZED');
    const accepted=await checkRecovery(recovery.evidence);
    const entries=recovery.entries.map(row=>({operationId:row.operationId,materialRef:row.materialRef,sourceSha256:row.sourceSha256,kind:row.file?'file':'field'}));
    fail(accepted?.accepted===true&&accepted.recoverySha256===genericPlanDigest(recovery.evidence)&&
      Array.isArray(accepted.entries)&&accepted.entries.length===entries.length&&entries.every(row=>accepted.entries.some(item=>same(item,row))),
      'PC_GENERIC_RECOVERY_NOT_AUTHORIZED');
    recovery.accepted=true;state.recovery=recovery;
  }else fail(!state.recovery,'PC_GENERIC_RECOVERY_NOT_AUTHORIZED');
  await persist('protocol_baseline_preserved');
  const transfer=new Map();
  const assertPage=async()=>{await assertCurrent();fail(page.url()===target.pageUrl);};
  async function describe(handle,raw){
    if(raw.tag==='button'&&raw.type==='button'&&raw.name==='추가하기'){
      const groups=[];for(const group of fairyGroups(state.before.form).filter(g=>fairyScope(g)!=='기타')){
        const evidence=await handle.evaluate(repeatDescription,group);if(evidence)groups.push({group,evidence});
      }
      fail(groups.length<=1,'PC_GENERIC_PROTOCOL_REPEAT_AMBIGUOUS');
      if(groups.length===1){const {group,evidence}=groups[0];return {meta:{...raw,name:`${fairyScope(group)} ${group.title} 추가`,
        context:`${group.title} / 현재 ${evidence.count}개`}};}
      // 기존 행 사이의 삽입 버튼을 문맥 없는 일반 click으로 되돌리지 않는다.
      return {nonActionable:true};
    }
    const upload=raw.type==='file'?await handle.evaluate(describeFairyUpload):null;
    const name=upload?.name??await handle.getAttribute('name');
    const binding=name?fairyBinding(state.before.form,name):null;
    if(!binding)return {meta:raw};
    const recovered=state.recovery?.entries.find(row=>row.binding.name===binding.name);
    if(recovered){
      fail(state.recovery.accepted&&same(recovered.binding,binding),'PC_GENERIC_RECOVERY_TARGET_CHANGED');
      // 복구할 원본은 화면에 넣지 않는다. 비어 있는 실제 제어만 본문 결합 대상으로 분리한다.
      if(recovered.file){
        fail(Array.isArray(raw.state)&&raw.state.length===0&&await handle.evaluate(e=>
          e.parentElement.querySelector('input[name^="fileCount."]')?.value)==='0','PC_GENERIC_RECOVERY_TARGET_CHANGED');
      }else fail((await readFairyField({handle,fairyField:binding})).value==='','PC_GENERIC_RECOVERY_TARGET_CHANGED');
      return {preserved:true,bindingSha256:draftManifestHash(binding),recoveredForDraft:true};
    }
    const old=fairyAt(state.before.form.values,binding.path);
    if(nonempty(old)){
      // 기존 저장 항목은 입력 성공으로 세지 않고, 원래 서버 값과 같은 경우에만 제외한다.
      if(binding.mode==='file'){
        const reference=fairyFileReference(old);fail(reference,'PC_GENERIC_BASELINE_FILE_UNCONFIRMED');
        await waitFairyUploadDisplay(page,{fieldName:binding.name,name:reference.filename});
        fail(raw.state.length===0,'PC_GENERIC_BASELINE_FILE_CHANGED');
      }else{
        const current=await readFairyField({handle,fairyField:binding});
        fail(current.value===textValue(binding,old),'PC_GENERIC_BASELINE_VALUE_CHANGED');
        if(binding.search)fail(String(await readFairySearchCode({handle,fairyField:binding}))===
          String(fairyAt(state.before.form.values,[...binding.path.slice(0,-1),binding.search.codeKey])??''),'PC_GENERIC_BASELINE_VALUE_CHANGED');
      }
      return {preserved:true,bindingSha256:draftManifestHash(binding)};
    }
    let meta={...raw,name:binding.label,context:binding.scope,required:binding.required};
    if(binding.mode==='radio'){
      fail(raw.tag==='input'&&raw.type==='radio','PC_GENERIC_PROTOCOL_RADIO_CHANGED');
      const dom=await handle.evaluate(e=>({value:e.value,peers:[...e.getRootNode().querySelectorAll('input[name]')]
        .filter(p=>p.name===e.name&&p.form===e.form).map(p=>({type:p.type,value:p.value}))}));
      const options=binding.options.filter(o=>o.value===dom.value);
      fail(options.length===1&&binding.options.filter(o=>o.label===options[0].label).length===1&&
        dom.peers.length===binding.options.length&&dom.peers.every(p=>p.type==='radio')&&
        binding.options.every(o=>dom.peers.filter(p=>p.value===o.value).length===1),'PC_GENERIC_PROTOCOL_RADIO_CHANGED');
      meta.name=options[0].label;meta.context=binding.label;
    }
    if(binding.search){fail(raw.tag==='input'&&raw.type==='text'&&raw.readonly);meta.role='combobox';}
    if(binding.mode==='file'){
      fail(upload,'PC_GENERIC_PROTOCOL_FILE_UNSUPPORTED');
      const section=fairyGroups(state.before.form).find(g=>g.formId===binding.groupId)?.sections[binding.section];
      const policy=fairyUploadPolicy(section,upload,fairyFilePurpose(binding));fail(policy,'PC_GENERIC_PROTOCOL_FILE_UNSUPPORTED');
      meta.accept=policy.accept;
      // 파일명 추측 대신 서버의 languageTests/attach_file 구조로 증빙 용도를 설명한다.
      if(fairyFilePurpose(binding)==='LANGUAGE_TEST')meta.description=[raw.description,'어학 시험 증빙'].filter(Boolean).join(' ');
    }
    return {meta,binding};
  }
  async function selection(t,text){
    const row=state.fields[t.protocolBinding?.name];
    if(!row?.selection||row.text!==text)return null;
    const current=await readFairyField({handle:t.handle,fairyField:t.protocolBinding});
    if(current.value!==text||String(await readFairySearchCode({handle:t.handle,fairyField:t.protocolBinding}))!==row.selection.code)return null;
    return {labelVerified:true,serverCodeVerified:row.selection.proofKind==='live_exact_choice',
      stateSha256:genericDigest(text),protocolSelection:{code:row.selection.code,proofKind:row.selection.proofKind}};
  }
  async function select(t,text,check){
    fail(t.protocolBinding?.search);const legacy={handle:t.handle,fairyField:t.protocolBinding};
    await applyFairySearch(page,legacy,text,check);
    fail(legacy.fairySelection?.value===text);
    return {labelVerified:true,serverCodeVerified:legacy.fairySelection.proofKind==='live_exact_choice',
      stateSha256:genericDigest(text),protocolSelection:{code:legacy.fairySelection.code,proofKind:legacy.fairySelection.proofKind}};
  }
  async function prepare({snapshot,target:t,material,uploadMaterials,payloads,plan,evidence}){
    await assertPage();
    if(t.protocolBinding?.mode==='radio')fail(plan.operation==='check'&&material?.text===t.meta.name&&
      typeof material.boolean!=='boolean','PC_GENERIC_PROTOCOL_RADIO_SOURCE_CHANGED');
    if(plan.operation==='upload'&&!plan.alreadyMatched){
      fail(!state.recovery,'PC_GENERIC_RECOVERY_REUPLOAD_FORBIDDEN');
      fail(t.protocolBinding?.mode==='file'&&uploadMaterials.length===1&&payloads.length===1,'PC_GENERIC_PROTOCOL_FILE_UNSUPPORTED');
      const count=await t.handle.evaluate(e=>e.parentElement.querySelector('input[name^="fileCount."]')?.value);
      fail(count==='0','PC_GENERIC_EXISTING_FILE_REQUIRES_REVIEW');
      const section=fairyGroups(state.before.form).find(g=>g.formId===t.protocolBinding.groupId)?.sections[t.protocolBinding.section];
      const policy=fairyUploadPolicy(section,await t.handle.evaluate(describeFairyUpload),fairyFilePurpose(t.protocolBinding));
      fail(policy&&material.file.sizeBytes<=policy.maxBytes,'PC_GENERIC_FILE_TOO_LARGE');
      transfer.set(plan.operationId,{binding:t.protocolBinding,material,bytes:payloads[0].buffer});
    }
    if(plan.operation==='click'&&GENERIC_DRAFT.test(t.meta.name)){
      const current=await readFairyState(page,target);
      fail(same(current,state.before),'PC_GENERIC_BASELINE_SERVER_CHANGED');
      evidence.fairyDraft=true;
    }
    evidence.fairy=true;
  }
  async function verifyRequest({request,plan,evidence}){
    if(!evidence.fairy)return null;
    const row=transfer.get(plan.operationId),endpoint=`${FAIRY_API}/api/project/uploadStorage/${target.project}`;
    const url=request.url();
    if(state.recovery)fail(request.method()!=='PUT'&&url!==endpoint,'PC_GENERIC_RECOVERY_REUPLOAD_FORBIDDEN');
    if(url!==endpoint&&url!==target.apiUrl&&url!==row?.issuedUrl)return null;
    await assertPage();fail(!request.redirectedFrom()&&!request.isNavigationRequest()&&request.frame()===page.mainFrame());
    if(url===endpoint){
      fail(row&&request.method()==='POST'&&!row.metadata,'PC_GENERIC_PROTOCOL_REQUEST_REPEATED');
      await verifyFairyUploadRequest(request.postDataBuffer(),request.headers()['content-type']??'',target,row.binding,row.material.file,row.bytes);
      const verified=genericFairyRequestProof(request,plan,{stage:'upload_metadata',binding:row.binding,material:row.material});
      row.metadata=verified;return verified;
    }
    if(url===row?.issuedUrl){
      fail(request.method()==='PUT'&&!row.uploaded&&row.registration?.accepted===true&&
        request.postDataBuffer()?.equals(row.bytes)&&request.headers()['content-type']===row.material.file.mimeType,'PC_GENERIC_PROTOCOL_FILE_CHANGED');
      return genericFairyRequestProof(request,plan,{stage:'upload_bytes',binding:row.binding,material:row.material,extra:{
        priorResponseSha256:row.registration.responseSha256,
        issuedUrlSha256:row.registration.issuedUrlSha256,fileReferenceSha256:row.registration.fileReferenceSha256}});
    }
    fail(evidence.fairyDraft&&request.method()==='POST'&&/^application\/json(?:;|$)/i.test(request.headers()['content-type']??''));
    const originalBody=request.postDataBuffer();fail(Buffer.isBuffer(originalBody)&&originalBody.length<2_000_000);
    state.unverifiedDraft={bodyBase64:originalBody.toString('base64'),bodySha256:genericHash(originalBody),writeAuthorized:false};
    await persist('protocol_draft_validation_pending');
    const body=state.recovery?composeGenericFairyRecovery(originalBody,state.recovery):originalBody;
    const rows=[...Object.values(state.fields),...(state.recovery?.entries??[])],targets=new Map(),receipts=[],recoveredValues=new Map();
    for(const item of rows){
      const binding=item.binding,key=binding.name;
      fail(!targets.has(key),'PC_GENERIC_RECOVERY_TARGET_CHANGED');
      targets.set(key,{fairyField:binding,field:{kind:item.file?'FILE':'TEXT',filePurpose:fairyFilePurpose(binding),label:binding.label},
        state:{value:item.text},fairySelection:item.selection});
      receipts.push({fieldRef:key,inputVerified:true,persisted:false,submissionAuthorized:false,sha256:item.sourceSha256});
      if(state.recovery?.entries.includes(item)&&!item.file)recoveredValues.set(key,{text:item.text,sha256:item.sourceSha256});
    }
    const draft=buildFairyDraftPlan({target,before:state.before,body,snapshot:{targets},receipts,recoveredValues,
      uploadProof:name=>state.uploads[name]??state.recovery?.entries.find(row=>row.binding.name===name)?.upload});
    state.draft={before:draft.before,after:draft.after,fields:draft.private.fields,added:draft.private.added,
      bodySha256:genericHash(body),preservedBaselineSha256:draftManifestHash(state.before),
      originalPreserved:true,submissionAuthorized:false};
    await persist('protocol_draft_verified');
    const outbound=state.recovery?{...request,method:()=>request.method(),url:()=>request.url(),headers:()=>request.headers(),postDataBuffer:()=>body}:request;
    const verified=genericFairyRequestProof(outbound,plan,{stage:'draft_save',binding:draft.private.fields.map(f=>f.binding),
      materials:rows.map(r=>({sha256:r.sourceSha256})),extra:{principalSha256:state.before.principalSha256,
        beforeFormSha256:draft.before.formSha256,afterFormSha256:draft.after.formSha256,
        ...(state.recovery?{recovery:state.recovery.evidence}:{})}});
    if(state.recovery){state.recovery.preparedBodySha256=genericHash(body);
      verified.replacementBody=body;verified.originalBodySha256=genericHash(originalBody);}
    return verified;
  }
  async function dispatchAuthorized({route,request,plan,leaseId,verified}){
    const stage=verified?.proof.protocol?.stage;
    if(stage==='draft_save'&&state.recovery){
      fail(Buffer.isBuffer(verified.replacementBody)&&verified.originalBodySha256===genericHash(request.postDataBuffer())&&
        genericHash(verified.replacementBody)===state.recovery.preparedBodySha256&&!state.recovery.dispatched,
        'PC_GENERIC_RECOVERY_REQUEST_CHANGED');
      await assertPage();state.recovery.dispatched=true;await persist('protocol_recovery_draft_dispatched');
      try{const response=await route.fetch({postData:verified.replacementBody,maxRedirects:0,timeout:15000});
        fail(response.ok(),'PC_GENERIC_RECOVERY_SAVE_UNCONFIRMED');await route.fulfill({response});
      }finally{verified.replacementBody.fill(0);}
      return true;
    }
    if(!['upload_metadata','upload_bytes'].includes(stage))return false;
    const row=transfer.get(plan.operationId);fail(row);await assertPage();
    const response=await route.fetch({maxRedirects:0,timeout:stage==='upload_metadata'?15000:20000});
    fail(response.ok(),'PC_GENERIC_PROTOCOL_UPLOAD_FAILED');
    if(stage==='upload_metadata'){
      const raw=await response.body();fail(raw.length<64000);const data=JSON.parse(raw.toString());
      fail(!data.errorMessage&&data.uploads?.length===1);const f=data.uploads[0];
      const reference=fairyFileReference([{id:f.id,filename:f.filename??f.original_filename,filepath:f.filepath??f.key??f.path,filesize:f.filesize??row.bytes.length}]);
      fail(reference.filename===row.material.file.name&&reference.filesize===row.bytes.length);
      const issued=new URL(f.presignedUrl);fail(issued.protocol==='https:'&&!issued.username&&!issued.password&&!issued.hash&&issued.search&&(!issued.port||issued.port==='443'));
      await assertPublicUrl(issued.href);
      const responseSha256=genericHash(raw),fileReferenceSha256=genericPlanDigest(reference),fieldBindingSha256=draftManifestHash(row.binding);
      const registration=await registerResponse({leaseId,plan,metadataRequestProofSha256:verified.proof.proofSha256,responseSha256,
        issuedUrl:issued.href,fileReferenceSha256,sourceSha256:row.material.sha256,fieldBindingSha256,responseStatus:response.status()});
      fail(registration?.accepted===true&&registration.leaseId===leaseId&&registration.responseSha256===responseSha256&&
        registration.issuedUrlSha256===genericHash(issued.href)&&registration.fileReferenceSha256===fileReferenceSha256,'PC_GENERIC_PROTOCOL_RESPONSE_UNCONFIRMED');
      Object.assign(row,{issuedUrl:issued.href,reference,registration,responseStatus:response.status()});
      await route.fulfill({response,body:raw});
    }else{
      row.uploaded=true;state.uploads[row.binding.name]={reference:row.reference,sha256:row.material.sha256,size:row.bytes.length,
        name:row.material.file.name,fieldName:row.binding.name,sectionId:row.binding.sectionId};
      await persist('protocol_upload_verified');await route.fulfill({response});
    }
    return true;
  }
  async function uploaded(plan){
    const row=transfer.get(plan.operationId);if(!row)return null;
    const deadline=Date.now()+35000;while(!row.uploaded&&Date.now()<deadline)await wait(50);
    fail(row.uploaded,'PC_GENERIC_PROTOCOL_UPLOAD_UNCONFIRMED');await waitFairyUploadDisplay(page,state.uploads[row.binding.name]);
    return {referenceSha256:genericPlanDigest(row.reference),sourceSha256:row.material.sha256};
  }
  async function record(snapshot,receipt,material){
    const t=snapshot.targets.get(receipt.elementRef);if(!receipt.verified||!t?.protocolBinding||!material)return;
    const binding=t.protocolBinding;
    state.fields[binding.name]={binding,operationId:receipt.operationId,materialRef:material.materialRef,sourceSha256:material.sha256,
      text:material.text??null,file:material.kind==='file',selection:receipt.selection?.protocolSelection?
        {value:material.text,...receipt.selection.protocolSelection}:null};
    await persist('protocol_field_acknowledged');
  }
  return {adapter:FAIRY_ADAPTER,readOrigins:[FAIRY_API],state,describe,selection,select,prepare,verifyRequest,dispatchAuthorized,uploaded,record,
    recoverySummary:()=>state.recovery?{version:state.recovery.evidence.version,priorJobId:state.recovery.evidence.priorJobId,
      recoverySha256:genericPlanDigest(state.recovery.evidence),restoredFields:state.recovery.entries.filter(row=>!row.file).length,
      restoredFiles:state.recovery.entries.filter(row=>row.file).length,domInputs:0,fileTransfers:0,currentDomVerified:false}:null,
    remainingMaterials:materials=>state.recovery?materials.filter(item=>!state.recovery.entries.some(row=>row.materialRef===item.materialRef)):materials,
    recoveryExpectations:operationId=>genericFairyRecoveryExpectations(state.recovery,target,operationId),
    expectation:t=>t.protocolBinding?{adapter:FAIRY_ADAPTER,binding:t.protocolBinding,
      ...(t.protocolBinding.mode==='radio'?{radioOption:t.protocolBinding.options.find(o=>o.label===t.meta.name)}:{}),
      selection:state.fields[t.protocolBinding.name]?.selection??null,
      reference:state.uploads[t.protocolBinding.name]?.reference??null}:null,
    verifyReadbackPreservation:current=>{if(state.draft){const actual=fairyDraftManifest(current,target,state.draft.fields,state.draft.added);
      fail(same(actual,state.draft.after),'PC_GENERIC_PROTOCOL_READBACK_CHANGED');}},
    allowProtocolRead:request=>request.method()==='OPTIONS'&&[...transfer.values()].some(row=>row.registration?.accepted&&row.issuedUrl===request.url()),
    preservation:()=>state.draft?{adapter:FAIRY_ADAPTER,baselineSha256:state.draft.preservedBaselineSha256,
      principalSha256:state.before.principalSha256,beforeFormSha256:state.draft.before.formSha256,
      afterFormSha256:state.draft.after.formSha256,originalPreserved:true,wholeFormComplete:false}:null};
}
