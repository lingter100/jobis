import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { captureGenericActionPage } from '../src/generic-action-observer.mjs';
import { genericReadbackExpectation,verifyGenericReadback } from '../src/generic-action-readback.mjs';
import { genericHash } from '../src/generic-action-policy.mjs';

test('새 연결 GET 재조회에서 원문·선택값과 파일 bytes를 확인하고 미저장 값을 구분한다',async()=>{
  const bytes=Buffer.from('%PDF-1.7\napproved mock document'),sha=genericHash(bytes);
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2ioAAAAASUVORK5CYII=','base64');
  let name='',employment='',display=false,download=true,writes=0,reads=0;
  const html=()=>`<label>Name<input value="${name}" ${display?'disabled':''}></label><label>Employment<select><option value="">Choose</option><option ${employment?'selected':''}>Full time</option></select></label>
    <fieldset><legend>Documents</legend><label>Resume<input type="file" accept="application/pdf"></label>${display?(download?'<a href="/file">resume.pdf</a>':'<span>resume.pdf</span>'):''}</fieldset>
    <fieldset><legend>Photo</legend><label>Photo file<input type="file" accept="image/png"></label>${display?`<img width="80" height="100" src="data:image/png;base64,${png.toString('base64')}">`:''}</fieldset>`;
  const server=createServer((request,response)=>{if(request.method!=='GET'){writes++;response.statusCode=405;response.end();return;}if(['/form','/file'].includes(request.url))reads++;
    if(request.url==='/file'){response.setHeader('content-type','application/pdf');response.end(bytes);}
    else{response.setHeader('content-type','text/html;charset=utf-8');response.end(html());}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({headless:true,
    executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  const sourceContext=await browser.newContext(),sourcePage=await sourceContext.newPage();
  const context={ownerId:'1',jobId:'job',siteSessionId:'session',allowedOrigin:origin,allowLoopbackForTest:true,assertCurrent:async()=>{}};
  try{
    await sourcePage.goto(origin+'/form');await sourcePage.getByLabel('Name',{exact:true}).fill('Approved original');
    await sourcePage.locator('select').selectOption({label:'Full time'});
    await sourcePage.getByLabel('Resume',{exact:true}).setInputFiles({name:'resume.pdf',mimeType:'application/pdf',buffer:bytes});
    await sourcePage.getByLabel('Photo file',{exact:true}).setInputFiles({name:'photo.png',mimeType:'image/png',buffer:png});
    const snapshot=await captureGenericActionPage(sourcePage,context),expectations=[];
    for(const [label,material] of [['Name',{materialRef:'p1',kind:'profile',sha256:genericHash('Approved original')}],
      ['Employment',{materialRef:'p2',kind:'profile',sha256:genericHash('Full time')}],
      ['Resume',{materialRef:'f1',kind:'file',sha256:sha,file:{name:'resume.pdf',mimeType:'application/pdf',sizeBytes:bytes.length,sha256:sha}}],
      ['Photo file',{materialRef:'f2',kind:'file',purpose:'PHOTO',sha256:genericHash(png),file:{name:'photo.png',mimeType:'image/png',sizeBytes:png.length,sha256:genericHash(png)}}]]){
      const element=snapshot.observation.elements.find(e=>e.name===label);
      expectations.push(await genericReadbackExpectation(snapshot,{operationId:genericHash(label),elementRef:element.ref,verified:true},material));
    }
    await snapshot.close();
    const openReadback=async({applicationUrl})=>{
      const fresh=await browser.newContext(),page=await fresh.newPage(),audit={readOnly:true,allowedWriteRequests:0,blockedWriteRequests:0};
      await fresh.route('**/*',route=>{if(route.request().method()!=='GET'){audit.blockedWriteRequests++;return route.abort();}return route.continue();});
      await page.goto(applicationUrl);return {page,audit:()=>({...audit}),close:()=>fresh.close()};
    };
    const args={sourcePage,context,expectations,openReadback};
    const unsaved=await verifyGenericReadback(args);assert.equal(unsaved.status,'needs_review');
    assert.deepEqual(unsaved.fields.map(e=>e.status),['mismatch','mismatch']);assert.equal(unsaved.files[0].status,'missing');
    name='Approved original';employment='Full time';display=true;
    const saved=await verifyGenericReadback(args);assert.equal(saved.status,'verified');assert.equal(saved.files[0].status,'bytes_match');
    assert.equal(saved.files[1].status,'bytes_match');
    assert.equal(saved.freshContext,true);assert.equal(saved.writeRequests,0);
    download=false;const partial=await verifyGenericReadback(args);assert.equal(partial.status,'partial');
    assert.equal(partial.files[0].status,'display_match');assert.equal(partial.files[0].verificationLevel,'display');
    assert.equal(writes,0);assert.equal(reads,5);
  }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
});
