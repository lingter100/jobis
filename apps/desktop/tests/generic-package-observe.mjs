// 실제 지원 페이지를 기존 PC 관찰 기능으로만 연다. 자료 입력·첨부·저장은 승인하지 않는다.
import assert from 'node:assert/strict';
import {existsSync,writeFileSync} from 'node:fs';
import {readFile,writeFile} from 'node:fs/promises';
import {dirname,resolve,basename,join} from 'node:path';
import {createHash} from 'node:crypto';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export function validatePackageObserve(config,root){
  assert.equal(config.schema,'generic-package-observe.v1');assert.equal(config.readOnly,true);assert.equal(config.realEmployer,true);
  assert.equal(config.expectedOwnerId,'2');assert.match(config.deviceId,uuid);
  assert.equal(config.postingId,'native-fairy-294');assert.equal(config.positionId,'native-position');
  assert.equal(config.applicationUrl,'https://kimm.fairy.im/application/application-forms/294?page=3');
  assert.deepEqual(config.expectedMaterials,{profile:52,files:5,answers:0});
  assert.equal(dirname(resolve(config.checkpointPath)),root);assert.match(basename(config.checkpointPath),/^package-observe-once-[a-z0-9-]+\.json$/);
  if(existsSync(config.checkpointPath))throw Error('PACKAGE_OBSERVE_ALREADY_ATTEMPTED');
}

export function createPackageObserveGuard(config){
  let jobId=null,created=false,claimed=false;
  const device='/api/v1/pc-question-agent/devices/'+config.deviceId;
  return {get jobId(){return jobId;},created(){created=true;},decide(path,method,body){
    if(method==='GET'&&path===device+'/input/drafts')return 'empty_claim';
    if(['GET','HEAD'].includes(method))return 'allow';
    if(method==='POST'&&['/api/v1/auth/login','/api/v1/automation-material-previews'].includes(path))return 'allow';
    if(method==='POST'&&path===device+'/input/jobs/claim'){
      if(!created||claimed)return 'empty_claim';claimed=true;return 'allow';
    }
    if(method==='POST'&&[device+'/input/action-rechecks/claim',device+'/input/drafts/rechecks/claim'].includes(path))return 'empty_recheck';
    if(method==='POST'&&[device+'/claim',device+'/input/drafts/claim'].includes(path))return 'empty_claim';
    if(method==='POST'&&jobId&&path===device+'/input/observations')return 'allow';
    if(method==='POST'&&jobId&&['heartbeat','auth-required','auth-resumed','observed','failed'].some(action=>path===device+'/input/jobs/'+jobId+'/'+action))return 'allow';
    if(method==='POST'&&path==='/api/v1/automation-input/jobs'){
      if(jobId||existsSync(config.checkpointPath))throw Error('PACKAGE_OBSERVE_ALREADY_ATTEMPTED');
      const input=JSON.parse(typeof body==='string'?body:Buffer.from(body??[]).toString());
      assert.deepEqual(Object.keys(input).sort(),['deviceId','expectedOwnerId','id','positionId','postingId']);assert.match(input.id,uuid);
      for(const key of ['deviceId','expectedOwnerId','postingId','positionId'])assert.equal(input[key],config[key]);
      writeFileSync(config.checkpointPath,JSON.stringify({schema:'generic-package-observe-checkpoint.v1',jobId:input.id,
        deviceId:config.deviceId,phase:'create_dispatched',readOnly:true,applicationUrl:config.applicationUrl,
        bodySha256:createHash('sha256').update(JSON.stringify(input)).digest('hex'),at:new Date().toISOString()},null,2),{flag:'wx'});
      jobId=input.id;return 'allow';
    }
    throw Error('PACKAGE_OBSERVE_MUTATION_FORBIDDEN');
  }};
}

