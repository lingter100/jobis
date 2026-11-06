import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { AgentClient } from '../src/agent-client.mjs';
import { InputJobClient } from '../src/input-job-client.mjs';

await build({entryPoints:[resolve('src/pc-agent.ts')],outfile:resolve('.test-build/generic-cycle.cjs'),bundle:true,
  platform:'node',format:'cjs',target:'node24',external:['playwright']});
const {PcAgent}=createRequire(import.meta.url)('../.test-build/generic-cycle.cjs');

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
