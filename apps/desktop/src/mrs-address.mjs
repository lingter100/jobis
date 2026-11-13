const fail=(ok)=>{if(!ok)throw Error('PC_MRS_ADDRESS_UNCONFIRMED');};
export const MRS_ADDRESS_API='https://business.juso.go.kr/addrlink/addrLinkApi.do';

export function matchesMrsAddressLookup(request,source){
 try{const url=new URL(request.url());return request.method()==='GET'&&!request.redirectedFrom()&&!request.isNavigationRequest()&&
  url.origin+url.pathname===MRS_ADDRESS_API&&url.searchParams.get('keyword')===source&&url.searchParams.get('currentPage')==='1'&&
  ['10','20','50','100','1000'].includes(url.searchParams.get('countPerPage'))&&url.searchParams.get('resultType')==='json'&&
  [...url.searchParams.keys()].length===5&&new Set(url.searchParams.keys()).size===5&&
  [...url.searchParams.keys()].every(k=>['keyword','currentPage','countPerPage','confmKey','resultType'].includes(k));}catch{return false;}
}
/** 출처 원문과 정확히 일치하는 도로명/지번 결과 하나만 선택한다. 유사한 주소를 정답으로 만들지 않는다. */
export function confirmedMrsAddress(result,source){
 const {common,juso}=result?.results??{};fail(common?.errorCode==='0'&&Array.isArray(juso)&&Number(common.totalCount)===juso.length&&juso.length<=1000);
 const found=juso.filter(r=>[r.roadAddr,r.roadAddrPart1,r.jibunAddr].includes(source));fail(found.length===1);
 const row=found[0];fail(typeof row.roadAddr==='string'&&row.roadAddr.length<500&&/^[0-9]{5}$/.test(row.zipNo));
 return {schemaVersion:'mrs-address-lookup.v1',source,canonical:row.roadAddr,zipCode:row.zipNo};
}
export function verifyMrsAddressValue(value,zip,proof){
 fail(proof?.schemaVersion==='mrs-address-lookup.v1'&&typeof proof.source==='string'&&proof.source.length>0&&
  typeof proof.canonical==='string'&&/^[0-9]{5}$/.test(proof.zipCode)&&value===proof.canonical&&zip===proof.zipCode);
 return proof.source;
}
export async function readMrsAddress(page,spec,proof){
 const fields=page.locator(`input[name="${spec.name}"]`),zip=page.locator('input[name="addressGroupResumeItemAnswers.currentAddress.zipCode"]');
 fail(await fields.count()===1&&await zip.count()===1);
 const value=await fields.inputValue(),postal=await zip.inputValue();
 return proof?verifyMrsAddressValue(value,postal,proof):value;
}
export async function selectMrsAddress(page,target,source,check,{allowLookup}){
 fail(typeof source==='string'&&source.trim()===source&&source.length>0&&source.length<500);
 fail((await readMrsAddress(page,target.protocolBinding.basic))==='');
 fail(await page.locator('input[name="addressGroupResumeItemAnswers.currentAddress.zipCode"]').inputValue()==='');
 await check();await target.handle.click({timeout:5000});
 const dialog=page.getByRole('dialog');fail(await dialog.count()===1);
 const query=dialog.getByPlaceholder('예: 반포대로 201, 국립중앙도서관, 삼성동 25',{exact:true});fail(await query.count()===1);
 const release=allowLookup(source);
 try{
  await query.fill(source);await check();
  const response=page.waitForResponse(r=>matchesMrsAddressLookup(r.request(),source),{timeout:15000});
  await dialog.getByRole('button',{name:'검색',exact:true}).click({timeout:5000});
  const r=await response;fail(r.ok());const raw=await r.body();fail(raw.length<500000);
  const proof=confirmedMrsAddress(JSON.parse(raw.toString()),source);
  const option=dialog.locator('li').filter({has:page.getByText(proof.canonical,{exact:true})});
  await option.first().waitFor({state:'visible',timeout:5000});fail(await option.count()===1);
  await check();await option.click({timeout:5000});
  const detail=dialog.getByPlaceholder('상세주소를 입력하세요.',{exact:true});fail(await detail.count()===1&&await detail.inputValue()==='');
  await check();await dialog.getByRole('button',{name:'확인',exact:true}).click({timeout:5000});
  await dialog.waitFor({state:'hidden',timeout:5000});fail(await readMrsAddress(page,target.protocolBinding.basic,proof)===source);
  return proof;
 }finally{release();}
}
