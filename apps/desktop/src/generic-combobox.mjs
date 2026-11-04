import { setTimeout as wait } from 'node:timers/promises';
import { describeGenericElement } from './generic-action-observer.mjs';
import { genericDigest,genericRequire } from './generic-action-policy.mjs';

/** 입력칸은 모델이 고르고, 값은 중앙 승인 자료에서 받는다. 옵션 순서나 회사명을 알지 않는다. */
export async function selectGenericCombobox({target,text,signal,check,reconnect=async()=>target}){
  genericRequire(target.meta.role==='combobox'&&!target.meta.multiple&&typeof text==='string','PC_GENERIC_NOT_SELECTABLE');
  await check();signal?.throwIfAborted();
  if((target.meta.editable||['input','textarea'].includes(target.meta.tag)&&!target.meta.readonly)&&target.meta.state==='')
    await target.handle.fill(text,{timeout:5000});
  else await target.handle.click({timeout:5000});
  await reconnect();
  const deadline=Date.now()+5000;let prior=null,since=0;
  while(Date.now()<deadline){
    await check();signal?.throwIfAborted();
    const handles=await target.frame.locator('[role="option"]').elementHandles(),related=[];
    try{
      genericRequire(handles.length<=512,'PC_GENERIC_OPTION_SET_TOO_LARGE');
      for(const handle of handles){
        const linked=await handle.evaluate((option,control)=>{
          const list=option.closest('[role="listbox"]');
          return !!list?.id&&list.getAttribute('aria-multiselectable')!=='true'&&
            ['aria-controls','aria-owns'].some(name=>(control.getAttribute(name)??'').split(/\s+/).includes(list.id));
        },target.handle);
        if(!linked)continue;const meta=await handle.evaluate(describeGenericElement);
        if(meta.visible)related.push({handle,meta});
      }
      const matches=related.filter(item=>!item.meta.disabled&&item.meta.name===text);
      genericRequire(matches.length<2,'PC_GENERIC_OPTION_AMBIGUOUS');
      const fingerprint=genericDigest(related.map(item=>({name:item.meta.name,disabled:item.meta.disabled})));
      if(matches.length===1&&fingerprint===prior&&Date.now()-since>=120){
        await check();signal?.throwIfAborted();
        const selected=matches[0],latest=await selected.handle.evaluate(describeGenericElement);
        genericRequire(!latest.disabled&&latest.visible&&latest.name===text,'PC_GENERIC_OPTION_CHANGED');
        await selected.handle.click({timeout:5000});
        await reconnect();
        const control=await target.handle.evaluate(describeGenericElement);
        genericRequire(control.state===text,'PC_GENERIC_OPTION_SELECTION_MISMATCH');
        return {labelVerified:true,stateSha256:genericDigest(control.state),serverCodeVerified:false};
      }
      if(fingerprint!==prior){prior=fingerprint;since=Date.now();}
    }finally{await Promise.all(handles.map(handle=>handle.dispose().catch(()=>{})));}
    await wait(40,undefined,{signal});
  }
  throw Error('PC_GENERIC_OPTION_REQUIRES_USER');
}