/** 사용자 로그인과 현재 관찰을 유지한다. inspect/close 명령 외에는 행동을 시작하지 않는다. */
export async function runPackageObserve(page,{outDir,config}){
  const get=async path=>page.evaluate(async path=>{const r=await fetch('/api/v1'+path,{credentials:'include',cache:'no-store'});
    if(!r.ok)throw Error('PACKAGE_OBSERVE_READ_UNAVAILABLE');return r.json();},path);
  const existing=await get('/automation-input/jobs');
  assert.equal(existing.some(row=>['queued','observing','waiting_auth','awaiting_approval','input_queued','applying'].includes(row.state)),false,'EXISTING_ACTIVE_JOB_MUST_BE_PRESERVED');
  await writeFile(join(outDir,'observe-existing-jobs-before.json'),JSON.stringify(existing,null,2));
  await page.goto(new URL(page.url()).origin+'/auto-apply/',{waitUntil:'domcontentloaded'});
  const posting=page.getByRole('combobox',{name:'지원 공고',exact:true});
  await posting.locator('option[value="'+config.postingId+'"]').waitFor({state:'attached'});await posting.selectOption(config.postingId);
  const position=page.getByRole('combobox',{name:'지원 직무',exact:true});
  await position.locator('option[value="'+config.positionId+'"]').waitFor({state:'attached'});await position.selectOption(config.positionId);
  // 합성 공고의 답변은 선택하지 않는다. 현재 승인된 이력·첨부의 metadata만 미리 본다.
  const materialRegion=page.getByRole('region',{name:'저장된 자소서와 첨부 선택',exact:true});
  await page.waitForFunction(count=>document.querySelectorAll('section[aria-label="저장된 자소서와 첨부 선택"] input[type="checkbox"]').length===count,
    config.expectedMaterials.profile+config.expectedMaterials.files);
  for(const box of await materialRegion.getByRole('checkbox').all())await box.check();
  const previewPromise=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/automation-material-previews'&&r.request().method()==='POST');
  await page.getByRole('button',{name:'최신 저장본 확인',exact:true}).click();const response=await previewPromise;
  assert.equal(response.status(),200);const preview=await response.json();
  assert.equal(preview.inputAuthorized,false);assert.equal(preview.submissionAuthorized,false);
  const counts={profile:preview.materials.filter(row=>row.kind==='profile').length,files:preview.materials.filter(row=>row.kind==='file').length,
    answers:preview.materials.filter(row=>row.kind==='answer').length};assert.deepEqual(counts,config.expectedMaterials);
  const panel=page.getByRole('region',{name:'PC 지원 양식 작업',exact:true});await panel.waitFor();
  const pc=panel.getByRole('combobox',{name:'작업할 PC',exact:true});
  await pc.locator('option[value="'+config.deviceId+'"]').waitFor({state:'attached'});await pc.selectOption(config.deviceId);
  const createPromise=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/automation-input/jobs'&&r.request().method()==='POST');
  await panel.getByRole('button',{name:'PC에서 지원 양식 확인',exact:true}).click();const created=await createPromise;assert.equal(created.status(),200);
  const job=await created.json(),checkpoint=JSON.parse(await readFile(config.checkpointPath,'utf8'));
  assert.equal(job.id,checkpoint.jobId);assert.equal(job.ownerId,config.expectedOwnerId);assert.equal(job.deviceId,config.deviceId);
  assert.equal(job.applicationUrl,config.applicationUrl);assert.notEqual(job.executionMode,'generic-action.v1');
  await writeFile(join(outDir,'observe-created.json'),JSON.stringify(job,null,2));
  process.stdout.write(JSON.stringify({event:'package-observation-created',jobId:job.id,outDir})+'\n');
  let latest=job,lastState=null,observed=false,closedByOperator=false;
  const handled=new Set();
  const commandPath=join(outDir,'observe-command.json'),statusPath=join(outDir,'observe-status.json');
  // 로그인 대기 중 짧은 하네스 제한으로 앱을 닫지 않는다. 서버 세션 기한은 제품 정책을 따른다.
  while(!page.isClosed()){
    let readError=null,pcState=null;
    try{latest=await get('/automation-input/jobs/'+job.id);pcState=await page.evaluate(()=>window.jobisAutomation.status());
      assert.equal(latest.id,job.id);assert.equal(latest.applicationUrl,config.applicationUrl);
      assert.equal(['input_queued','applying','input_verified'].includes(latest.state),false,'PACKAGE_OBSERVE_INPUT_STARTED');
      if(latest.state==='awaiting_approval'&&latest.observationId){observed=true;await writeFile(join(outDir,'observe-awaiting-approval.json'),JSON.stringify(latest,null,2));}
    }catch(error){readError=error.message==='PACKAGE_OBSERVE_INPUT_STARTED'?error.message:'PACKAGE_OBSERVE_READ_UNAVAILABLE';}
    const status={schema:'generic-package-observe-status.v1',jobId:job.id,state:latest.state,observationId:latest.observationId??null,
      pcState:pcState?.state??null,observed,readError,readOnly:true,inputAuthorized:false,submissionAuthorized:false,
      automaticInputRequested:false,commandPath,at:new Date().toISOString()};
    await writeFile(statusPath,JSON.stringify(status,null,2));
    if(lastState!==status.state){lastState=status.state;process.stdout.write(JSON.stringify({event:'package-observation-state',jobId:job.id,state:status.state,outDir})+'\n');}
    let command;try{command=JSON.parse(await readFile(commandPath,'utf8'));}catch{}
    if(command?.schema==='generic-package-observe-command.v1'&&command.jobId===job.id&&uuid.test(command.id??'')&&
      ['inspect','close'].includes(command.action)&&!handled.has(command.id)){
      handled.add(command.id);await writeFile(join(outDir,'observe-command-ack.json'),JSON.stringify({id:command.id,jobId:job.id,
        action:command.action,state:latest.state,readOnly:true,at:new Date().toISOString()},null,2));
      if(command.action==='close'){closedByOperator=true;break;}
    }
    if(!readError&&['failed','cancelled','expired','needs_review'].includes(latest.state))break;
    await wait(2000);
  }
  const result={schema:'generic-package-observe-result.v1',jobId:job.id,state:latest.state,observed,closedByOperator,
    inputAuthorized:false,submissionAuthorized:false,wholeFormComplete:false,success:observed};
  await writeFile(join(outDir,'observe-result.json'),JSON.stringify(result,null,2));return result;
}
