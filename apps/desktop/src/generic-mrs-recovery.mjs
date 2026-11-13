import {draftManifestHash} from './draft-save-runner.mjs';
import {genericHash,genericPlanDigest,genericRequire} from './generic-action-policy.mjs';
import {confirmedMrsComplex,mrsComplexStored,mrsComplexProjection,captureMrsComplex,
 applyMrsComplex,readMrsComplex,verifyMrsRepeat,mrsRowElements,mrsMajorRows} from './mrs-complex-fields.mjs';
import {setTimeout as wait} from 'node:timers/promises';
import {mrsFileBinding} from './mrs-transfer.mjs';
import {normalizeMrs,mrsDraftManifest} from './mrs-draft-state.mjs';

const fail=(ok,code='PC_GENERIC_RECOVERY_EVIDENCE_INVALID')=>genericRequire(ok,code);
const same=(a,b)=>genericPlanDigest(a)===genericPlanDigest(b);
const at=(o,path)=>path.reduce((v,k)=>v?.[k],o);
const countRows=new Function('element','args',`return args.nested?(${mrsMajorRows.toString()})(element).length:(${mrsRowElements.toString()})(element,args.title).length;`);

/** 이전 성공 기록은 바꾸지 않는다. 새 지원자/양식/서버 값이 같을 때 미저장 항목만 복구한다. */
export function prepareGenericMrsRecovery({prior,program,target,current,device}){
 fail(program.protocolRecoverySourceJobId===prior?.jobId&&prior.schema==='generic-action-job.v1'&&prior.jobId!==program.jobId&&
  prior.ownerId===device.ownerId&&prior.deviceId===device.deviceId&&program.ownerId===device.ownerId&&
  program.deviceId===device.deviceId&&Date.parse(program.expiresAt)>Date.now());
 const source=prior.protocol;
 fail(source?.adapter==='mrs-step.v1'&&target.step==='2'&&same(source.target,target)&&same(source.before,current),
  'PC_GENERIC_RECOVERY_BASELINE_CHANGED');
 fail(!source.draft&&!source.unverifiedDraft&&!prior.receipts?.some(r=>r.saveRequested||r.stepSaveRequested),
  'PC_GENERIC_RECOVERY_SAVE_UNCERTAIN');
 const rows=Object.values(source.fields??{}),entries=[],fields=[],values=normalizeMrs(current.answer.stepResumeItemAnswerDto);
 fail(rows.length>0&&rows.length<=120&&new Set(rows.map(r=>r.binding?.name)).size===rows.length);
 for(const row of rows){
  const binding=row.binding,receipt=prior.receipts?.find(r=>r.operationId===row.operationId),
   material=program.approvedMaterials?.find(m=>m.materialRef===row.materialRef&&m.sha256===row.sourceSha256),
   expected=prior.readbackExpectations?.find(r=>r.operationId===row.operationId&&!r.notApplied),
   effect=prior.effectRechecks?.find(p=>p.receipt.operationId===row.operationId);
  fail(receipt&&receipt.submissionAuthorized===false&&receipt.materialRef===row.materialRef&&receipt.sourceSha256===row.sourceSha256&&
   prior.acknowledgedOperations?.includes(row.operationId)&&same(prior.actions?.[row.operationId]?.receipt,receipt)&&material&&
   expected?.pageUrl===target.pageUrl&&same(expected.protocol?.binding,binding),'PC_GENERIC_RECOVERY_RECEIPT_CHANGED');
  fail(['input_verified','file_input_verified'].includes(receipt.status)&&receipt.verified===true||effect&&same(effect.receipt,receipt)&&
   prior.acceptedEffectRechecks?.includes(genericPlanDigest(effect))&&!expected.notApplied,'PC_GENERIC_RECOVERY_ACTION_UNCERTAIN');
  const entry={...structuredClone(row),material:structuredClone(material),expected:structuredClone(expected)};
  const field={operationId:row.operationId,receiptSha256:genericPlanDigest(receipt),materialRef:row.materialRef,
   sourceSha256:row.sourceSha256,fieldBindingSha256:genericPlanDigest(binding),receipt:structuredClone(receipt)};
  if(row.file){
   const confirmed=mrsFileBinding(current.config,binding.field),upload=source.uploads?.[binding.name];
   fail(material.kind==='file'&&target.step==='2'&&same(confirmed.path,binding.path)&&confirmed.systemItem===binding.systemItem&&
    !at(values,binding.path)&&upload?.uid&&upload.sha256===row.sourceSha256&&upload.name===expected.file?.name&&
    upload.size===expected.file.sizeBytes&&expected.file.sha256===row.sourceSha256&&Number.isSafeInteger(upload.size)&&
    upload.size>0&&upload.size<=10485760&&typeof upload.mimeType==='string'&&upload.mimeType.length>0&&
    material.purpose===binding.field.filePurpose,'PC_GENERIC_RECOVERY_UPLOAD_UNCONFIRMED');
   const transfer=source.completedUploadFailures?.[row.operationId];
   fail(receipt.uploadCompleteVerified===true||transfer?.prepared===true&&transfer.dispatched===true&&transfer.uploaded===true&&
    transfer.materialRef===row.materialRef&&transfer.sourceSha256===row.sourceSha256&&same(transfer.binding,binding),
    'PC_GENERIC_RECOVERY_UPLOAD_UNCONFIRMED');
   entry.upload=structuredClone(upload);
   // 중앙 inventory는 원문/파일 메타를 포함하지 않는다. 동일 ref/hash의 원래 승인 영수증에서만 가져온다.
   entry.material.file={name:upload.name,mimeType:upload.mimeType,sizeBytes:upload.size,sha256:upload.sha256};
   field.fileReferenceSha256=genericPlanDigest({uid:upload.uid});
   // 실제 바이트 읽기 후 completeGenericMrsRecoveryEvidence에서만 채운다.
  }else{
   const spec=confirmedMrsComplex(current.config,binding.name);
   fail(material.kind==='profile'&&same(spec,binding.complex)&&typeof row.text==='string'&&genericHash(row.text)===row.sourceSha256&&
    mrsComplexStored(at(values,binding.name.split('.')),spec)==='','PC_GENERIC_RECOVERY_ORIGINAL_CHANGED');
  }
  entries.push(entry);fields.push(field);
 }
 const evidence={version:'mrs-prepared-draft-recovery.v1',priorJobId:prior.jobId,priorProgramId:prior.programId,
  previousBaselineSha256:draftManifestHash(source.before),currentBaselineSha256:draftManifestHash(current),
  principalSha256:mrsDraftManifest(current,target,[]).principalSha256,pageUrl:target.pageUrl,fields:fields.sort((a,b)=>a.operationId.localeCompare(b.operationId))};
 return {evidence,entries,accepted:false,currentDomVerified:false,progress:{}};
}

