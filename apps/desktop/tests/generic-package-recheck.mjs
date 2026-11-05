// 기존 저장 작업의 웹 요청·PC 읽기 재조회만 검사한다. 새 승인·입력·업로드·저장은 허용하지 않는다.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {existsSync,writeFileSync,readFileSync} from 'node:fs';
import {dirname,join,resolve,basename,sep} from 'node:path';
import {fixtureRequestTarget,verifyPackageFixture} from './generic-package-flow-transport.mjs';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const hash=value=>createHash('sha256').update(value).digest('hex');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const canonical=value=>JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)
  ?Object.fromEntries(Object.entries(item).sort(([a],[b])=>a.localeCompare(b))):item);

/** 기존 작업의 확인 필요 표시는 연결 해제와 다르다. 재조회 모드에서 같은 소유자만 허용한다. */
export function packageRecheckStateMatches(current,expected,recheck){
  return current?.state===expected||expected==='ready'&&recheck?.readOnly===true&&
    current?.state==='needs_review'&&current.ownerId===recheck.expectedOwnerId;
}

/** 완료 작업의 화면 조회에서는 자동 수신까지 차단한다. 새 읽기 재조회도 만들지 않는다. */
export function createPackageInspectionGuard(jobId){
  assert.match(jobId,uuid);
  return {decide(path,method){
    if(method==='GET'||method==='HEAD')return 'allow';
    if(method==='POST'&&['/api/v1/auth/login','/api/v1/automation-material-previews'].includes(path))return 'allow';
    const claim=path.match(/^\/api\/v1\/pc-question-agent\/devices\/([a-f0-9-]{36})\/(claim|input\/jobs\/claim|input\/drafts\/claim|input\/drafts\/rechecks\/claim|input\/action-rechecks\/claim)$/);
    if(method==='POST'&&claim&&uuid.test(claim[1]))return claim[2]==='input/action-rechecks/claim'?'empty_recheck':'empty_claim';
    throw Error('PACKAGE_INSPECTION_MUTATION_FORBIDDEN');
  }};
}

export function validatePackageRecheck(config,jobId,root,inspectRecheckId=null){
  assert.equal(config.schema,'generic-package-recheck.v1');assert.equal(config.syntheticOnly,true);
  assert.equal(config.readOnly,true);assert.equal(config.jobId,jobId);assert.match(jobId,uuid);
  assert.match(config.deviceId,uuid);assert.match(config.expectedOwnerId,/^[0-9]{1,19}$/);
  assert.equal(dirname(resolve(config.checkpointPath)),root);
  assert.match(basename(config.checkpointPath),/^package-recheck-once-[a-z0-9-]+\.json$/);
  const saved=resolve(config.savedStatePath);
  assert.ok(saved.startsWith(root+sep));
  assert.equal(basename(saved),'saved-state.json');
  for(const key of ['savedStateSha256','fixtureHtmlSha256','originalJobSha256'])assert.match(config[key],/^[a-f0-9]{64}$/);
  fixtureRequestTarget(config.origin+'/jobis214/form/'+config.caseId,'GET',config);
  if(inspectRecheckId){
    assert.match(inspectRecheckId,uuid);
    const checkpoint=JSON.parse(readFileSync(config.checkpointPath,'utf8'));
    assert.equal(checkpoint.jobId,jobId);assert.equal(checkpoint.recheckId,inspectRecheckId);
    assert.equal(checkpoint.readOnly,true);assert.equal(checkpoint.originalJobSha256,config.originalJobSha256);
  }else if(existsSync(config.checkpointPath))throw Error('PACKAGE_RECHECK_ALREADY_ATTEMPTED');
}

/** 저장된 파일과 현재 GET을 비교한다. 최초 빈 양식의 HTML 해시는 재사용하지 않는다. */
export async function verifySavedPackageFixture(config,fetcher=fetch){
  const bytes=await readFile(config.savedStatePath);
  assert.equal(hash(bytes),config.savedStateSha256,'PACKAGE_SAVED_STATE_CHANGED');
  const saved=JSON.parse(bytes);assert.ok(saved&&typeof saved==='object');
  const target=fixtureRequestTarget(config.origin+'/state/'+config.caseId,'GET',config);
  const response=await fetcher(target,{redirect:'error',signal:AbortSignal.timeout(5000)});
  assert.equal(response.status,200);const current=Buffer.from(await response.arrayBuffer());
  assert.equal(canonical(JSON.parse(current)),canonical(saved),'PACKAGE_SAVED_GET_CHANGED');
  return {stateFileSha256:hash(bytes),stateGetSha256:hash(current),html:await verifyPackageFixture(config,fetcher),writeRequests:0};
}

