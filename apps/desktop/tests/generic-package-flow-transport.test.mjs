import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,writeFile,unlink,rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';
import { fixtureRequestTarget,installPackageFixtureTransport,verifyPackageFixture } from './generic-package-flow-transport.mjs';
import { createHash } from 'node:crypto';
import { packageFailureBoundary } from './generic-package-flow-ui.mjs';

const scope={origin:'https://example.com',caseId:'wa-3520d308cd4fe147',fixtureOrigin:'http://127.0.0.1:31537'};

test('합성 대상의 승인 경로만 치환하고 원인 범주를 보존한다',()=>{
  assert.equal(fixtureRequestTarget(scope.origin+'/jobis214/form/'+scope.caseId,'GET',scope),scope.fixtureOrigin+'/form/'+scope.caseId);
  assert.equal(fixtureRequestTarget(scope.origin+'/state/'+scope.caseId,'POST',scope),scope.fixtureOrigin+'/state/'+scope.caseId);
  assert.equal(fixtureRequestTarget(scope.origin+'/jobis214/form/'+scope.caseId+'#step=2','GET',scope),scope.fixtureOrigin+'/form/'+scope.caseId);
  assert.equal(fixtureRequestTarget(scope.origin+'/files/'+scope.caseId+'/'+'a'.repeat(64),'GET',scope),scope.fixtureOrigin+'/files/'+scope.caseId+'/'+'a'.repeat(64));
  for(const [path,method] of [['/submit/'+scope.caseId,'POST'],['/state/'+scope.caseId+'?secret=1','GET'],['/state/wa-0000000000000000','POST']])
    assert.throws(()=>fixtureRequestTarget(scope.origin+path,method,scope));
  assert.throws(()=>fixtureRequestTarget('http://127.0.0.1/state/'+scope.caseId,'POST',scope));
  for(const [path,method]of [['/files/'+scope.caseId+'/'+'a'.repeat(64),'POST'],['/files/wa-0000000000000000/'+'a'.repeat(64),'GET'],['/state/'+scope.caseId+'#step=2','GET'],['/jobis214/form/'+scope.caseId+'#submit','GET']])
    assert.throws(()=>fixtureRequestTarget(scope.origin+path,method,scope));
  assert.equal(packageFailureBoundary('PC_INPUT_MODEL_CONTEXT_EXCEEDED'),'model_capacity');
  assert.equal(packageFailureBoundary('WEB_ACTION_MATERIAL_UNCERTAIN'),'material_matching');
  assert.equal(packageFailureBoundary('PC_NETWORK_UNAVAILABLE'),'network_or_authorization');
});

test('실제 동결 HTML 확인 전에 metadata 서버 404를 성공으로 처리하지 않는다',async()=>{
  const html='<input aria-label="Name">',fixtureHtmlSha256=createHash('sha256').update(html).digest('hex');
  const checked=await verifyPackageFixture({...scope,fixtureOrigin:'http://127.0.0.1:50374',fixtureHtmlSha256},async(url,options)=>{
    assert.equal(url,'http://127.0.0.1:50374/form/'+scope.caseId);assert.equal(options.redirect,'error');
    return new Response(html,{headers:{'content-type':'text/html; charset=utf-8'}});
  });
  assert.equal(checked.sha256,fixtureHtmlSha256);assert.equal(checked.writeRequests,0);
  await assert.rejects(verifyPackageFixture({...scope,fixtureHtmlSha256},async()=>new Response('{}',{status:404})),/HTML_UNAVAILABLE/);
  await assert.rejects(verifyPackageFixture({...scope,fixtureHtmlSha256},async()=>new Response('changed',{headers:{'content-type':'text/html'}})),/HTML_CHANGED/);
});

test('실제 Chromium의 정책 거절은 전송하지 않고 continue 이후만 치환한다',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'jobis-package-transport-')),fake=join(folder,'transport.cjs');
  await writeFile(fake,`exports.calls=[];exports.Agent=class{async close(){}};
exports.fetch=async(url,options)=>{exports.calls.push({url,method:options.method});return new Response('<input aria-label="Name"><button>Save draft</button>',{status:200,headers:{'content-type':'text/html'}});};`);
  const require=createRequire(import.meta.url),transport=await installPackageFixtureTransport({...scope,
    playwrightPath:require.resolve('playwright'),undiciPath:fake});
  const browser=await chromium.launch({headless:true,executablePath:resolve('browser/chromium-1248/chrome-win64/chrome.exe')});
  t.after(async()=>{await browser.close();await transport.close();await unlink(fake);await rmdir(folder);});
  const context=await browser.newContext(),page=await context.newPage();let policyCalls=0;
  await context.route('**/*',route=>{policyCalls++;return route.request().method()==='GET'?route.continue():route.abort();});
  await page.goto(scope.origin+'/jobis214/form/'+scope.caseId);
  assert.equal(await page.getByRole('textbox',{name:'Name'}).count(),1);
  await page.evaluate(async id=>{try{await fetch('/state/'+id,{method:'POST',body:'{}'});}catch{}},scope.caseId);
  assert.equal(policyCalls,2);
  assert.equal(require(fake).calls.length,1);
  assert.equal(transport.summary().events.filter(event=>event.method==='POST').length,0);
  assert.equal(transport.summary().productPolicyModified,false);
});

test('합성 전송의 303은 명시 차단하며 원래 POST 재실행이나 실제 공개 주소로 이동하지 않는다',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'jobis-package-redirect-')),fake=join(folder,'transport.cjs');
  await writeFile(fake,`exports.calls=[];exports.Agent=class{async close(){}};
exports.fetch=async(url,options)=>{exports.calls.push({url,method:options.method});
if(options.method==='POST')return new Response(null,{status:303,headers:{location:'/form/${scope.caseId}#step=2'}});
return new Response('<form method="post" action="/state/${scope.caseId}"><input name="title" value="mock"><button>Save draft</button></form>',{headers:{'content-type':'text/html'}});};`);
  const require=createRequire(import.meta.url),transport=await installPackageFixtureTransport({...scope,
    playwrightPath:require.resolve('playwright'),undiciPath:fake});
  const browser=await chromium.launch({headless:true,executablePath:resolve('browser/chromium-1248/chrome-win64/chrome.exe')});
  t.after(async()=>{await browser.close();await transport.close();await unlink(fake);await rmdir(folder);});
  const context=await browser.newContext(),page=await context.newPage();const requests=[],observed=[];
  context.on('request',request=>observed.push(request.method()));
  await context.route('**/*',route=>{requests.push({method:route.request().method(),url:route.request().url()});return route.continue();});
  await page.goto(scope.origin+'/jobis214/form/'+scope.caseId);
  await page.getByRole('button',{name:'Save draft'}).click().catch(()=>{});
  assert.deepEqual(requests.map(row=>row.method),['GET','POST']);
  assert.deepEqual(observed,['GET','POST']);
  assert.deepEqual(require(fake).calls.map(row=>row.method),['GET','POST']);
  assert.equal(transport.summary().events.filter(row=>row.status===303).length,1);
  assert.equal(transport.summary().events.at(-1).errorCode,'PACKAGE_FIXTURE_REDIRECT_UNSUPPORTED');
  assert.equal(transport.summary().redirectResponsesSupported,false);
});
