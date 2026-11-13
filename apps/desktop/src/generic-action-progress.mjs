import {genericDigest,genericRequire} from './generic-action-policy.mjs';
import {inspectGenericSelectedFiles,genericFilesMatch} from './generic-file-selection.mjs';

/** 원문·자료 UUID 없는 전체 진행 요약. 상세를 줄였으면 그 개수를 명시한다. */
export function genericProgressHistory({coverage,snapshot,bindings={},approvedMaterials=[],receipts=[],expectations=[],knownMaterials,acknowledged=[],protocolRecovery,actionElements}){
  const summary=coverage.summary(),current=coverage.currentFields(snapshot),groups=new Map();
  for(const field of current){const key=coverage.scope(snapshot,field.elementRef);if(key&&!groups.has(key))groups.set(key,'s'+groups.size);}
  const aliases=new Map(approvedMaterials.filter(item=>item.sourceRecordRef&&item.sourceGroupAlias)
    .map(item=>[item.sourceRecordRef,item.sourceGroupAlias]));
  const confirmed=new Set(coverage.state.fields.filter(row=>row.status==='confirmed').flatMap(row=>row.materialRefs??[row.materialRef]));
  const records=[...aliases].map(([record,alias])=>{const materials=approvedMaterials.filter(item=>item.kind==='profile'&&item.sourceRecordRef===record);
    const count=materials.filter(item=>confirmed.has(item.materialRef)).length;
    return {record:alias,approved_fields:materials.length,confirmed_fields:count,target_not_confirmed:materials.length-count};});
  const files=approvedMaterials.filter(item=>item.kind==='file');
  const result={event:'verified_progress',whole_form_complete:false,
    total:{observed:summary.observedFields,confirmed:summary.confirmedFields,unprocessed:summary.unprocessedFields,
      ambiguous:summary.ambiguousFields,unavailable:summary.unavailableFields,existing_unverified:summary.existingUnverifiedFields,inactive:summary.inactiveFields??0},
    prior_page_unprocessed:coverage.state.fields.filter(row=>!current.some(field=>field.fieldKey===row.fieldKey)&&
      ['unprocessed','ambiguous','existing_unverified'].includes(row.status)).length,
    overflow:summary.overflow,records,omitted_records:0,
    attachments:{approved:files.length,confirmed:files.filter(item=>confirmed.has(item.materialRef)).length},fields:[],omitted_fields:0,
    instruction:'Resolve selection_pending before unrelated edits: a combobox query is not a completed option selection; select the field or its linked exact option. Preserve verified values. Unused materials have unconfirmed targets, not mandatory slots. Choose navigation or add a row only from visible evidence; never invent missing data.'};
  if(protocolRecovery){
    result.input_scope='remaining_after_protocol_recovery';
    result.protocol_recovery={staged_fields:protocolRecovery.restoredFields,staged_files:protocolRecovery.restoredFiles,
      current_dom_verified:protocolRecovery.currentDomVerified===true,file_transfers:0};
    result.instruction=protocolRecovery.currentDomVerified===true
      ?'Counts cover only remaining DOM inputs. Prior ACK values and retained file references were restored and verified in this DOM without uploading files again. Preserve them and use the current step draft-save control; recovery does not authorize next-step saving. Unresolved combobox queries are not completed selections.'
      :'Counts cover only remaining DOM inputs. Prior ACK values/references are staged for the checked draft body, not current DOM or new uploads. Do not repeat them. Select unresolved combobox options; queries are not completed selections. Act only on observed controls, preserve verified values, and review draft save after remaining fields are checked.';
  }
  const elements=actionElements??snapshot.observation?.elements??[];
  if(elements.length){
    genericRequire(elements.length<=256&&new Set(elements.map(row=>row.ref)).size===elements.length,'PC_GENERIC_PROGRESS_SNAPSHOT_INVALID');
    const currentByRef=new Map(current.map(field=>[field.elementRef,field]));
    // 상세 목록이 잘려도 현재 완료 항목은 빠지지 않는다. 비트 위치는 같은 관찰 해시에만 결합된다.
    result.confirmed_ref_mask=elements.map(element=>currentByRef.get(element.ref)?.status==='confirmed'&&
      /^[a-f0-9]{64}$/.test(element.stateSha256??'')&&!coverage.identityAmbiguous?.(snapshot,element.ref)?'1':'0').join('');
    const queryMask=elements.map(element=>genericVerifiedQuery({snapshot,ref:element.ref,coverage,receipts,expectations,
      knownMaterials,approvedMaterials,acknowledged})?'1':'0').join('');
    if(queryMask.includes('1'))result.verified_query_ref_mask=queryMask;
    result.snapshot_sha256=genericDigest(elements.map(element=>[element.ref,element.tag??'',element.role??'',element.name??'',
      element.context??'',element.type??'',element.stateSha256??null]));
  }
  for(const field of current){const key=coverage.scope(snapshot,field.elementRef),binding=key?bindings[key]:null;
    if(actionElements&&!actionElements.some(element=>element.ref===field.elementRef)){result.omitted_fields++;continue;}
    result.fields.push({ref:field.elementRef,status:field.status,...(key?{scope:groups.get(key)}:{}),
      ...(field.status==='existing_unverified'&&snapshot.targets.get(field.elementRef)?.meta.role==='combobox'?{selection_pending:true}:{}),
      ...(binding&&aliases.has(binding.sourceRecordRef)?{record:aliases.get(binding.sourceRecordRef)}:{})});
  }
  result.fields.sort((left,right)=>Number(!!right.selection_pending)-Number(!!left.selection_pending));
  while(JSON.stringify(result).length>2000&&result.fields.length){result.fields.pop();result.omitted_fields++;}
  while(JSON.stringify(result).length>2000&&result.records.length){result.records.pop();result.omitted_records++;}
  genericRequire(JSON.stringify(result).length<=2000,'PC_GENERIC_PROGRESS_SNAPSHOT_INVALID');
  return JSON.stringify(result);
}

