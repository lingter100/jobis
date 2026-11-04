import { randomUUID } from 'node:crypto';
import { genericDigest } from './generic-action-policy.mjs';
import { describeGenericElement } from './generic-action-observer.mjs';

const excluded=new Set(['hidden','password','reset','button','submit','image']);
const editable=meta=>!meta.disabled&&!excluded.has(meta.type)&&(
  meta.role==='combobox'||['checkbox','radio'].includes(meta.role)||meta.tag==='select'||meta.type==='file'||
  !meta.readonly&&(meta.editable||['input','textarea'].includes(meta.tag)||meta.role==='textbox'));
const populated=meta=>Array.isArray(meta.state)?meta.state.length>0:meta.state&&typeof meta.state==='object'?
  meta.state.value!=='':meta.state!==''&&meta.state!==false&&meta.state!==null;

/** 보호 journal만 갱신한다. DOM 원문이나 모델 입력은 바꾸지 않는다. */
export function createGenericCoverage(state={schemaVersion:'generic-coverage-journal.v1',pages:[],fields:[]}){
  const frames=new Map(),current=new WeakMap(),omitted=new Set();
  async function identity(target,signature){
    let map=frames.get(target.frame);
    if(!map){map=await target.frame.evaluateHandle(()=>new WeakMap());frames.set(target.frame,map);}
    const candidate=genericDigest(randomUUID());
    const read=()=>target.handle.evaluate((element,{map,candidate,signature})=>{let value=map.get(element);
      if(!value||value.signature!==signature){value={key:candidate,signature};map.set(element,value);}return value.key;},{map,candidate,signature});
    try{return await read();}catch(error){
      if(!/context|different|disposed/i.test(error.message))throw error;
      await map.dispose().catch(()=>{});map=await target.frame.evaluateHandle(()=>new WeakMap());frames.set(target.frame,map);return read();
    }
  }
  const rowFor=(snapshot,ref)=>state.fields.find(row=>row.fieldKey===current.get(snapshot)?.get(ref));
  const publicItem=row=>({fieldKey:row.fieldKey,pageKey:row.pageKey,elementRef:row.elementRef,label:row.label,
    kind:row.kind,required:row.required,status:row.status,
    ...(row.operationId?{operationId:row.operationId}:{}),...(row.materialRef?{materialRef:row.materialRef}:{})});
  return {state,
    async observe(snapshot,sequence){
      const pageKey=genericDigest(snapshot.pageUrl),refs=new Map(),batch=[];
      for(const [ref,target] of snapshot.targets){
        if(!editable(target.meta))continue;
        if(!state.pages.includes(pageKey))state.pages.push(pageKey);
        const signature=genericDigest({pageKey,frame:target.frameUrl,tag:target.meta.tag,type:target.meta.type,
          role:target.meta.role,name:target.meta.name,context:target.meta.context});
        const fieldKey=await identity(target,signature);refs.set(ref,fieldKey);
        let row=state.fields.find(item=>item.fieldKey===fieldKey);
        if(!row&&state.fields.length>=1024){omitted.add(fieldKey);state.omittedFields=omitted.size;continue;}
        if(!row){row={fieldKey,pageKey,elementRef:ref,label:target.meta.name.slice(0,160),kind:target.meta.type==='file'?'file':'field',
          required:target.meta.required,status:populated(target.meta)?'existing_unverified':'unprocessed',signature,
          firstSeen:sequence,lastSeen:sequence};state.fields.push(row);}
        row.lastSeen=sequence;row.elementRef=ref;row.required=target.meta.required;
        if(row.status==='confirmed'&&row.stateSha256!==genericDigest(target.meta.state))row.status='existing_unverified';
        batch.push(row);
      }
      // 같은 이름이라도 동일 DOM node를 증명하지 못하면 합치지 않는다.
      for(const row of batch){
        const others=state.fields.filter(item=>item.fieldKey!==row.fieldKey&&item.signature===row.signature);
        if(others.length){row.identityAmbiguous=true;row.status='ambiguous';for(const other of others){other.identityAmbiguous=true;other.status='ambiguous';}}
      }
      current.set(snapshot,refs);
    },
    resolution(snapshot,ref,error){
      const row=rowFor(snapshot,ref);if(!row)return;
      const code=error?.code??error?.message;
      if(code==='WEB_ACTION_MATERIAL_MISSING'&&!row.identityAmbiguous)row.status='unavailable';
      else if(code==='WEB_ACTION_MATERIAL_UNCERTAIN'||code==='PC_GENERIC_MATCH_REQUIRES_USER')row.status='ambiguous';
    },
    async receipt(snapshot,receipt){
      const ref=receipt.selection?.controlledElementRef??receipt.elementRef,row=rowFor(snapshot,ref),target=snapshot.targets.get(ref);
      if(!row||!target||!receipt.verified||!receipt.materialRef)return;
      const meta=await target.handle.evaluate(describeGenericElement);
      // 재렌더 후 공통 실행기가 유일한 제어를 재확인한 경우만 같은 확인 기록에 연결한다.
      const map=frames.get(target.frame);if(map)await target.handle.evaluate((element,{map,key,signature})=>map.set(element,{key,signature}),{map,key:row.fieldKey,signature:row.signature});
      row.status=row.identityAmbiguous?'ambiguous':'confirmed';row.stateSha256=genericDigest(meta.state);
      row.operationId=receipt.operationId;row.materialRef=receipt.materialRef;
    },
    summary(){
      const count=status=>state.fields.filter(row=>row.status===status).length;
      const omittedCount=state.omittedFields??0;
      return {schemaVersion:'generic-coverage.v1',pagesObserved:state.pages.length,observedFields:state.fields.length+omittedCount,
        confirmedFields:count('confirmed'),unprocessedFields:count('unprocessed')+omittedCount,ambiguousFields:count('ambiguous'),
        unavailableFields:count('unavailable'),existingUnverifiedFields:count('existing_unverified'),
        overflow:state.fields.length>256||omittedCount>0,wholeFormComplete:false,items:state.fields.slice(0,256).map(publicItem)};
    },
    async close(){await Promise.all([...frames.values()].map(map=>map.dispose().catch(()=>{})));frames.clear();},
  };
}
