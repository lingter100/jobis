import { selectGenericCombobox } from './generic-combobox.mjs';

/**
 * 자료가 불확실해 건너뛴 칸을 사용자가 다람쥐 말풍선에서 채우는 흐름(2026-11-13 사용자 결정).
 * 목록에는 사이트 칸 이름과 사이트 선택지만 담는다. 승인 자료 원문·개인정보는 담지 않는다.
 */
export function genericNeedsInputItems(snapshot,coverage){
  return coverage.currentFields(snapshot).filter(field=>(field.status==='ambiguous'||field.status==='unavailable'&&field.required)&&
    !coverage.identityAmbiguous(snapshot,field.elementRef)).map(field=>{
    const target=snapshot.targets.get(field.elementRef),meta=target?.meta??{};
    const choice=meta.tag==='select'||meta.role==='combobox';
    const options=choice?(meta.options?.length?meta.options.filter(option=>!option.disabled).map(option=>option.label):
      (target?.protocolBinding?.basic?.options??target?.protocolBinding?.complex?.options??[]).map(option=>option.label)):[];
    return {fieldKey:field.fieldKey,label:field.label,required:!!field.required,kind:field.kind==='file'?'file':choice?'select':'text',
      options:options.filter(label=>typeof label==='string'&&label&&label!=='선택안함').slice(0,60)};
  });
}

/** 칸에 보이는 글자. 버튼형 선택 칸은 표시 글자, 입력 칸은 값을 읽는다. */
const shownText=target=>target.handle.evaluate(element=>('value' in element&&element.tagName!=='BUTTON'?element.value:element.innerText||element.textContent||'').trim()).catch(()=>'');

/** 버튼형 맞춤 목록(윈스 '관계'·'지원분야' 등): 열고 같은 글자의 보이는 선택지 하나를 누른다. 하나로 정해지지 않으면 넣지 않는다. */
async function pickByText(page,target,text){
  await target.handle.click({timeout:5000});await page.waitForTimeout(400);
  const choices=page.getByText(text,{exact:true});let picked=null;
  for(let i=0;i<await choices.count();i++){
    const choice=choices.nth(i);if(!await choice.isVisible())continue;
    if(await choice.evaluate((element,control)=>element===control||control.contains(element),await target.handle.asElement()).catch(()=>false))continue;
    if(picked){picked=null;break;}picked=choice;
  }
  if(!picked){await page.keyboard.press('Escape').catch(()=>{});return false;}
  await picked.click({timeout:5000});await page.waitForTimeout(200);return true;
}

/**
 * 사용자가 준 값을 해당 칸에 넣는다. 사람이 직접 입력한 것과 같게 다루며 승인 영수증을 만들지 않는다.
 * 넣은 뒤 칸에 그 값이 보일 때만 '사용자 입력'으로 표시한다. 넣지 못하면 확인 필요로 남겨 말풍선에 다시 보인다.
 * 돌려주는 값: 넣은 칸 수.
 */
export async function applyGenericUserInputs({page,snapshot,coverage,inputs,signal}){
  const items=new Map(genericNeedsInputItems(snapshot,coverage).map(item=>[item.fieldKey,item]));
  let applied=0;
  for(const input of inputs){
    signal?.throwIfAborted();
    const item=items.get(input.fieldKey);if(!item||item.kind==='file'||typeof input.text!=='string'||!input.text.trim())continue;
    const field=coverage.currentFields(snapshot).find(row=>row.fieldKey===input.fieldKey);
    const target=field&&snapshot.targets.get(field.elementRef);if(!target)continue;
    const text=input.text.trim();
    try{
      if(item.kind==='select'){
        if(item.options.length&&!item.options.includes(text))continue;
        if(target.meta.tag==='select')await target.handle.selectOption({label:text},{timeout:5000});
        else{
          let done=false;
          if(target.meta.role==='combobox')
            try{await selectGenericCombobox({target,text,signal,check:async()=>{}});done=true;}catch{/* 맞춤 목록이면 아래 방식으로 다시 시도한다. */}
          if(!done&&!await pickByText(page,target,text))continue;
        }
      }else await target.handle.fill(text,{timeout:5000});
    }catch{continue;}
    const shown=target.meta.tag==='select'?await target.handle.evaluate(element=>element.selectedOptions?.[0]?.label??'').catch(()=>''):await shownText(target);
    if(shown!==text&&!shown.includes(text))continue;
    coverage.markUserFilled(snapshot,field.elementRef);applied++;
  }
  return applied;
}
