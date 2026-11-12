/** 기존 단일 선택은 먼저 원본과 대조한다. 다른 선택지를 추측 클릭할 후보만 줄인다. */
export async function genericPreservedChoiceObservation(snapshot,observation){
  const radio=t=>t?.meta.type==='radio'||t?.meta.role==='radio';
  const selected=[...snapshot.targets.values()].filter(t=>radio(t)&&t.meta.state===true);
  if(!selected.length)return observation;
  const hidden=new Set();
  for(const element of observation.elements){
    const target=snapshot.targets.get(element.ref);
    if(!radio(target)||target.meta.state!==false)continue;
    for(const checked of selected){
      if(checked.frame!==target.frame)continue;
      const binding=target.protocolBinding,prior=checked.protocolBinding;
      const same=binding?.name&&prior?.name?binding.name===prior.name:
        await target.handle.evaluate((e,other)=>{
          if(e.getRootNode()!==other.getRootNode()||!e.isConnected||!other.isConnected)return false;
          if(e.tagName==='INPUT'&&e.type==='radio'&&other.tagName==='INPUT'&&other.type==='radio')
            return !!e.name&&e.name===other.name&&e.form===other.form;
          const group=e.closest('[role="radiogroup"]');return !!group&&group===other.closest('[role="radiogroup"]');
        },checked.handle);
      if(same){hidden.add(element.ref);break;}
    }
  }
  return hidden.size?{...observation,elements:observation.elements.filter(e=>!hidden.has(e.ref))}:observation;
}
