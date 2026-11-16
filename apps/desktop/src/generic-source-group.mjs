import {genericFieldOwner} from './generic-field-owner.mjs';
import {genericPlanDigest,genericRequire} from './generic-action-policy.mjs';

/** 원본 묶음 선택에 쓰는 카드 구조만 읽는다. 값·행 번호를 원본 신원으로 쓰지 않는다. */
function describeSourceOwner(owner){
  const clean=node=>{if(!node)return '';const copy=node.cloneNode(true);
    copy.querySelectorAll('input,textarea,select,[contenteditable],script,style,[role="listbox"],[role="option"],datalist,output,[role="status"],[hidden],[aria-hidden="true"]').forEach(child=>child.remove());
    return (copy.textContent??'').replace(/\s+/g,' ').trim();};
  const root=owner.getRootNode(),named=node=>(node?.getAttribute('aria-describedby')??'').split(/\s+/).filter(Boolean)
    .map(id=>root.getElementById?.(id)).filter(Boolean).map(clean).filter(Boolean);
  const label=owner.getAttribute('aria-label')||clean(owner.querySelector(':scope > legend,:scope > [role="heading"],:scope > h2,:scope > h3,:scope > h4'));
  const selector='input,textarea,select,[contenteditable="true"],[role="textbox"],[role="combobox"],[role="checkbox"],[role="radio"]';
  const fields=node=>[...node.querySelectorAll(selector)].filter(field=>field.getRootNode()===root&&
    !['hidden','password','submit','button','reset'].includes(field.type)&&!field.disabled&&field.checkVisibility({visibilityProperty:true,opacityProperty:true}));
  const signature=node=>JSON.stringify(fields(node).map(field=>[field.tagName,field.type??'',field.getAttribute('role')??'',
    field.getAttribute('aria-label')||[...(field.labels??[])].map(clean).join(' ')]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))));
  const items=fields(owner),shape=signature(owner),siblings=[...(owner.parentElement?.children??[])];
  const sibling=siblings.some(node=>node!==owner&&fields(node).length===items.length&&signature(node)===shape);
  const indexed=items.map(field=>{const name=field.getAttribute('name')??'',part=[...name.matchAll(/\[\d+\]|\.\d+(?=[.\[]|$)/g)].at(-1);
    return part?{prefix:name.slice(0,part.index+part[0].length),suffix:name.slice(part.index+part[0].length)}:null;});
  const hasIndexed=items.length>=2&&indexed.every(Boolean)&&new Set(indexed.map(item=>item.prefix)).size===1&&new Set(indexed.map(item=>item.suffix)).size>=2;
  const descriptions=[...new Set([...named(owner),...named(owner.parentElement),...named(owner.closest('form'))])];
  return {label,descriptions,sibling,hasIndexed};
}

