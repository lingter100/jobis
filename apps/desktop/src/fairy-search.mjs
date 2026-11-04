import {fairyTarget,FAIRY_API} from './fairy-form.mjs';
const require=(ok,code='PC_FAIRY_SEARCH_REQUIRES_REVIEW')=>{if(!ok)throw Error(code);};
async function searchStage(stage,operation){
 try{return await operation();}catch(error){
  if(/^PC_[A-Z_]{1,70}$/.test(error.message||''))throw error;
  // Playwright 예외에는 검색 원문·DOM·주소가 포함될 수 있으므로 단계 코드만 반환한다.
  throw Error('PC_INPUT_FAIRY_SEARCH_'+stage);
 }
}

export async function readFairySearchCode(target){
 return target.handle.evaluate((e,key)=>{
  const name=e.name.replace(/\.value$/,'.'+key),items=[...e.ownerDocument.getElementsByName(name)];
  if(items.length!==1||items[0].tagName!=='INPUT'||!items[0].hidden||items[0].type!=='text')throw Error('PC_FAIRY_SEARCH_CHANGED');
  return items[0].value;
 },target.fairyField.search.codeKey);
}

/** 모든 결과가 확인된 경우에만 원문과 정확히 같은 유일한 항목을 선택한다. */
export async function inspectFairyChoice(page,target,text,check,{directOnly=false}={}){
 const binding=target.fairyField,site=fairyTarget(page.url());require(binding.search&&text.trim()===text&&text.length>0&&text.length<=200);
 require(await page.getByRole('dialog').count()===0);
 await check();await searchStage('OPEN_FAILED',()=>target.handle.click({timeout:5000}));
 const dialog=page.getByRole('dialog');await searchStage('DIALOG_UNAVAILABLE',()=>dialog.waitFor({state:'visible',timeout:5000}));
 require(await dialog.count()===1&&await dialog.locator('h2').count()===1);
 require(await dialog.locator('h2').evaluate(e=>{const c=e.cloneNode(true);c.querySelectorAll('button,[aria-hidden="true"]').forEach(n=>n.remove());return c.textContent.trim();})===binding.search.dialog);
 const search=dialog.getByPlaceholder('검색어를 입력해주세요.',{exact:true});require(await search.count()===1);
 const responsePromise=page.waitForResponse(r=>{
  const u=new URL(r.url());return u.origin===FAIRY_API&&u.pathname===`/api/myPage/application/dialog/${site.project}/${binding.search.route}`&&
   u.searchParams.get('itemId')===String(binding.sectionId)&&u.searchParams.get('search')===text&&u.searchParams.get('page')==='1'&&r.request().method()==='GET';
 },{timeout:8000});responsePromise.catch(()=>{});
 await searchStage('QUERY_FAILED',async()=>{await search.fill(text);await search.press('Enter');});
 const response=await searchStage('RESPONSE_UNAVAILABLE',()=>responsePromise);
 require(response.ok()&&!response.request().redirectedFrom(),'PC_INPUT_FAIRY_SEARCH_RESPONSE_INVALID');
 const data=await searchStage('RESPONSE_INVALID',async()=>{const raw=await response.body();require(raw.length<1000000);return JSON.parse(raw.toString());});
 require(Array.isArray(data.data)&&data.data.length<=100&&data.last_page===1);
 let code='',proofKind='live_direct_choice';
 if(data.data.length){
  require(!directOnly);
  const matches=data.data.filter(row=>row?.name===text);require(matches.length===1);
  const raw=matches[0].code;require(typeof raw==='string'||Number.isSafeInteger(raw)&&raw>0);
  code=String(raw);require(/^[A-Za-z0-9_-]{1,100}$/.test(code));proofKind='live_exact_choice';
 }
 const choice=dialog.getByText('['+text+']'+(code?'':'으로 직접 입력하기'),{exact:true});
 await searchStage('CHOICE_UNAVAILABLE',()=>choice.waitFor({state:'visible',timeout:5000}));require(await choice.count()===1);
 return {dialog,choice,code,proofKind};
}

/** 과거 직접 입력 증거의 읽기 재확인은 코드 선택으로 승격하지 않는다. */
export const inspectFairyDirectChoice=(page,target,text,check)=>inspectFairyChoice(page,target,text,check,{directOnly:true});

export async function applyFairySearch(page,target,text,check){
 const {dialog,choice,code,proofKind}=await inspectFairyChoice(page,target,text,check);
 await check();await searchStage('SELECTION_UNCONFIRMED',async()=>{await choice.click({timeout:5000});await dialog.waitFor({state:'hidden',timeout:5000});});
 require(await target.handle.inputValue()===text&&await readFairySearchCode(target)===code,'PC_FAIRY_SEARCH_CHANGED');
 target.fairySelection={value:text,code,proofKind};
}
