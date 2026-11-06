import {describeGenericElement} from './generic-action-observer.mjs';
import {genericDigest} from './generic-action-policy.mjs';

const surface=meta=>({tag:meta.tag,type:meta.type,role:meta.role,name:meta.name,context:meta.context});
const conditionState=meta=>genericDigest({visible:meta.visible,disabled:meta.disabled,required:meta.required,state:meta.state});

// 명시된 aria-controls 연결만 확인한다. 가까운 위치·형제 관계·필드 이름은 인과관계가 아니다.
function controlledBy(element,trigger){
  if(!element.isConnected||!trigger.isConnected||element.getRootNode()!==trigger.getRootNode()||
    (element.form??element.closest('form'))!==(trigger.form??trigger.closest('form')))return false;
  const root=trigger.getRootNode(),ids=(trigger.getAttribute('aria-controls')??'').split(/\s+/).filter(Boolean);
  return ids.some(id=>{const matches=[...root.querySelectorAll('[id]')].filter(node=>node.id===id);
    return matches.length===1&&(matches[0]===element||matches[0].contains(element));});
}

export async function captureGenericConditionalTransition(snapshot,trigger,operation){
  if(!['check','select'].includes(operation)||!trigger.coverageIdentity)return null;
  const targets=[];
  for(const target of snapshot.targets.values())if(target!==trigger&&target.frame===trigger.frame&&target.coverageIdentity&&
    await target.handle.evaluate(controlledBy,trigger.handle))targets.push({target,fieldKey:target.coverageIdentity.key,
      surface:surface(target.meta),valueSha256:genericDigest(target.meta.state)});
  return targets.length?{pageUrl:snapshot.pageUrl,frameUrl:trigger.frameUrl,targets}:null;
}

export async function inspectGenericConditionalTransition(page,trigger,proof){
  if(!proof||page.url()!==proof.pageUrl||trigger.frame.url()!==proof.frameUrl)return [];
  const current=await trigger.handle.evaluate(describeGenericElement);
  if(!current.visible||current.disabled)return [];
  const effects=[];
  for(const {target,fieldKey,surface:targetSurface,valueSha256} of proof.targets){
    // DOM 완전 삭제·부모 교체를 hidden으로 추정하지 않는다.
    if(!await target.handle.evaluate(controlledBy,trigger.handle).catch(()=>false))continue;
    const meta=await target.handle.evaluate(describeGenericElement);
    if((!meta.visible||meta.disabled)&&!meta.required&&genericDigest(meta.state)===valueSha256)
      effects.push({fieldKey,relation:'aria-controls',stateSha256:conditionState(meta),hidden:!meta.visible,
        disabled:meta.disabled,required:false,targetSurface});
  }
  return effects;
}

/** 현재/새 연결에서 trigger 원문 상태와 직접 연결된 대상의 비활성 상태를 읽기로 재확인한다. */
export async function verifyGenericConditionalEffect(trigger,effect){
  const handles=await trigger.frame.locator('input,textarea,select,[contenteditable="true"],[role="combobox"],[role="checkbox"],[role="radio"]').elementHandles();
  const matches=[];
  try{
    for(const handle of handles){if(!await handle.evaluate(controlledBy,trigger.handle))continue;
      const meta=await handle.evaluate(describeGenericElement);
      if(genericDigest(surface(meta))===genericDigest(effect.targetSurface))matches.push(meta);}
    return matches.length===1&&!matches[0].required&&(!matches[0].visible||matches[0].disabled)&&conditionState(matches[0])===effect.stateSha256;
  }finally{await Promise.all(handles.map(handle=>handle.dispose()));}
}
