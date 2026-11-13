import {genericDigest,genericRequire} from './generic-action-policy.mjs';
import {genericFieldOwner} from './generic-field-owner.mjs';
import {inspectGenericSelectedFiles} from './generic-file-selection.mjs';

const shape=meta=>genericDigest({tag:meta.tag,type:meta.type,role:meta.role,name:meta.name,context:meta.context});
const control=meta=>!meta.disabled&&!['hidden','password','reset','button','submit','image'].includes(meta.type)&&
  (meta.role==='combobox'||['checkbox','radio'].includes(meta.role)||meta.tag==='select'||meta.type==='file'||
    !meta.readonly&&(meta.editable||['input','textarea'].includes(meta.tag)||meta.role==='textbox'));
const state=async target=>({stateSha256:genericDigest(target.meta.state),
  ...(target.meta.type==='file'?{fileHashes:(await inspectGenericSelectedFiles(target.handle))?.map(file=>file.sha256).sort()??null}:{})});

/** 양방향 단일 대응만 채택한다. 배열 순서와 단일 후보의 점수로 동률을 깨지 않는다. */
export function uniqueGenericGroupMatches(matches){
  const result=new Map();
  for(const [source,candidates] of matches){if(candidates.length!==1)continue;
    const match=candidates[0],contenders=[...matches.values()].filter(rows=>rows.some(row=>row.group===match.group));
    if(contenders.length===1)result.set(source,match);}
  return result;
}

/** 쓰기 직전 승인 원문과 현재 그룹을 결합한다. 원문/노드 증거는 해당 행동의 메모리에만 둔다. */
export async function captureGenericGroupTransition({snapshot,target,material,expectedState,uploadMaterials}){
  if(!target.coverageScope||!material?.approved||expectedState===undefined)return null;
  const groups=new Map();
  for(const candidate of snapshot.targets.values())if(candidate.frame===target.frame&&candidate.coverageScope){
    const scope=candidate.coverageScope;
    if(!groups.has(scope.key)){const owner=await snapshot.context.protocol?.owner?.(candidate)??await candidate.handle.evaluateHandle(genericFieldOwner);
      const ownerRecord=await owner.evaluate((element,map)=>element?map.get(element):null,scope.map);
      groups.set(scope.key,{owner,ownerRecord,scope,fields:[]});}
    const group=groups.get(scope.key),record=await candidate.handle.evaluate((element,map)=>map.get(element),scope.map);
    group.fields.push({shape:shape(candidate.meta),record,...(candidate===target?
      {stateSha256:genericDigest(expectedState),...(candidate.meta.type==='file'?{fileHashes:uploadMaterials.map(item=>item.sha256).sort()}:{})}:await state(candidate)),target:candidate===target});
  }
  for(const [key,group] of groups)if(!group.ownerRecord||group.fields.some(field=>!field.record)||new Set(group.fields.map(field=>field.shape)).size!==group.fields.length){
    await group.owner.dispose();groups.delete(key);}
  const primary=groups.get(target.coverageScope.key);
  if(!primary){await Promise.all([...groups.values()].map(group=>group.owner.dispose()));return null;}
  return {primary,groups:[...groups.values()],frame:target.frame,frameUrl:target.frameUrl,pageUrl:snapshot.pageUrl,
    materialRef:material.materialRef,sourceSha256:material.sha256,close:()=>Promise.all([...groups.values()].map(group=>group.owner.dispose()))};
}

/** 전체 부모가 바뀌었을 때 위치 대신 원문 결과와 나머지 필드의 보존 hash로만 유일하게 연결한다. */
export async function restoreGenericGroup(current,proof){
  if(!proof||await proof.primary.owner.evaluate(element=>element.isConnected).catch(()=>false))return false;
  genericRequire(current.pageUrl===proof.pageUrl&&proof.frame.url()===proof.frameUrl,'PC_GENERIC_PAGE_CHANGED');
  const grouping=await proof.frame.evaluateHandle(()=>({nodes:new WeakMap(),next:0})),groups=new Map();
  try{
    for(const target of current.targets.values())if(target.frame===proof.frame&&control(target.meta)){
      const owner=await current.context.protocol?.owner?.(target)??await target.handle.evaluateHandle(genericFieldOwner);
      if(!await owner.evaluate(element=>!!element)){await owner.dispose();continue;}
      const id=await owner.evaluate((element,group)=>{if(!group.nodes.has(element))group.nodes.set(element,++group.next);return group.nodes.get(element);},grouping);
      if(!groups.has(id))groups.set(id,{owner,targets:[]});else await owner.dispose();groups.get(id).targets.push(target);
    }
    const matches=new Map();
    for(const original of proof.groups){const candidates=[];
     if(await original.owner.evaluate(element=>element.isConnected).catch(()=>false))continue;
     for(const group of groups.values()){
      if(group.targets.length!==original.fields.length)continue;
      const pairs=[];
      for(const field of original.fields){const targets=group.targets.filter(target=>shape(target.meta)===field.shape);
        if(targets.length!==1)break;const actual=await state(targets[0]);
        if(actual.stateSha256!==field.stateSha256||genericDigest(actual.fileHashes??null)!==genericDigest(field.fileHashes??null))break;
        pairs.push({field,target:targets[0]});}
      if(pairs.length===original.fields.length)candidates.push({group,pairs});
     }matches.set(original,candidates);
    }
    const primary=matches.get(proof.primary)??[];
    genericRequire(primary.length<=1,'PC_GENERIC_REBOUND_GROUP_AMBIGUOUS');
    if(!primary.length)return false;
    const unique=uniqueGenericGroupMatches(matches);
    genericRequire(unique.has(proof.primary),'PC_GENERIC_REBOUND_GROUP_AMBIGUOUS');
    for(const [original,match] of unique){
      await match.group.owner.evaluate((element,{map,record})=>map.set(element,record),{map:original.scope.map,record:original.ownerRecord});
      for(const {field,target} of match.pairs)await target.handle.evaluate((element,{map,record})=>map.set(element,record),{map:original.scope.map,record:field.record});
    }
    return true;
  }finally{await grouping.dispose();await Promise.all([...groups.values()].map(group=>group.owner.dispose()));}
}
