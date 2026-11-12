import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { AgentClient } from '../src/agent-client.mjs';
import { InputJobClient } from '../src/input-job-client.mjs';
import {automationOwner} from '../web-preview/automation-owner.mjs';

await build({entryPoints:[resolve('src/pc-agent.ts')],outfile:resolve('.test-build/generic-cycle.cjs'),bundle:true,
  platform:'node',format:'cjs',target:'node24',external:['playwright']});
const {PcAgent}=createRequire(import.meta.url)('../.test-build/generic-cycle.cjs');
test('개발 배포 중 503은 로그아웃으로 오인하지 않고 미저장 창을 유지한다',async()=>{
  for(const code of [429,500,502,503,504,401,403]){
    const agent=new PcAgent({read:async()=>null,write:async()=>{}},()=>{},'NO_BROWSER_ALLOWED',
      ()=>automationOwner(new Response('{}',{status:code})));
    agent.stopped=false;agent.device={ownerId:'7'};agent.schedule=()=>{};
    let closes=0;agent.closeBrowsers=async()=>{closes++;};
    await agent.cycle();
    assert.equal(closes,[401,403].includes(code)?1:0);
    assert.equal(agent.status().state,[401,403].includes(code)?'account_required':'offline');
  }
  assert.equal(await automationOwner(Response.json({id:7,role:'USER',passwordChangeRequired:false})),'7');
  await assert.rejects(automationOwner(Response.json({})),/SESSION_UNAVAILABLE/);
});
test('보호 오류 재연결은 기록 보존이 성공해야만 초기화하며 일반 연결 해제와 구분한다',async()=>{
  const calls=[],store={clear:async()=>calls.push('clear'),preserveUnreadable:async()=>{calls.push('preserve');throw Error('DISK_DENIED');}};
  const agent=new PcAgent(store,()=>{},'NO_BROWSER_ALLOWED',async()=>'100');agent.closeBrowsers=async()=>{};
  agent.statusValue.state='storage_error';await assert.rejects(agent.forget(),/DISK_DENIED/);
  assert.equal(agent.status().state,'storage_error');assert.deepEqual(calls,['preserve']);
  store.preserveUnreadable=async()=>calls.push('preserved');await agent.forget();
  assert.equal(agent.status().state,'disconnected');assert.match(agent.status().message,/보존/);
  assert.deepEqual(calls,['preserve','preserved']);
  await agent.forget();assert.deepEqual(calls,['preserve','preserved','clear']);
});

test('보존 화면 재개 예약 뒤에만 보호 증거를 읽고 실패하면 수동 확인을 다시 허용한다',async()=>{
  const device={ownerId:'100',deviceId:randomUUID(),expiresAt:new Date(Date.now()+60000).toISOString()};
  const store={read:async()=>null,write:async()=>{},clear:async()=>{}};
  const agent=new PcAgent(store,()=>{},'NO_BROWSER_ALLOWED',async()=>'100');
  agent.stopped=false;agent.device=device;agent.schedule=()=>{};
  const calls=[];
  agent.interaction={reserveResume:async id=>{calls.push(['reserve',id]);return{release:async()=>calls.push(['release'])};}};
  agent.pausedGeneric={inspect:async()=>{calls.push(['inspect']);throw Error('PC_GENERIC_RESUME_VALUE_CHANGED');}};
  const job={id:randomUUID()};
  await assert.rejects(()=>agent.resumeGenericInput(job),/PC_GENERIC_RESUME_VALUE_CHANGED/);
  assert.deepEqual(calls,[['reserve',job.id],['inspect'],['release']]);
  assert.equal(agent.cycling,false);assert.equal(agent.controller,null);
  agent.interaction.reserveResume=async()=>{throw Error('PC_INTERACTION_CHANGED');};calls.length=0;
  await assert.rejects(()=>agent.resumeGenericInput(job),/PC_INTERACTION_CHANGED/);assert.deepEqual(calls,[]);
});