/** 전송 전에 UUID를 배타 생성한다. 응답 유실·재시작도 새 재조회 요청으로 자동 재시도하지 않는다. */
export function createPackageRecheckGuard(config,inspectRecheckId=null){
  let requestId=null;
  return {get requestId(){return requestId;},decide(path,method,body){
    const device='/api/v1/pc-question-agent/devices/'+config.deviceId;
    if(method==='GET'&&path===device+'/input/drafts')return 'empty_claim';
    if(method==='GET'||method==='HEAD')return 'allow';
    if(method==='POST'&&['/api/v1/auth/login','/api/v1/automation-material-previews'].includes(path))return 'allow';
    if(method==='POST'&&[device+'/claim',device+'/input/jobs/claim',device+'/input/drafts/claim',device+'/input/drafts/rechecks/claim'].includes(path))return 'empty_claim';
    if(method==='POST'&&path===device+'/input/action-rechecks/claim')return requestId&&!inspectRecheckId?'allow':'empty_recheck';
    if(method==='POST'&&requestId&&[device+'/input/action-rechecks/'+requestId+'/check',device+'/input/action-rechecks/'+requestId+'/result'].includes(path))return 'allow';
    if(method==='POST'&&path==='/api/v1/automation-input/jobs/'+config.jobId+'/action-rechecks'){
      if(inspectRecheckId)throw Error('PACKAGE_RECHECK_INSPECTION_ONLY');
      if(requestId||existsSync(config.checkpointPath))throw Error('PACKAGE_RECHECK_ALREADY_ATTEMPTED');
      const input=JSON.parse(typeof body==='string'?body:Buffer.from(body??[]).toString());
      assert.deepEqual(Object.keys(input).sort(),['expectedOwnerId','id']);assert.match(input.id,uuid);
      assert.equal(input.expectedOwnerId,config.expectedOwnerId);
      writeFileSync(config.checkpointPath,JSON.stringify({schema:'generic-package-recheck-checkpoint.v1',
        jobId:config.jobId,recheckId:input.id,phase:'create_dispatched',readOnly:true,
        originalJobSha256:config.originalJobSha256,bodySha256:hash(canonical(input)),at:new Date().toISOString()},null,2),{flag:'wx'});
      requestId=input.id;return 'allow';
    }
    throw Error('PACKAGE_RECHECK_MUTATION_FORBIDDEN');
  }};
}

/** 판정 근거를 먼저 기록한다. 부가 화면 이미지의 실패는 이미 확인한 읽기 결과를 바꾸지 않는다. */
export async function savePackageRecheckResult(page,outDir,artifact){
  const path=join(outDir,'recheck-result.json');
  await writeFile(path,JSON.stringify(artifact,null,2));
  try{await page.screenshot({path:join(outDir,'recheck-web-result.png'),fullPage:false,timeout:5000});
    artifact.screenshot={saved:true};
  }catch(error){artifact.screenshot={saved:false,errorType:error.name??'Error',verificationUnaffected:true};}
  await writeFile(path,JSON.stringify(artifact,null,2));return artifact;
}