export function completeGenericMrsRecoveryEvidence(recovery,fileResults){
 for(const entry of recovery.entries.filter(e=>e.file)){
  const result=fileResults.get(entry.operationId);fail(result?.status==='bytes_match','PC_GENERIC_RECOVERY_UPLOAD_UNCONFIRMED');
  const field=recovery.evidence.fields.find(f=>f.operationId===entry.operationId);
  field.uploadEvidence={version:'mrs-retained-upload.v1',verification:'retained_reference_bytes',prepared:true,dispatched:true,
   uploaded:true,currentBytesSha256:entry.sourceSha256};
 }
 return recovery.evidence;
}

async function closeSnapshot(snapshot){
 const handles=new Set([...(snapshot?.targets?.values()??[])].flatMap(t=>[t.handle,t.row]));
 for(const t of snapshot?.controlTargets?.values()??[])for(const h of [t.handle,t.mrsRepeat?.container])handles.add(h);
 for(const h of handles)await h?.dispose().catch(()=>{});
}

/** 새 창의 빈 행을 필요한 개수만 연다. 원래 반복 추가 횟수를 그대로 재생하지 않는다. */
export async function restoreGenericMrsComplex(page,entry,check,{initialDefaults={}}={}){
 const name=entry.binding.name,spec=entry.binding.complex,expected=mrsComplexProjection(entry.text,spec);
 for(let attempt=0;attempt<24;attempt++){
  await check();const snapshot=await captureMrsComplex(page);fail(snapshot,'PC_GENERIC_RECOVERY_TARGET_CHANGED');
  try{
   // 새 행의 전공 칸은 행 추가 직후보다 늦게 그려진다. 볼 때마다 아직 기록하지 않은 기본 선택값을 남긴다.
   for(const candidate of snapshot.targets.values())if(candidate.defaultChoice)
    initialDefaults[candidate.meta.platformBinding.name]??={value:candidate.state.value,specSha256:genericPlanDigest(candidate.mrsComplex)};
   const matches=[...snapshot.targets.values()].filter(t=>t.meta.platformBinding.name===name);
   fail(matches.length<=1,'PC_GENERIC_RECOVERY_TARGET_CHANGED');
   if(matches.length){const t=matches[0];fail(same(t.mrsComplex,spec),'PC_GENERIC_RECOVERY_TARGET_CHANGED');
    if(t.state.value!==expected){const initial=initialDefaults[name];
     fail(t.state.value===''||t.defaultChoice&&initial?.value===t.state.value&&initial.specSha256===genericPlanDigest(spec),
      'PC_GENERIC_RECOVERY_VALUE_CONFLICT');
     await applyMrsComplex(page,t,expected,check);
    }
    fail((await readMrsComplex(t)).value===expected,'PC_EXACT_FILL_MISMATCH');return;
   }
   const controls=[...snapshot.controlTargets.values()].filter(t=>{
    const {group,count,nested}=t.mrsRepeat,index=entry.binding.rowIdentity.index;
    return String(group.sn)===String(entry.binding.rowIdentity.sn)&&
     (nested?spec.majorIndex!==undefined&&t.meta.majorFor===index&&count<=spec.majorIndex:count<=index);
   });
   fail(controls.length===1,'PC_GENERIC_RECOVERY_TARGET_CHANGED');
   const t=controls[0],previous=t.mrsRepeat.count;
   await check();await verifyMrsRepeat(t);
   // 하단 고정 저장 막대가 추가 버튼을 가리지 않도록 화면 가운데로 옮긴 뒤 누른다.
   await t.handle.evaluate(e=>e.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
   await t.handle.click({timeout:5000});
   const until=Date.now()+3000;let count;
   do{await check();count=await t.mrsRepeat.container.evaluate(countRows,{nested:!!t.mrsRepeat.nested,title:t.mrsRepeat.group.title});
    fail(count<=previous+1,'PC_GENERIC_RECOVERY_TARGET_CHANGED');if(count===previous+1)break;await wait(50);
   }while(Date.now()<until);
   fail(count===previous+1,'PC_GENERIC_RECOVERY_TARGET_CHANGED');
   const added=await captureMrsComplex(page);
   try{for(const candidate of added.targets.values())if(candidate.defaultChoice){const field=candidate.meta.platformBinding.name;
     initialDefaults[field]??={value:candidate.state.value,specSha256:genericPlanDigest(candidate.mrsComplex)};
   }}finally{await closeSnapshot(added);}
  }finally{await closeSnapshot(snapshot);}
 }
 throw Error('PC_GENERIC_RECOVERY_TARGET_CHANGED');
}

export function genericMrsRecoveryExpectations(recovery,target,operationId){
 fail(recovery.accepted&&recovery.currentDomVerified,'PC_GENERIC_RECOVERY_NOT_AUTHORIZED');
 return recovery.entries.map(entry=>({...structuredClone(entry.expected),operationId,pageUrl:target.pageUrl,
  recoveredFromOperationId:entry.operationId}));
}
