import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { AgentClient } from '../src/agent-client.mjs';

// 외부 브라우저 생성만 합성 Chromium 화면으로 바꾸며 PcAgent·실제 인증 전환·문항 실행기는 그대로 쓴다.
await build({entryPoints:[resolve('src/pc-agent.ts')],outfile:resolve('.test-build/generic-question-auth.cjs'),bundle:true,
  platform:'node',format:'cjs',target:'node24',external:['playwright'],plugins:[{name:'synthetic-browser-only',setup(builder){
    builder.onResolve({filter:/^(?:\.\/generic-question-browser\.mjs|\.\/input-page-browser\.ts)$/},args=>({path:args.path,namespace:'synthetic-question-browser'}));
    builder.onLoad({filter:/.*/,namespace:'synthetic-question-browser'},args=>({loader:'js',contents:args.path.endsWith('generic-question-browser.mjs')?
      'export const openGenericQuestionPage=(args)=>globalThis.__jobisQuestionAuthTest.open(args);':
      'export const openInputLogin=(...args)=>globalThis.__jobisQuestionAuthTest.login(...args);export const openInputPage=()=>{throw Error("UNEXPECTED_INPUT")};export const openInputReadback=openInputPage;export const openInteractiveInputReadback=openInputPage;'}));
  }}]});
const {PcAgent}=createRequire(import.meta.url)('../.test-build/generic-question-auth.cjs');

test('실제 PcAgent 범용 문항 경로가 로그인 대기·복귀 상태를 전달하고 인증 창을 닫은 뒤 문항을 저장한다',async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  const origin='https://forms.example',applicationUrl=origin+'/apply',states=[],events=[],saved=new Map();
  let loginOpened=0,loginClosed=0,suggestions=0,result,loginTimer;
  const expiresAt=new Date(Date.now()+45000).toISOString(),device={ownerId:'100',deviceId:randomUUID(),credential:'SYNTHETIC_DEVICE_TOKEN',expiresAt};
  const job={jobId:randomUUID(),ownerId:'100',applicationId:randomUUID(),requestId:randomUUID(),applicationUrl,
    adapterId:'generic-question.v1',includeAuthenticated:false,generation:1,leaseToken:'A'.repeat(40)+'_-A',expiresAt};
  const store={read:async key=>saved.get(key)??null,write:async(key,value)=>saved.set(key,value),clear:async()=>saved.clear()};
  let agent;
  async function surface(url,storageState,login=false){
    const context=await browser.newContext({storageState,serviceWorkers:'block'});await context.route('**/*',async route=>{
      assert.equal(new URL(route.request().url()).origin,origin);
      const authorized=(await context.cookies()).some(c=>c.name==='synthetic-auth');
      await route.fulfill({contentType:'text/html; charset=utf-8',body:authorized?
        '<label>협업 경험을 설명하세요.<textarea maxlength="500"></textarea></label>':
        '<h1>로그인</h1><label>이메일<input type="email"></label><input type="password">'});
    });
    const page=await context.newPage();await page.goto(url);
    return {page,audit:{readOnly:true,allowedWriteRequests:0,unreadReasons:[]},close:async()=>{if(login)loginClosed++;await context.close();}};
  }
  globalThis.__jobisQuestionAuthTest={open:args=>surface(args.url,args.storageState),login:async(url,_path,_signal,state)=>{
    loginOpened++;assert.equal(agent.status().state,'waiting_auth');assert.ok(events.includes('waiting_auth'));
    const session=await surface(url,state,true);
    loginTimer=setTimeout(async()=>{await session.page.context().addCookies([{name:'synthetic-auth',value:'test-only',url:origin}]);await session.page.goto(applicationUrl);},150);
    return session;
  }};
  agent=new PcAgent(store,()=>states.push(agent.status().state),'SYNTHETIC_TEST_BROWSER',async()=>device.ownerId);
  agent.device=device;
  agent.client=new AgentClient('https://k15b103.p.ssafy.io:28443',async(url,options)=>{
    const body=JSON.parse(options.body),path=new URL(url).pathname;
    if(path.endsWith('/events')){events.push(body.state);return Response.json({stored:true});}
    if(path.endsWith('/question-suggestions')){suggestions++;assert.match(body.leaseToken,/^[A-Za-z0-9_-]{43}$/);assert.equal(body.generation,1);
      assert.equal(body.observation.elements.some(e=>e.type==='password'||e.type==='email'),false);
      return Response.json({suggestion:{question_refs:body.observation.elements.filter(e=>e.tag==='textarea').map(e=>e.ref),next_action:{action:'done',element_ref:null}},modelRef:'synthetic-selector'});}
    if(path.endsWith('/result')){result=body;return Response.json({stored:true});}
    throw Error('UNEXPECTED_CENTRAL_REQUEST');
  });
  try{
    await agent.execute(job);
    assert.equal(loginOpened,1);assert.equal(loginClosed,1);assert.equal(suggestions,1);
    assert.ok(states.includes('waiting_auth'));assert.deepEqual(events,['running','waiting_auth','running']);
    assert.equal(result.pages[0].questions[0].text,'협업 경험을 설명하세요.');assert.equal(result.unreadReasons.length,0);
    assert.equal(agent.status().state,'ready');assert.ok([...saved.keys()].some(key=>key.startsWith('input-site-')));
  }finally{clearTimeout(loginTimer);await agent.stop();await browser.close();delete globalThis.__jobisQuestionAuthTest;}
});
