import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,basename,resolve} from 'node:path';
import {holdPackageLiveFlow} from './generic-package-live-hold.mjs';

const jobId='11111111-1111-4111-8111-111111111111';
async function fixture(t,{command,throwResume=false,readOutage=false,initialExpired=false,flow={}}={}){
  const outDir=await mkdtemp(join(tmpdir(),'jobis-live-hold-'));
  t.after(()=>{assert.equal(dirname(resolve(outDir)),resolve(tmpdir()));assert.match(basename(outDir),/^jobis-live-hold-[a-zA-Z0-9]+$/);
    return rm(outDir,{recursive:true,force:true});});
  let statusCalls=0,resumeCalls=0,resultCalls=0;
  const page={isClosed:()=>false,evaluate:async fn=>{
    const code=String(fn);
    if(code.includes('genericPause')){statusCalls++;if(readOutage&&statusCalls===2)throw Error('temporary API outage');
      const available=!initialExpired&&(statusCalls===(readOutage?3:1)||statusCalls===1);
      return{available,browserPreserved:available||initialExpired&&statusCalls<3,expiresAt:new Date(Date.now()+10000).toISOString()};}
    if(code.includes('resumeGeneric')){resumeCalls++;if(throwResume)throw Error('response lost');return {state:'needs_review'};}
    if(code.includes('fetch')){if(readOutage&&++resultCalls===1)throw Error('temporary API outage');
      return {id:jobId,state:'needs_review',result:{readback:{status:'partial'}}};}
    throw Error('unexpected action');
  }};
  if(command)await writeFile(join(outDir,'live-command.json'),JSON.stringify(command));
  const report={flow:{jobId,state:'needs_review'}};
  await holdPackageLiveFlow(page,{outDir,flow,report,pollMs:1});
  return {report,resumeCalls,statusCalls,journal:JSON.parse(await readFile(join(outDir,'live-session.json'),'utf8'))};
}
test('미저장 브라우저 보존은 새 입력·재개를 자동 요청하지 않는다',async t=>{
  const result=await fixture(t);assert.equal(result.resumeCalls,0);assert.equal(result.journal.events.length,0);
  assert.equal(result.report.success,false);assert.equal(result.report.liveFinalState,'needs_review');
});
test('재개 응답이 불확실하면 같은 요청을 반복하지 않고 기존 결과를 보존한다',async t=>{
  const result=await fixture(t,{command:{schema:'package-live-command.v1',id:'22222222-2222-4222-8222-222222222222',jobId,action:'resume'},throwResume:true});
  assert.equal(result.resumeCalls,1);assert.equal(result.journal.events[0].status,'response_unconfirmed_no_retry');
  assert.equal(result.report.success,false);assert.equal(result.report.liveReadback.status,'partial');
});
test('다른 작업의 명령은 실행하거나 보존 중인 세션을 즉시 닫지 않는다',async t=>{
  const result=await fixture(t,{command:{schema:'package-live-command.v1',id:'22222222-2222-4222-8222-222222222222',jobId:'33333333-3333-4333-8333-333333333333',action:'resume'}});
  assert.equal(result.resumeCalls,0);assert.equal(result.journal.events.length,0);assert.equal(result.report.success,false);
});

test('보존 상태와 최종 결과 조회의 통신 단절은 종료나 자동 재개로 바꾸지 않는다',async t=>{
  const result=await fixture(t,{readOutage:true});
  assert.equal(result.resumeCalls,0);assert.equal(result.report.liveFinalState,'needs_review');
  assert.equal(result.journal.statusReadConfirmed,true);
  assert.deepEqual(result.journal.events.map(row=>row.status),['read_unavailable_browser_retained','read_recovered','read_unavailable_browser_retained']);
  assert.equal(JSON.stringify(result.journal).includes('temporary API outage'),false);
});

test('재개 권한이 만료돼도 남아 있는 화면은 보존하며 재개 명령은 실행하지 않는다',async t=>{
  const result=await fixture(t,{initialExpired:true,flow:{schema:'generic-package-real-flow.v1',manualResumeAuthorized:true},
    command:{schema:'package-live-command.v1',id:'22222222-2222-4222-8222-222222222222',jobId,action:'resume'}});
  assert.equal(result.resumeCalls,0);assert.ok(result.statusCalls>=3);assert.equal(result.report.liveBrowserHeld,true);
  assert.deepEqual(result.journal.events.map(row=>row.status),['resume_not_available']);
});

test('실사이트 수동 재개는 별도 opt-in이 없으면 IPC를 호출하지 않는다',async t=>{
  const result=await fixture(t,{flow:{schema:'generic-package-real-flow.v1'},
    command:{schema:'package-live-command.v1',id:'22222222-2222-4222-8222-222222222222',jobId,action:'resume'}});
  assert.equal(result.resumeCalls,0);assert.equal(result.journal.events[0].status,'manual_resume_not_authorized');
});