export async function runPackageExistingRecheck(page,{outDir,config,inspectRecheckId=null}){
  const get=async path=>{const response=await page.evaluate(async path=>{const response=await fetch('/api/v1'+path,{credentials:'include',cache:'no-store'});
    return {status:response.status,value:await response.json()};},path);assert.equal(response.status,200);return response.value;};
  const before=await get('/automation-input/jobs/'+config.jobId);
  assert.equal(hash(canonical(before)),config.originalJobSha256,'PACKAGE_ORIGINAL_JOB_CHANGED');
  assert.equal(before.deviceId,config.deviceId);assert.equal(before.ownerId,config.expectedOwnerId);
  assert.equal(before.postingId,config.caseId);assert.equal(before.positionId,config.positionId);
  await writeFile(join(outDir,'recheck-original-job-before.json'),JSON.stringify(before,null,2));
  const all=await get('/automation-input/jobs');
  assert.equal(all.some(row=>['queued','observing','waiting_auth','awaiting_approval','input_queued','applying'].includes(row.state)),false);
  for(const row of all.filter(row=>row.executionMode==='generic-action.v1')){
    const program=await get('/automation-input/jobs/'+row.id+'/action-program');
    assert.equal(['queued','running'].includes(program.recheck?.state),false,'OTHER_RECHECK_MUST_FINISH_FIRST');
  }
  const origin=new URL(page.url()).origin;
  await page.goto(origin+'/auto-apply/',{waitUntil:'domcontentloaded'});
  const posting=page.getByRole('combobox',{name:'지원 공고',exact:true});
  await posting.locator('option[value="'+config.caseId+'"]').waitFor({state:'attached'});await posting.selectOption(config.caseId);
  const position=page.getByRole('combobox',{name:'지원 직무',exact:true});
  await position.locator('option[value="'+config.positionId+'"]').waitFor({state:'attached'});await position.selectOption(config.positionId);
  // 기존 화면이 자료 미리보기 뒤 작업 목록을 표시한다. 미리보기는 읽기 요청이며 승인 버튼은 누르지 않는다.
  const letter=page.getByRole('combobox',{name:'저장된 자기소개서',exact:true});
  await page.waitForFunction(()=>document.querySelector('select[aria-label="저장된 자기소개서"]')?.options.length===2);
  await letter.selectOption({index:1});
  const previewResponse=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/v1/automation-material-previews'&&response.request().method()==='POST');
  await page.getByRole('button',{name:'최신 저장본 확인',exact:true}).click();assert.equal((await previewResponse).status(),200);
  const panel=page.getByRole('region',{name:'PC 지원 양식 작업',exact:true});await panel.waitFor();
  const rows=(await get('/automation-input/jobs')).filter(row=>row.ownerId===config.expectedOwnerId&&row.postingId===config.caseId&&row.positionId===config.positionId).slice(0,5);
  const index=rows.findIndex(row=>row.id===config.jobId);assert.ok(index>=0,'EXISTING_JOB_NOT_ON_SCREEN');
  const card=panel.locator(':scope > ul > li').nth(index),button=card.getByRole('button',{name:'입력 없이 저장 상태 다시 확인',exact:true});
  if(!inspectRecheckId)await button.waitFor();
  const currentRows=(await get('/automation-input/jobs')).filter(row=>row.ownerId===config.expectedOwnerId&&row.postingId===config.caseId&&row.positionId===config.positionId).slice(0,5);
  assert.deepEqual(currentRows.map(row=>row.id),rows.map(row=>row.id),'PACKAGE_JOB_ORDER_CHANGED');
  let request;
  if(inspectRecheckId){
    request=(await get('/automation-input/jobs/'+config.jobId+'/action-program')).recheck;
    assert.equal(request?.id,inspectRecheckId,'PACKAGE_RECHECK_ID_CHANGED');
    assert.equal(['queued','running'].includes(request.state),false,'PACKAGE_RECHECK_NOT_FINISHED');
  }else{
    const created=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/v1/automation-input/jobs/'+config.jobId+'/action-rechecks'&&response.request().method()==='POST');
    await button.click();const response=await created;assert.equal(response.status(),200);request=await response.json();
  }
  const checkpoint=JSON.parse(await readFile(config.checkpointPath,'utf8'));
  assert.equal(request.id,checkpoint.recheckId);assert.equal(request.jobId,config.jobId);assert.equal(request.readOnly,true);
  await writeFile(join(outDir,inspectRecheckId?'recheck-existing.json':'recheck-created.json'),JSON.stringify(request,null,2));
  const deadline=Date.now()+10*60_000;let latest;
  do{latest=(await get('/automation-input/jobs/'+config.jobId+'/action-program')).recheck;
    assert.equal(latest?.id,request.id);await writeFile(join(outDir,'recheck-latest.json'),JSON.stringify(latest,null,2));
    if(!['queued','running'].includes(latest.state))break;await wait(2000);
  }while(Date.now()<deadline);
  const after=await get('/automation-input/jobs/'+config.jobId);
  assert.equal(canonical(after),canonical(before),'PACKAGE_ORIGINAL_JOB_CHANGED');
  await writeFile(join(outDir,'recheck-original-job-after.json'),JSON.stringify(after,null,2));
  const result=latest?.result,summary=result?`별도 읽기 재조회: 원본 일치 ${result.fieldsVerified}/${result.fieldsTotal}개.`:null;
  // 중앙 결과와 연결한 유일한 문구를 찾는다. 행 위치가 바뀌면 잘못된 행을 기다리지 않고 실제 위치를 기록한다.
  let uiError=null;
  if(summary){try{await panel.getByText(summary,{exact:false}).waitFor({timeout:15000});}catch(error){uiError=error.name;}}
  const uiRows=await panel.locator(':scope > ul > li').allInnerTexts();
  const matchedRows=summary?uiRows.map((text,index)=>text.includes(summary)?index:-1).filter(index=>index>=0):[];
  await writeFile(join(outDir,'recheck-ui-evidence.json'),JSON.stringify({expectedJobId:config.jobId,recheckId:request.id,
    expectedRow:index,apiRowIds:rows.map(row=>row.id),summary,matchedRows,rows:uiRows,error:uiError},null,2));
  const artifact={schema:'generic-package-existing-recheck.v1',jobId:config.jobId,recheckId:request.id,
    state:latest?.state,originalJobUnchanged:true,originalJobSha256:config.originalJobSha256,
    readOnly:latest?.readOnly===true,uiResultVisible:!uiError&&matchedRows.length===1&&matchedRows[0]===index,result:result??null,
    success:!uiError&&matchedRows.length===1&&matchedRows[0]===index&&latest?.state==='readback_verified'&&result?.writeAttempted===false&&result?.submissionAuthorized===false,
    reusedCompletedRecheck:!!inspectRecheckId,recheckCreationRequested:!inspectRecheckId,
    wholeFormComplete:false,newInputRequested:false,newSaveRequested:false};
  return savePackageRecheckResult(page,outDir,artifact);
}

export const packageRecheckJobHash=value=>hash(canonical(value));
