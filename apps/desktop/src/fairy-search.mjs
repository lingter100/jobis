import {fairyTarget,FAIRY_API} from './fairy-form.mjs';
const require=(ok,code='PC_FAIRY_SEARCH_REQUIRES_REVIEW')=>{if(!ok)throw Error(code);};

export async function readFairySearchCode(target){
 return target.handle.evaluate((e,key)=>{
  const name=e.name.replace(/\.value$/,'.'+key),items=[...e.ownerDocument.getElementsByName(name)];
  if(items.length!==1||items[0].tagName!=='INPUT'||!items[0].hidden||items[0].type!=='text')throw Error('PC_FAIRY_SEARCH_CHANGED');
  return items[0].value;
 },target.fairyField.search.codeKey);
}

/** 서버가 검색 결과 없음과 직접 입력을 제공한 경우만 동일 원문을 선택한다. */
export async function inspectFairyDirectChoice(page,target,text,check){
 const binding=target.fairyField,site=fairyTarget(page.url());require(binding.search&&text.trim()===text&&text.length>0&&text.length<=200);
 require(await page.getByRole('dialog').count()===0);
 await check();await target.handle.click({timeout:5000});
 const dialog=page.getByRole('dialog');await dialog.waitFor({state:'visible',timeout:5000});
 require(await dialog.count()===1&&await dialog.locator('h2').count()===1);
 require(await dialog.locator('h2').evaluate(e=>{const c=e.cloneNode(true);c.querySelectorAll('button,[aria-hidden="true"]').forEach(n=>n.remove());return c.textContent.trim();})===binding.search.dialog);
 const search=dialog.getByPlaceholder('검색어를 입력해주세요.',{exact:true});require(await search.count()===1);
 const responsePromise=page.waitForResponse(r=>{
  const u=new URL(r.url());return u.origin===FAIRY_API&&u.pathname===`/api/myPage/application/dialog/${site.project}/${binding.search.route}`&&
   u.searchParams.get('itemId')===String(binding.sectionId)&&u.searchParams.get('search')===text&&u.searchParams.get('page')==='1'&&r.request().method()==='GET';
 },{timeout:8000});responsePromise.catch(()=>{});
 await search.fill(text);await search.press('Enter');const response=await responsePromise;
 require(response.ok()&&!response.request().redirectedFrom());const raw=await response.body();require(raw.length<1000000);const data=JSON.parse(raw.toString());
 // 동일 이름의 기관이 여러 개이거나 검색 코드 계약이 미확인인 경우 임의 선택하지 않는다.
 require(Array.isArray(data.data)&&data.data.length===0&&data.last_page===1);
 const choice=dialog.getByText('['+text+']으로 직접 입력하기',{exact:true});await choice.waitFor({state:'visible',timeout:5000});require(await choice.count()===1);
 return {dialog,choice};
}

export async function applyFairySearch(page,target,text,check){
 const {dialog,choice}=await inspectFairyDirectChoice(page,target,text,check);
 await check();await choice.click({timeout:5000});await dialog.waitFor({state:'hidden',timeout:5000});
 require(await target.handle.inputValue()===text&&await readFairySearchCode(target)==='','PC_FAIRY_SEARCH_CHANGED');
 target.fairySelection={value:text,code:''};
}
