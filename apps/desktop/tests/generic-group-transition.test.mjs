import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {createGenericCoverage} from '../src/generic-action-coverage.mjs';
import {executeGenericAction} from '../src/generic-action-executor.mjs';
import {createGenericActionPolicy,genericHash,genericPlanDigest} from '../src/generic-action-policy.mjs';

test('전체 카드 교체 후 승인값과 나머지 hash가 유일하게 맞는 그룹만 읽기 연결한다',{timeout:20000},async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
 try{for(const mode of ['unique','ambiguous','changed_peer']){
  const context=await browser.newContext(),page=await context.newPage(),coverage=createGenericCoverage();let snapshot,policy;
  const source={approved:true,ownerId:'cpu',jobId:'cpu',revision:'v1',materialRef:'profile:record:school',kind:'profile',text:'Approved school',sha256:genericHash('Approved school')};
  const scope={allowedOrigin:'https://example.com',ownerId:'cpu',jobId:'cpu',siteSessionId:'cpu',assertCurrent:async()=>{}};
  await page.route('https://example.com/**',route=>route.fulfill({contentType:'text/html',body:`<main></main><script>
   let records=[['',''],[${JSON.stringify(mode==='ambiguous'?source.text:'')},'']];window.inputs=0;
   function paint(){document.querySelector('main').innerHTML=records.map(row=>'<fieldset><legend>Education</legend><label>School<input name="school" value="'+row[0]+'"></label><label>Start<input name="start" value="'+row[1]+'"></label></fieldset>').join('');}
   document.addEventListener('input',event=>{window.inputs++;const card=event.target.closest('fieldset'),index=[...document.querySelectorAll('fieldset')].indexOf(card);
    records[index]=[...card.querySelectorAll('input')].map(input=>input.value);if(${JSON.stringify(mode)}==='changed_peer')records[index][1]='unexpected';paint();});paint();</script>`}));
  await page.goto('https://example.com/form');
  policy=await createGenericActionPolicy({context,page,allowedOrigin:scope.allowedOrigin,assertCurrent:async()=>{},assertPublicUrl:async url=>assert.equal(new URL(url).origin,scope.allowedOrigin),
   authorize:async plan=>({leaseId:plan.operationId,requestSha256:genericPlanDigest(plan),requests:[],expiresAt:new Date(Date.now()+10000).toISOString()})});
  try{
   snapshot=await captureGenericActionPage(page,scope);await coverage.observe(snapshot,1);
   const target=[...snapshot.targets.values()].find(row=>row.meta.name==='School'),oldKey=coverage.field(snapshot,target.element.ref).fieldKey,oldScope=coverage.scope(snapshot,target.element.ref);
   const execute=()=>executeGenericAction({page,snapshot,action:{action:'fill',element_ref:target.element.ref},resolveMaterial:async()=>source,
    checkAction:plan=>policy.checkAction(plan),journal:{begin:async()=>({status:'reserved',fresh:true}),complete:async()=>{}}});
   if(mode==='unique'){
    const receipt=await execute();assert.equal(receipt.groupReconnectedAfterRender,true);assert.equal(receipt.verified,true);
    await coverage.receipt(snapshot,receipt);await snapshot.close();snapshot=await captureGenericActionPage(page,scope);await coverage.observe(snapshot,2);
    const current=coverage.currentFields(snapshot).find(row=>row.status==='confirmed');assert.equal(current.fieldKey,oldKey);
    assert.equal(coverage.scope(snapshot,current.elementRef),oldScope);assert.equal(coverage.summary().observedFields,4);
   }else await assert.rejects(execute,mode==='ambiguous'?/REBOUND_GROUP_AMBIGUOUS/:/REBOUND_TARGET_MISSING/);
   assert.equal(await page.evaluate(()=>window.inputs),1);
  }finally{await snapshot?.close();await coverage.close();await policy?.close();await context.close();}
 }}finally{await browser.close();}
});
