import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {executeGenericAction} from '../src/generic-action-executor.mjs';
import {createGenericActionPolicy,genericHash,genericPlanDigest} from '../src/generic-action-policy.mjs';
import {verifyGenericRequest} from '../src/generic-request-validator.mjs';

test('native 임시저장은 중립 주소에서도 submitter·폼·본문·파일 전체가 같을 때만 한 번 전송한다',{timeout:90000},async()=>{
  const bytes=Buffer.from('%PDF-1.7\nsynthetic native form attachment'),text='approved original\nsecond line';
  const cases=[
    {id:'native',pass:true,extra:'<label>Optional file<input type="file" name="optional"></label>'},
    {id:'native-urlencoded',pass:true,noFile:true,enctype:'application/x-www-form-urlencoded'},
    {id:'native-redirect',pass:true,redirect:true},
    {id:'approved-personal-field',pass:true,extra:'<label>계좌번호<input name="accountNumber" value="approved-account-reference"></label>'},
    {id:'opaque-query',pass:true,action:'/state?draftToken=opaque-query-only'},
    {id:'final-query',action:'/state?submit=true',policyOnly:true,policyError:'FINAL_COMMIT_BLOCKED'},
    {id:'opaque-body-query',action:'/state?draftToken=opaque-query-only',
      extra:'<input style="display:none" name="bodyMetadata" value="opaque-query-only">',error:/REQUEST_UNKNOWN_VALUE/},
    {id:'changed-action',button:`onclick="this.form.action='/changed'"`,error:/NATIVE_FORM_CHANGED/},
    {id:'changed-field',form:`onsubmit="this.elements.answer.value='changed original'"`,error:/NATIVE_FORM_CHANGED/},
    {id:'changed-file',form:`onsubmit="this.elements.evidence.value=''"`,error:/NATIVE_FORM_CHANGED/},
    {id:'changed-submitter',button:`onclick="this.form.requestSubmit(document.querySelector('#other'));return false"`,error:/NATIVE_FORM_CHANGED/},
    {id:'changed-button-value',form:`onsubmit="event.submitter.value='different'"`,error:/NATIVE_FORM_CHANGED/},
    {id:'changed-method',button:`onclick="this.form.method='get'"`,policyOnly:true},
    {id:'fetch',text:'approved single line',noButtonName:true,form:`onsubmit="event.preventDefault();fetch('/state',{method:'POST',body:new FormData(this,event.submitter)}).catch(()=>{})"`,error:/DRAFT_EFFECT_UNCONFIRMED/},
    {id:'changed-formdata',form:`onformdata="event.formData.set('csrf','changed-token')"`,error:/NATIVE_FORM_CHANGED/},
    {id:'duplicate-name',extra:'<input name="answer" value="same-name-conflict">',error:/DUPLICATE_FORM_FIELD/},
    {id:'final-flag',extra:'<input type="hidden" name="finalSubmit" value="true">',error:/FINAL_EFFECT/},
    {id:'password',extra:'<input type="password" name="password" value="synthetic-test-only">',captureError:/NATIVE_FORM_AUTH_BLOCKED/},
    {id:'otp',extra:'<input name="code" autocomplete="one-time-code" value="test-only">',captureError:/NATIVE_FORM_AUTH_BLOCKED/},
    {id:'access-token',extra:'<input type="hidden" name="accessToken" value="test-only">',captureError:/NATIVE_FORM_AUTH_BLOCKED/},
    {id:'unobserved-value',extra:'<input style="display:none" name="privateValue" value="not-in-approved-or-baseline">',error:/REQUEST_UNKNOWN_VALUE/},
  ];
  let writes=0,neutralReads=0,redirectReads=0;const captured=[];
  const server=createServer((request,response)=>{
    if(request.method==='POST'){writes++;const chunks=[];request.on('data',chunk=>chunks.push(chunk));request.on('end',()=>{
      captured.push(Buffer.concat(chunks));
      if(request.headers.referer?.endsWith('/native-redirect')){response.writeHead(303,{Location:'/receipt'});response.end();}
      else{response.setHeader('Content-Type','text/html');response.end('<p>Saved</p>');}});return;}
    if(request.url==='/receipt'){redirectReads++;response.setHeader('Content-Type','text/html');response.end('<p>Draft response</p>');return;}
    if(request.url.startsWith('/state'))neutralReads++;
    const row=cases.find(item=>'/'+item.id===request.url);response.setHeader('Content-Type','text/html; charset=utf-8');
    response.end(row?`<form action="${row.action??'/state'}" method="post" enctype="${row.enctype??'multipart/form-data'}" ${row.form??''}>
      <label>Answer<textarea name="answer">${row.text??text}</textarea></label><input type="hidden" name="csrf" value="existing-token">
      ${row.noFile?'':'<label>Evidence<input name="evidence" type="file"></label>'}${row.extra??''}
      <button ${row.noButtonName?'':'name="operation"'} value="keep" type="submit" ${row.button??''}>Save draft</button>
      <button id="other" name="operation" value="other" type="submit">Other action</button></form>
      <script>globalThis.formdataEvents=0;document.addEventListener('formdata',()=>globalThis.formdataEvents++,true);</script>`:'');
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  const common={approved:true,ownerId:'owner',jobId:'job',revision:'1'};
  const materials=[{...common,kind:'answer',materialRef:'answer',sha256:genericHash(text),text},
    {...common,kind:'profile',materialRef:'account',sha256:genericHash('approved-account-reference'),text:'approved-account-reference'},
    {...common,kind:'file',materialRef:'evidence',sha256:genericHash(bytes),purpose:'CERTIFICATE',
      file:{name:'evidence.pdf',mimeType:'application/pdf',sizeBytes:bytes.length,sha256:genericHash(bytes)}}];
  try{for(const item of cases){
    const context=await browser.newContext(),page=await context.newPage();page.setDefaultTimeout(8000);page.setDefaultNavigationTimeout(8000);await page.goto(origin+'/'+item.id);
    if(!item.noFile)await page.locator('input[type=file]').first().setInputFiles({name:'evidence.pdf',mimeType:'application/pdf',buffer:bytes});
    const errors=[],requests=[];let grants=0;
    const policy=await createGenericActionPolicy({context,page,allowedOrigin:origin,allowLoopbackForTest:true,assertCurrent:async()=>{},
      authorize:async plan=>({leaseId:plan.operationId,requestSha256:genericPlanDigest(plan),expiresAt:new Date(Date.now()+30000).toISOString(),requests:[]}),
      verifyRequest:async input=>{requests.push({navigation:input.request.isNavigationRequest(),type:input.request.resourceType()});
        try{return await verifyGenericRequest(input);}catch(error){errors.push(error.code??error.message);throw error;}},
      authorizeRequest:async({leaseId,request,proof})=>{grants++;return {leaseId,...request,maxBytes:request.sizeBytes,count:1,proofSha256:proof.proofSha256,expiresAt:new Date(Date.now()+20000).toISOString()};}});
    const scope={allowedOrigin:origin,ownerId:'owner',jobId:'job',siteSessionId:'session',allowLoopbackForTest:true,assertCurrent:async()=>{}};
    const snapshot=await captureGenericActionPage(page,scope),button=snapshot.observation.elements.find(row=>row.name==='Save draft'),before=writes;
    let timer;
    try{
      const execution=executeGenericAction({page,snapshot,action:{action:'click',element_ref:button.ref},knownMaterials:materials,
        checkAction:plan=>policy.checkAction(plan),journal:{begin:async()=>{
          assert.equal(await page.evaluate(()=>globalThis.formdataEvents),0,'관찰만으로 formdata 이벤트를 만들지 않음');return {status:'reserved',fresh:true};},complete:async()=>{}}});
      const run=Promise.race([execution,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('NATIVE_CASE_TIMEOUT')),10000);})]);
      if(item.pass){const receipt=await run;assert.equal(receipt.saveRequested,true);assert.equal(receipt.verified,false);
        assert.equal(receipt.network.writeRequests,1);assert.equal(grants,1);assert.equal(writes,before+1);
        assert.deepEqual(requests,[{navigation:true,type:'document'}]);
        if(item.redirect){assert.equal(redirectReads,1);assert.equal(new URL(page.url()).pathname,'/receipt');assert.equal(receipt.network.requestHashes[0].httpStatus,303);}
        if(!item.noFile){assert.ok(captured.at(-1).includes(bytes));assert.ok(captured.at(-1).includes(Buffer.from('approved original\r\nsecond line')));}
        else assert.equal(new URLSearchParams(captured.at(-1).toString()).get('answer'),'approved original\r\nsecond line');
      }else{if(item.captureError)await assert.rejects(run,item.captureError);else await assert.rejects(run);
        assert.equal(writes,before,item.id);assert.equal(grants,0,item.id);
        if(item.policyError)assert.ok(policy.blocked.includes(item.policyError),item.id);
        if(!item.policyOnly&&!item.captureError)assert.ok(errors.some(error=>item.error.test(error)),item.id+': '+errors.join(','));}
      assert.equal(neutralReads,0,'변조된 GET 목적지로 이동하지 않음');
    }finally{clearTimeout(timer);await snapshot.close();await policy.close();await context.close();}
  }}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
});
