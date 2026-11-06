import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {createGenericActionPolicy,genericHash,genericPlanDigest} from '../src/generic-action-policy.mjs';

const executablePath=process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url));
const listen=server=>new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve('http://127.0.0.1:'+server.address().port)));
const close=server=>new Promise(resolve=>server.close(resolve));

test('실제 Chromium에서 각 redirect 목적지를 검사하고 승인 POST를 재전송하지 않는다',{timeout:60000},async()=>{
  const seen=[],external=[];let scenario;
  const other=createServer((req,res)=>{external.push(req.method+' '+req.url);res.end('unexpected');});
  const externalOrigin=await listen(other);
  const server=createServer((req,res)=>{
    seen.push(req.method+' '+req.url);res.setHeader('content-type','text/html');
    if(req.url==='/form')return res.end('<form method="post" action="/save"><input name="answer" value="mock"><button name="operation" value="draft">Save draft</button></form>');
    if(req.url==='/save'){req.resume();req.on('end',()=>{res.writeHead(scenario.status,{Location:scenario.location});res.end();});return;}
    if(req.url==='/middle'){res.writeHead(302,{Location:scenario.next});res.end();return;}
    res.end('<p>Draft saved</p>');
  });
  const origin=await listen(server),browser=await chromium.launch({headless:true,executablePath});
  const cases=[
    ...[301,302,303].map(status=>({status,location:'/saved',pass:true})),
    ...[307,308].map(status=>({status,location:'/saved',code:'PC_GENERIC_REDIRECT_WRITE_BLOCKED'})),
    {status:303,location:externalOrigin+'/saved',code:'PC_GENERIC_REDIRECT_DESTINATION_BLOCKED'},
    {status:303,location:'/submit',code:'PC_GENERIC_REDIRECT_DESTINATION_BLOCKED'},
    {status:303,location:'/saved?operation=submit',code:'PC_GENERIC_REDIRECT_DESTINATION_BLOCKED'},
    {status:303,location:'/middle',next:externalOrigin+'/saved',code:'PC_GENERIC_REDIRECT_DESTINATION_BLOCKED'},
    {status:303,location:'/middle',next:'/submit',code:'PC_GENERIC_REDIRECT_DESTINATION_BLOCKED'},
    {status:303,location:'/saved',cancel:true,code:'PC_GENERIC_TEST_CANCELLED'},
  ];
  try{for(scenario of cases){
    seen.length=0;external.length=0;
    const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage();
    page.setDefaultTimeout(3000);await page.goto(origin+'/form');
    const body=Buffer.from('answer=mock&operation=draft'),plan={operationId:'synthetic-redirect',kind:'save_draft'};
    let checks=0;
    const policy=await createGenericActionPolicy({context,page,allowedOrigin:origin,allowLoopbackForTest:true,
      assertCurrent:async()=>{checks++;if(scenario.cancel&&seen.includes('POST /save'))throw Error('PC_GENERIC_TEST_CANCELLED');},
      authorize:async value=>({requestSha256:genericPlanDigest(value),expiresAt:new Date(Date.now()+15000).toISOString(),
        requests:[{method:'POST',url:origin+'/save',bodySha256:genericHash(body),maxBytes:body.length,count:1}]})});
    const lease=await policy.checkAction(plan);lease.bindEvidence({nativeForm:{frame:page.mainFrame()}});await lease.consume();
    try{
      await page.getByRole('button',{name:'Save draft'}).click().catch(()=>{});
      if(scenario.pass){const receipt=await lease.verify();assert.equal(receipt.writeRequests,1);assert.equal(receipt.requestHashes[0].httpStatus,scenario.status);
        assert.equal(page.url(),origin+'/saved');assert.equal(seen.filter(value=>value==='GET /saved').length,1);assert.ok(checks>=4);}
      else{await assert.rejects(lease.verify());assert.ok(policy.blocked.includes(scenario.code),JSON.stringify({scenario,blocked:policy.blocked}));}
      assert.equal(seen.filter(value=>value==='POST /save').length,1,'원래 POST는 한 번만 전송');
      assert.equal(seen.filter(value=>value.startsWith('POST ')).length,1,'redirect POST 재전송 없음');
      assert.equal(seen.some(value=>value.includes('submit')),false);assert.deepEqual(external,[],'허용 밖 서버 도착 0');
    }finally{await lease.close();await policy.close();await context.close();}
  }}finally{await browser.close();await Promise.all([close(server),close(other)]);}
});

