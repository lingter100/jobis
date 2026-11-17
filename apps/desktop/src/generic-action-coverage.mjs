import { randomUUID } from 'node:crypto';
import { genericDigest,genericRequire } from './generic-action-policy.mjs';
import { describeGenericElement,readGenericTarget } from './generic-action-observer.mjs';
import { genericFieldOwner } from './generic-field-owner.mjs';
import { verifyGenericConditionalEffect } from './generic-conditional-transition.mjs';

const excluded=new Set(['hidden','password','reset','button','submit','image']);
const editable=meta=>!meta.disabled&&(!excluded.has(meta.type)||['combobox','checkbox','radio'].includes(meta.role))&&(
  meta.role==='combobox'||['checkbox','radio'].includes(meta.role)||meta.tag==='select'||meta.type==='file'||
  !meta.readonly&&(meta.editable||['input','textarea'].includes(meta.tag)||meta.role==='textbox'));
// 사람이 채운 값이 실제로 보이는가. 칸 상태를 읽지 못한 경우(undefined)는 값이 있는 것으로 보지 않는다.
const humanValue=target=>target.element?.valuePresent===true||typeof target.meta.state==='string'&&target.meta.state.trim()!==''||
  Array.isArray(target.meta.state)&&target.meta.state.length>0||target.meta.state===true;
const populated=meta=>Array.isArray(meta.state)?meta.state.length>0:meta.state&&typeof meta.state==='object'?
  meta.state.value!=='':meta.state!==''&&meta.state!==false&&meta.state!==null;

function nativeRadioSelection(element,{map,selectedFieldKey}){
  if(element.tagName!=='INPUT'||element.type!=='radio'||!element.name||!element.isConnected)return false;
  const selected=[...element.getRootNode().querySelectorAll('input[type="radio"]')].filter(other=>
    other.name===element.name&&other.form===element.form&&other.checked);
  return selected.length===1&&map.get(selected[0])?.key===selectedFieldKey;
}

/** 전체 처리로 승인한 작업의 마지막 저장 경계. 자료 없음이 확인된 선택 항목만 제외한다. */
export function genericCoverageSaveReady(coverage){
  return !!coverage&&!coverage.overflow&&coverage.unprocessedFields===0&&coverage.ambiguousFields===0&&
    coverage.existingUnverifiedFields===0&&!coverage.items.some(row=>row.status==='unavailable'&&row.required);
}