/** 안내 전체를 길이 제한 안에서 읽으며 현재 입력 원문은 내보내지 않는다. 생략이 있으면 완전 관찰이 아니다. */
function sourceInstructions(owner,values){
  const root=owner.getRootNode(),scope=owner.ownerDocument.body,reasons=[];
  if(root!==owner.ownerDocument)reasons.push('SHADOW_INSTRUCTIONS_UNCONFIRMED');
  if(!scope)return {complete:false,reasons:['FORM_SCOPE_UNCONFIRMED'],texts:[]};
  const walker=owner.ownerDocument.createTreeWalker(scope,NodeFilter.SHOW_TEXT),texts=[];let total=0,node;
  while((node=walker.nextNode())){
    const parent=node.parentElement;if(!parent||parent.closest('input,textarea,select,option,[contenteditable],script,style,noscript,[role="listbox"],[role="option"],datalist,output,[role="status"]')||
      !parent.checkVisibility({visibilityProperty:true,opacityProperty:true}))continue;
    const text=node.textContent.replace(/\s+/g,' ').trim();if(!text)continue;
    const existing=values.find(value=>text===value||value.length>=3&&text.includes(value));
    if(existing){
      // 입력값과 겹치는 글자는 내보내지 않는다. 다만 단추·선택지의 글자나 한두 글자짜리 우연한 일치(석차 '3'과 단추 '3')는
      // 안내문이 아니므로 '안내를 다 읽지 못함'으로 보지 않는다(2026-11-14 윈스 2단계 경력 배정 중단).
      // 글자 전체가 입력값과 같은 것은 안내문이 아니라 사이트가 입력값을 되비춰 보여 주는 것이다(이력 카드 제목의 학교명·회사명, 올린 파일 이름).
      // 내보내지는 않되 '안내를 다 읽지 못함'으로 보지 않는다(2026-11-15 그리팅: 카드 제목 때문에 이후 이력 묶음의 배정이 거절됨).
      if(existing.length>=3&&!values.includes(text)&&!parent.closest('button,a,[role="button"],[role="radio"],[role="tab"],[role="combobox"],[role="checkbox"]'))reasons.push('EXISTING_VALUE_IN_TEXT');
      continue;
    }
    if(texts.includes(text))continue;
    total+=text.length+(texts.length?1:0);
    if(text.length>1000||total>8000){reasons.push('INSTRUCTION_LIMIT');continue;}
    texts.push(text);
  }
  // DOM의 짧은 텍스트 노드 개수가 계약의 안내 문단 수는 아니다.
  // 줄 경계를 보존한 채 문단으로 묶고 원문 8,000자/문단 1,000자 한도는 유지한다.
  const paragraphs=[];
  for(const text of texts){const last=paragraphs.length-1;
    if(last>=0&&paragraphs[last].length+1+text.length<=1000)paragraphs[last]+='\n'+text;
    else paragraphs.push(text);}
  return {complete:reasons.length===0,reasons:[...new Set(reasons)],texts:paragraphs};
}

/** 명시된 순서 문구만 분류한다. 문구가 없거나 충돌하면 자유 순서로 보정하지 않는다. */
export function sourceGroupOrder(labels){
  const equivalent=labels.filter(value=>/(?:순서(?:는|에)?\s*(?:상관|관계)\s*없|순서\s*무관|아무\s*순서|any\s+order|order\s+does\s+not\s+matter)/i.test(value));
  const ordered=labels.filter(value=>/(?:최신\s*순|최근\s*순|오래된\s*순|시간\s*순|학위\s*순|높은\s*학력|most\s+recent\s+first|chronological|descending|ascending)/i.test(value));
  return {mode:equivalent.length&&!ordered.length?'explicit_equivalent':ordered.length&&!equivalent.length?'explicit_ordered':'unknown',
    evidenceLabels:[...new Set([...equivalent,...ordered])]};
}

