import { setTimeout as wait } from 'node:timers/promises';
import { captureGenericActionPage } from './generic-action-observer.mjs';
import { genericDigest,genericRequire } from './generic-action-policy.mjs';
import { genericFieldOwner } from './generic-field-owner.mjs';
import { restoreGenericGroup } from './generic-group-transition.mjs';

const signature=meta=>genericDigest({tag:meta.tag,type:meta.type,role:meta.role,name:meta.name,context:meta.context});

/** 입력 후 React 등이 DOM만 교체한 경우 현재의 유일한 동일 항목을 읽기용으로 연결한다. 동작은 재실행하지 않는다. */
export async function reconnectGenericTarget(page,snapshot,target,signal){
  if(target.rebinding)return target.rebinding;
  const pending=reconnect(page,snapshot,target,signal);target.rebinding=pending;
  try{return await pending;}finally{if(target.rebinding===pending)delete target.rebinding;}
}

async function reconnect(page,snapshot,target,signal){
  await snapshot.context.assertCurrent(snapshot.context);signal?.throwIfAborted();
  genericRequire(page.url()===snapshot.pageUrl&&target.frame.url()===target.frameUrl,'PC_GENERIC_PAGE_CHANGED');
  if(await target.handle.evaluate(element=>element.isConnected).catch(()=>false))return target;
  const deadline=Date.now()+1500;
  while(Date.now()<deadline){
    signal?.throwIfAborted();await snapshot.context.assertCurrent(snapshot.context);let current;
    try{
      current=await captureGenericActionPage(page,{...snapshot.context,includeDisabled:true});
      if(target.groupTransition&&await restoreGenericGroup(current,target.groupTransition))target.groupReconnectedAfterRender=true;
      let matches=[...current.targets.entries()].filter(([,item])=>item.frame===target.frame&&item.frameUrl===target.frameUrl&&signature(item.meta)===signature(target.meta));
      if(target.coverageScope){const scoped=[];
        for(const entry of matches){const owner=await current.context.protocol?.owner?.(entry[1])??await entry[1].handle.evaluateHandle(genericFieldOwner);
          try{if(await owner.evaluate((element,{map,key})=>map.get(element)?.key===key,target.coverageScope))scoped.push(entry);}
          finally{await owner.dispose();}}
        matches=scoped;
      }
      genericRequire(matches.length<=1,'PC_GENERIC_REBOUND_TARGET_AMBIGUOUS');
      if(matches.length===1){
        const [ref,replacement]=matches[0],old=target.handle;
        current.targets.delete(ref);target.handle=replacement.handle;target.reconnectedAfterRender=true;
        await old.dispose().catch(()=>{});return target;
      }
    }catch(error){if(error.code!=='PC_GENERIC_OBSERVATION_EMPTY')throw error;}
    finally{await current?.close();}
    await wait(40,undefined,{signal});
  }
  throw Error('PC_GENERIC_REBOUND_TARGET_MISSING');
}
