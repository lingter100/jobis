import {mrsPortfolioCatalog,describeMrsPortfolioControl} from './mrs-portfolio-field.mjs';
import {setTimeout as wait} from 'node:timers/promises';
import {MRS_API,MRS_ORIGIN,mrsTarget,mrsFileBinding,mrsOriginalPhotoMultipart,verifyMrsMultipart,attachMrsTransfer} from './mrs-transfer.mjs';
import {mrsBasicCatalog,mrsBasicStored,mrsBasicProjection} from './mrs-basic-fields.mjs';
import {describeMrsBasicElement,readMrsBasicTarget,fillMrsBasicTarget,selectMrsBasicTarget} from './mrs-basic-dom.mjs';
import {mrsComplexCatalog,mrsComplexStored,mrsComplexProjection,mrsProfileFieldHint,mrsProfileGroupMapped,MRS_PROFILE_SECTIONS} from './mrs-complex-fields.mjs';
import {describeMrsComplexElement,readGenericMrsComplex,applyGenericMrsComplex,reconnectGenericMrsComplex,genericMrsComplexOwner,readRetainedMrsComplex,
 describeMrsRepeatElement,genericMrsRepeatHandles,prepareGenericMrsRepeat,isMrsDropdownAuxiliary} from './generic-mrs-complex.mjs';
import {mrsPhotoBinding,mrsPhotoSurface,applyMrsPhoto,mrsPhotoDimensions} from './mrs-photo.mjs';
import {MRS_EDUCATION_GROUPS,mrsEducationLevels} from './mrs-education-level.mjs';
import {MRS_LINK_KINDS,MRS_LINK_ADDRESS_SELECTOR,isMrsLinkKindOpener,mrsKnownLinkKind,pendingMrsLinkKinds,chooseMrsLinkKind} from './mrs-link-kind.mjs';

/** 진단용: 사이트가 보낸 사진 multipart의 형식·크기·이름 일치 여부(사진 내용 없음). */
async function describeMrsPhotoMultipart(body,contentType,file){
 try{const form=await new Response(body,{headers:{'Content-Type':contentType}}).formData(),candidate=form.get('file');
  if(!candidate||typeof candidate==='string')return {keys:[...form.keys()].slice(0,5)};
  const bytes=Buffer.from(await candidate.arrayBuffer());let size=null;try{size=mrsPhotoDimensions(bytes,candidate.type,{ratio:false});}catch{}
  return {keys:[...form.keys()].slice(0,5),type:candidate.type,nameMatches:candidate.name===file.name,bytes:bytes.length,...(size?{width:size.width,height:size.height}:{})};
 }catch{return {unreadable:true};}
}
import {mrsQuestionCatalog,describeMrsQuestionElement} from './mrs-question-fields.mjs';
import {buildMrsDraftPlan,readMrsState,mrsDraftManifest,normalizeMrs} from './mrs-draft-state.mjs';
import {draftManifestHash} from './draft-save-runner.mjs';
import {describeGenericElement,assertGenericSnapshot} from './generic-action-observer.mjs';
import {genericDigest,genericHash,genericPlanDigest,genericRequire,GENERIC_DRAFT,GENERIC_RISK} from './generic-action-policy.mjs';
import {matchesMrsAddressLookup,readMrsAddress,selectMrsAddress} from './mrs-address.mjs';
import {navigateSavedInputStage} from './input-navigation-guard.mjs';
import {matchesMrsSearchLookup,watchMrsSearchAuthentication} from './mrs-read-policy.mjs';
import {verifyMrsMaterial,exhaustedMrsMajorAdds} from './generic-mrs-repeat-policy.mjs';
import {confirmMrsSmallUpload,mrsDisplayedAttachment,mrsStoredAttachmentVisible} from './mrs-upload-confirmation.mjs';
import {readMrsFileBytes} from './generic-mrs-readback.mjs';
import {prepareGenericMrsRecovery,completeGenericMrsRecoveryEvidence,restoreGenericMrsComplex,genericMrsRecoveryExpectations} from './generic-mrs-recovery.mjs';

export const GENERIC_MRS_ADAPTER='mrs-step.v1';
const fail=(ok,code='PC_GENERIC_MRS_PROTOCOL_CHANGED')=>genericRequire(ok,code);
const same=(a,b)=>draftManifestHash(a)===draftManifestHash(b);
const at=(data,path)=>path.reduce((v,k)=>v?.[k],data);
export function genericMrsTarget(url){try{return mrsTarget(url);}catch{return null;}}

export function genericMrsRequestProof(request,plan,{stage,binding,material,materials=[],extra={}}){
 const body=request.postDataBuffer()??Buffer.alloc(0),metadata={method:request.method(),url:request.url(),bodySha256:genericHash(body),
  sizeBytes:body.length,contentType:(request.headers()['content-type']??'').split(';')[0].trim().toLowerCase()};
 const proof={verifier:'generic-request.v1',effect:stage==='draft_save'?'draft_save':'file_upload',elementRef:plan.action.element_ref,
  sourceSha256:material?.sha256??null,materialHashes:[...new Set(material?[material.sha256]:materials.map(m=>m.sha256))].sort(),
  originalPreserved:true,finalSubmission:false,draftIntentVerified:stage==='draft_save',
  protocol:{adapter:GENERIC_MRS_ADAPTER,stage,pageUrl:plan.pageUrl,fieldBindingSha256:draftManifestHash(binding),...extra}};
 return {request:metadata,proof:{...proof,proofSha256:genericPlanDigest({request:metadata,proof})}};
}

