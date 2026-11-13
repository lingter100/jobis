import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { captureGenericActionPage } from '../src/generic-action-observer.mjs';
import { executeGenericAction,genericFilePurposes } from '../src/generic-action-executor.mjs';
import { createGenericActionPolicy,genericHash,genericPlanDigest } from '../src/generic-action-policy.mjs';
import { verifyGenericRequest } from '../src/generic-request-validator.mjs';
import { genericFileSelection } from '../src/generic-file-selection.mjs';
import { genericReadbackExpectation,verifyGenericReadback } from '../src/generic-action-readback.mjs';

// 승인 집합은 시험용 중앙 응답이다. 실제 모델 매칭 또는 실제 채용 사이트 결과로 세지 않는다.
test('복수 첨부 원본·임시저장·새 연결 다운로드를 확인하고 중복 입력을 하지 않는다',async()=>{
  // 12MiB보다 큰 실제 multipart 요청으로 과거 단일파일 전송 상한 회귀도 확인한다.
  const content=['alpha','beta'].map(name=>{const bytes=Buffer.alloc(6*1024*1024);bytes.write('%PDF-1.7\nsynthetic certificate '+name);return bytes;});
  const materials=content.map((bytes,index)=>({approved:true,ownerId:'owner',jobId:'job',revision:'1',kind:'file',
    materialRef:'file-'+index,purpose:'CERTIFICATE',sha256:genericHash(bytes),
    file:{name:'certificate-'+index+'.pdf',mimeType:'application/pdf',sizeBytes:bytes.length,sha256:genericHash(bytes)}}));
  const selected={...materials[0],files:materials};let uploads=0,saves=0,saved=false;
  const server=createServer((request,response)=>{
    if(request.method==='POST'){const chunks=[];request.on('data',chunk=>chunks.push(chunk));request.on('end',()=>{
      if(request.url==='/upload'){uploads++;const body=Buffer.concat(chunks);for(const bytes of content)assert.ok(body.includes(bytes));}
      if(request.url==='/draft'){saves++;saved=true;}response.setHeader('Content-Type','application/json');response.end('{}');});return;}
    const download=/^\/file\/(\d)$/.exec(request.url);
    if(download){response.setHeader('Content-Type','application/pdf');response.end(content[Number(download[1])]);return;}
    response.setHeader('Content-Type','text/html; charset=utf-8');response.end(`<fieldset><legend>Certificates</legend>
      <label>자격증 증빙<input name="certificates" type="file" accept="application/pdf" multiple
      onchange="const body=new FormData();for(const file of this.files)body.append(this.name,file);fetch('/upload',{method:'POST',body})"></label>
      ${saved?materials.map((m,i)=>'<a download href="/file/'+i+'">'+m.file.name+'</a>').join(''):''}</fieldset>
      <button type="button" onclick="fetch('/draft',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({draft:true})})">Save draft</button>`);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  const context=await browser.newContext(),page=await context.newPage();
  const browserErrors=[];page.on('pageerror',error=>browserErrors.push(error.message));page.on('requestfailed',request=>browserErrors.push(request.failure()?.errorText));
  const scope={allowedOrigin:origin,ownerId:'owner',jobId:'job',siteSessionId:'session',allowLoopbackForTest:true,assertCurrent:async()=>{}};
  const rows=new Map(),journal={async begin(plan){if(rows.has(plan.operationId))return rows.get(plan.operationId);rows.set(plan.operationId,{status:'uncertain'});return {status:'reserved',fresh:true};},
    async complete(receipt){rows.set(receipt.operationId,{status:'completed',receipt});}};
  const policy=await createGenericActionPolicy({context,page,allowedOrigin:origin,allowLoopbackForTest:true,assertCurrent:async()=>{},verifyRequest:verifyGenericRequest,
    authorize:async plan=>({leaseId:plan.operationId,requestSha256:genericPlanDigest(plan),expiresAt:new Date(Date.now()+30000).toISOString(),requests:[]}),
    authorizeRequest:async({leaseId,request,proof})=>({leaseId,...request,maxBytes:request.sizeBytes,count:1,proofSha256:proof.proofSha256,expiresAt:new Date(Date.now()+25000).toISOString()})});
  const expectations=[];let bytesLoaded=0;
  async function act(name,action,material){const snapshot=await captureGenericActionPage(page,scope),target=snapshot.observation.elements.find(e=>e.name===name);
    try{const receipt=await executeGenericAction({page,snapshot,action:{action,element_ref:target.ref},journal,
      checkAction:plan=>policy.checkAction(plan),resolveMaterial:async()=>material,
      resolveFile:async item=>{bytesLoaded++;return Buffer.from(content[materials.findIndex(row=>row.materialRef===item.materialRef)]);}});
      if(action==='upload'&&!receipt.alreadyMatched)for(const item of material.files)expectations.push(await genericReadbackExpectation(snapshot,receipt,item));return receipt;
    }catch(error){error.message+=' '+JSON.stringify(policy.blocked);throw error;}finally{await snapshot.close();}}
  try{
    await page.goto(origin+'/form');
    const receipt=await act('자격증 증빙','upload',selected);
    assert.equal(receipt.verified,true);assert.equal(receipt.uploadCompleteVerified,false);assert.equal(receipt.fileMaterials.length,2);
    assert.equal(uploads,1,JSON.stringify({network:receipt.network,browserErrors,blocked:policy.blocked}));assert.equal(bytesLoaded,2);
    const repeat=await act('자격증 증빙','upload',selected);
    assert.equal(repeat.alreadyMatched,true);assert.equal(repeat.writeAttempted,false);assert.equal(uploads,1);assert.equal(bytesLoaded,2);
    await assert.rejects(act('자격증 증빙','upload',materials[0]),/EXISTING_FILE/);
    assert.equal(await page.locator('input[type=file]').evaluate(element=>element.files.length),2);assert.equal(uploads,1);
    await act('Save draft','click');assert.equal(saves,1);
    const result=await verifyGenericReadback({sourcePage:page,expectations,context:scope,openReadback:async()=>{
      const fresh=await browser.newContext(),freshPage=await fresh.newPage();return {page:freshPage,close:()=>fresh.close(),audit:()=>({readOnly:true,allowedWriteRequests:0})};}});
    assert.equal(result.status,'verified');assert.deepEqual(result.files.map(row=>row.status),['bytes_match','bytes_match']);assert.equal(uploads,1);assert.equal(saves,1);
    const meta={multiple:true,accept:['application/pdf']};
    assert.throws(()=>genericFileSelection({...materials[0],files:[materials[0],materials[0]]},meta,scope,['CERTIFICATE']),/DUPLICATE_FILE/);
    assert.throws(()=>genericFileSelection({...materials[0],files:[materials[0],{...materials[1],jobId:'other-job'}]},meta,scope,['CERTIFICATE']),/NOT_AUTHORIZED/);
    assert.throws(()=>genericFileSelection(selected,{...meta,multiple:false},scope,['CERTIFICATE']),/GROUP_NOT_ALLOWED/);
    assert.throws(()=>genericFileSelection(selected,meta,scope,['RESUME']),/PURPOSE_UNCONFIRMED/);
    // 한 파일만 받는 칸의 이름이 용도를 둘 적어도("자격증 및 수상") 승인 파일의 용도가 그중 하나면 받고, 아니면 거절한다.
    assert.equal(genericFileSelection(materials[0],{...meta,multiple:false},scope,genericFilePurposes({name:'자격증 및 수상 내역'})).length,1);
    assert.throws(()=>genericFileSelection(materials[0],{...meta,multiple:false},scope,genericFilePurposes({name:'이력서 및 경력기술서'})),/PURPOSE_UNCONFIRMED/);
    const language={...materials[0],purpose:'OTHER',title:'TOEIC 성적표'};
    assert.equal(genericFileSelection(language,meta,scope,genericFilePurposes({name:'어학 시험 성적표'})).length,1);
    assert.throws(()=>genericFileSelection(language,meta,scope,genericFilePurposes({name:'대학교 성적 증명서'})),/PURPOSE_UNCONFIRMED/);
    const fresh=await browser.newContext(),savedPage=await fresh.newPage();await savedPage.goto(origin+'/form');
    const savedSnapshot=await captureGenericActionPage(savedPage,scope);
    try{await assert.rejects(executeGenericAction({page:savedPage,snapshot:savedSnapshot,action:{action:'upload',element_ref:savedSnapshot.observation.elements.find(e=>e.type==='file').ref},
      checkAction:()=>{throw Error('must not authorize');},resolveMaterial:async()=>selected,resolveFile:async()=>{throw Error('must not load');},journal}),/EXISTING_ATTACHMENT/);}
    finally{await savedSnapshot.close();await fresh.close();}
    assert.equal(uploads,1);assert.equal(saves,1);
  }finally{await policy.close();await context.close();await browser.close();await new Promise(resolve=>server.close(resolve));}
});
