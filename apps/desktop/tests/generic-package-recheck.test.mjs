import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {createPackageRecheckGuard,createPackageInspectionGuard,verifySavedPackageFixture,validatePackageRecheck,packageRecheckJobHash,packageRecheckStateMatches,savePackageRecheckResult} from './generic-package-recheck.mjs';
import {fixtureRequestTarget} from './generic-package-flow-transport.mjs';

const hash=value=>createHash('sha256').update(value).digest('hex');
const job='11111111-1111-4111-8111-111111111111',device='22222222-2222-4222-8222-222222222222',id='33333333-3333-4333-8333-333333333333';
const scope={schema:'generic-package-recheck.v1',syntheticOnly:true,readOnly:true,origin:'https://example.com',caseId:'wa-3520d308cd4fe147',
  fixtureOrigin:'http://127.0.0.1:64275',jobId:job,deviceId:device,expectedOwnerId:'2'};

test('완료 작업 화면 조회는 모든 수신 요청을 전송 전에 비우고 승인·재조회·저장을 차단한다',()=>{
  const guard=createPackageInspectionGuard(job),prefix='/api/v1/pc-question-agent/devices/'+device;
  for(const suffix of ['/claim','/input/jobs/claim','/input/drafts/claim','/input/drafts/rechecks/claim'])
    assert.equal(guard.decide(prefix+suffix,'POST'),'empty_claim');
  assert.equal(guard.decide(prefix+'/input/action-rechecks/claim','POST'),'empty_recheck');
  assert.equal(guard.decide('/api/v1/automation-input/jobs/'+job,'GET'),'allow');
  assert.equal(guard.decide('/api/v1/automation-material-previews','POST'),'allow');
  for(const path of ['/api/v1/automation-input/jobs','/api/v1/automation-input/jobs/'+job+'/action-program',
    '/api/v1/automation-input/jobs/'+job+'/action-rechecks',prefix+'/input/jobs/'+job+'/actions/result',prefix+'/revoke'])
    assert.throws(()=>guard.decide(path,'POST'),/INSPECTION_MUTATION_FORBIDDEN/);
  assert.throws(()=>guard.decide('/api/v1/automation-input/jobs/'+job,'DELETE'),/INSPECTION_MUTATION_FORBIDDEN/);
  assert.throws(()=>createPackageInspectionGuard('invalid'));
});

test('화면 이미지 실패 전에 읽기 결과를 보존하고 실패한 문구 검증을 성공으로 바꾸지 않는다',async t=>{
  const root=await mkdtemp(join(tmpdir(),'jobis-recheck-'));t.after(()=>rm(root,{recursive:true,force:true}));
  let calls=0;
  for(const success of [true,false]){
    const result=await savePackageRecheckResult({async screenshot(){calls++;
      assert.equal(JSON.parse(await readFile(join(root,'recheck-result.json'))).success,success);
      throw Object.assign(Error('synthetic timeout'),{name:'TimeoutError'});
    }},root,{success,uiResultVisible:success,wholeFormComplete:false});
    assert.equal(result.success,success);assert.equal(result.screenshot.saved,false);
    assert.equal(JSON.parse(await readFile(join(root,'recheck-result.json'))).success,success);
  }
  assert.equal(calls,2);
});

test('같은 소유자의 확인 필요 상태만 기존 작업 읽기 재조회에서 허용한다',()=>{
  const current={state:'needs_review',ownerId:'2'};
  assert.equal(packageRecheckStateMatches(current,'ready',scope),true);
  assert.equal(packageRecheckStateMatches(current,'ready',null),false);
  assert.equal(packageRecheckStateMatches({...current,ownerId:'1'},'ready',scope),false);
  assert.equal(packageRecheckStateMatches(current,'account_required',scope),false);
  for(const state of ['offline','storage_error','account_required','disconnected','paused_unsaved','running'])
    assert.equal(packageRecheckStateMatches({...current,state},'ready',scope),false);
  assert.equal(packageRecheckStateMatches({state:'ready'},'ready',null),true);
});