test('보존 화면 이어가기는 연결 조회 종료를 기다리고 중복 재개와 새 작업 수신을 막는다',async()=>{
  const device={ownerId:'100',deviceId:randomUUID(),expiresAt:new Date(Date.now()+60000).toISOString()};
  const job={id:randomUUID(),ownerId:device.ownerId,deviceId:device.deviceId,state:'needs_review',expiresAt:device.expiresAt};
  let release,started;const gate=new Promise(resolve=>release=resolve),entered=new Promise(resolve=>started=resolve),calls=[];
  const agent=new PcAgent({read:async()=>null,write:async()=>{}},()=>{},'NO_BROWSER_ALLOWED',async()=>'100');
  agent.device=device;agent.schedule=()=>{};
  agent.client={status:async()=>{started();await gate;return{state:'active',ownerId:'100',expiresAt:device.expiresAt};}};
  agent.pausedGeneric={occupied:true,inspect:async()=>{calls.push('inspect');throw Error('PC_GENERIC_RESUME_VALUE_CHANGED');}};
  agent.interaction={reserveResume:async(_id,renewal)=>{await renewal.assertCurrent();calls.push('reserve');return{release:async()=>calls.push('release')};}};
  const polling=agent.cycle();await entered;
  let settled=false;const resumed=agent.resumeGenericInput(job).then(()=>null,error=>error).finally(()=>{settled=true;});
  await new Promise(resolve=>setImmediate(resolve));
  try{
    assert.equal(settled,false,'연결 조회 중 재개를 즉시 거절하지 않는다');
    await assert.rejects(()=>agent.resumeGenericInput(job),/PC_INPUT_SESSION_BUSY_OR_BLOCKED/);
    assert.deepEqual(calls,[]);
  }finally{release();await polling;}
  assert.equal((await resumed).message,'PC_GENERIC_RESUME_VALUE_CHANGED');
  assert.deepEqual(calls,['reserve','inspect','release']);assert.equal(agent.cycling,false);
  assert.equal(agent.controller,null);
});

test('연결 조회 대기 뒤 종료나 계정 변경을 발견하면 입력을 재개하지 않는다',async()=>{
  for(const scenario of ['stopped','owner_changed']){
    const device={ownerId:'100',deviceId:randomUUID(),expiresAt:new Date(Date.now()+60000).toISOString()};
    const job={id:randomUUID(),ownerId:'100',deviceId:device.deviceId,state:'needs_review',expiresAt:device.expiresAt};
    let release,started,owner='100',reads=0;const gate=new Promise(resolve=>release=resolve),entered=new Promise(resolve=>started=resolve);
    const agent=new PcAgent({read:async()=>null,write:async()=>{}},()=>{},'NO_BROWSER_ALLOWED',async()=>owner);
    agent.device=device;agent.schedule=()=>{};agent.closeBrowsers=async()=>{};
    agent.client={status:async()=>{started();await gate;return{state:'active',ownerId:'100',expiresAt:device.expiresAt};}};
    agent.pausedGeneric={occupied:true,inspect:async()=>{reads++;}};
    agent.interaction={reserveResume:async(_id,renewal)=>{await renewal.assertCurrent();}};
    const polling=agent.cycle();await entered;
    const resumed=agent.resumeGenericInput(job).then(()=>null,error=>error);
    if(scenario==='stopped')agent.stopped=true;else owner='200';
    release();await polling;
    assert.match((await resumed).message,/PC_INPUT_SESSION_BUSY_OR_BLOCKED|PC_APP_ACCOUNT_CHANGED/);
    assert.equal(reads,0);assert.equal(agent.cycling,false);assert.equal(agent.controller,null);
  }
});

