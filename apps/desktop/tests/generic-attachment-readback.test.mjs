import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {assertGenericAttachmentAreaEmpty} from '../src/generic-file-selection.mjs';
import {genericHash} from '../src/generic-action-policy.mjs';
import {verifyGenericReadback} from '../src/generic-action-readback.mjs';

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
