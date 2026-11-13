import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {createGenericCoverage} from '../src/generic-action-coverage.mjs';
import {genericReadbackExpectation,verifyGenericReadback} from '../src/generic-action-readback.mjs';
import {genericHash} from '../src/generic-action-policy.mjs';

test('새 연결의 반복 카드 순서가 바뀌어도 원문 집합·파일 bytes가 양방향 유일할 때만 재조회 확인한다',{timeout:25000},async()=>{
 const originals=[{school:'Approved Alpha',start:'2020-03-01',file:'a'},{school:'Approved Beta',start:'2021-03-01',file:'b'}];
 const bytes={a:Buffer.from('%PDF-1.7 approved a'),b:Buffer.from('%PDF-1.7 approved b')};let mode='unique',fresh=false,writes=0;
 const server=createServer((request,response)=>{if(request.method!=='GET')writes++;
  if(request.url.startsWith('/files/')){response.setHeader('content-type','application/pdf');response.end(bytes[request.url.slice(-1)]);return;}
  const rows=mode==='ambiguous'?[originals[0],originals[0]]:[...originals];if(fresh)rows.reverse();
  response.setHeader('content-type','text/html;charset=utf-8');response.end(rows.map(row=>`<fieldset><legend>Education</legend>
   <label>School<input value="${row.school}"></label><label>Start<input value="${row.start}"></label>
   <label>Document<input type="file"></label><a href="/files/${row.file}" download>proof.pdf</a></fieldset>`).join(''));});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
 try{for(mode of ['unique','ambiguous','single_anchor']){
  fresh=false;const context=await browser.newContext(),page=await context.newPage(),coverage=createGenericCoverage();let snapshot;
  const scope={allowedOrigin:origin,ownerId:'cpu',jobId:'cpu',siteSessionId:'cpu',allowLoopbackForTest:true,assertCurrent:async()=>{}};
  try{
   await page.goto(origin+'/form');snapshot=await captureGenericActionPage(page,scope);await coverage.observe(snapshot,1);const expected=[];
   const fields=[...snapshot.targets.values()].filter(target=>['School','Start','Document'].includes(target.meta.name));
   for(let index=0;index<fields.length;index++){
    const target=fields[index],record=Math.floor(index/3),row=mode==='ambiguous'?originals[0]:originals[record];
    if(mode==='single_anchor'&&target.meta.name!=='School')continue;
    const isFile=target.meta.type==='file',value=target.meta.name==='School'?row.school:row.start;
    const material={kind:isFile?'file':'profile',materialRef:'source-'+index,sourceRecordRef:isFile?undefined:'record-'+record,
     sha256:genericHash(isFile?bytes[row.file]:value),...(isFile?{purpose:'CERTIFICATE',file:{name:'proof.pdf',mimeType:'application/pdf',sizeBytes:bytes[row.file].length,sha256:genericHash(bytes[row.file])}}:{})};
    // 이미 저장된 합성 기준값의 읽기 증거만 만든다. 모델·입력·업로드·저장 성능 시험이 아니다.
    expected.push(await genericReadbackExpectation(snapshot,{verified:true,elementRef:target.element.ref,operationId:genericHash('operation-'+index)},material));
   }
   fresh=true;const result=await verifyGenericReadback({sourcePage:page,expectations:expected,context:scope,
    openReadback:async()=>{const next=await browser.newContext(),nextPage=await next.newPage();return{page:nextPage,
     audit:()=>({readOnly:true,allowedWriteRequests:0,blockedWriteRequests:0}),close:()=>next.close()};}});
   if(mode==='unique'){assert.equal(result.status,'verified');assert.equal(result.fields.length,4);assert.equal(result.files.length,2);
    assert.ok(result.fields.every(field=>field.status==='exact_match'));assert.ok(result.files.every(file=>file.status==='bytes_match'));}
   else{assert.equal(result.status,'needs_review');assert.ok(result.fields.every(field=>field.status==='ambiguous'));}
   assert.equal(result.writeRequests,0);assert.equal(writes,0);
  }finally{await snapshot?.close();await coverage.close();await context.close();}
 }}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
});
