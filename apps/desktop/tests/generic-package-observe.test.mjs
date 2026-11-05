import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {validatePackageObserve,createPackageObserveGuard} from './generic-package-observe.mjs';

const device='22222222-2222-4222-8222-222222222222',id='11111111-1111-4111-8111-111111111111';
const config=root=>({schema:'generic-package-observe.v1',readOnly:true,realEmployer:true,expectedOwnerId:'2',deviceId:device,
  postingId:'native-fairy-294',positionId:'native-position',applicationUrl:'https://kimm.fairy.im/application/application-forms/294?page=3',
  expectedMaterials:{profile:52,files:5,answers:0},checkpointPath:join(root,'package-observe-once-kimm-294.json')});

test('실사이트 관찰은 기존 자료 범위와 한 번의 작업만 허용하고 입력 권한은 발급하지 않는다',async t=>{
  const root=await mkdtemp(join(tmpdir(),'jobis-observe-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const scope=config(root);validatePackageObserve(scope,root);const guard=createPackageObserveGuard(scope);
  const prefix='/api/v1/pc-question-agent/devices/'+device;
  const body=JSON.stringify({id,deviceId:device,expectedOwnerId:'2',postingId:scope.postingId,positionId:scope.positionId});
  assert.equal(guard.decide(prefix+'/input/jobs/claim','POST','{}'),'empty_claim');
  assert.equal(guard.decide('/api/v1/automation-input/jobs','POST',Buffer.from(body)),'allow');
  assert.equal(JSON.parse(await readFile(scope.checkpointPath)).jobId,id);
  assert.equal(guard.decide(prefix+'/input/jobs/claim','POST','{}'),'empty_claim');
  guard.created();assert.equal(guard.decide(prefix+'/input/jobs/claim','POST','{}'),'allow');
  assert.equal(guard.decide(prefix+'/input/jobs/claim','POST','{}'),'empty_claim');
  assert.equal(guard.decide(prefix+'/input/observations','POST','{}'),'allow');
  for(const action of ['heartbeat','auth-required','auth-resumed','observed','failed'])
    assert.equal(guard.decide(prefix+'/input/jobs/'+id+'/'+action,'POST','{}'),'allow');
  for(const path of [prefix+'/input/jobs/'+id+'/begin',prefix+'/input/jobs/'+id+'/actions/suggest',prefix+'/input/jobs/'+id+'/result',
    prefix+'/input/approvals/'+id+'/file','/api/v1/automation-input/jobs/'+id+'/action-program','/api/v1/automation-input/jobs/'+id+'/start',
    '/api/v1/automation-input/approvals',prefix+'/input/drafts'])assert.throws(()=>guard.decide(path,'POST','{}'),/MUTATION_FORBIDDEN/);
  assert.throws(()=>guard.decide('/api/v1/automation-input/jobs','POST',body),/ALREADY_ATTEMPTED/);
  assert.throws(()=>validatePackageObserve(scope,root),/ALREADY_ATTEMPTED/);
});

test('다른 사용자·공고·답변·이전 작업의 관찰 이벤트를 허용하지 않는다',async t=>{
  const root=await mkdtemp(join(tmpdir(),'jobis-observe-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const scope=config(root);assert.throws(()=>validatePackageObserve({...scope,expectedOwnerId:'1'},root));
  assert.throws(()=>validatePackageObserve({...scope,expectedMaterials:{profile:52,files:5,answers:2}},root));
  const guard=createPackageObserveGuard(scope),prefix='/api/v1/pc-question-agent/devices/'+device;
  assert.throws(()=>guard.decide(prefix+'/input/jobs/'+id+'/observed','POST','{}'),/MUTATION_FORBIDDEN/);
  const wrong=JSON.stringify({id,deviceId:device,expectedOwnerId:'2',postingId:'different',positionId:scope.positionId});
  assert.throws(()=>guard.decide('/api/v1/automation-input/jobs','POST',wrong));
  assert.equal(guard.jobId,null);
});