/** 보호 journal만 갱신한다. DOM 원문이나 모델 입력은 바꾸지 않는다. */
export function createGenericCoverage(state={schemaVersion:'generic-coverage-journal.v1',pages:[],fields:[]}){
  const frames=new Map(),current=new WeakMap(),omitted=new Set();
  async function identity(target,signature,fixedKey=null){
    let map=frames.get(target.frame);
    if(!map){map=await target.frame.evaluateHandle(()=>new WeakMap());frames.set(target.frame,map);}
    // 사이트 규약이 준 고정 신원이 있으면 요소가 다시 그려져도 같은 묶음으로 이어 본다. 없으면 요소별 임의 신원을 쓴다.
    const candidate=fixedKey??genericDigest(randomUUID());
    const read=()=>target.handle.evaluate((element,{map,candidate,signature,fixed})=>{let value=map.get(element);
      if(!value||value.signature!==signature||fixed&&value.key!==candidate){value={key:candidate,signature};map.set(element,value);}return value.key;},{map,candidate,signature,fixed:!!fixedKey});
    try{return await read();}catch(error){
      if(!/context|different|disposed/i.test(error.message))throw error;
      await map.dispose().catch(()=>{});map=await target.frame.evaluateHandle(()=>new WeakMap());frames.set(target.frame,map);return read();
    }
  }
  const rowFor=(snapshot,ref)=>state.fields.find(row=>row.fieldKey===current.get(snapshot)?.get(ref));
  const publicItem=row=>({fieldKey:row.fieldKey,pageKey:row.pageKey,elementRef:row.elementRef,label:row.label,
    kind:row.kind,required:row.required,status:row.status,
    ...(row.status==='inactive'?{triggerOperationId:row.triggerOperationId,conditionStateSha256:row.conditionStateSha256,
      conditionFieldKey:row.conditionFieldKey,conditionRelation:'aria-controls',conditionTargetStateSha256:row.conditionEffect.stateSha256}:{}),
    ...(row.operationId?{operationId:row.operationId}:{}),...(row.materialRef?{materialRef:row.materialRef}:{})});
  return {state,
    field:(snapshot,ref)=>{const row=rowFor(snapshot,ref);return row?publicItem(row):null;},
    scope:(snapshot,ref)=>rowFor(snapshot,ref)?.scopeKey??null,
    identityAmbiguous:(snapshot,ref)=>rowFor(snapshot,ref)?.identityAmbiguous===true,
    /** 사용자가 앱 입력창에서 준 값을 넣은 칸. 승인 원문 확인이 아니며 모델 후보에서 뺀다. */
    markUserFilled(snapshot,ref){const row=rowFor(snapshot,ref);if(row&&!row.identityAmbiguous)row.status='user_filled';},
    currentFields:snapshot=>[...(current.get(snapshot)?.keys()??[])].map(ref=>rowFor(snapshot,ref)).filter(Boolean).map(publicItem),
    // 선택 후 input이 제거돼도 원래 행의 DOM 신원은 그대로 남아 있어야 한다.
    async retainedScope(page,scopeKey){
      const frame=page.mainFrame(),map=frames.get(frame);if(!map)return null;
      const list=await frame.evaluateHandle(({map,key})=>[...document.querySelectorAll('*')].filter(e=>map.get(e)?.key===key),{map,key:scopeKey});
      try{if(await list.evaluate(rows=>rows.length)!==1)return null;
        return (await list.evaluateHandle(rows=>rows[0])).asElement();}
      finally{await list.dispose();}
    },
    // 미저장 재개 전용: 기존 DOM 신원이 남은 숨은 단계도 실제 상태를 읽는다. 새 노드는 추정 연결하지 않는다.
    async readRetainedFields(page,fieldKeys,origin){
      const keys=new Set(fieldKeys),result=new Map();
      try{for(const [frame,map] of frames){
        if(!page.frames().includes(frame))continue;
        let originFrame=frame;
        while(['about:blank','about:srcdoc'].includes(originFrame.url())&&originFrame.parentFrame())originFrame=originFrame.parentFrame();
        if(!URL.canParse(originFrame.url())||new URL(originFrame.url()).origin!==origin)continue;
        const matches=await frame.evaluateHandle(({map,keys})=>{
          const wanted=new Set(keys),found=[];
          const visit=root=>{for(const element of root.querySelectorAll('*')){
            if(wanted.has(map.get(element)?.key))found.push(element);
            if(element.shadowRoot)visit(element.shadowRoot);
          }};visit(document);return found;
        },{map,keys:[...keys]});
        const acquired=new Set((await matches.getProperties()).values());
        try{for(const handle of acquired){
          const element=handle.asElement();if(!element){await handle.dispose();acquired.delete(handle);continue;}
          let retained=false;
          try{
            const fieldKey=await element.evaluate((node,map)=>map.get(node)?.key,map),row=state.fields.find(item=>item.fieldKey===fieldKey);
            genericRequire(row&&!row.identityAmbiguous&&!result.has(fieldKey),'PC_GENERIC_RESUME_FIELD_AMBIGUOUS');
            const sameOwner=await element.evaluate((node,{map,key,scopeKey})=>{
              if(!node.isConnected||map.get(node)?.key!==key)return false;
              if(!scopeKey)return true;
              for(let parent=node.parentElement;parent&&parent.getRootNode()===node.getRootNode();parent=parent.parentElement)
                if(map.get(parent)?.key===scopeKey)return true;
              return false;
            },{map,key:fieldKey,scopeKey:row.scopeKey});
            genericRequire(sameOwner,'PC_GENERIC_RESUME_FIELD_CHANGED');
            const meta=await element.evaluate(describeGenericElement);
            result.set(fieldKey,{field:publicItem(row),handle:element,meta,frame,frameUrl:frame.url()});retained=true;acquired.delete(handle);
          }finally{if(!retained){await handle.dispose();acquired.delete(handle);}}
        }}finally{await Promise.all([...acquired].map(handle=>handle.dispose().catch(()=>{})));await matches.dispose();}
      }return result;
      }catch(error){await Promise.all([...result.values()].map(target=>target.handle.dispose().catch(()=>{})));throw error;}
    },
    async observe(snapshot,sequence){
      const pageKey=genericDigest(snapshot.pageUrl),refs=new Map(),batch=[];
      for(const [ref,target] of snapshot.targets){
        if(!editable(target.meta))continue;
        if(!state.pages.includes(pageKey))state.pages.push(pageKey);
        // 명시 소유권 또는 독립 반복 입력 집합을 구분한다. 행 번호를 신원으로 쓰지 않는다.
        const owner=await snapshot.context.protocol?.owner?.(target)??await target.handle.evaluateHandle(genericFieldOwner);
        let scopeKey=null;
        try{if(await owner.evaluate(element=>!!element)){
          const fixedScope=snapshot.context.protocol?.scopeIdentity?.(target)??null;
          scopeKey=await identity({...target,handle:owner},genericDigest({pageKey,frame:target.frameUrl,kind:'explicit_field_group'}),
            fixedScope?genericDigest({pageKey,frame:target.frameUrl,kind:'protocol_field_group',fixedScope}):null);
          target.coverageScope={map:frames.get(target.frame),key:scopeKey};
        }}finally{await owner.dispose();}
        const signature=genericDigest({pageKey,frame:target.frameUrl,tag:target.meta.tag,type:target.meta.type,
          role:target.meta.role,name:target.meta.name,context:target.meta.context,scopeKey});
        const fieldKey=await identity(target,signature);refs.set(ref,fieldKey);
        target.coverageIdentity={map:frames.get(target.frame),key:fieldKey};
        let row=state.fields.find(item=>item.fieldKey===fieldKey);
        if(!row&&state.fields.length>=1024){omitted.add(fieldKey);state.omittedFields=omitted.size;continue;}
        if(!row){row={fieldKey,pageKey,elementRef:ref,label:target.meta.name.slice(0,160),kind:target.meta.type==='file'?'file':'field',
          required:target.meta.required,status:populated(target.meta)?'existing_unverified':'unprocessed',signature,scopeKey,
          firstSeen:sequence,lastSeen:sequence};state.fields.push(row);}
        row.lastSeen=sequence;row.elementRef=ref;row.required=target.meta.required;
        if(row.status==='confirmed'&&row.stateSha256!==genericDigest(target.meta.state))row.status='existing_unverified';
        // 실행기가 '확인 필요'로 남긴 칸에 값이 생겼다면 사람이 직접 채운 것이다(이어가기 전 직접 수정 등). 처리 전 칸은 기존처럼 재확인한다.
        // 모델 후보에서 빼고 저장 전 검사를 막지 않는다. 승인 원문과 같다는 확인은 아니다(2026-11-13 윈스 '지원분야' 재선택).
        // 자료가 없어 말풍선으로 묻던 필수 칸도 같다. 지원서 창에서 직접 채웠는데 말풍선이 같은 칸을 계속 물었다(2026-11-17).
        else if((row.status==='ambiguous'||row.status==='unavailable'&&row.required)&&!row.operationId&&!row.identityAmbiguous&&humanValue(target))row.status='user_filled';
        batch.push(row);
      }
      // 사이트가 입력 뒤 칸을 새로 그리면(같은 자리·같은 이름의 새 요소) 이전 요소는 화면에서 사라진다.
      // 이번 관찰에 새로 나타난 칸이 하나이고, 같은 서명의 이전 칸도 하나이며 그 칸이 이번 관찰에 보이지 않으면 같은 칸으로 이어 본다
      // (2026-11-14 토스 재직 기간: 시작일을 확정하면 종료일 칸을 다시 그려, 종료일이 '어느 칸인지 불명'으로 막혔다).
      // 우리가 값을 넣은 칸은, 새 요소에 보이는 값이 우리가 넣고 확인한 값과 같을 때만 잇는다. 값이 다르면 잇지 않으므로
      // 다른 칸이나 바뀐 값이 확인 상태를 물려받는 일은 없다.
      for(const row of [...batch]){
        if(row.firstSeen!==sequence)continue;
        const fresh=batch.filter(item=>item.firstSeen===sequence&&item.signature===row.signature);
        const gone=state.fields.filter(item=>item.signature===row.signature&&item.lastSeen<sequence&&item.fieldKey!==row.fieldKey);
        if(fresh.length!==1||gone.length!==1||gone[0].identityAmbiguous)continue;
        const [ref]=[...refs].find(([,key])=>key===row.fieldKey)??[],target=ref&&snapshot.targets.get(ref),prior=gone[0];
        if(!target)continue;
        if((prior.operationId||prior.status==='confirmed')&&!(prior.status==='confirmed'&&prior.stateSha256&&prior.stateSha256===genericDigest(target.meta.state)))continue;
        await target.handle.evaluate((element,{map,key,signature})=>{map.set(element,{key,signature});},{map:frames.get(target.frame),key:prior.fieldKey,signature:row.signature});
        refs.set(ref,prior.fieldKey);target.coverageIdentity={map:frames.get(target.frame),key:prior.fieldKey};
        prior.lastSeen=sequence;prior.elementRef=ref;prior.required=target.meta.required;
        state.fields.splice(state.fields.indexOf(row),1);batch.splice(batch.indexOf(row),1,prior);
      }
      // 같은 이름이라도 동일 DOM node를 증명하지 못하면 합치지 않는다.
      for(const row of batch){
        const others=state.fields.filter(item=>item.fieldKey!==row.fieldKey&&item.signature===row.signature);
        if(others.length){row.identityAmbiguous=true;row.status='ambiguous';for(const other of others){other.identityAmbiguous=true;other.status='ambiguous';}}
      }
      // 선택 영수증에 연결한 미선택 동료도 현재 같은 그룹의 선택 상태가 유지돼야 확인 상태다.
      for(const [ref,fieldKey] of refs){
        const row=state.fields.find(item=>item.fieldKey===fieldKey),target=snapshot.targets.get(ref);
        if(row?.status==='confirmed'&&row.radioSelectedFieldKey&&
          !await target.handle.evaluate(nativeRadioSelection,{map:frames.get(target.frame),selectedFieldKey:row.radioSelectedFieldKey}))
          row.status='existing_unverified';
      }
      current.set(snapshot,refs);
      for(const row of state.fields.filter(item=>item.status==='inactive')){
        const triggerEntry=[...refs].find(([,key])=>key===row.conditionFieldKey),trigger=triggerEntry?snapshot.targets.get(triggerEntry[0]):null;
        const valid=trigger&&genericDigest(trigger.meta.state)===row.conditionStateSha256&&await verifyGenericConditionalEffect(trigger,row.conditionEffect);
        if(!valid){const fieldEntry=[...refs].find(([,key])=>key===row.fieldKey),target=fieldEntry?snapshot.targets.get(fieldEntry[0]):null;
          row.status=row.conditionPreviousStatus==='confirmed'&&target&&row.stateSha256===genericDigest(target.meta.state)?'confirmed':
            target&&populated(target.meta)?'existing_unverified':'unprocessed';}
      }
    },
    resolution(snapshot,ref,error){
      const row=rowFor(snapshot,ref);if(!row)return;
      const code=error?.code??error?.message;
      if(code==='WEB_ACTION_MATERIAL_MISSING'&&!row.identityAmbiguous)row.status='unavailable';
      else if(['WEB_ACTION_MATERIAL_UNCERTAIN','PC_GENERIC_MATCH_REQUIRES_USER','WEB_ACTION_SOURCE_RECORD_UNCERTAIN'].includes(code))row.status='ambiguous';
    },
    async receipt(snapshot,receipt){
      const ref=receipt.selection?.controlledElementRef??receipt.elementRef,row=rowFor(snapshot,ref),target=snapshot.targets.get(ref);
      if(!row||!target||!receipt.verified||!receipt.materialRef)return;
      const meta=await readGenericTarget(snapshot.context,target);
      // 재렌더 후 공통 실행기가 유일한 제어를 재확인한 경우만 같은 확인 기록에 연결한다.
      const map=frames.get(target.frame);if(map)await target.handle.evaluate((element,{map,key,signature})=>map.set(element,{key,signature}),{map,key:row.fieldKey,signature:row.signature});
      // 이메일 칸은 자동완성 목록이 달려 있어도 직접 입력한 주소가 곧 값이다. 목록에서 고른 증거를 요구하지 않는다
      // (2026-11-14 그리팅 '이메일주소': 고를 선택지가 없는데 고르기를 시도하다 중단).
      const freeText=target.meta.role==='combobox'&&receipt.action==='fill'&&await target.handle.evaluate(element=>element.tagName==='INPUT'&&
        (element.type==='email'||element.inputMode==='email'||/email/i.test(element.autocomplete||'')||/e-?mail|이메일/i.test(
          (element.getAttribute('aria-label')||'')+' '+(element.name||'')+' '+(element.placeholder||'')))).catch(()=>false)||
        target.meta.role==='combobox'&&receipt.action==='fill'&&target.meta.tag==='input'&&/e-?mail|이메일/i.test(row.label??'');
      // 검색어가 원문과 같아도 연결된 선택지를 고른 증거가 없으면 선택 완료가 아니다.
      row.status=row.identityAmbiguous?'ambiguous':receipt.afterStateSha256&&receipt.afterStateSha256!==genericDigest(meta.state)?'existing_unverified':target.meta.role==='combobox'&&!receipt.selection?.labelVerified&&!freeText?
        'existing_unverified':'confirmed';row.stateSha256=genericDigest(meta.state);
      row.operationId=receipt.operationId;row.materialRef=receipt.materialRef;
      row.materialRefs=(receipt.fileMaterials??[{materialRef:receipt.materialRef}]).map(item=>item.materialRef);
      if(row.status==='confirmed'&&meta.role==='radio'&&meta.state===true&&(target.protocolBinding?.basic||target.protocolBinding?.complex)){
        for(const [otherRef,other] of snapshot.targets){
          if(other===target||other.frame!==target.frame||other.protocolBinding?.name!==target.protocolBinding.name)continue;
          const peer=rowFor(snapshot,otherRef);if(!peer||peer.identityAmbiguous)continue;
          const actual=await readGenericTarget(snapshot.context,other);
          genericRequire(actual.state===false,'PC_GENERIC_PROTOCOL_RADIO_CHANGED');
          peer.status='confirmed';peer.stateSha256=genericDigest(false);peer.operationId=receipt.operationId;peer.materialRef=receipt.materialRef;
        }
      }
      if(row.status==='confirmed'&&receipt.afterStateSha256)for(const effect of receipt.conditionalEffects??[]){
        const dependent=state.fields.find(item=>item.fieldKey===effect.fieldKey&&item.pageKey===row.pageKey);
        if(!dependent||dependent.identityAmbiguous||effect.relation!=='aria-controls'||effect.required||!(effect.hidden||effect.disabled)||
          !await verifyGenericConditionalEffect(target,effect))continue;
        dependent.conditionPreviousStatus=dependent.status;dependent.status='inactive';dependent.required=false;
        dependent.triggerOperationId=receipt.operationId;dependent.conditionFieldKey=row.fieldKey;
        dependent.conditionStateSha256=receipt.afterStateSha256;dependent.conditionEffect=structuredClone(effect);
      }
      if(row.status==='confirmed'&&meta.tag==='input'&&meta.type==='radio'&&meta.state===true&&
        await target.handle.evaluate(nativeRadioSelection,{map,selectedFieldKey:row.fieldKey})){
        row.radioSelectedFieldKey=row.fieldKey;
        for(const [otherRef,other] of snapshot.targets){
          if(other===target||other.frame!==target.frame||other.meta.tag!=='input'||other.meta.type!=='radio')continue;
          const peer=rowFor(snapshot,otherRef);if(!peer||peer.identityAmbiguous)continue;
          const same=await other.handle.evaluate((element,selected)=>element.isConnected&&selected.isConnected&&
            element.name!==''&&element.name===selected.name&&element.form===selected.form&&
            element.getRootNode()===selected.getRootNode()&&!element.checked&&selected.checked,target.handle);
          if(!same)continue;
          peer.status='confirmed';peer.stateSha256=genericDigest(false);peer.operationId=receipt.operationId;
          peer.materialRef=receipt.materialRef;peer.radioSelectedFieldKey=row.fieldKey;
        }
      }
    },
    summary(){
      const count=status=>state.fields.filter(row=>row.status===status).length;
      const omittedCount=state.omittedFields??0;
      return {schemaVersion:'generic-coverage.v1',pagesObserved:state.pages.length,observedFields:state.fields.length+omittedCount,
        confirmedFields:count('confirmed'),unprocessedFields:count('unprocessed')+omittedCount,ambiguousFields:count('ambiguous'),
        unavailableFields:count('unavailable'),existingUnverifiedFields:count('existing_unverified'),
        inactiveFields:count('inactive'),userFilledFields:count('user_filled'),
        overflow:state.fields.length>256||omittedCount>0,wholeFormComplete:false,items:state.fields.slice(0,256).map(publicItem)};
    },
    async close(){await Promise.all([...frames.values()].map(map=>map.dispose().catch(()=>{})));frames.clear();},
  };
}
