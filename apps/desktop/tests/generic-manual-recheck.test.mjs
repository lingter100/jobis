import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {createGenericCoverage} from '../src/generic-action-coverage.mjs';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {captureManualBaseline,compareManualReturn} from '../src/generic-manual-recheck.mjs';
import {genericHash} from '../src/generic-action-policy.mjs';

const proof=Buffer.from('%PDF-1.7\nsynthetic proof A');
const replacement=Buffer.from('%PDF-1.7\nsynthetic proof B');
const html=`<label>Name<input value="Approved Person"></label><label for="essay">Essay</label><textarea id="essay">Approved exact original.</textarea>
 <fieldset><legend>Attachments</legend><label>Proof<input type="file" accept="application/pdf"></label></fieldset>
 <section id="schools"><fieldset><legend>Education</legend><label>School<input value="Synthetic Alpha"></label><label>Start<input value="2020-03"></label></fieldset>
 <fieldset><legend>Education</legend><label>School<input value="Synthetic Beta"></label><label>Start<input value="2021-03"></label></fieldset></section>
 <script>window.changes=0;window.clicks=0;document.addEventListener('input',()=>window.changes++);document.addEventListener('change',()=>window.changes++);document.addEventListener('click',()=>window.clicks++);</script>`;

async function fixture(run){
 let writes=0;
 const server=createServer((request,response)=>{if(request.method!=='GET'){writes++;response.statusCode=405;response.end();return;}
  response.setHeader('content-type','text/html;charset=utf-8');response.end(html);});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({headless:true,
  executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
 const page=await browser.newPage(),coverage=createGenericCoverage();
 const context={allowedOrigin:origin,ownerId:'1',jobId:'local-recheck',siteSessionId:'local-session',allowLoopbackForTest:true,assertCurrent:async()=>{}};
 try{
  await page.goto(origin+'/form');await page.getByLabel('Proof',{exact:true}).setInputFiles({name:'proof.pdf',mimeType:'application/pdf',buffer:proof});
  const snapshot=await captureGenericActionPage(page,context);
  try{
   await coverage.observe(snapshot,1);
   // 이미 확인된 합성 원문과 파일의 영수증만 준비한다. 이 시험은 실제 모델·전송 성능을 주장하지 않는다.
   for(const name of ['Name','Essay','Proof']){
    const target=[...snapshot.targets.values()].find(row=>row.meta.name===name);
    await coverage.receipt(snapshot,{verified:true,elementRef:target.element.ref,operationId:genericHash('operation-'+name),materialRef:'material-'+name});
   }
  }finally{await snapshot.close();}
  const before=await captureManualBaseline({page,context,coverage,sequence:2});
  const compare=()=>compareManualReturn({page,context,coverage,sequence:3,before});
  const untouched=async action=>{
   const prior=await page.evaluate(()=>({changes:window.changes,clicks:window.clicks,rows:document.querySelectorAll('#schools>fieldset').length}));
   const result=await action();
   assert.deepEqual(await page.evaluate(()=>({changes:window.changes,clicks:window.clicks,rows:document.querySelectorAll('#schools>fieldset').length})),prior);
   assert.equal(writes,0);return result;
  };
  await run({page,coverage,before,compare,untouched});
 }finally{await coverage.close();await browser.close();await new Promise(resolve=>server.close(resolve));}
}

test('같은 DOM 원문·선택 파일 bytes가 유지되면 재개를 허용하고 재입력·업로드·저장은 하지 않는다',async()=>{
 await fixture(async({before,compare,untouched})=>{
  const result=await untouched(compare);assert.equal(result.resumeAllowed,true);assert.equal(result.evidence.requiresReview,false);
  assert.deepEqual(result.evidence.changedFields,[]);assert.deepEqual(result.evidence.addedFieldKeys,[]);
  assert.ok(before.fields.some(row=>row.filesSha256));assert.equal(result.evidence.automatedInput,false);assert.equal(result.evidence.persisted,false);
  const encoded=JSON.stringify({before,result});for(const text of ['Approved Person','Approved exact original.','proof.pdf','synthetic proof A'])assert.equal(encoded.includes(text),false);
 });
});

test('사용자가 기존 AI 확인 원문을 바꾸면 재개를 막고 이전 동작을 대체 대상에 연결한다',async()=>{
 await fixture(async({page,compare,untouched})=>{
  await page.getByLabel('Essay',{exact:true}).fill('Manually changed exact answer.');
  const result=await untouched(compare);assert.equal(result.resumeAllowed,false);assert.equal(result.evidence.requiresReview,true);
  assert.equal(result.evidence.changedFields.length,1);assert.equal(result.evidence.changedFields[0].supersededOperationId,genericHash('operation-Essay'));
  assert.equal(await page.getByLabel('Essay',{exact:true}).inputValue(),'Manually changed exact answer.');
 });
});

test('파일명·크기가 같아도 실제 파일 bytes가 다르면 재개를 막고 덮어 업로드하지 않는다',async()=>{
 assert.equal(proof.length,replacement.length);assert.notEqual(genericHash(proof),genericHash(replacement));
 await fixture(async({page,compare,untouched})=>{
  await page.getByLabel('Proof',{exact:true}).setInputFiles({name:'proof.pdf',mimeType:'application/pdf',buffer:replacement});
  const result=await untouched(compare);assert.equal(result.resumeAllowed,false);assert.equal(result.evidence.requiresReview,true);
  assert.equal(result.evidence.changedFields.length,1);assert.equal(result.evidence.changedFields[0].supersededOperationId,genericHash('operation-Proof'));
  assert.equal(await page.getByLabel('Proof',{exact:true}).evaluate(async input=>await input.files[0].text()),replacement.toString());
 });
});

test('반복 학력 DOM 신원이 바뀌거나 행이 삭제되면 순서로 재연결하거나 행을 중복 생성하지 않는다',async()=>{
 for(const mode of ['replace','delete'])await fixture(async({page,compare,untouched})=>{
  await page.locator('#schools>fieldset').first().evaluate((row,mode)=>mode==='replace'?row.replaceWith(row.cloneNode(true)):row.remove(),mode);
  const result=await untouched(compare);assert.equal(result.resumeAllowed,false);assert.equal(result.evidence.requiresReview,true);
  assert.equal(result.evidence.changedFields.length,2);
  assert.ok(result.evidence.changedFields.every(row=>row.afterStateSha256===null));
  assert.equal(result.evidence.addedFieldKeys.length,mode==='replace'?2:0);
  assert.equal(await page.locator('#schools>fieldset').count(),mode==='replace'?2:1);
 });
});

test('수동으로 추가한 반복 행은 새 빈 단일 항목과 구분해 검토하며 기존 행을 건드리지 않는다',async()=>{
 for(const mode of ['repeat','plain'])await fixture(async({page,compare,untouched})=>{
  if(mode==='repeat')await page.locator('#schools').evaluate(section=>section.insertAdjacentHTML('beforeend','<fieldset><legend>Education</legend><label>School<input value="New School"></label><label>Start<input value="2022-03"></label></fieldset>'));
  else await page.locator('body').evaluate(body=>body.insertAdjacentHTML('beforeend','<label>New optional field<input></label>'));
  const result=await untouched(compare);assert.equal(result.resumeAllowed,mode==='plain');
  assert.equal(result.evidence.requiresReview,mode==='repeat');assert.deepEqual(result.evidence.changedFields,[]);
  assert.equal(result.evidence.addedFieldKeys.length,mode==='repeat'?2:1);
  assert.equal(await page.locator('#schools>fieldset').count(),mode==='repeat'?3:2);
 });
});