test('기존 작업 재조회는 UUID를 전송 전에 한 번 기록하며 입력과 재생성을 거절한다',async t=>{
  const root=await mkdtemp(join(tmpdir(),'jobis-recheck-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const config={...scope,checkpointPath:join(root,'package-recheck-once-test.json')},guard=createPackageRecheckGuard(config);
  const prefix='/api/v1/pc-question-agent/devices/'+device;
  assert.equal(guard.decide(prefix+'/input/jobs/claim','POST','{}'),'empty_claim');
  assert.equal(guard.decide(prefix+'/input/drafts','GET'),'empty_claim');
  assert.equal(guard.decide(prefix+'/input/action-rechecks/claim','POST','{}'),'empty_recheck');
  const create='/api/v1/automation-input/jobs/'+job+'/action-rechecks',body=JSON.stringify({id,expectedOwnerId:'2'});
  assert.equal(guard.decide(create,'POST',Buffer.from(body)),'allow');
  const saved=JSON.parse(await readFile(config.checkpointPath));assert.equal(saved.recheckId,id);assert.equal(saved.phase,'create_dispatched');
  assert.equal(guard.decide(prefix+'/input/action-rechecks/claim','POST','{}'),'allow');
  assert.equal(guard.decide(prefix+'/input/action-rechecks/'+id+'/result','POST','{}'),'allow');
  assert.throws(()=>guard.decide(create,'POST',body),/ALREADY_ATTEMPTED/);
  assert.throws(()=>createPackageRecheckGuard(config).decide(create,'POST',body),/ALREADY_ATTEMPTED/);
  for(const path of ['/api/v1/automation-input/jobs',create.replace(job,device),'/api/v1/automation-input/jobs/'+job+'/action-program',prefix+'/input/jobs/'+job+'/actions/suggest',prefix+'/input/action-rechecks/'+job+'/result'])
    assert.throws(()=>guard.decide(path,'POST','{}'),/MUTATION_FORBIDDEN/);
});

test('읽기 전송은 파일 GET을 유지하고 저장 POST를 차단한다',()=>{
  assert.equal(fixtureRequestTarget(scope.origin+'/files/'+scope.caseId+'/'+'a'.repeat(64),'GET',scope),scope.fixtureOrigin+'/files/'+scope.caseId+'/'+'a'.repeat(64));
  assert.throws(()=>fixtureRequestTarget(scope.origin+'/state/'+scope.caseId,'POST',scope),/OUT_OF_SCOPE/);
});

test('완료 재조회 표시 확인은 기존 UUID만 읽고 생성과 PC 재조회를 다시 실행하지 않는다',async t=>{
  const root=await mkdtemp(join(tmpdir(),'jobis-recheck-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const config={...scope,checkpointPath:join(root,'package-recheck-once-test.json'),savedStatePath:join(root,'saved-state.json'),
    savedStateSha256:'a'.repeat(64),fixtureHtmlSha256:'b'.repeat(64),originalJobSha256:'c'.repeat(64)};
  await writeFile(config.checkpointPath,JSON.stringify({jobId:job,recheckId:id,readOnly:true,originalJobSha256:config.originalJobSha256}));
  validatePackageRecheck(config,job,root,id);
  assert.throws(()=>validatePackageRecheck(config,job,root,device));
  assert.throws(()=>validatePackageRecheck(config,job,root),/ALREADY_ATTEMPTED/);
  const guard=createPackageRecheckGuard(config,id),prefix='/api/v1/pc-question-agent/devices/'+device;
  assert.equal(guard.decide('/api/v1/automation-input/jobs/'+job+'/action-program','GET'),'allow');
  assert.equal(guard.decide(prefix+'/input/action-rechecks/claim','POST','{}'),'empty_recheck');
  assert.throws(()=>guard.decide('/api/v1/automation-input/jobs/'+job+'/action-rechecks','POST',JSON.stringify({id,expectedOwnerId:'2'})),/INSPECTION_ONLY/);
  assert.throws(()=>guard.decide(prefix+'/input/action-rechecks/'+id+'/result','POST','{}'),/MUTATION_FORBIDDEN/);
});

test('저장 파일·현재 GET·저장 후 HTML을 대조하고 기존 초기 해시나 상태 변경을 거절한다',async t=>{
  const root=await mkdtemp(join(tmpdir(),'jobis-recheck-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const bytes=JSON.stringify({fields:{name:'synthetic'},files:{photo:{sha256:'a'.repeat(64)}}},null,2),html='<input value="synthetic">';
  const config={...scope,savedStatePath:join(root,'saved-state.json'),savedStateSha256:hash(bytes),fixtureHtmlSha256:hash(html),
    originalJobSha256:packageRecheckJobHash({id:job,state:'needs_review'}),checkpointPath:join(root,'package-recheck-once-test.json')};
  await writeFile(config.savedStatePath,bytes);validatePackageRecheck(config,job,root);
  const get=async url=>url.includes('/state/')?new Response(JSON.stringify(JSON.parse(bytes))):new Response(html,{headers:{'content-type':'text/html'}});
  const result=await verifySavedPackageFixture(config,get);assert.equal(result.writeRequests,0);assert.equal(result.stateFileSha256,hash(bytes));
  await assert.rejects(verifySavedPackageFixture({...config,fixtureHtmlSha256:'0'.repeat(64)},get),/HTML_CHANGED/);
  await assert.rejects(verifySavedPackageFixture(config,async()=>new Response('{}')),/SAVED_GET_CHANGED/);
  assert.equal(packageRecheckJobHash({a:1,b:2}),packageRecheckJobHash({b:2,a:1}));
});