test('iframe의 GET redirect와 닫힌 정책도 후속 전송 전에 차단한다',async()=>{
  const received=[];let origin;
  const server=createServer((req,res)=>{received.push(req.url);res.setHeader('content-type','text/html');
    if(req.url==='/form')return res.end('<iframe src="/frame"></iframe>');
    if(req.url==='/frame')return res.end('<button onclick="fetch(\'/redirect\').catch(()=>{})">Read</button>');
    if(req.url==='/redirect'){res.writeHead(302,{Location:'/submit'});return res.end();}res.end('unexpected');});
  origin=await listen(server);const browser=await chromium.launch({headless:true,executablePath});
  try{const context=await browser.newContext(),page=await context.newPage();await page.goto(origin+'/form');
    const policy=await createGenericActionPolicy({context,page,allowedOrigin:origin,allowLoopbackForTest:true,
      assertCurrent:async()=>{},authorize:async()=>{throw Error('Writes not authorized');}});
    const frame=page.frames().find(item=>item!==page.mainFrame());
    await frame.evaluate(async()=>{try{await fetch('/redirect');}catch{}});
    assert.ok(policy.blocked.includes('PC_GENERIC_REDIRECT_DESTINATION_BLOCKED'));assert.equal(received.includes('/submit'),false);
    const count=received.length;await policy.close();
    await frame.evaluate(async()=>{try{await fetch('/redirect');}catch{}});
    assert.equal(received.length,count,'정책 종료 후 요청 없음');
    const resumed=await createGenericActionPolicy({context,page,allowedOrigin:origin,allowLoopbackForTest:true,
      assertCurrent:async()=>{},authorize:async()=>{throw Error('No new write authority');}});
    await frame.evaluate(async()=>{try{await fetch('/redirect');}catch{}});
    assert.equal(received.length,count+1,'새 경계 설치 뒤 같은 화면의 읽기만 재개');
    assert.ok(resumed.blocked.includes('PC_GENERIC_REDIRECT_DESTINATION_BLOCKED'));await resumed.close();
  }finally{await browser.close();await close(server);}
});

test('기존 별도 프로세스 iframe에도 redirect 경계를 먼저 설치한다',async()=>{
  const seen=[];let origin,frameOrigin;
  const server=createServer((req,res)=>{seen.push(req.url);res.setHeader('content-type','text/html');res.setHeader('Access-Control-Allow-Origin','*');
    if(req.url==='/form')return res.end(`<iframe src="${frameOrigin}/frame"></iframe>`);
    if(req.url==='/frame')return res.end('<p>Isolated frame</p>');
    if(req.url==='/redirect'){res.writeHead(303,{Location:'/submit'});return res.end();}res.end('unexpected');});
  origin=await listen(server);frameOrigin=origin.replace('127.0.0.1','isolated.jobis.test');
  const browser=await chromium.launch({headless:true,executablePath,args:['--site-per-process','--host-resolver-rules=MAP isolated.jobis.test 127.0.0.1']});
  try{const context=await browser.newContext(),page=await context.newPage();await page.goto(origin+'/form');
    const frame=page.frames().find(item=>item.url().startsWith(frameOrigin));assert.ok(frame);
    // 성공해야 실제 별도 CDP target이라는 증거다. 일반 iframe fallback만 시험하지 않는다.
    const probe=await context.newCDPSession(frame);await probe.detach();
    const policy=await createGenericActionPolicy({context,page,allowedOrigin:origin,allowLoopbackForTest:true,
      assertCurrent:async()=>{},authorize:async()=>{throw Error('No write authority');}});
    await frame.evaluate(async url=>{try{await fetch(url);}catch{}},origin+'/redirect');
    assert.ok(seen.includes('/redirect'));assert.equal(seen.includes('/submit'),false);
    assert.ok(policy.blocked.includes('PC_GENERIC_REDIRECT_DESTINATION_BLOCKED'));await policy.close();
  }finally{await browser.close();await close(server);}
});