async function captureSourceGroup(snapshot,coverage,target){
  const sourceScopeKey=coverage.scope(snapshot,target.element.ref);
  if(!sourceScopeKey||target.meta.type==='file')return null;
  const fields=coverage.currentFields(snapshot).filter(field=>coverage.scope(snapshot,field.elementRef)===sourceScopeKey&&field.kind==='field');
  if(fields.length<2||fields.length>32)return null;
  const owner=await snapshot.context.protocol?.owner?.(target)??await target.handle.evaluateHandle(genericFieldOwner);
  try{
    if(!await owner.evaluate(node=>!!node))return null;
    const description=await owner.evaluate(describeSourceOwner),addControls=[];
    description.label||=snapshot.context.protocol?.groupLabel?.(target)??'';
    for(const candidate of snapshot.targets.values()){
      if(candidate.frame!==target.frame||candidate.meta.disabled||!/(?:추가|\badd\b|\bnew\b)/i.test(candidate.meta.name))continue;
      const related=snapshot.context.protocol?.addBelongsTo?.(target,candidate)??await owner.evaluate((node,{control,label})=>{
        if(node.contains(control)||control.getRootNode()!==node.getRootNode()||!node.parentElement)return false;
        const controlled=(control.getAttribute('aria-controls')??'').split(/\s+/);
        if(node.parentElement.id&&controlled.includes(node.parentElement.id))return true;
        const base=label.replace(/[\d\s#()[\]·.:-]+/g,'').toLowerCase(),caption=(control.getAttribute('aria-label')||control.textContent||'').replace(/\s+/g,'').toLowerCase();
        if(node.parentElement.nextElementSibling===control&&base&&caption.includes(base))return true;
        if(!node.parentElement.contains(control))return false;
        if(node.parentElement.matches('form,body,html'))return false;
        const groups=[...node.parentElement.children].filter(item=>item.matches('fieldset,[role="group"]'));
        return groups.length===1&&groups[0]===node;
      },{control:candidate.handle,label:description.label});
      if(related)addControls.push(candidate.element.ref);
    }
    const kind=description.sibling?'sibling_structure':description.hasIndexed?'indexed_names':addControls.length===1?'explicit_add_control':null;
    if(!kind)return null;
    genericRequire(description.label.length<=500&&description.descriptions.length<=8&&description.descriptions.every(value=>value.length<=1000),
      'PC_GENERIC_SOURCE_GROUP_DESCRIPTION_TOO_LARGE');
    // 사이트가 정해 둔 선택지에서 고른 값(선택 목록·단추형 선택 칸)은 화면의 다른 글자와 같을 수 있다. 개인 입력값이 아니므로 겹침 검사에서 뺀다
    // (2026-11-15 그리팅 다우데이타: 활동구분에서 '교육이수'를 고른 뒤 '교육이수' 묶음 제목과 겹쳐, 이후 모든 이력 묶음의 배정이 막히고 작업이 끝남).
    const siteChoice=item=>item.meta.tag==='select'||item.meta.role==='combobox'&&item.meta.tag==='button';
    const values=[...snapshot.targets.values()].filter(item=>!siteChoice(item)).flatMap(item=>typeof item.meta.state==='string'?[item.meta.state]:
      Array.isArray(item.meta.state)?item.meta.state.map(file=>file.name).filter(Boolean):
      item.meta.state&&typeof item.meta.state==='object'?[item.meta.state.value,...(item.meta.state.labels??[])]:[]).filter(value=>typeof value==='string'&&value);
    const instructions=await owner.evaluate(sourceInstructions,values);
    const containsValue=text=>values.some(value=>text===value||value.length>=3&&text.includes(value));
    // 묶음 이름·설명도 같다. 입력값과 글자 전체가 같으면 지우기만 하고, 입력값이 섞인 글일 때만 안내를 다 읽지 못한 것으로 본다.
    const mixed=text=>containsValue(text)&&!values.includes(text);
    if(mixed(description.label)||description.descriptions.some(mixed)){instructions.complete=false;instructions.reasons.push('EXISTING_VALUE_IN_TEXT');}
    if(containsValue(description.label)||description.descriptions.some(containsValue)){
      if(containsValue(description.label))description.label='';description.descriptions=description.descriptions.filter(value=>!containsValue(value));
    }
    if(snapshot.observation.unreadReasons?.length){instructions.complete=false;instructions.reasons.push(...snapshot.observation.unreadReasons);}
    return {schemaVersion:'source-group-observation.v1',sourceScopeKey,fieldRefs:fields.map(field=>field.elementRef),
      label:description.label,descriptions:description.descriptions,
      repeatEvidence:{kind,...(addControls.length===1?{addControlRef:addControls[0]}:{})},
      instructions:instructions.texts,instructionCoverage:{complete:instructions.complete,reasons:[...new Set(instructions.reasons)]},
      orderConstraint:sourceGroupOrder([description.label,...description.descriptions,...instructions.texts])};
  }finally{await owner.dispose();}
}

/** 같은 관찰의 다른 기존 카드도 보존한다. 값은 이미 중앙에 묶인 관찰의 해시로만 대조한다. */
function confirmedBinding(scope,bindings,acknowledged,effects=[],accepted=[]){
  const binding=bindings?.[scope],receipt=binding?.receipt;
  if(!(binding?.sourceScopeKey===scope&&receipt?.sourceScopeKey===scope&&
    receipt.materialRef?.startsWith(binding.sourceRecordRef+':')&&acknowledged.includes(receipt.operationId)))return false;
  if(receipt.verified===true)return true;
  // 원래 실패 영수증을 수정하지 않는다. 중앙이 접수한 별도 선택 재확인만 같은 원본의 사용 근거다.
  return effects.some(proof=>proof.verification==='same_live_selected_value'&&proof.writeAttempted===false&&
    proof.sourceSha256===receipt.sourceSha256&&genericPlanDigest(proof.receipt)===genericPlanDigest(receipt)&&
    accepted.includes(genericPlanDigest(proof)));
}

export async function captureGenericSourceGroup(snapshot,coverage,target,{elements=snapshot.observation.elements,bindings={},acknowledged=[],effects=[],accepted=[]}={}){
  const allowed=new Set(elements.map(e=>e.ref));
  const project=group=>{
    if(!group)return null;
    group.fieldRefs=group.fieldRefs.filter(ref=>allowed.has(ref));
    genericRequire(group.fieldRefs.length>=2,'PC_GENERIC_SOURCE_OBSERVATION_INCOMPLETE');
    if(group.repeatEvidence.kind==='explicit_add_control')genericRequire(allowed.has(group.repeatEvidence.addControlRef),
      'PC_GENERIC_SOURCE_OBSERVATION_INCOMPLETE');
    return group;
  };
  const group=project(await captureSourceGroup(snapshot,coverage,target));
  if(!group)return null;
  const scopes=new Map();
  for(const field of coverage.currentFields(snapshot)){
    if(field.kind!=='field')continue;
    const scope=coverage.scope(snapshot,field.elementRef);
    if(!scope||scope===group.sourceScopeKey||confirmedBinding(scope,bindings,acknowledged,effects,accepted))continue;
    if(!scopes.has(scope))scopes.set(scope,[]);
    scopes.get(scope).push(field.elementRef);
  }
  const otherOccupiedGroups=[],seen=new Set(group.fieldRefs);
  for(const refs of scopes.values()){
    const occupied=refs.map(ref=>snapshot.targets.get(ref)).find(item=>item?.element.valuePresent===true);
    if(!occupied)continue;
    const other=project(await captureSourceGroup(snapshot,coverage,occupied));
    // 단순 기본정보 fieldset 등 반복 구조가 아닌 영역을 원본 예약으로 해석하지 않는다.
    if(!other)continue;
    genericRequire(other.fieldRefs.every(ref=>!seen.has(ref)&&!coverage.identityAmbiguous(snapshot,ref)),
      'PC_GENERIC_FIELD_SCOPE_UNCONFIRMED');
    genericRequire(otherOccupiedGroups.length<64,'PC_GENERIC_SOURCE_GROUP_DESCRIPTION_TOO_LARGE');
    for(const ref of other.fieldRefs)seen.add(ref);
    otherOccupiedGroups.push({sourceScopeKey:other.sourceScopeKey,fieldRefs:other.fieldRefs});
    if(!other.instructionCoverage.complete){
      group.instructionCoverage.complete=false;
      group.instructionCoverage.reasons=[...new Set([...group.instructionCoverage.reasons,...other.instructionCoverage.reasons])];
    }
  }
  group.otherOccupiedGroups=otherOccupiedGroups;
  // 이번 작업이 만든 새 행의 사이트 기본 선택은 이력 근거에서 제외하도록 표시한다(선택된 칸만).
  const siteDefaultRefs=group.fieldRefs.filter(ref=>snapshot.targets.get(ref)?.protocolBinding?.siteDefault===true);
  if(siteDefaultRefs.length)group.siteDefaultRefs=siteDefaultRefs;
  return group;
}

/** 중앙 배정의 호환 원본이 모두 확인됐을 때만 같은 반복 영역의 불필요한 추가를 막는다. */
export async function genericExhaustedAddControls(snapshot,coverage,journal){
  const bindings=journal.sourceBindings??{},ack=journal.acknowledgedOperations??[],controls=new Map();
  const isConfirmed=scope=>confirmedBinding(scope,bindings,ack,journal.effectRechecks,journal.acceptedEffectRechecks);
  const confirmed=new Set(Object.keys(bindings).filter(isConfirmed).map(scope=>bindings[scope].sourceRecordRef));
  for(const [scope,allocation] of Object.entries(journal.sourceAllocations??{})){
    if(!isConfirmed(scope)||!Array.isArray(allocation.eligibleSourceRecordRefs)||!allocation.eligibleSourceRecordRefs.length)continue;
    const field=coverage.currentFields(snapshot).find(field=>field.kind==='field'&&coverage.scope(snapshot,field.elementRef)===scope);
    if(!field)continue;
    const group=await captureSourceGroup(snapshot,coverage,snapshot.targets.get(field.elementRef));
    const ref=group?.repeatEvidence.addControlRef;
    if(!ref||!group.instructionCoverage.complete||!snapshot.targets.has(ref))continue;
    if(!controls.has(ref))controls.set(ref,new Set());
    for(const record of allocation.eligibleSourceRecordRefs)controls.get(ref).add(record);
  }
  return [...controls].filter(([,records])=>[...records].every(record=>confirmed.has(record))).map(([ref])=>ref);
}

/** 원문 대신 중앙 배정 영수증만 보호 기록에 남긴다. 다른 카드·관찰 응답은 재사용하지 않는다. */
export function validateGenericSourceAllocation(allocation,{program,request,group,approvedMaterials,bindings={},allocations={}}){
  genericRequire(allocation?.contractVersion==='source-record-allocation.v1'&&
    allocation.sequence===request.sequence&&
    allocation.programId===program.id&&allocation.siteSessionId===request.siteSessionId&&allocation.sourceScopeKey===group.sourceScopeKey&&
    allocation.groupObservationSha256===genericPlanDigest(group)&&allocation.materialScopeHash===program.materialScopeHash&&
    allocation.inputAuthorized===false&&allocation.submissionAuthorized===false,'PC_GENERIC_SOURCE_ALLOCATION_CHANGED');
  if(allocation.status==='not_applicable'){
    genericRequire(['no_profile_candidates','answer_or_file_only'].includes(allocation.reason)&&!allocation.sourceRecordRef,
      'PC_GENERIC_SOURCE_SELECTION_UNCONFIRMED');return null;
  }
  genericRequire(allocation.status==='allocated'&&typeof allocation.allocationId==='string'&&allocation.allocationId.length<=80&&
    Date.parse(allocation.expiresAt)>Date.now()&&Date.parse(allocation.expiresAt)<=Date.parse(program.expiresAt),
    'PC_GENERIC_SOURCE_SELECTION_UNCONFIRMED');
  genericRequire(group.instructionCoverage.complete,'PC_GENERIC_SOURCE_INSTRUCTIONS_UNCONFIRMED');
  genericRequire(approvedMaterials.some(item=>item.kind==='profile'&&item.sourceRecordRef===allocation.sourceRecordRef),'PC_GENERIC_SOURCE_RECORD_CHANGED');
  const eligible=allocation.eligibleSourceRecordRefs;
  genericRequire(Array.isArray(eligible)&&eligible.length>0&&eligible.length<=100&&new Set(eligible).size===eligible.length&&
    eligible.includes(allocation.sourceRecordRef)&&eligible.every(ref=>approvedMaterials.some(item=>item.kind==='profile'&&item.sourceRecordRef===ref)),
    'PC_GENERIC_SOURCE_RECORD_CHANGED');
  for(const [scope,prior] of [...Object.entries(bindings),...Object.entries(allocations)])
    genericRequire(scope===group.sourceScopeKey?prior.sourceRecordRef===allocation.sourceRecordRef:prior.sourceRecordRef!==allocation.sourceRecordRef,
      'PC_GENERIC_SOURCE_RECORD_ALREADY_ASSIGNED');
  genericRequire(allocation.selectionMode!=='stable_equivalent'||group.orderConstraint.mode==='explicit_equivalent',
    'PC_GENERIC_SOURCE_ORDER_UNCONFIRMED');
  if(allocation.selectionMode==='approved_display_order')genericRequire(group.instructionCoverage.complete&&
    group.orderConstraint.mode!=='explicit_ordered'&&allocation.constraintStatus==='none_confirmed'&&
    program.sourceAllocationPolicy?.defaultOrder==='approved_display_order'&&program.sourceAllocationPolicy?.constraintsFirst===true,
    'PC_GENERIC_SOURCE_ORDER_UNCONFIRMED');
  genericRequire(['model_unique','stable_equivalent','approved_display_order'].includes(allocation.selectionMode),'PC_GENERIC_SOURCE_SELECTION_UNCONFIRMED');
  if(allocation.selectionMode==='model_unique')genericRequire(eligible.length===1,'PC_GENERIC_SOURCE_SELECTION_UNCONFIRMED');
  else genericRequire(Array.isArray(program.sourceAllocationPolicy?.sourceRecordOrder)&&
    program.sourceAllocationPolicy.sourceRecordOrder.find(ref=>eligible.includes(ref))===allocation.sourceRecordRef,'PC_GENERIC_SOURCE_ORDER_UNCONFIRMED');
  return structuredClone(allocation);
}

/** 카드에 호환된다고 확인한 원본만 센다. 아직 대상이 없는 모든 승인 자료를 필수로 만들지 않는다. */
export function sourceGroupCompletion(completion,journal,approvedMaterials){
  if(!journal?.sourceAllocations)return completion;
  const assignments=Object.values(journal.sourceAllocations),confirmed=new Set(Object.values(journal.sourceBindings??{}).map(binding=>binding.sourceRecordRef));
  const remaining=new Map();
  for(const allocation of assignments)for(const record of allocation.eligibleSourceRecordRefs){
    if(confirmed.has(record)||remaining.has(record))continue;
    const approved=approvedMaterials.find(item=>item.kind==='profile'&&item.sourceRecordRef===record);
    genericRequire(approved?.sourceGroupAlias,'PC_GENERIC_SOURCE_RECORD_CHANGED');
    remaining.set(record,{sourceRecordRef:record,sourceGroupAlias:approved.sourceGroupAlias,allocationId:allocation.allocationId,
      status:assignments.some(item=>item.sourceRecordRef===record)?'assigned_unconfirmed':'unassigned'});
  }
  completion.remainingSourceRecords=[...remaining.values()];completion.blocked||=remaining.size>0;return completion;
}

/** 읽기 재확인 뒤 같은 묶음의 새 정상 입력이 생기면 후속 판단은 그 영수증을 사용한다. 원본 실패 기록은 바꾸지 않는다. */
export function recordGenericSourceBinding(journal,receipt,material){
 if(!receipt.verified||!receipt.sourceScopeKey||material?.kind!=='profile'||!material.sourceRecordRef)return;
 journal.sourceBindings??={};const prior=journal.sourceBindings[receipt.sourceScopeKey];
 genericRequire(!prior||prior.sourceRecordRef===material.sourceRecordRef,'PC_GENERIC_SOURCE_RECORD_CHANGED');
 if(!prior?.receipt?.verified)journal.sourceBindings[receipt.sourceScopeKey]={sourceRecordRef:material.sourceRecordRef,
  sourceScopeKey:receipt.sourceScopeKey,receipt:structuredClone(receipt)};
}