/** 화면 이동이나 같은 행동 반복은 예산을 되돌리지 않는다. 실제 확인/자료없음 증거만 센다. */
export function genericProgressVersion(coverage){
  return genericDigest(coverage.state.fields.filter(row=>['confirmed','unavailable'].includes(row.status))
    .map(row=>[row.fieldKey,row.status,row.operationId??null,row.materialRef??null,row.stateSha256??null]).sort());
}

/** 새 관찰 ID나 ACK만으로 클릭 예산을 되돌리지 않는다. 실제 관찰 상태가 달라져야 한다. */
export function genericClickProgress(snapshot,previous){
  const stateSha256=genericDigest([snapshot.pageUrl,snapshot.observation.pageRevision]);
  return previous?.stateSha256===stateSha256?previous:{stateSha256,dispatches:[]};
}

/** 검색어 ACK는 선택 완료가 아니다. 같은 항목·승인 원문·현재 값이 확인된 재입력만 막는다. */
export function genericVerifiedQuery({snapshot,ref,coverage,receipts=[],expectations=[],knownMaterials,approvedMaterials=[],acknowledged=[]}){
  const field=coverage.field?.(snapshot,ref),target=snapshot.targets?.get(ref),meta=target?.meta;
  if(field?.status!=='existing_unverified'||meta?.role!=='combobox'||meta.readonly||meta.disabled||
    coverage.identityAmbiguous?.(snapshot,ref))return null;
  const receipt=receipts.find(row=>row.operationId===field.operationId);
  if(!receipt?.verified||receipt.action!=='fill'||receipt.selection?.labelVerified||receipt.status!=='input_verified'||
    !acknowledged.includes(receipt.operationId)||receipt.materialRef!==field.materialRef)return null;
  const stateSha256=genericDigest(meta.state),expected=expectations.filter(row=>row.operationId===receipt.operationId&&row.fieldKey===field.fieldKey);
  if(receipt.afterStateSha256!==stateSha256||expected.length!==1)return null;
  const evidence=expected[0],material=knownMaterials?.get(receipt.materialRef);
  if(evidence.stateSha256!==stateSha256||evidence.materialRef!==receipt.materialRef||evidence.sourceSha256!==receipt.sourceSha256||
    !evidence.sourceRevision||!material?.approved||material.revision!==evidence.sourceRevision||material.sha256!==receipt.sourceSha256||
    typeof material.text!=='string'||material.text!==meta.state||
    !approvedMaterials.some(item=>item.materialRef===receipt.materialRef&&item.sha256===receipt.sourceSha256))return null;
  return receipt;
}

/** 같은 승인·필드·원문 버전과 현재 상태가 모두 같을 때만 이미 받은 영수증을 재사용한다. */
export async function genericCompletedAction({snapshot,action,coverage,receipts,expectations=[],knownMaterials,approvedMaterials,acknowledged=[]}){
  if(!['fill','select','check','upload'].includes(action.action))return null;
  if(action.action==='fill'){
    const query=genericVerifiedQuery({snapshot,ref:action.element_ref,coverage,receipts,expectations,knownMaterials,approvedMaterials,acknowledged});
    if(query)return query;
  }
  const field=coverage.field(snapshot,action.element_ref),target=snapshot.targets.get(action.element_ref);
  if(field?.status!=='confirmed'||!target)return null;
  const receipt=receipts.find(row=>row.operationId===field.operationId);
  if(!receipt?.verified||receipt.action!==action.action||!acknowledged.includes(receipt.operationId)||receipt.status==='needs_review')return null;
  const expected=expectations.filter(row=>row.operationId===receipt.operationId&&row.fieldKey===field.fieldKey);
  const refs=receipt.fileMaterials??[{materialRef:receipt.materialRef,sourceSha256:receipt.sourceSha256}];
  if(expected.length!==refs.length||expected.some(row=>row.stateSha256!==genericDigest(target.meta.state)))return null;
  if(expected.some(row=>!row.sourceRevision))return null;
  const materials=[];
  for(const ref of refs){const material=knownMaterials.get(ref.materialRef);
    genericRequire(material?.approved===true&&material.revision&&material.sha256===ref.sourceSha256&&
      expected.some(row=>row.materialRef===ref.materialRef&&row.sourceRevision===material.revision)&&
      approvedMaterials.some(item=>item.materialRef===ref.materialRef&&item.sha256===ref.sourceSha256),'PC_GENERIC_COMPLETED_MATERIAL_CHANGED');
    materials.push(material);
  }
  if(action.action==='upload')genericRequire(genericFilesMatch(await inspectGenericSelectedFiles(target.handle),materials),'PC_GENERIC_EXISTING_FILE_REQUIRES_REVIEW');
  return receipt;
}
