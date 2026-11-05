import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {assertGenericAttachmentAreaEmpty} from '../src/generic-file-selection.mjs';
import {genericHash} from '../src/generic-action-policy.mjs';
import {genericReadbackExpectation,verifyGenericReadback} from '../src/generic-action-readback.mjs';
import {createGenericCoverage} from '../src/generic-action-coverage.mjs';

test('새 연결 첨부 재조회도 대상의 독립 영역만 확인하고 옆 슬롯의 같은 원본은 인정하지 않는다',async()=>{
  const pdf=Buffer.from('%PDF-1.7\nonly synthetic attachment');
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jB1kAAAAASUVORK5CYII=','base64');
  const anchor='<a href="/file" download>same.pdf</a>',photo='<img src="/photo" alt="Saved photo">';
  const field='<label>Target<input id="target" type="file"></label>';
  const cases=[
    {id:'own-pdf',body:`<fieldset><div>${field}${anchor}</div><div><input type="file" aria-label="Other"></div></fieldset>`,purpose:'CERTIFICATE',expected:'bytes_match',occupied:true},
    {id:'own-photo',body:`<fieldset><div>${field}${photo}</div><div><input type="file" aria-label="Other"></div></fieldset>`,purpose:'PHOTO',expected:'bytes_match',occupied:true},
    {id:'sibling-pdf',body:`<fieldset><div>${field}</div><div><input type="file" aria-label="Other">${anchor}</div></fieldset>`,purpose:'CERTIFICATE',expected:'missing',occupied:false},
    {id:'sibling-photo',body:`<fieldset><div>${field}</div><div><input type="file" aria-label="Other">${photo}</div></fieldset>`,purpose:'PHOTO',expected:'missing',occupied:false},
    {id:'ambiguous-region',body:`<fieldset><input id="target" type="file" aria-label="Target"><input type="file" aria-label="Other">${anchor}</fieldset>`,purpose:'CERTIFICATE',expected:'ambiguous',occupied:'ambiguous'},
    {id:'ambiguous-names',body:`<fieldset>${field}${anchor}${anchor}</fieldset>`,purpose:'CERTIFICATE',expected:'ambiguous',occupied:true},
  ];
  let writes=0;
  const server=createServer((request,response)=>{
    if(request.method!=='GET'){writes++;response.writeHead(405);response.end();return;}
    if(request.url==='/file'){response.setHeader('Content-Type','application/pdf');response.end(pdf);return;}
    if(request.url==='/photo'){response.setHeader('Content-Type','image/png');response.end(png);return;}
    const item=cases.find(row=>'/'+row.id===request.url);response.setHeader('Content-Type','text/html; charset=utf-8');response.end(item?.body??'');
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  try{
    const source=await browser.newContext(),page=await source.newPage();
    const context={allowedOrigin:origin,ownerId:'owner',jobId:'job',siteSessionId:'session',allowLoopbackForTest:true,assertCurrent:async()=>{}};
    for(const item of cases){
      await page.goto(origin+'/'+item.id,{waitUntil:'load'});
      const snapshot=await captureGenericActionPage(page,context);
      try{
        const target=[...snapshot.targets.values()].find(row=>row.meta.name==='Target');assert.ok(target,item.id);
        if(item.occupied===false)await assertGenericAttachmentAreaEmpty(target);
        else await assert.rejects(assertGenericAttachmentAreaEmpty(target),item.occupied==='ambiguous'?/ATTACHMENT_AREA_AMBIGUOUS/:/EXISTING_ATTACHMENT/,item.id);
        const {tag,type,role,name,context:fieldContext}=target.meta;
        const bytes=item.purpose==='PHOTO'?png:pdf;
        const expected={operationId:'original-operation',elementRef:'original-field',materialRef:'original-material',sourceSha256:genericHash(bytes),
          pageUrl:page.url(),surface:{tag,type,role,name,context:fieldContext},file:{purpose:item.purpose,name:item.purpose==='PHOTO'?'same.png':'same.pdf',
            mimeType:item.purpose==='PHOTO'?'image/png':'application/pdf',sizeBytes:bytes.length,sha256:genericHash(bytes)}};
        const result=await verifyGenericReadback({sourcePage:page,expectations:[expected],context,openReadback:async()=>{
          const fresh=await browser.newContext(),freshPage=await fresh.newPage();
          return {page:freshPage,close:()=>fresh.close(),audit:()=>({readOnly:true,allowedWriteRequests:0})};
        }});
        assert.equal(result.files[0].status,item.expected,item.id);
        assert.equal(result.status,item.expected==='bytes_match'?'verified':'needs_review',item.id);
        assert.equal(result.writeRequests,0);assert.equal(writes,0);
      }finally{await snapshot.close();}
    }
    await source.close();
  }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
});

test('파일 라벨 안 저장 후 다운로드 표시를 제외하고 일반 안내는 보존해 새 연결의 원본 bytes를 대조한다',{timeout:10000},async()=>{
  const rows=[{label:'Certificate',name:'proof.pdf',bytes:Buffer.from('%PDF-1.7\nsynthetic certificate')},
    {label:'Portfolio',name:'work.pdf',bytes:Buffer.from('%PDF-1.7\nsynthetic portfolio')}];
  let saved=false,writes=0;
  const server=createServer((request,response)=>{
    if(request.method!=='GET'){writes++;response.writeHead(405);response.end();return;}
    const file=rows.find((_,index)=>request.url==='/file/'+index);
    if(file){response.setHeader('Content-Type','application/pdf');response.end(file.bytes);return;}
    response.setHeader('Content-Type','text/html; charset=utf-8');
    response.end('<fieldset><legend>Documents</legend>'+rows.map((row,index)=>`<label>${row.label} <a href="/help">Guide</a><input type="file">${saved?`<output>Attached: ${row.name}</output><a href="/file/${index}" download>${row.name}</a>`:''}</label>`).join('')+
      '</fieldset><label>Reference <input readonly><a href="/reference" download>Reference document</a></label>');
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  const coverage=createGenericCoverage();
  try{
    const source=await browser.newContext(),page=await source.newPage();await page.goto(origin,{waitUntil:'load'});
    const context={allowedOrigin:origin,ownerId:'owner',jobId:'job',siteSessionId:'session',allowLoopbackForTest:true,assertCurrent:async()=>{}};
    const snapshot=await captureGenericActionPage(page,context),expectations=[];
    try{
      await coverage.observe(snapshot,1);
      assert.ok(snapshot.observation.elements.some(row=>row.name==='Reference Reference document'));
      for(const row of rows){const target=[...snapshot.targets.values()].find(item=>item.meta.type==='file'&&item.meta.name===row.label+' Guide');assert.ok(target);
        const sha256=genericHash(row.bytes),material={kind:'file',materialRef:row.label,sha256,purpose:'CERTIFICATE',
          file:{name:row.name,mimeType:'application/pdf',sizeBytes:row.bytes.length,sha256}};
        expectations.push(await genericReadbackExpectation(snapshot,{verified:true,operationId:row.label,elementRef:target.element.ref},material));
      }
    }finally{await snapshot.close();}
    saved=true; // 서버 저장 결과를 읽는 회귀이며 입력·업로드·저장 요청은 발생시키지 않는다.
    const result=await verifyGenericReadback({sourcePage:page,expectations,context,openReadback:async()=>{
      const fresh=await browser.newContext(),freshPage=await fresh.newPage();
      return {page:freshPage,close:()=>fresh.close(),audit:()=>({readOnly:true,allowedWriteRequests:0})};
    }});
    assert.equal(result.status,'verified');assert.deepEqual(result.files.map(row=>row.status),['bytes_match','bytes_match']);
    assert.equal(result.writeRequests,0);assert.equal(writes,0);await source.close();
  }finally{await coverage.close();await browser.close();await new Promise(resolve=>server.close(resolve));}
});