/** 문항/자료 선택은 공통 모델이 한다. 이 모듈은 MRS의 표시·코드·저장 통신만 검증한다. */
export async function createGenericMrsProtocol({page,journal,persist,assertCurrent,assertPublicUrl,recoverPhoto,
 recoverySource,program,device,checkRecovery}){
 const target=genericMrsTarget(page.url());if(!target)return null;
 const state=journal.protocol??={adapter:GENERIC_MRS_ADAPTER,target,before:await readMrsState(page,target),fields:{},uploads:{}};
 fail(state.adapter===GENERIC_MRS_ADAPTER&&same(state.target,target));
 const before=normalizeMrs(state.before.answer.stepResumeItemAnswerDto),catalog=target.step==='1'?mrsBasicCatalog(state.before.config):[];
 const complexCatalog=['2','3'].includes(target.step)?mrsComplexCatalog(state.before.config):[],transfers=new Map(),repeats=new Map();
 // 인라인 묶음의 영역이 자기 번호로는 없고, 상위 번호의 영역 하나가 같은 제목과 추가 제어 하나를 가질 때만 그 영역으로 본다(2026-11-12 실제 화면에서 확인).
 for(const g of complexCatalog){
  if(!g.inline||!g.parentSn||complexCatalog.some(o=>o!==g&&(o.sn===g.parentSn||o.parentSn===g.parentSn)))continue;
  if(await page.locator(`[id="${g.sn}"]`).count().catch(()=>1))continue;
  const ok=await page.locator(`[id="${g.parentSn}"]`).evaluateAll((nodes,title)=>nodes.length===1&&
   nodes[0].querySelector('p')?.textContent.trim()===title&&
   [...nodes[0].querySelectorAll('button')].filter(b=>b.type==='button'&&b.textContent.trim()==='추가하기').length===1,g.title).catch(()=>false);
  if(ok){g.configSn=g.sn;g.sn=g.parentSn;}
 }
 const portfolioCatalog=target.step==='2'?mrsPortfolioCatalog(state.before.config):null;
 const questionCatalog=target.step==='4'?mrsQuestionCatalog(state.before.config):[];
 const recoveryReadUrls=new Set(),recoveryFiles=new Map();let acceptedRecoverySha256=null,acceptedProgramSha256=null,acceptedEntriesSha256=null,recoverySearchSource=null;
 const allowRecoveryFile=async url=>{await assertPublicUrl(url);await assertCurrent();recoveryReadUrls.add(url);};
 if(program?.protocolRecoverySourceJobId&&!journal.protocolSteps?.[recoverySource?.protocol?.target?.pageUrl]?.readbackConfirmed){
  const recovery=state.recovery??prepareGenericMrsRecovery({prior:recoverySource,program,target,current:state.before,device});
  const results=new Map();
  try{
   for(const entry of recovery.entries.filter(e=>e.file)){
    const result=await readMrsFileBytes(page,entry.upload,allowRecoveryFile,{includeBytes:true});
    fail(result.status==='bytes_match'&&Buffer.isBuffer(result.bytes),'PC_GENERIC_RECOVERY_UPLOAD_UNCONFIRMED');
    results.set(entry.operationId,result);recoveryFiles.set(entry.operationId,result.bytes);
   }
   const evidence=completeGenericMrsRecoveryEvidence(recovery,results);
   fail(typeof checkRecovery==='function','PC_GENERIC_RECOVERY_NOT_AUTHORIZED');
   const accepted=await checkRecovery(evidence),entries=recovery.entries.map(e=>({operationId:e.operationId,materialRef:e.materialRef,sourceSha256:e.sourceSha256,kind:e.file?'file':'field'}));
   fail(accepted?.accepted===true&&accepted.inputAuthorized===true&&accepted.recoverySha256===genericPlanDigest(evidence)&&
    accepted.entries?.length===entries.length&&entries.every(e=>accepted.entries.some(a=>same(a,e))),
    'PC_GENERIC_RECOVERY_NOT_AUTHORIZED');
   acceptedRecoverySha256=accepted.recoverySha256;acceptedProgramSha256=genericPlanDigest(program);
   acceptedEntriesSha256=genericPlanDigest(recovery.entries);recovery.accepted=true;state.recovery=recovery;
  }catch(error){for(const bytes of recoveryFiles.values())bytes.fill(0);throw error;}
 }
 let addressLookupSource=null,searchLookupSource=null,recentSearchLookup=null,readOnlyNavigation=null;
 /** 인증 요청 양식이 붙고 이름 있는 입력 칸이 모두 비활성인 행이면 그 행의 삭제 단추를 누른다. 돌려주는 값: 지웠으면 true. */
 function removeMrsCertificationOnlyRow(prefix){
  const inputs=[...document.querySelectorAll('input[name]')].filter(e=>e.name.startsWith(prefix));
  if(!inputs.length||inputs.some(e=>!e.disabled))return false;
  for(let box=inputs[0].parentElement;box&&box!==document.body;box=box.parentElement){
   if(!box.querySelector('form[action*="validate-request"]'))continue;
   const remove=[...box.children].filter(e=>e.tagName==='BUTTON'&&e.textContent.trim()==='');
   if(remove.length!==1)continue;
   remove[0].click();return true;
  }
  return false;
 }
 async function applyComplexWithLookup(t,text,check){
  if(!['school','company','major','catalog'].includes(t.protocolBinding.complex.mode))return applyGenericMrsComplex(page,t,text,check);
  fail(searchLookupSource===null);
  searchLookupSource={origin:MRS_ORIGIN,pageUrl:target.pageUrl,text};
  delete state.searchAuthenticationFailure;
  const authentication=watchMrsSearchAuthentication(page,searchLookupSource);
  try{
   const applied=await applyGenericMrsComplex(page,t,text,async()=>{await check();authentication.check();});
   // 성적 인증(YBM 등)을 거쳐야만 점수·응시일이 채워지는 시험은 고른 뒤 나머지 칸이 모두 비활성이 된다. 본인 인증은 앱이 대신하지 않는다.
   // 시험명만 든 행은 사이트가 저장하지 않으므로 행을 지우고, 이 작업에서는 그 묶음에 행을 다시 만들지 않는다(2026-11-14 윈스 TOEIC).
   const exam=/^(languageGroupAnswer.languageExamAnswers).(d+).languageExamInfo$/.exec(t.protocolBinding.name);
   if(exam&&await page.evaluate(removeMrsCertificationOnlyRow,exam[1]+'.'+exam[2]+'.').catch(()=>false)){
    state.certificationOnly??=[];if(!state.certificationOnly.includes(exam[1]))state.certificationOnly.push(exam[1]);
    await persist('protocol_certification_only_row_removed');
    throw Object.assign(Error('PC_INPUT_SEARCH_REQUIRES_REVIEW'),{searchOptions:[]});
   }
   return applied;
  }
  catch(error){
   if(Array.isArray(error?.searchOptions)){state.unmatchedSearch={name:t.protocolBinding.name,options:error.searchOptions,at:Date.now()};await persist('protocol_search_unmatched');}
   try{authentication.check();}catch(authError){
    state.searchAuthenticationFailure={code:'PC_LOGIN_EXPIRED',sourceSha256:genericHash(text),at:Date.now()};
    await persist('protocol_search_authentication_required');
    // 실패 영수증은 기존 미선택 검색 계약으로 보존하고 실제 원인은 따로 남긴다.
    throw new Error('PC_INPUT_SEARCH_REQUIRES_REVIEW',{cause:authError});
   }
   throw error;
  }
  // 공식 화면은 선택 직후 같은 검색어를 한 번 더 조회한다. 같은 원문·같은 페이지의 조회만 잠시 더 읽기로 본다.
  finally{authentication.close();recentSearchLookup={...searchLookupSource,until:Date.now()+5000};searchLookupSource=null;}
 }
 await persist('protocol_baseline_preserved');
 const assertPage=async()=>{await assertCurrent();fail(page.url()===target.pageUrl);};
 const allowRecoveryRead=request=>{
  const source=recoverySearchSource,recovery=state.recovery,entry=source?.entry;
  if(!source||source.recovery!==recovery||!recovery.accepted||recovery.currentDomVerified||
   !acceptedRecoverySha256||genericPlanDigest(recovery.evidence)!==acceptedRecoverySha256||
   program?.ownerId!==device?.ownerId||program?.deviceId!==device?.deviceId||
   !(Date.now()<Date.parse(program.expiresAt))||program.protocolRecoverySourceJobId!==recovery.evidence.priorJobId||
   request.frame()!==page.mainFrame()||page.url()!==target.pageUrl||request.url()!==source.url||
   genericHash(entry.text)!==entry.sourceSha256||!recovery.evidence.fields.some(field=>field.operationId===entry.operationId&&
    field.materialRef===entry.materialRef&&field.sourceSha256===entry.sourceSha256&&field.fieldBindingSha256===genericPlanDigest(entry.binding)))return false;
  return matchesMrsSearchLookup(request,{origin:MRS_ORIGIN,pageUrl:target.pageUrl,text:entry.text});
 };
 async function restoreRecovery(){
  const recovery=state.recovery;if(!recovery)return;
  fail(recovery.accepted,'PC_GENERIC_RECOVERY_NOT_AUTHORIZED');
  recovery.currentDomVerified=false;
  try{
   fail(same(await readMrsState(page,target),state.before),'PC_GENERIC_RECOVERY_BASELINE_CHANGED');
   for(const entry of recovery.entries){
    await assertPage();
    if(entry.file){
     const visible=await mrsStoredAttachmentVisible(page,state.before.config,entry.binding,entry.upload);
     fail(!visible||recovery.progress[entry.binding.name]?.status==='dom_verified'&&
      same(state.uploads[entry.binding.name],entry.upload),'PC_GENERIC_RECOVERY_VALUE_CONFLICT');
     if(!visible){
      const bytes=recoveryFiles.get(entry.operationId);fail(bytes&&genericHash(bytes)===entry.sourceSha256,'PC_GENERIC_RECOVERY_UPLOAD_UNCONFIRMED');
      const handles=await page.locator('input[type="file"]').elementHandles();let input;
      try{for(const h of handles){const d=await describe(h,await h.evaluate(describeGenericElement),{includeRecorded:true});
        if(d.binding?.name===entry.binding.name){fail(!input,'PC_GENERIC_RECOVERY_TARGET_CHANGED');input=h;}}
       fail(input,'PC_GENERIC_RECOVERY_TARGET_CHANGED');
       const url=`${MRS_API}/applicant/v1/attach-file/upload/resume?systemResumeItemSn=${entry.binding.systemItem}`;
       const status={prepared:false,dispatched:false,uploaded:false};let routeError;
       const reuse=async route=>{try{const r=route.request();await assertPage();
         fail(!status.dispatched&&r.method()==='POST'&&!r.redirectedFrom()&&!r.isNavigationRequest()&&r.frame()===page.mainFrame(),
          'PC_GENERIC_RECOVERY_UPLOAD_UNCONFIRMED');
         await verifyMrsMultipart(r.postDataBuffer(),r.headers()['content-type'],entry.material.file,bytes);
         status.dispatched=true;
         await route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':MRS_ORIGIN,
          'access-control-allow-credentials':'true'},body:JSON.stringify({fileUid:entry.upload.uid,originalFileName:entry.upload.name})});
         status.uploaded=true;
        }catch(e){routeError=e;await route.abort().catch(()=>{});}};
       await page.context().route(url,reuse);
       try{await input.setInputFiles({name:entry.upload.name,mimeType:entry.upload.mimeType,buffer:bytes},{timeout:5000});
        const until=Date.now()+10000;
        while(Date.now()<until){await assertPage();if(routeError)throw routeError;
         if(status.uploaded&&await mrsStoredAttachmentVisible(page,state.before.config,entry.binding,entry.upload))break;
         await confirmMrsSmallUpload(page,status,assertPage);await wait(50);
        }
        fail(status.uploaded&&await mrsStoredAttachmentVisible(page,state.before.config,entry.binding,entry.upload),'PC_GENERIC_RECOVERY_UPLOAD_UNCONFIRMED');
       }finally{await page.context().unroute(url,reuse);}
      }finally{for(const h of handles)await h.dispose();}
     }
     state.uploads[entry.binding.name]=structuredClone(entry.upload);
    }else{
     const spec=entry.binding.complex,search=['school','company','major','catalog'].includes(spec.mode);
     if(search){const endpoint={1031:'high-school',1042:'college',1056:'graduate-school',1047:'college-major',1061:'college-major',1117:'company'}[spec.id];
      fail(endpoint,'PC_GENERIC_RECOVERY_TARGET_CHANGED');
      recoverySearchSource={entry,recovery,url:`${MRS_API}/applicant/v1/search-filter/${endpoint}`};
     }
     const authentication=search?watchMrsSearchAuthentication(page,{origin:MRS_ORIGIN,pageUrl:target.pageUrl,text:entry.text}):null;
     try{await restoreGenericMrsComplex(page,entry,async()=>{await assertPage();authentication?.check();},
       {initialDefaults:recovery.initialDefaults??={}});
     }catch(error){
      try{authentication?.check();}catch(authError){
       state.searchAuthenticationFailure={code:'PC_LOGIN_EXPIRED',sourceSha256:entry.sourceSha256,at:Date.now()};
       await persist('protocol_search_authentication_required');
       throw new Error('PC_INPUT_SEARCH_REQUIRES_REVIEW',{cause:authError});
      }
      throw error;
     }finally{authentication?.close();recoverySearchSource=null;}
    }
    state.fields[entry.binding.name]={binding:entry.binding,operationId:entry.operationId,materialRef:entry.materialRef,
     sourceSha256:entry.sourceSha256,text:entry.text??null,file:!!entry.file};
    recovery.progress[entry.binding.name]={status:'dom_verified',sourceSha256:entry.sourceSha256};
    await persist('protocol_recovery_field_restored');
   }
   recovery.currentDomVerified=true;await persist('protocol_recovery_dom_verified');
  }finally{recoverySearchSource=null;for(const bytes of recoveryFiles.values())bytes.fill(0);recoveryFiles.clear();}
 }
 const isForward=t=>target.step!=='4'&&t?.meta.tag==='button'&&t.meta.type==='button'&&t.meta.name.trim()==='다음';
 const isStepSave=t=>isForward(t)&&!t.readOnlyStage;
 function recoveryActionAllowed(action,element){
  return action?.action==='needs_user_input'||action?.action==='click'&&element?.tag==='button'&&!element.disabled&&
   GENERIC_DRAFT.test(element.name)&&!GENERIC_RISK.test(element.name)&&element.name.trim()!=='다음';
 }
 /** 전체 완성 여부는 바꾸지 않는다. 복구 원장 범위만 새 입력 없이 임시저장할 수 있는지 현재 화면에서 읽는다. */
 async function verifyRecoveryDraft(snapshot,action){
  const recovery=state.recovery,t=snapshot?.targets.get(action?.element_ref);
  fail(target.step==='2'&&recovery?.evidence.version==='mrs-prepared-draft-recovery.v1'&&recovery.accepted&&recovery.currentDomVerified&&
   acceptedRecoverySha256===genericPlanDigest(recovery.evidence)&&acceptedProgramSha256===genericPlanDigest(program)&&
   acceptedEntriesSha256===genericPlanDigest(recovery.entries)&&
   program.id&&journal.programId===program.id&&journal.jobId===program.jobId&&
   program.ownerId===device.ownerId&&program.deviceId===device.deviceId&&Date.now()<Date.parse(program.expiresAt)&&
   program.protocolRecoverySourceJobId===recovery.evidence.priorJobId&&recoverySource?.jobId===recovery.evidence.priorJobId&&
   recoverySource.ownerId===device.ownerId&&recoverySource.deviceId===device.deviceId&&
   recoverySource.programId===recovery.evidence.priorProgramId&&same(recoverySource.protocol.target,target)&&same(state.target,target),
   'PC_GENERIC_RECOVERY_NOT_AUTHORIZED');
  fail(action?.action==='click'&&recoveryActionAllowed(action,t?.meta)&&!snapshot.used&&snapshot.pageUrl===target.pageUrl&&
   snapshot.observation.unreadReasons.length===0,'PC_GENERIC_RECOVERY_USE_DRAFT_SAVE');
  fail(!state.draft&&!state.unverifiedDraft&&!state.repeatedRows?.length&&!transfers.size&&!repeats.size&&
   !journal.receipts?.length&&!journal.readbackExpectations?.length&&!Object.keys(journal.actions??{}).length,
   'PC_GENERIC_RECOVERY_SAVE_UNCERTAIN');
  const fields=Object.fromEntries(recovery.entries.map(entry=>[entry.binding.name,{binding:entry.binding,operationId:entry.operationId,
   materialRef:entry.materialRef,sourceSha256:entry.sourceSha256,text:entry.text??null,file:!!entry.file}])),
   uploads=Object.fromEntries(recovery.entries.filter(entry=>entry.file).map(entry=>[entry.binding.name,entry.upload]));
  fail(same(state.fields,fields)&&same(state.uploads,uploads)&&recovery.entries.every(entry=>
   recovery.progress[entry.binding.name]?.status==='dom_verified'&&recovery.progress[entry.binding.name].sourceSha256===entry.sourceSha256),
   'PC_GENERIC_RECOVERY_SCOPE_CHANGED');
  await assertGenericSnapshot(page,snapshot,t);await assertPage();
  fail(await page.getByRole('button',{name:t.meta.name,exact:true}).count()===1,'PC_GENERIC_RECOVERY_TARGET_CHANGED');
  fail(same(await readMrsState(page,target),state.before),'PC_GENERIC_RECOVERY_BASELINE_CHANGED');
  for(const entry of recovery.entries){
   await assertPage();
   if(entry.file)fail(await mrsStoredAttachmentVisible(page,state.before.config,entry.binding,entry.upload)===true,
    'PC_GENERIC_RECOVERY_VALUE_CONFLICT');
   else {const expected=mrsComplexProjection(entry.text,entry.binding.complex),value=await readGenericMrsComplex(page,{protocolBinding:entry.binding});
    fail(entry.binding.option?entry.binding.option.label===expected&&value===true:value===expected,'PC_GENERIC_RECOVERY_VALUE_CONFLICT');}
  }
  await assertGenericSnapshot(page,snapshot,t);
  return {recoverySha256:acceptedRecoverySha256,restoredFields:recovery.entries.filter(entry=>!entry.file).length,
   restoredFiles:recovery.entries.filter(entry=>entry.file).length,currentDomVerified:true,wholeFormComplete:false};
 }
 const stageButtons=()=>page.locator('nav button[data-testid="resume-form-stepper-item"][data-step-sn]').evaluateAll(nodes=>nodes.map(e=>({sn:e.getAttribute('data-step-sn'),name:e.innerText.trim(),disabled:e.disabled||e.getAttribute('aria-disabled')==='true'})));
 async function fileDescription(handle,raw,binding,includeRecorded){
  const saved=state.uploads[binding.name];if(!saved)return {binding,meta:raw};
  let visible=false;const until=Date.now()+5000;
  do{await assertPage();const stored=await mrsStoredAttachmentVisible(page,state.before.config,binding,saved);
   visible=stored===null?await mrsDisplayedAttachment(handle,saved.name):stored;
   if(visible)break;await wait(50);
  }while(Date.now()<until);
  fail(visible,'PC_GENERIC_PROTOCOL_UPLOAD_UNCONFIRMED');
  if(!includeRecorded&&state.fields[binding.name])return {preserved:true,bindingSha256:draftManifestHash(binding)};
  return {binding,meta:{...raw,state:[{name:saved.name,sizeBytes:saved.size,mimeType:saved.mimeType}]}};
 }
 async function describe(handle,raw,{includeRecorded=false}={}){
  // 복구 승인은 잃어버린 현재 단계의 임시저장까지다. 다음 단계는 새 정상 작업으로 이어간다.
  if(state.recovery&&raw.tag==='button'&&raw.type==='button'&&raw.name.trim()==='다음')return {nonActionable:true};
  // 마지막 입력 단계의 '다음'은 최종 점검으로 넘어가며 저장 요청을 보낸다. 자동 입력은 임시저장까지만 한다.
  if(target.step==='4'&&raw.tag==='button'&&raw.type==='button'&&raw.name.trim()==='다음')return {nonActionable:true};
  // 사이트 자체의 'AI로 지원서 채우기'는 승인 자료와 무관하게 양식을 바꾸는 기능이다. 행동 후보에 넣지 않는다.
  if(raw.tag==='button'&&raw.name.trim()==='AI로 지원서 채우기')return {nonActionable:true};
  // URL 항목의 종류 단추는 주소 칸과 한 세트다. 모델이 따로 누르지 않게 하고, 주소가 들어간 뒤 규약이 고르거나 사용자에게 묻는다.
  if(target.step==='1'&&raw.tag==='button'&&await handle.evaluate(isMrsLinkKindOpener,MRS_LINK_ADDRESS_SELECTOR).catch(()=>false))return {nonActionable:true};
  // 이미 저장된 URL 주소는 규약에 묶이지 않은 일반 칸이라도 저장본과 같으면 '저장된 칸'으로 둔다. 다시 넣지 않고, 변경 없는 단계 판정도 막지 않는다.
  // 포트폴리오의 URL 칸도 같다. 저장본과 같은 값을 '비교가 필요한 기존 값'으로 두면 '다음'이 막히고 모델이 빈 행을 추가한다(2026-11-14 윈스 2단계 재실행).
  if(raw.tag==='input'&&typeof raw.state==='string'&&raw.state!==''){
   const name=await handle.evaluate((e,selector)=>e.matches(selector)||/^portfolioGroupAnswer\.portfolioFileAnswers\.[0-9]+\.url$/.test(e.getAttribute('name')??'')
     ?e.getAttribute('name'):null,MRS_LINK_ADDRESS_SELECTOR).catch(()=>null);
   if(name&&at(before,name.split('.'))===raw.state&&!(state.unboundTexts??[]).includes(raw.state))return {preserved:true,bindingSha256:draftManifestHash({name})};
  }
  // 상단 단계 탭도 사이트가 현재 단계 저장 요청을 보낸다. 대조 경로가 있는 '다음'으로만 단계를 옮긴다.
  if(raw.tag==='button'&&await handle.evaluate(e=>e.matches('nav button[data-testid="resume-form-stepper-item"][data-step-sn]')))return {nonActionable:true};
  if(portfolioCatalog&&(raw.type==='file'||raw.tag==='button')){
   const slot=await handle.evaluate(describeMrsPortfolioControl,portfolioCatalog);
   if(slot){if(slot.pickerAlias)return{nonActionable:true};
    // 포트폴리오 칸은 파일이나 URL 중 하나를 받는다. 이 작업이 넣고 확인한 승인 URL이 이미 들어 있으면 그 칸은 채워진 것이다.
    // 파일 첨부 후보에서만 빼고 작업을 끝내지 않는다(2026-11-14 윈스 2단계). 그 밖의 값이 들어 있으면 지금처럼 멈춘다.
    // 이전 실행에서 저장된 URL은 이 작업의 입력 목록에 없다. 화면 값이 저장본과 같으면 위의 URL 주소 칸처럼 저장된 칸으로 둔다(2026-11-14 윈스 재실행).
    if(slot.conflictingUrl){fail((state.unboundTexts??[]).includes(slot.url)||
      at(before,['portfolioGroupAnswer','portfolioFileAnswers',String(slot.fileIndex),'url'])===slot.url,'PC_GENERIC_EXISTING_FILE_REQUIRES_REVIEW');return {nonActionable:true};}
    const field={kind:'FILE',label:slot.label,filePurpose:'PORTFOLIO',fileIndex:slot.fileIndex},b=mrsFileBinding(state.before.config,field);
    fail(!at(before,b.path),'PC_GENERIC_EXISTING_FILE_REQUIRES_REVIEW');
    return fileDescription(handle,{...raw,visible:true,name:slot.label+' '+(slot.fileIndex+1)+' 파일 첨부',context:slot.label},{...b,name:b.path.join('.'),field},includeRecorded);
   }
  }
  if(questionCatalog.length){
   const question=await handle.evaluate(describeMrsQuestionElement,questionCatalog);
   if(question){const old=at(before,question.path),recorded=state.fields[question.name],expected=recorded?.text??old??'';
    fail(typeof expected==='string');if(expected!==''){fail(raw.state===expected,'PC_GENERIC_BASELINE_VALUE_CHANGED');
     if(!includeRecorded||!recorded)return{preserved:true,bindingSha256:draftManifestHash(question)};}
    return{binding:{name:question.name,question,field:{kind:'TEXT',label:question.label,maxLength:question.maxLength}},
     meta:{...raw,name:question.label,context:'자기소개서',required:raw.required||question.minLength>0,
      limits:[...raw.limits,{unit:'UTF16',max:question.maxLength,basis:'public_schema'}]}};
   }
  }
  if(complexCatalog.length){
   if(await handle.evaluate(isMrsDropdownAuxiliary,complexCatalog))return {nonActionable:true};
   const repeat=await handle.evaluate(describeMrsRepeatElement,complexCatalog);
   if(repeat){
    // 저장된 행의 칸은 보존 대상으로 관찰에서 빠진다. 모델이 이를 미입력으로 보고 같은 종류의 행을
    // 다시 추가하지 않도록, 서버에 저장된 행이 있고 화면 행 수가 그 이하면 추가 제어를 제외한다.
    const group=complexCatalog.find(g=>String(g.sn)===String(repeat.sn)),savedRows=group?at(before,group.path.split('.')):null;
    const saved=repeat.nested?savedRows?.[repeat.index]?.[group.majorPath]:savedRows;
    if(Array.isArray(saved)&&saved.length>0&&repeat.count<=saved.length)return {nonActionable:true};
   }
   if(repeat)return {binding:{repeat},meta:{...raw,name:(repeat.label??repeat.title)+' 추가',context:repeat.scope,
    required:raw.required&&repeat.count===0,role:'button',type:'button',genericContainer:false,genericInteraction:true}};
   const found=await handle.evaluate(describeMrsComplexElement,complexCatalog);fail(found.length<=1,'PC_GENERIC_MRS_FIELD_AMBIGUOUS');
   if(found.length){
    const b=found[0],old=mrsComplexStored(at(before,b.name.split('.')),b.complex),recorded=state.fields[b.name];
    const expected=recorded?mrsComplexProjection(recorded.text,b.complex):old;
    if(expected!==''){
     fail(b.option?b.value===(b.option.label===expected):b.value===expected,'PC_GENERIC_BASELINE_VALUE_CHANGED');
     if(!includeRecorded||!recorded)return {preserved:true,bindingSha256:draftManifestHash(b)};
    }
    const {value,...binding}=b,isChoice=['school','company','major','catalog','dropdown'].includes(b.complex.mode);
    // 서버에 저장된 적 없는 새 행에서 사이트가 미리 고른 선택은 이력의 근거가 아니다. 중앙 이력 배정에 그렇게 알린다.
    const siteDefault=!!b.option&&value===true&&!recorded&&at(before,b.name.split('.').slice(0,2))==null;
    return {binding:{...binding,...(isChoice?{search:true}:{}),...(siteDefault?{siteDefault:true}:{})},meta:{...raw,
     name:b.option?b.option.label:b.label,context:b.option?b.label:'',state:value,
     role:b.option?'radio':isChoice?'combobox':raw.role,
     options:isChoice?b.complex.options.map(o=>({label:o.label,disabled:false})):raw.options,
     limits:b.complex.maxLength==null?raw.limits:[...raw.limits,{unit:'UTF16',max:b.complex.maxLength,basis:'public_schema'}]}};
   }
  }
  const matches=catalog.length?await handle.evaluate(describeMrsBasicElement,catalog):[];
  if(matches.length&&matches.every(row=>row.dom.auxiliary))return {nonActionable:true};
  fail(matches.length<=1,'PC_GENERIC_MRS_FIELD_AMBIGUOUS');
  if(matches.length){
   const {basic,dom}=matches[0],old=mrsBasicStored(at(before,basic.path),basic),recorded=state.fields[basic.name];
   if(basic.mode==='address'&&state.addressSelections?.[basic.name])dom.value=await readMrsAddress(page,basic,state.addressSelections[basic.name]);
   const expected=recorded?mrsBasicProjection(recorded.text,basic):old;
   if(expected!==''){
    fail(dom.option?dom.value===(dom.option.label===expected):dom.value===expected,'PC_GENERIC_BASELINE_VALUE_CHANGED');
    if(!includeRecorded||!recorded)return {preserved:true,bindingSha256:draftManifestHash(basic)};
   }
   const binding={name:basic.name,basic,...((basic.options&&!dom.option||basic.mode==='address')?{search:true}:{})};
   return {binding,meta:{...raw,name:dom.option?.label??basic.label,context:basic.scopes.map(scope=>scope.title).join(' > '),state:dom.value,
    role:dom.option?'radio':basic.options||basic.mode==='address'?'combobox':raw.role,
    ...(basic.options&&!dom.option?{options:basic.options.map(o=>({label:o.label,disabled:false}))}:{})}};
  }
  if(raw.type==='file'){
   let binding,field;
   if(target.step==='1'){
    const photo=mrsPhotoBinding(state.before.config);
    const matched=await handle.evaluate((e,b)=>{const root=e.getRootNode(),g=[...root.querySelectorAll('[id]')].filter(x=>x.id===String(b.groupSn));
     return g.length===1&&g[0].contains(e)&&g[0].querySelectorAll('input[type="file"]').length===1;},photo);
    if(matched){field={kind:'FILE',label:'증명사진',filePurpose:'PHOTO'};binding={...photo,name:photo.path.join('.'),photo:true,field};}
   }else if(target.step==='2'){
    const purposes=[['TRANSCRIPT',/성적증명/],['GRADUATION',/졸업증명/]].filter(([,pattern])=>pattern.test(raw.name));
    if(purposes.length===1){field={kind:'FILE',label:raw.name,filePurpose:purposes[0][0]};const b=mrsFileBinding(state.before.config,field);binding={...b,name:b.path.join('.'),field};}
   }
   if(binding){fail(!at(before,binding.path),'PC_GENERIC_EXISTING_FILE_REQUIRES_REVIEW');
    if(!binding.photo)return fileDescription(handle,{...raw,name:field.label},binding,includeRecorded);
    return {binding,meta:{...raw,name:field.label,...(binding.photo?{accept:['image/png','image/jpeg']}:{})}};}
  }
  return {meta:raw};
 }
 async function read(t){
  if(t.protocolBinding.field?.kind==='FILE'&&!t.protocolBinding.photo){
   return (await fileDescription(t.handle,t.meta,t.protocolBinding,true)).meta;
  }
  if(t.protocolBinding.complex)return {...t.meta,state:await readGenericMrsComplex(page,t)};
  if(t.protocolBinding.basic)return {...t.meta,state:t.protocolBinding.basic.mode==='address'?
   await readMrsAddress(page,t.protocolBinding.basic,state.addressSelections?.[t.protocolBinding.name]):(await readMrsBasicTarget(t)).value};
  if(t.protocolBinding.photo){const upload=state.uploads[t.protocolBinding.name];fail(upload,'PC_GENERIC_PROTOCOL_UPLOAD_UNCONFIRMED');
   // 업로드 뒤 사이트가 사진을 받아 칸에 보여 주기까지 5초보다 오래 걸릴 수 있다(2026-11-13 윈스, 자른 사진). 20초까지 기다린다.
   let visible=false;const until=Date.now()+20000;
   while(!visible&&Date.now()<until){const group=await page.locator(`[id="${t.protocolBinding.groupSn}"]`).elementHandle();
    try{visible=group&&(await group.evaluate(mrsPhotoSurface))?.empty===false;}finally{await group?.dispose();}
    if(!visible)await wait(100);
   }
   if(!visible){
    // 진단: 사진 칸의 표시 구조만 남긴다(이미지 주소·사진 내용 제외).
    const group=await page.locator(`[id="${t.protocolBinding.groupSn}"]`).elementHandle().catch(()=>null);
    state.photoDisplayCheck={at:Date.now(),...await group?.evaluate(root=>({images:root.querySelectorAll('img').length,
     directImages:[...root.querySelectorAll('[tabindex="0"]')].filter(box=>box.querySelector(':scope > img')).length,
     fileInputs:root.querySelectorAll('input[type="file"]').length,unregister:!!root.querySelector('#resume-picture-unregister-button'),
     focusBoxes:root.querySelectorAll('[tabindex="0"]').length})).catch(()=>({unreadable:true}))??{missingGroup:true}};
    await group?.dispose();await persist('protocol_photo_display_unconfirmed').catch(()=>{});
   }
   fail(visible,'PC_GENERIC_PROTOCOL_UPLOAD_UNCONFIRMED');
   return {...t.meta,state:[{name:upload.name,sizeBytes:upload.size,mimeType:upload.mimeType}]};
  }
  return t.handle.evaluate(describeGenericElement);
 }
 async function canCheck(t,material){
  if(t.protocolBinding.complex){const b=t.protocolBinding;await assertPage();
   fail(b.option?.label===material.text&&!state.fields[b.name]&&mrsComplexStored(at(before,b.name.split('.')),b.complex)==='');
   return await readGenericMrsComplex(page,t)===t.meta.state;}
  await assertPage();const b=t.protocolBinding.basic;fail(b&&material.text===t.meta.name&&material.boolean===undefined);
  fail(mrsBasicStored(at(before,b.path),b)===''&&!state.fields[b.name],'PC_GENERIC_EXISTING_VALUE_REQUIRES_REVIEW');
  return (await readMrsBasicTarget(t)).value===t.meta.state;
 }
 async function selection(t,text){const value=t.protocolBinding.complex?await readGenericMrsComplex(page,t):t.protocolBinding.basic.mode==='address'?
  await readMrsAddress(page,t.protocolBinding.basic,state.addressSelections?.[t.protocolBinding.name]):(await readMrsBasicTarget(t)).value;
  return value===text?{labelVerified:true,serverCodeVerified:false}:null;}
 async function prepare({snapshot,target:t,material,uploadMaterials,payloads,plan,evidence}){
  await assertPage();evidence.mrs=true;
  // 임시저장·다음으로 분류되지 않은 클릭이 단계 저장 요청을 보내면 어떤 제어였는지(공개 화면의 종류·이름만) 남긴다.
  if(plan.operation==='click')evidence.mrsClick={tag:t?.meta?.tag??null,type:t?.meta?.type??null,role:t?.meta?.role??null,name:String(t?.meta?.name??'').slice(0,40),repeat:!!t?.protocolBinding?.repeat};
  fail(!state.recovery||!isForward(t),'PC_GENERIC_RECOVERY_USE_DRAFT_SAVE');
  if(state.recovery)await verifyRecoveryDraft(snapshot,plan.action);
  if(plan.operation==='click'&&isForward(t)&&!Object.keys(state.fields).length&&!Object.keys(state.uploads).length&&!state.repeatedRows?.length){
   // 변경 없는 단계의 다음/탭도 사이트에서 PUT을 보내므로 저장을 반복하지 않는다.
   // 실제 단계 목록·현재 설정 sn을 맞춘 뒤 같은 지원서의 다음 읽기 주소만 연다.
   fail([...snapshot.targets.values()].every(row=>!['input','textarea','select'].includes(row.meta.tag)&&!row.meta.editable||row.meta.readonly||
    row.meta.state===''||row.meta.state===false||row.meta.type==='file'&&!row.meta.state.length),'PC_GENERIC_MRS_UNSAVED_STAGE');
   fail(same(await readMrsState(page,target),state.before),'PC_GENERIC_BASELINE_SERVER_CHANGED');
   const steps=await stageButtons(),index=Number(target.step)-1,next=steps[index+1];
   fail(steps[index]?.sn===String(state.before.config.item.sn)&&next&&!next.disabled&&/^[1-9][0-9]*$/.test(next.sn)&&
    !steps.some((row,i)=>i!==index+1&&row.sn===next.sn),'PC_GENERIC_MRS_STEP_AMBIGUOUS');
   const url=new URL(target.pageUrl);url.searchParams.set('step',String(Number(target.step)+1));
   t.readOnlyStage={from:target.pageUrl,to:url.href,nextSn:next.sn,stepsSha256:genericPlanDigest(steps),baselineSha256:genericPlanDigest(state.before)};
   evidence.mrsReadOnlyStage=true;return;
  }
  if(t.protocolBinding?.repeat){fail(plan.operation==='click');repeats.set(plan.operationId,await prepareGenericMrsRepeat(page,t));}
  if(t.protocolBinding?.basic?.options)fail(material?.text&&t.protocolBinding.basic.options.filter(o=>o.label===material.text).length===1);
  if(plan.operation==='upload'&&!plan.alreadyMatched){
   fail(t.protocolBinding?.field?.kind==='FILE'&&uploadMaterials.length===1&&payloads.length===1,'PC_GENERIC_PROTOCOL_FILE_UNSUPPORTED');
   fail(!state.uploads[t.protocolBinding.name]&&payloads[0].buffer.length<=10485760,'PC_GENERIC_EXISTING_FILE_REQUIRES_REVIEW');
   transfers.set(plan.operationId,{binding:t.protocolBinding,material,bytes:payloads[0].buffer});
   evidence.mrsPhotoOriginal=t.protocolBinding.photo===true;
  }
  if(plan.operation==='click'&&(GENERIC_DRAFT.test(t.meta.name)||isStepSave(t))){
   if(isStepSave(t))fail(await page.getByRole('button',{name:'다음',exact:true}).count()===1,'PC_GENERIC_MRS_STEP_AMBIGUOUS');
   fail(same(await readMrsState(page,target),state.before),'PC_GENERIC_BASELINE_SERVER_CHANGED');evidence.mrsDraft=true;
  }
 }
 async function dispatchClick(t,beforeNavigate){
  if(!t.readOnlyStage)return null;
  await assertPage();const nav=t.readOnlyStage;
  fail(isForward(t)&&!Object.keys(state.fields).length&&!Object.keys(state.uploads).length&&!state.repeatedRows?.length&&
   nav.stepsSha256===genericPlanDigest(await stageButtons())&&nav.baselineSha256===genericPlanDigest(await readMrsState(page,target)),
   'PC_GENERIC_MRS_UNSAVED_STAGE');
  await beforeNavigate?.();
  readOnlyNavigation=nav;
  try{await navigateSavedInputStage(page,nav,assertCurrent);}
  catch(error){readOnlyNavigation=null;throw error;}
  await assertCurrent();fail(page.url()===nav.to,'PC_GENERIC_MRS_STEP_CHANGED');
  return {adapter:GENERIC_MRS_ADAPTER,mode:'saved_stage_read_only',...nav};
 }
 async function advanceReadOnly(receipt){
  const nav=receipt.readOnlyStepNavigation,next=genericMrsTarget(page.url());
  fail(nav?.adapter===GENERIC_MRS_ADAPTER&&nav.mode==='saved_stage_read_only'&&nav.from===target.pageUrl&&nav.to===next?.pageUrl&&
   next.notice===target.notice&&Number(next.step)===Number(target.step)+1&&receipt.network?.writeRequests===0&&
   receipt.network.requestHashes?.length===0&&!Object.keys(state.fields).length&&!Object.keys(state.uploads).length,
   'PC_GENERIC_MRS_STEP_CHANGED');
  const fresh=await readMrsState(page,next);
  fail(String(fresh.config.item.sn)===nav.nextSn&&same(fresh.principal,state.before.principal),'PC_GENERIC_MRS_STEP_CHANGED');
  journal.navigationSteps??=[];journal.navigationSteps.push({operationId:receipt.operationId,...nav,writeRequests:0});
  journal.protocol={adapter:GENERIC_MRS_ADAPTER,target:next,before:fresh,fields:{},uploads:{}};
  readOnlyNavigation=null;
  await persist('protocol_saved_stage_opened');
 }
 /** 이 규약이 직접 확인·기록하는 요청(첨부 업로드·임시저장). '제출만 막기'에서도 규약 확인을 거쳐야 업로드를 기록한다. */
 function ownsRequest(request){
  try{const url=request.url();return url.startsWith(`${MRS_API}/applicant/v1/attach-file/upload/`)||!!target.saveUrl&&url===target.saveUrl;}catch{return false;}
 }
 async function verifyRequest({request,plan,evidence}){
  if(!evidence.mrs)return null;
  const row=transfers.get(plan.operationId),endpoint=row?`${MRS_API}/applicant/v1/attach-file/upload/resume?systemResumeItemSn=${row.binding.systemItem}`:null;
  if(request.url()!==endpoint&&request.url()!==target.saveUrl)return null;
  await assertPage();fail(!request.redirectedFrom()&&!request.isNavigationRequest()&&request.frame()===page.mainFrame());
  if(request.url()===endpoint){
   fail(request.method()==='POST'&&!row.dispatched&&!row.prepared,'PC_GENERIC_PROTOCOL_REQUEST_REPEATED');
   const original=request.postDataBuffer(),type=request.headers()['content-type'];
   let body=original,contentType=type;
   // 4:5가 아닌 원본이면 사이트가 4:5로 자른 사진을 그대로 보낸다(cropped). 보내기 직전 검사도 그에 맞춘다.
   if(row.binding.photo){let cropped;
    try{({body,contentType,cropped}=await mrsOriginalPhotoMultipart(original,type,row.material.file,row.bytes));}
    catch(error){
     // 사진 업로드를 거절한 이유를 남긴다. 사진 내용은 남기지 않고 형식·크기·이름 일치 여부만 기록한다.
     state.photoUploadRejection={code:/^PC_[A-Z_]+$/.test(error?.message??'')?error.message:'PC_MRS_PHOTO_UNCONFIRMED',...await describeMrsPhotoMultipart(original,type,row.material.file),at:Date.now()};
     await persist('protocol_photo_upload_rejected').catch(()=>{});throw error;
    }
    row.cropped=cropped===true;}
   else await verifyMrsMultipart(body,type,row.material.file,row.bytes);
   const outbound={method:()=>request.method(),url:()=>request.url(),headers:()=>({'content-type':contentType}),postDataBuffer:()=>body};
   const proof=genericMrsRequestProof(outbound,plan,{stage:'upload_file',binding:row.binding,material:row.material});row.prepared=true;
   if(row.binding.photo){proof.replacementBody=body;proof.replacementContentType=contentType;proof.originalBodySha256=genericHash(original);}
   return proof;
  }
  if(!evidence.mrsDraft){state.unclassifiedSaveClick={...(evidence.mrsClick??{}),method:request.method(),at:Date.now()};await persist('protocol_unclassified_save_blocked');}
  fail(evidence.mrsDraft&&request.method()==='PUT'&&/^application\/json(?:;|$)/i.test(request.headers()['content-type']??''));
  const body=request.postDataBuffer();fail(Buffer.isBuffer(body)&&body.length<2000000);
  state.unverifiedDraft={bodyBase64:body.toString('base64'),bodySha256:genericHash(body),writeAuthorized:false};
  await persist('protocol_draft_validation_pending');
  const rows=Object.values(state.fields),targets=new Map(),receipts=[];
  for(const row of rows){const b=row.binding;
   targets.set(b.name,{field:b.field??{kind:'TEXT',label:b.basic?.label??b.label,maxLength:b.complex?.maxLength??null},meta:{platformBinding:{platform:'mrs2',name:b.name,...(b.question?{minLength:b.question.minLength}:{})}},
    ...(b.basic?{mrsBasic:b.basic}:{}),...(state.addressSelections?.[b.name]?{mrsAddress:state.addressSelections[b.name]}:{}),
    ...(b.complex?{mrsComplex:b.complex}:{}),state:{value:row.text}});
   receipts.push({fieldRef:b.name,inputVerified:true,persisted:false,submissionAuthorized:false,sha256:row.projectedSha256??row.sourceSha256});
  }
  const draft=buildMrsDraftPlan({target,before:state.before,body,snapshot:{targets},receipts,
   proofFor:hash=>Object.values(state.uploads).find(u=>u.sha256===hash),
   siteDefaults:state.recovery?.accepted?state.recovery.initialDefaults:{},
   userPaths:Object.values(state.userFields??{}).map(row=>row.path),approvedTexts:state.unboundTexts??[]});
  state.draft={before:draft.before,after:draft.after,fields:draft.private.fields,assignedRows:draft.private.assignedRows,
   unverifiedSiteDefaults:draft.private.siteDefaults,
   bodySha256:genericHash(body),preservedBaselineSha256:draftManifestHash(state.before),originalPreserved:true,submissionAuthorized:false};
  await persist('protocol_draft_verified');
  return genericMrsRequestProof(request,plan,{stage:'draft_save',binding:draft.private.fields,materials:rows.map(r=>({sha256:r.sourceSha256})),
   extra:{principalSha256:draft.before.principalSha256,beforeFormSha256:draft.before.formSha256,afterFormSha256:draft.after.formSha256,
    ...(state.recovery?{recovery:state.recovery.evidence,currentDomVerified:state.recovery.currentDomVerified===true}:{})}});
 }
 async function dispatchAuthorized({route,request,plan,verified}){
  if(verified?.proof.protocol?.adapter!==GENERIC_MRS_ADAPTER||verified.proof.protocol.stage!=='upload_file')return false;
  const row=transfers.get(plan.operationId);fail(row&&!row.dispatched&&row.prepared);await assertPage();row.dispatched=true;
  await persist('protocol_upload_dispatched');
  try{
   const options={maxRedirects:0,timeout:20000};
   if(row.binding.photo){fail(Buffer.isBuffer(verified.replacementBody)&&verified.originalBodySha256===genericHash(request.postDataBuffer()));
    // 사이트가 자른 사진은 승인 원본과 바이트가 다르다. 같은 이름의 4:5 JPEG 한 개인지 다시 확인한다(2026-11-13 자동 자르기).
    if(row.cropped)await mrsOriginalPhotoMultipart(verified.replacementBody,verified.replacementContentType,row.material.file,row.bytes);
    else await verifyMrsMultipart(verified.replacementBody,verified.replacementContentType,row.material.file,row.bytes);
    options.postData=verified.replacementBody;options.headers={...request.headers(),'content-type':verified.replacementContentType};delete options.headers['content-length'];}
   const response=await route.fetch(options);fail(response.ok(),'PC_GENERIC_PROTOCOL_UPLOAD_FAILED');
   const raw=await response.body();fail(raw.length<64000);const result=JSON.parse(raw.toString());
   fail(typeof result.fileUid==='string'&&result.fileUid.length>0&&result.fileUid.length<500&&result.originalFileName===row.material.file.name,
    'PC_GENERIC_PROTOCOL_UPLOAD_UNCONFIRMED');
   state.uploads[row.binding.name]={uid:result.fileUid,name:result.originalFileName,size:row.bytes.length,sha256:row.material.sha256,
    mimeType:row.material.file.mimeType,systemItem:row.binding.systemItem,...(row.cropped?{siteCropped:true}:{})};row.uploaded=true;
   await persist('protocol_upload_verified');await route.fulfill({response,body:raw});return true;
  }finally{verified.replacementBody?.fill(0);}
 }
 async function upload(t,material,payloads,check){
  fail(t.protocolBinding.photo&&payloads.length===1);
  const handle=await page.locator(`[id="${t.protocolBinding.groupSn}"]`).elementHandle();fail(handle);
  let recovery;
  try{
   const rows=[...transfers.values()].filter(row=>row.binding.name===t.protocolBinding.name&&row.material.sha256===material.sha256);
   fail(rows.length===1);const row=rows[0];
   const proof=await recoverPhoto?.({target,before:state.before,binding:t.protocolBinding,material});
   if(proof){
    fail(typeof assertPublicUrl==='function','PC_UPLOAD_RECOVERY_REQUIRES_REVIEW');
    recovery=await attachMrsTransfer(page,{file:material.file,bytes:payloads[0].buffer,check,systemItem:117,recoveredProof:proof,
     allowRecoveryFile:async url=>{await assertPublicUrl(url);await check();recoveryReadUrls.add(url);return()=>recoveryReadUrls.delete(url);},
     record:async saved=>{state.uploads[row.binding.name]=saved;row.uploaded=true;row.reusedReference=true;await persist('protocol_upload_reference_reused');}});
   }
   await applyMrsPhoto(page,{handle},material.file,payloads[0].buffer,check);
   if(recovery)await recovery.verify();row.inputSourceSha256=material.sha256;
  }finally{await recovery?.close();await handle.dispose();}
 }
 async function uploaded(plan){const row=transfers.get(plan.operationId);if(!row)return null;
  const until=Date.now()+22000;while(!row.uploaded&&Date.now()<until){
   if(!row.binding.photo)await confirmMrsSmallUpload(page,row,assertPage);
   await wait(50);
  }
  fail(row.uploaded,'PC_GENERIC_PROTOCOL_UPLOAD_UNCONFIRMED');
  return {referenceSha256:genericPlanDigest({uid:state.uploads[row.binding.name].uid}),sourceSha256:row.material.sha256,
   ...(!row.binding.photo?{multipartSourceSha256:row.material.sha256}:{}),
   ...(row.reusedReference?{reusedReference:true,externalUploadRequests:0}:{}),
   ...(row.binding.photo?{inputSourceSha256:row.inputSourceSha256}: {})};
 }
 async function record(snapshot,receipt,material){const t=snapshot.targets.get(receipt.elementRef);
  if(t?.protocolBinding?.repeat){const proof=repeats.get(receipt.operationId);fail(proof&&receipt.writeAttempted);
   try{await proof.verify();state.repeatedRows??=[];state.repeatedRows.push({operationId:receipt.operationId,...t.protocolBinding.repeat});await persist('protocol_row_added');}
   finally{await proof.close();repeats.delete(receipt.operationId);}return;}
  // 규약에 묶이지 않은 일반 칸(윈스 URL 주소 등)에 넣고 확인한 승인 원문은 저장 본문 대조에서 승인된 값으로 인정한다.
  if(receipt.verified&&t&&!t.protocolBinding&&material&&material.kind!=='file'&&typeof material.text==='string'&&material.text){
   state.unboundTexts??=[];if(!state.unboundTexts.includes(material.text)&&state.unboundTexts.length<50){state.unboundTexts.push(material.text);await persist('protocol_unbound_input_recorded');}
  }
  if(!receipt.verified||!t?.protocolBinding||!material)return;
  const b=t.protocolBinding;state.fields[b.name]={binding:b,operationId:receipt.operationId,materialRef:material.materialRef,
   sourceSha256:material.sha256,text:material.text??null,file:material.kind==='file',
   // 선택지 대응표로 고른 칸은 넣은 글자(예: '남')가 승인 원문('남성')과 다르다. 저장 본문 대조에는 넣은 글자의 해시를 쓴다.
   ...(material.kind!=='file'&&typeof material.text==='string'&&typeof material.boolean!=='boolean'&&genericHash(material.text)!==material.sha256?
    {projectedSha256:genericHash(material.text)}:{})};
  await persist('protocol_field_acknowledged');
 }
 async function dispatchSessionMaintenance({route,request}){
  // 공식 양식의 본문 없는 인증 유지 요청만 전달한다. 기존 인증 헤더·쿠키는 읽거나 바꾸지 않는다.
  const refreshUrl=new URL(request.url());
  const jwtReissue=request.url()===MRS_API+'/applicant/auth/v1/token/re-issue';
  const scopedToken=refreshUrl.origin===MRS_ORIGIN&&refreshUrl.pathname==='/jobflex-auth/v1/applicant/token'&&
   [...refreshUrl.searchParams].length===1&&refreshUrl.searchParams.get('scope')==='write';
  if(!jwtReissue&&!scopedToken&&![MRS_ORIGIN+'/app/applicant/v2/keepLogin',MRS_ORIGIN+'/jobflex-auth/v1/applicant/token'].includes(request.url()))return false;
  fail(request.method()==='POST'&&!request.postData()&&!request.redirectedFrom()&&!request.isNavigationRequest()&&
   request.frame()===page.mainFrame()&&(!jwtReissue||['fetch','xhr'].includes(request.resourceType())),'PC_LOGIN_REFRESH_CHANGED');await assertCurrent();
  // 읽기 이동 중 다음 단계의 부팅도 인증 유지를 요청한다. 확인된 주소만 같은 지원서에서 허용한다.
  // 업로드·저장·다른 공고의 주소 검사에는 이 예외를 적용하지 않는다.
  fail(page.url()===target.pageUrl||readOnlyNavigation&&page.url()===readOnlyNavigation.to,'PC_LOGIN_REFRESH_CHANGED');
  const endpoint=jwtReissue?'jwt_reissue':refreshUrl.pathname.endsWith('/keepLogin')?'keep_login':scopedToken?'write_token':'token';
  let response;
  try{response=await route.fetch({maxRedirects:0,timeout:15000});}
  catch{state.sessionRefreshAttempts=[...(state.sessionRefreshAttempts??[]),{endpoint,status:null,at:Date.now()}].slice(-20);
   await persist('protocol_session_refresh_unavailable');throw Error('PC_SESSION_REFRESH_UNAVAILABLE');}
  const status=response.status();
  state.sessionRefreshAttempts=[...(state.sessionRefreshAttempts??[]),{endpoint,status,at:Date.now()}].slice(-20);
  await persist(response.ok()?'protocol_session_refreshed':'protocol_session_refresh_unavailable');
  // 현재 공식 웹은 선택적인 write 토큰 조회의 401을 자체 처리하고 기존 인증 경로를 판단한다.
  // 원래 401을 그대로 돌려준다. 성공 응답으로 바꾸거나 지원서 쓰기 권한을 추가하지 않는다.
  // 실제 keepLogin/업로드/저장의 인증 실패는 각각의 검증에서 계속 거절한다.
  if(scopedToken&&status===401){await route.fulfill({response});return true;}
  fail(response.ok(),status===401||status===403?'PC_LOGIN_EXPIRED':'PC_SESSION_REFRESH_UNAVAILABLE');
  state.sessionRefreshRequests=(state.sessionRefreshRequests??0)+1;await route.fulfill({response});return true;
 }
 async function advance(readback,receipt){
  await assertCurrent();const next=genericMrsTarget(page.url());
  fail(receipt.stepSaveRequested===true&&state.draft&&readback?.schemaVersion==='mrs-step-readback.v1'&&readback.status==='verified'&&
   readback.freshContext===true&&readback.writeRequests===0&&readback.pageUrlSha256===genericHash(target.pageUrl)&&
   readback.manifestSha256===genericPlanDigest(state.draft.after)&&genericPlanDigest(readback.manifest)===readback.manifestSha256&&
   receipt.network?.writeRequests===1&&receipt.network.requestHashes?.length===1&&
   receipt.network.requestHashes.every(r=>r.responseReceived&&r.httpStatus>=200&&r.httpStatus<300&&r.bodySha256===state.draft.bodySha256),
   'PC_GENERIC_MRS_STEP_SAVE_UNCONFIRMED');
  fail(next&&next.notice===target.notice&&Number(next.step)===Number(target.step)+1,'PC_GENERIC_MRS_STEP_CHANGED');
  state.readbackConfirmed={operationId:receipt.operationId,readbackSha256:genericPlanDigest(readback)};
  journal.protocolSteps??={};fail(!journal.protocolSteps[target.pageUrl],'PC_GENERIC_MRS_STEP_REPEATED');
  journal.protocolSteps[target.pageUrl]=state;delete journal.protocol;await persist('protocol_step_saved');
 }
 /**
  * 주소는 들어갔는데 종류를 고르지 않은 URL 줄을 처리한다(2026-11-14 윈스: 종류가 비면 다음 단계로 넘어가지 않는다).
  * 실행기가 넣은 승인 주소의 호스트가 잘 알려진 서비스면 그 종류를 고른다. 그 밖에는 추측하지 않고 말풍선에 물을 항목으로 돌려준다.
  */
 const linkKindTried=new Set();
 async function pendingChoices(){
  if(target.step!=='1')return [];
  const items=[];
  for(const row of await pendingMrsLinkKinds(page)){
   const known=(state.unboundTexts??[]).includes(row.url)?mrsKnownLinkKind(row.url):null;
   if(known&&!linkKindTried.has(row.index)){linkKindTried.add(row.index);if(await chooseMrsLinkKind(page,row.index,known))continue;}
   items.push({fieldKey:'mrs-link-kind-'+row.index,label:'URL 종류'+(row.index?' '+(row.index+1):''),required:true,kind:'select',options:[...MRS_LINK_KINDS],
    context:'기본정보의 URL 항목',hint:'넣은 URL 주소가 어떤 종류인지 골라 주세요',reason:'missing'});
  }
  return items;
 }
 /** 말풍선에서 사용자가 고른 URL 종류를 넣는다. 돌려주는 값: 넣었으면 true. */
 async function applyChoice(fieldKey,text){
  const matched=/^mrs-link-kind-(0|[1-9][0-9]?)$/.exec(fieldKey??'');
  return !!matched&&chooseMrsLinkKind(page,Number(matched[1]),text);
 }
 /** 사용자가 말풍선으로 직접 넣은 칸. 저장 본문 대조에서 이 칸의 변경은 사용자 입력으로 인정한다. */
 async function recordUserInput(t){const b=t?.protocolBinding;if(!b?.name)return;
  state.userFields??={};state.userFields[b.name]={path:b.basic?.path??b.name.split('.')};await persist('protocol_user_input_recorded');}
 return {adapter:GENERIC_MRS_ADAPTER,readOrigins:[MRS_API],state,describe,read,canCheck,selection,prepare,verifyRequest,ownsRequest,recordUserInput,pendingChoices,applyChoice,dispatchAuthorized,dispatchSessionMaintenance,upload,uploaded,record,isStepSave,advance,dispatchClick,advanceReadOnly,restoreRecovery,allowRecoveryRead,recoveryActionAllowed,verifyRecoveryDraft,
  recoverySummary:()=>state.recovery?{version:state.recovery.evidence.version,priorJobId:state.recovery.evidence.priorJobId,
   recoverySha256:genericPlanDigest(state.recovery.evidence),restoredFields:state.recovery.entries.filter(e=>!e.file).length,
   restoredFiles:state.recovery.entries.filter(e=>e.file).length,domInputs:state.recovery.entries.filter(e=>!e.file).length,
   fileTransfers:0,currentDomVerified:state.recovery.currentDomVerified}:null,
  recoveryExpectations:operationId=>genericMrsRecoveryExpectations(state.recovery,target,operationId),
  failed:async(plan,error)=>{const row=transfers.get(plan.operationId);
   if(error.message!=='PC_GENERIC_PROTOCOL_UPLOAD_UNCONFIRMED'||!row)return;
   if(row.prepared&&row.dispatched&&row.uploaded&&!row.binding.photo){
    state.completedUploadFailures??={};state.completedUploadFailures[plan.operationId]={binding:row.binding,materialRef:row.material.materialRef,
     sourceSha256:row.material.sha256,prepared:true,dispatched:true,uploaded:true};await persist('protocol_completed_upload_needs_display_recheck');return;
   }
   if(row.prepared||row.dispatched||row.uploaded)return;
   state.untransferredUploads??={};state.untransferredUploads[plan.operationId]={binding:row.binding,materialRef:row.material.materialRef,
    sourceSha256:row.material.sha256,prepared:false,dispatched:false,uploaded:false};await persist('protocol_upload_not_dispatched');},
  verifyRetainedFile:async(t,expected)=>{
   const upload=state.uploads[t.protocolBinding?.name];if(!upload||upload.sha256!==expected.sourceSha256)return null;
   await assertPage();const shown=await read(t);fail(genericDigest(shown.state)===expected.stateSha256,'PC_GENERIC_RESUME_FILE_CHANGED');
   const urls=[];try{const result=await readMrsFileBytes(page,upload,async url=>{await assertPublicUrl(url);await assertPage();recoveryReadUrls.add(url);urls.push(url);});
    fail(result.status==='bytes_match','PC_GENERIC_RESUME_FILE_CHANGED');return shown.state.map(f=>({...f,sha256:upload.sha256}));
   }finally{for(const url of urls)recoveryReadUrls.delete(url);}
  },
  allowProtocolRead:request=>['GET','OPTIONS'].includes(request.method())&&recoveryReadUrls.has(request.url())||
   addressLookupSource!==null&&matchesMrsAddressLookup(request,addressLookupSource)||matchesMrsSearchLookup(request,searchLookupSource)||
   recentSearchLookup!==null&&Date.now()<recentSearchLookup.until&&matchesMrsSearchLookup(request,recentSearchLookup),
  // 공개 선택지가 연결된 제어는 승인 자료를 조회하는 select로 실행한다.
  // 단순 click은 자료 없이 포털 옵션을 열어 원문 대조를 건너뛸 수 있다.
  requiredAction:t=>t?.meta.role==='combobox'&&(t.protocolBinding?.basic?.options?.length||t.protocolBinding?.basic?.mode==='address')?'select':null,
  additionalHandles:(frame,selector)=>frame===page.mainFrame()&&complexCatalog.length?genericMrsRepeatHandles(frame,complexCatalog,selector):[],
  groupLabel:t=>t.protocolBinding?.complex?t.protocolBinding.rowIdentity.title:null,
  addBelongsTo:(t,add)=>t.protocolBinding?.complex&&add.protocolBinding?.repeat?
    !add.protocolBinding.repeat.nested&&t.protocolBinding.rowIdentity.sn===add.protocolBinding.repeat.sn:null,
  owner:t=>t.protocolBinding?.complex?genericMrsComplexOwner(page,t):null,
  // 검색 선택 뒤 행이 다시 그려져도 같은 행의 칸을 같은 이력 묶음으로 본다. 공개 양식의 묶음 번호와 저장 순서만 쓴다(전공 하위 행 제외).
  scopeIdentity:t=>{const b=t?.protocolBinding;
   return b?.complex&&b.rowIdentity&&b.complex.mode!=='major'&&!Number.isInteger(b.complex.majorIndex)&&Number.isInteger(b.rowIdentity.index)?
    'mrs-row:'+b.rowIdentity.sn+':'+b.rowIdentity.index:null;},
  restoreRetained:async(previous,expected)=>{
   const b=expected?.protocol?.binding;
   if(!b?.complex||!['school','company','major','catalog'].includes(b.complex.mode))return null;
   const saved=state.fields[b.name];
   fail(expected.protocol.adapter===GENERIC_MRS_ADAPTER&&saved&&same(saved.binding,b)&&saved.sourceSha256===expected.sourceSha256,
    'PC_GENERIC_RESUME_PROTOCOL_CHANGED');
   await assertPage();const value=await readRetainedMrsComplex(page,previous.handle,b);
   fail(genericDigest(value)===expected.stateSha256,'PC_GENERIC_RESUME_VALUE_CHANGED');
   return {binding:b,meta:{...previous.meta,...expected.surface,state:value}};
  },
  canSelect:async t=>{const b=t.protocolBinding;if(!b.complex||b.complex.mode!=='dropdown')return false;
   await assertPage();return !state.fields[b.name]&&mrsComplexStored(at(before,b.name.split('.')),b.complex)===''&&await readGenericMrsComplex(page,t)===t.meta.state;},
  allowImplicitDecimalStep:t=>t.protocolBinding?.complex?.mode==='number',
  validateMaterial:(t,material)=>verifyMrsMaterial(state,t,material),
  exhaustedAddControls:(snapshot,materials,acknowledged)=>exhaustedMrsMajorAdds(state,snapshot,materials,acknowledged),
  // 승인 이력 수만큼 행이 이미 있는 묶음의 추가 제어(구분에 묶음이 하나뿐일 때만). 묶음 관찰의 근거라 화면 관찰에서는 빼지 않고 누르는 것만 막는다.
  cappedRecordAdds:(snapshot,materials)=>[...snapshot.targets].filter(([,t])=>{const repeat=t.protocolBinding?.repeat;
    if(!repeat||repeat.nested)return false;
    // 성적 인증이 필요해 행을 지운 묶음에는 이 작업에서 행을 다시 만들지 않는다.
    if((state.certificationOnly??[]).includes(complexCatalog.find(g=>String(g.sn)===String(repeat.sn))?.path))return true;
    // 승인 이력이 하나도 없는 구분(해외경험 등)에는 넣을 값이 없으므로 빈 행을 만들지 않는다. 빈 행은 저장된 단계의 읽기 전용 이동도 막는다.
    if(!MRS_PROFILE_SECTIONS.includes(repeat.scope)){
     // 학력은 고등학교·대학교·대학원 묶음이 따로 있다. 승인 학력의 학위로 구분이 모두 가려지면, 그 구분의 이력 수까지만 행을 만든다
     // (2026-11-14 윈스: 대학교 이력 하나뿐인데 '고등학교 추가'를 누르고 대학교 이름을 고등학교 검색 칸에 넣으려 했다).
     const level=MRS_EDUCATION_GROUPS[complexCatalog.find(g=>String(g.sn)===String(repeat.sn))?.path];
     if(level){const levels=[...mrsEducationLevels(materials).values()];
      if(levels.length&&levels.every(Boolean))return levels.filter(value=>value===level).length<=repeat.count;}
     return !materials.some(m=>m.kind==='profile'&&typeof m.label==='string'&&m.label.startsWith(repeat.scope+' · '));
    }
    // 한 구분에 묶음이 여럿이면(어학: 공인시험·어학능력) 승인 이력과 연결된 묶음만 이력 수까지 허용하고, 나머지 묶음에는 행을 만들지 않는다.
    const group=complexCatalog.find(g=>String(g.sn)===String(repeat.sn));
    if(complexCatalog.filter(g=>g.scope===repeat.scope).length!==1){if(!group)return false;if(!mrsProfileGroupMapped(group.path))return true;}
    return new Set(materials.filter(m=>m.kind==='profile'&&m.sourceRecordRef&&typeof m.label==='string'&&
     m.label.startsWith(repeat.scope+' · ')).map(m=>m.sourceRecordRef)).size<=repeat.count;}).map(([ref])=>ref),
  fieldHint:t=>t?.protocolBinding?.complex?mrsProfileFieldHint(t.protocolBinding.name):null,
  // '이전' 버튼과 상단 단계 탭도 사이트에서 단계 저장 요청을 보내지만 임시저장·다음처럼 검증하지 않는다(이전은 2026-11-12 실제 차단에서 확인).
  // 누르기 전에 그런 이동 제어인지 알려 준다.
  stepTab:async t=>{
   return t?.meta?.tag!=='button'?false:t.meta.type==='button'&&String(t.meta.name??'').trim()==='이전'||
   await t.handle.evaluate(e=>e.matches('nav button[data-testid="resume-form-stepper-item"][data-step-sn]')).catch(()=>false);},
  // 시험을 고르면 화면이 채우는 만점기준처럼, 승인 선택에서 사이트가 파생한 칸. 승인 자료가 없으므로 모델에게 보여 주지 않고 그대로 둔다.
  siteDerivedField:t=>/^languageGroupAnswer\.languageExamAnswers\.\d+\.examScore\.perfectScore$/.test(t?.protocolBinding?.complex?t.protocolBinding.name:''),
  // 이 단계에서 확인한 입력·첨부·새 행이 없으면 임시저장으로 보낼 승인 내용이 없다.
  // 사용자가 말풍선으로 넣은 값만 있는 단계도 저장할 것이 있다(2026-11-14 윈스 4단계: 자기소개서만 입력한 뒤 저장을 막아 모델이 멈췄다).
  nothingToSave:()=>!Object.keys(state.fields).length&&!Object.keys(state.uploads).length&&!state.repeatedRows?.length&&
    !Object.keys(state.userFields??{}).length&&!(state.unboundTexts??[]).length,
  // 사이트 로그인이 90분 안에 끝나면 화면의 '연장' 제어를 알려 준다(10분에 한 번). 비밀번호·보안문자 로그인은 대신하지 않는다.
  sessionExtensionRef:async snapshot=>{
   if(Date.now()-(state.sessionExtensionAt??0)<600000)return null;
   const expires=Date.parse(await page.evaluate(()=>localStorage.getItem('session-expires')).catch(()=>null)??'');
   if(!Number.isFinite(expires)||expires<=Date.now()||expires-Date.now()>90*60000)return null;
   const hit=[...snapshot.targets].filter(([,t])=>t.meta?.tag==='button'&&t.meta.name?.trim()==='연장');
   if(hit.length!==1)return null;
   state.sessionExtensionAt=Date.now();return hit[0][0];},
  // 승인 이력이 남았는데 그 종류의 행이 화면에 없으면 추가 제어를 알려 준다. 공개 양식의 묶음 범위와 승인 자료의 구분명이 같을 때만 센다.
  pendingRecordAdds:(snapshot,materials,elements)=>{
   const visible=new Set(elements.map(e=>e.ref)),out=[];
   for(const [ref,t] of snapshot.targets){const repeat=t.protocolBinding?.repeat;if(!repeat||repeat.nested||!visible.has(ref))continue;
    const group=complexCatalog.find(g=>String(g.sn)===String(repeat.sn)),saved=group?at(before,group.path.split('.')):null;
    if((state.certificationOnly??[]).includes(group?.path))continue;
    // 학력은 묶음(고등학교·대학교·대학원)마다 그 구분의 승인 이력 수만 센다. 구분 없이 세면 이미 채운 묶음의 추가 단추까지
    // '남은 이력'으로 안내해 모델이 같은 단추만 반복해 누른다(2026-11-14 윈스: 고등학교 추가 8회 반복).
    const level=MRS_EDUCATION_GROUPS[group?.path],levels=level?[...mrsEducationLevels(materials).values()]:[];
    const records=level&&levels.length&&levels.every(Boolean)?levels.filter(value=>value===level).length:
     new Set(materials.filter(m=>m.kind==='profile'&&m.sourceRecordRef&&typeof m.label==='string'&&m.label.startsWith(repeat.scope+' · ')).map(m=>m.sourceRecordRef)).size;
    if(records>Math.max(repeat.count,Array.isArray(saved)?saved.length:0))out.push(ref);}
   return out;},
  inputText:(t,text)=>t.protocolBinding.basic?mrsBasicProjection(text,t.protocolBinding.basic):t.protocolBinding.complex?mrsComplexProjection(text,t.protocolBinding.complex):text,
  reconnect:async t=>{if(!t.protocolBinding?.complex)return false;await reconnectGenericMrsComplex(page,t);return true;},
  fill:async(t,text,check)=>{if(t.protocolBinding.question){await check();await t.handle.fill(text,{timeout:5000});return;}
   return t.protocolBinding.complex?applyComplexWithLookup(t,text,check):fillMrsBasicTarget(t,text,check);},
  select:async(t,text,check)=>{
   if(t.protocolBinding.basic?.mode==='address'){
    const proof=await selectMrsAddress(page,t,text,check,{allowLookup:source=>{fail(addressLookupSource===null);addressLookupSource=source;return()=>{addressLookupSource=null;};}});
    state.addressSelections??={};state.addressSelections[t.protocolBinding.name]=proof;await persist('protocol_address_selected');
    return{labelVerified:true,serverCodeVerified:false};
   }
   return t.protocolBinding.complex?applyComplexWithLookup(t,text,check):selectMrsBasicTarget(page,t,text,check);
  },
  remainingMaterials:materials=>state.recovery?materials.filter(m=>!state.recovery.entries.some(e=>e.materialRef===m.materialRef)):materials,
  expectation:t=>({adapter:GENERIC_MRS_ADAPTER,binding:t.protocolBinding,option:t.protocolBinding.option??t.protocolBinding.basic?.options?.find(o=>o.label===t.meta.name)??null,
   upload:state.uploads[t.protocolBinding.name]??null,addressSelection:state.addressSelections?.[t.protocolBinding.name]??null}),
  verifyReadbackPreservation:(current,url=target.pageUrl)=>{const saved=url===target.pageUrl?state:journal.protocolSteps?.[url];
   fail(saved?.draft,'PC_GENERIC_PROTOCOL_READBACK_CHANGED');
   const actual=mrsDraftManifest(current,saved.target,saved.draft.fields,saved.draft.assignedRows);
   if(same(actual,saved.draft.after))return;
   // 승인한 칸의 값이 다르게 저장됐으면 지금처럼 멈춘다. 승인 칸은 맞고 나머지 양식의 비교값만 다르면 멈추지 않고
   // '확인 필요'로 남긴 뒤 이어간다(ADR-0173). 승인하지 않은 변경은 저장 요청을 보내기 전 검사(buildMrsDraftPlan)가 이미 막는다.
   fail(same(actual.fields,saved.draft.after.fields)&&actual.state===saved.draft.after.state&&actual.targetSha256===saved.draft.after.targetSha256,
     'PC_GENERIC_PROTOCOL_READBACK_CHANGED');
   journal.readbackWarnings??=[];
   if(journal.readbackWarnings.length<20&&!journal.readbackWarnings.some(row=>row.pageUrl===url))
     journal.readbackWarnings.push({pageUrl:url,step:saved.target.step,kind:'unapproved_part_differs_after_save',
       formChanged:actual.formSha256!==saved.draft.after.formSha256,principalChanged:actual.principalSha256!==saved.draft.after.principalSha256});},
  preservation:()=>state.draft?{adapter:GENERIC_MRS_ADAPTER,baselineSha256:state.draft.preservedBaselineSha256,
   principalSha256:state.draft.before.principalSha256,beforeFormSha256:state.draft.before.formSha256,afterFormSha256:state.draft.after.formSha256,
   originalPreserved:true,wholeFormComplete:false}:null};
}