test('내장 앱과 같은 PcAgent 자동 수신에서 공통 작업을 승인 경계까지 전달한다',async()=>{
  for(const scenario of [{owner:'100'},{owner:'200'},{owner:null},{owner:'100',prior:true}]){
    const {owner,prior}=scenario;
    const device={ownerId:'100',deviceId:randomUUID(),credential:'synthetic-only',expiresAt:new Date(Date.now()+60000).toISOString()};
    const job={id:randomUUID(),ownerId:'100',deviceId:device.deviceId,state:'observing',executionMode:'generic-action.v1',
      applicationUrl:'https://forms.example/application',expiresAt:device.expiresAt,leaseToken:'a'.repeat(64)};
    let programCalls=0,inputClaims=0,otherClaims=0,agent,finish;
    const originalJournal={schema:'generic-action-job.v1',phase:'needs_review',receipts:[{operationId:'preserved'}]};
    const done=new Promise(resolve=>{finish=resolve;}),store={read:async key=>key==='device'?device:prior&&key==='generic-job-'+job.id?originalJournal:null,
      write:async key=>{assert.equal(key,'device');},clear:async()=>{}};
    agent=new PcAgent(store,()=>{if(['awaiting_program_approval','account_required','needs_review'].includes(agent.status().state))finish();},'NO_BROWSER_ALLOWED',async()=>owner);
    agent.client=new AgentClient('https://k15b103.p.ssafy.io:28443',async(url,options)=>{
      const path=new URL(url).pathname;
      if(path.endsWith('/actions/program')){programCalls++;assert.equal(options.headers['X-Jobis-Capabilities'],'generic-action.v1,generic-protocol-recovery.v1');return new Response('{"code":"WEB_ACTION_PROGRAM_MISSING"}',{status:404});}
      if(path.endsWith('/input/jobs/claim')){inputClaims++;assert.equal(options.headers['X-Jobis-Capabilities'],'generic-action.v1,generic-protocol-recovery.v1');return Response.json({job});}
      if(path.endsWith('/claim')){otherClaims++;return Response.json({job:null});}
      return Response.json({state:'active',ownerId:'100',expiresAt:device.expiresAt});
    });
    agent.inputJobs=new InputJobClient(agent.client);agent.rechecks={claim:async()=>({recheck:null})};agent.drafts={poll:async()=>({drafts:[],candidates:[]})};
    agent.genericRechecks={claim:async()=>({recheck:null})};
    let timeout;
    try{await agent.start();await Promise.race([done,new Promise((_resolve,reject)=>{timeout=setTimeout(()=>reject(Error('CYCLE_TIMEOUT')),3000);})]);
      assert.equal(programCalls,owner==='100'&&!prior?1:0);assert.equal(inputClaims,owner==='100'?1:0);assert.equal(otherClaims,0);
      assert.equal(agent.browser,null);assert.equal(agent.loginBrowser,null);
      assert.equal(agent.status().state,prior?'needs_review':owner==='100'?'awaiting_program_approval':'account_required');
      assert.deepEqual(originalJournal,{schema:'generic-action-job.v1',phase:'needs_review',receipts:[{operationId:'preserved'}]});
    }finally{clearTimeout(timeout);await agent.stop();}
  }
});


test('읽기 대조와 중앙 재개가 끝난 뒤에만 화면을 실행 중으로 정정한다',async()=>{
  const agent=new PcAgent({read:async()=>null,write:async()=>{}},()=>{},'NO_BROWSER_ALLOWED',async()=>'100');
  agent.stopped=false;agent.device={ownerId:'100',deviceId:randomUUID()};agent.schedule=()=>{};
  agent.statusValue.state='paused_unsaved';const calls=[],job={id:randomUUID()};
  agent.interaction={reserveResume:async()=>({close:async()=>calls.push('close'),release:async()=>{}})};
  agent.client={actionCall:async()=>{assert.equal(agent.status().state,'paused_unsaved');calls.push('central');return{};}};
  agent.pausedGeneric={inspect:async()=>({job,proof:{}}),take:async()=>{calls.push('readback');return{job};}};
  agent.executeGenericInput=async()=>{assert.equal(agent.status().state,'observing');assert.match(agent.status().lastJob,/남은 항목/);calls.push('execute');};
  await agent.resumeGenericInput(job);assert.deepEqual(calls,['central','readback','close','execute']);
});
