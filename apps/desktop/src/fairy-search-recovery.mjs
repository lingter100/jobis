import {captureFairyFields,readFairyField} from './fairy-fields.mjs';
import {inspectFairyDirectChoice} from './fairy-search.mjs';
import {fairyAt,fairyHash,fairyTarget,FAIRY_API} from './fairy-form.mjs';
const require=(ok)=>{if(!ok)throw Error('PC_DRAFT_SEARCH_RECHECK_REQUIRED');};

/** 보호 기록의 실제 선택 코드를 현재 동일 검색의 유일한 결과와 대조한다. 입력·선택은 하지 않는다. */
export async function recheckFairyStoredSelection(page,binding,proof){
 const target=fairyTarget(page.url());require(binding.search&&proof?.proofKind==='live_exact_choice'&&typeof proof.value==='string'&&
  proof.value.length>0&&proof.value.length<=200&&/^[A-Za-z0-9_-]{1,100}$/.test(proof.code));
 const url=new URL(`${FAIRY_API}/api/myPage/application/dialog/${target.project}/${binding.search.route}`);
 url.searchParams.set('itemId',String(binding.sectionId));url.searchParams.set('page','1');url.searchParams.set('search',proof.value);
 const matched=await page.evaluate(async({url,proof})=>{
  const get=key=>{try{return JSON.parse(sessionStorage.getItem(key)||'""');}catch{return '';}};
  const token=get('access_token'),workspace=get('workspace');if(!token||!workspace)return false;
  const r=await fetch(url,{headers:{Authorization:'Bearer '+token,workspace},redirect:'error',signal:AbortSignal.timeout(15000)});if(!r.ok)return false;
  const raw=await r.text();if(raw.length>1000000)return false;const data=JSON.parse(raw);
  if(data.last_page!==1||!Array.isArray(data.data)||data.data.length>100)return false;
  const rows=data.data.filter(v=>v?.name===proof.value);return rows.length===1&&String(rows[0].code)===proof.code;
 },{url:url.href,proof});require(matched);
 return {value:proof.value,code:proof.code,proofKind:proof.proofKind};
}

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
