import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {matchesMrsAddressLookup,confirmedMrsAddress,verifyMrsAddressValue,selectMrsAddress,readMrsAddress,MRS_ADDRESS_API} from '../src/mrs-address.mjs';
import {mrsBasicCatalog} from '../src/mrs-basic-fields.mjs';
import {describeMrsBasicElement} from '../src/mrs-basic-dom.mjs';
import {buildMrsDraftPlan,mrsDraftManifest} from '../src/mrs-draft-state.mjs';
import {mrsTarget,mrsHash} from '../src/mrs-transfer.mjs';
const source='시험시 검증로 17',canonical=source+' (시험동)',zipCode='12345';
const response={results:{common:{errorCode:'0',totalCount:'2'},juso:[
 {roadAddr:canonical,roadAddrPart1:source,jibunAddr:'시험시 시험동 3',zipNo:zipCode},
 {roadAddr:'시험시 검증로 171 (시험동)',roadAddrPart1:'시험시 검증로 171',zipNo:'54321'}]}};
const config={item:{itemSn:119,sn:10,title:'주소',activeStatus:'ACTIVE',childrenItemList:[
 {itemSn:10030,sn:11,title:'주소',activeStatus:'ACTIVE'},
 {itemSn:10056,sn:12,title:'우편번호',activeStatus:'ACTIVE'},
 {itemSn:10031,sn:13,title:'상세주소',questionType:'TEXT',activeStatus:'ACTIVE'}]}};
test('주소 검색은 승인 원문의 유일한 결과·우편번호를 확인하고 유사·중복·잘린 결과를 거절한다',()=>{
 const proof=confirmedMrsAddress(response,source);assert.equal(verifyMrsAddressValue(canonical,zipCode,proof),source);
 assert.throws(()=>verifyMrsAddressValue(canonical,'99999',proof));assert.throws(()=>confirmedMrsAddress(response,source+'0'));
 const duplicate=structuredClone(response);duplicate.results.juso[1]=duplicate.results.juso[0];assert.throws(()=>confirmedMrsAddress(duplicate,source));
 const paginated=structuredClone(response);paginated.results.common.totalCount='3';assert.throws(()=>confirmedMrsAddress(paginated,source));
 const request={url:()=>MRS_ADDRESS_API+'?keyword='+encodeURIComponent(source)+'&currentPage=1&countPerPage=1000&resultType=json&confmKey=synthetic',method:()=>'GET',isNavigationRequest:()=>false,redirectedFrom:()=>null};
 assert.equal(matchesMrsAddressLookup(request,source),true);
 for(const r of [{method:()=>'POST'},{redirectedFrom:()=>({})},{url:()=>request.url()+'&currentPage=2'},{url:()=>request.url().replace('business.juso.go.kr','evil.test')}])assert.equal(matchesMrsAddressLookup({...request,...r},source),false);
});
test('주소 검색·선택은 정답 원문과 파생 우편번호만 저장하고 새 연결 값도 함께 대조한다',async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage(),[spec]=mrsBasicCatalog(config).filter(s=>s.mode==='address');
  await page.setContent(`<div id="10"><button id="address">주소입력</button>
   <input disabled name="${spec.name}"><input disabled name="addressGroupResumeItemAnswers.currentAddress.zipCode"></div>
   <dialog><input placeholder="예: 반포대로 201, 국립중앙도서관, 삼성동 25"><button id="search">검색</button><ul></ul><input placeholder="상세주소를 입력하세요."><button id="confirm">확인</button></dialog>`);
  let permitted=false,gets=0;
  await page.route(MRS_ADDRESS_API+'**',r=>{assert.equal(permitted,true);gets++;return r.fulfill({json:response,headers:{'Access-Control-Allow-Origin':'*'}});});
  await page.evaluate(({api,name})=>{
   const dialog=document.querySelector('dialog');document.querySelector('#address').onclick=()=>dialog.showModal();
   document.querySelector('#search').onclick=async()=>{const keyword=dialog.querySelector('input').value;
    const result=await fetch(api+'?keyword='+encodeURIComponent(keyword)+'&currentPage=1&countPerPage=1000&resultType=json&confmKey=synthetic').then(r=>r.json());
    for(const row of result.results.juso){const li=document.createElement('li'),p=document.createElement('p');p.textContent=row.roadAddr;li.append(p);li.onclick=()=>{window.chosen=row;};dialog.querySelector('ul').append(li);}
   };
   document.querySelector('#confirm').onclick=()=>{document.querySelector('input[name="'+name+'"]').value=window.chosen.roadAddr;document.querySelector('input[name$="zipCode"]').value=window.chosen.zipNo;dialog.close();};
  },{api:MRS_ADDRESS_API,name:spec.name});
  const handle=await page.locator('#address').elementHandle(),target={handle,protocolBinding:{basic:spec}};
  assert.deepEqual(await handle.evaluate(describeMrsBasicElement,spec),{value:''});
  const proof=await selectMrsAddress(page,target,source,async()=>{},{allowLookup:()=>{permitted=true;return()=>{permitted=false;};}});
  assert.equal(gets,1);assert.equal(permitted,false);assert.equal(await readMrsAddress(page,spec,proof),source);
  const initial={recruitNoticeSn:12,stepResumeItemAnswerDto:{basicInfoGroupAnswers:{name:'synthetic'},addressGroupResumeItemAnswers:{currentAddress:{address:null,zipCode:null,detailAddress:null}}}};
  const before={answer:initial,principal:initial,config},saved=structuredClone(initial);saved.stepResumeItemAnswerDto.addressGroupResumeItemAnswers.currentAddress={address:canonical,zipCode,detailAddress:null};
  const form=mrsTarget('https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=1');
  const args={target:form,before,body:Buffer.from(JSON.stringify(saved)),snapshot:{targets:new Map([['address',{field:{kind:'TEXT',label:spec.label},mrsBasic:spec,mrsAddress:proof,meta:{platformBinding:{platform:'mrs2',name:spec.name}},state:{value:source}}]])},
   receipts:[{fieldRef:'address',inputVerified:true,persisted:false,submissionAuthorized:false,sha256:mrsHash(source)}],proofFor:()=>null};
  const plan=buildMrsDraftPlan(args);assert.equal(plan.private.fields.length,2);
  assert.deepEqual(mrsDraftManifest({answer:saved,principal:saved,config},form,plan.private.fields),plan.after);
  saved.stepResumeItemAnswerDto.addressGroupResumeItemAnswers.currentAddress.zipCode='99999';assert.throws(()=>buildMrsDraftPlan({...args,body:Buffer.from(JSON.stringify(saved))}));
  saved.stepResumeItemAnswerDto.addressGroupResumeItemAnswers.currentAddress.zipCode=zipCode;saved.stepResumeItemAnswerDto.addressGroupResumeItemAnswers.currentAddress.detailAddress='unapproved';
  assert.throws(()=>buildMrsDraftPlan({...args,body:Buffer.from(JSON.stringify(saved))}),/UNAPPROVED_CHANGE/);
 }finally{await browser.close();}
});
