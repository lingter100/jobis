import {captureFairyFields,readFairyField} from './fairy-fields.mjs';
import {inspectFairyDirectChoice} from './fairy-search.mjs';
import {fairyAt,fairyHash} from './fairy-form.mjs';
const require=(ok)=>{if(!ok)throw Error('PC_DRAFT_SEARCH_RECHECK_REQUIRED');};

/** 과거 선택 증거를 만들지 않는다. 현재 검색의 빈 결과·직접 입력 선택지만 읽어 재검증한다. */
export async function recheckFairySearch(page,target,receipt,values){
 const binding=target.fairyField,text=target.state.value;
 require(binding?.search&&receipt?.inputVerified===true&&receipt.persisted===false&&receipt.submissionAuthorized===false&&
  fairyHash(text)===receipt.sha256&&(fairyAt(values,[...binding.path.slice(0,-1),binding.search.codeKey])??'')==='');
 const captured=await captureFairyFields(page);
 try{
  const candidates=[...captured.targets.values()].filter(t=>t.fairyField?.groupId===binding.groupId&&t.fairyField.sectionId===binding.sectionId&&
   JSON.stringify(t.fairyField.search)===JSON.stringify(binding.search));
  const exact=candidates.filter(t=>t.fairyField.name===binding.name),matches=exact.length?exact:candidates;
  require(matches.length===1);const current=matches[0],before=await readFairyField(current);
  const {dialog}=await inspectFairyDirectChoice(page,current,text,async()=>{});
  // 선택 버튼은 누르지 않는다. 조회 중 기존 지원서 값도 바뀌지 않아야 한다.
  const close=dialog.locator('h2 button');require(await close.count()===1);await close.click({timeout:5000});await dialog.waitFor({state:'hidden',timeout:5000});
  require(JSON.stringify(await readFairyField(current))===JSON.stringify(before));
  target.fairySelection={value:text,code:'',proofKind:'live_direct_choice_recheck'};
  return {fieldRef:receipt.fieldRef,sha256:receipt.sha256,proofKind:'live_direct_choice_recheck',inputRepeated:false,at:Date.now()};
 }finally{
  await Promise.all([...captured.targets.values(),...captured.controlTargets.values()].map(t=>t.handle.dispose().catch(()=>{})));
 }
}
