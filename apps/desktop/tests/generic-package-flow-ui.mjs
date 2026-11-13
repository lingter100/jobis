// 준비된 후보에 한해 기존 웹의 범위 승인 버튼을 한 번 누른다. 채용 양식 행동은 모델과 기존 PcAgent가 결정한다.
import assert from 'node:assert/strict';
import { readFile,writeFile } from 'node:fs/promises';
import { dirname,join } from 'node:path';
import { createHash } from 'node:crypto';

const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const active=new Set(['queued','observing','waiting_auth','awaiting_approval','input_queued','applying']);

export function packageFailureBoundary(code='') {
  if(/CONTEXT_EXCEEDED|OBSERVATION_BUDGET|TOKENIZER/.test(code))return 'model_capacity';
  if(/MODEL|SUGGEST/.test(code))return 'model_inference';
  if(/MATERIAL|MATCH|FILE_PURPOSE|FILE_SELECTION/.test(code))return 'material_matching';
  if(/NETWORK|REQUEST|LEASE|GRANT/.test(code))return 'network_or_authorization';
  if(/READBACK|RECHECK/.test(code))return 'readback';
  if(/LOGIN|SESSION|OWNER/.test(code))return 'authentication';
  return code?'browser_or_execution':'unclassified';
}

export async function runPackageApprovedFlow(page,{outDir,flow,deviceId}) {
  assert.match(deviceId,/^[a-f0-9-]{36}$/);
  const expected=flow.expectedMaterials??{profile:3,answers:2,files:2};
  assert.deepEqual(Object.keys(expected).sort(),['answers','files','profile']);
  for(const [kind,count]of Object.entries(expected))assert.ok(Number.isInteger(count)&&count>=0&&count<=(kind==='profile'?100:20),'INVALID_EXPECTED_MATERIAL_COUNT');
  assert.ok(expected.answers>0,'SAVED_ANSWER_DOCUMENT_REQUIRED');
  const root=dirname(flow.checkpointPath),steps=[];
  const mark=async(step,details={})=>{steps.push({step,at:Date.now(),...details});
    await writeFile(join(outDir,'flow-progress.json'),JSON.stringify({schema:'package-flow-progress.v1',steps},null,2));};
  const get=path=>page.evaluate(async path=>{const response=await fetch('/api/v1'+path,{credentials:'include',cache:'no-store'});
    return {status:response.status,value:await response.json()};},path);
  const available=await get('/automation-input/jobs');assert.equal(available.status,200);
  assert.equal(available.value.some(row=>active.has(row.state)),false,'EXISTING_ACTIVE_JOB_MUST_BE_PRESERVED');
  const origin=new URL(page.url()).origin;
  await page.goto(origin+'/auto-apply/',{waitUntil:'domcontentloaded'});
  await page.getByRole('heading',{name:'지원서 자동 입력',exact:true}).waitFor();
  const posting=page.getByRole('combobox',{name:'지원 공고',exact:true});
  await posting.locator('option[value="'+flow.caseId+'"]').waitFor({state:'attached'});
  await posting.selectOption(flow.caseId);
  const position=page.getByRole('combobox',{name:'지원 직무',exact:true});
  await page.waitForFunction(()=>document.querySelector('select[aria-label="지원 직무"]')?.options.length===2);
  await position.selectOption({index:1});
  const letter=page.getByRole('combobox',{name:'저장된 자기소개서',exact:true});
  await page.waitForFunction(()=>document.querySelector('select[aria-label="저장된 자기소개서"]')?.options.length===2);
  await letter.selectOption({index:1});
  const selection=page.getByRole('region',{name:'저장된 자소서와 첨부 선택',exact:true});
  await page.waitForFunction(count=>document.querySelector('section[aria-label="저장된 자소서와 첨부 선택"] ol')?.children.length===count,expected.answers);
  const boxes=selection.getByRole('checkbox');assert.equal(await boxes.count(),expected.profile+expected.files);
  for(const box of await boxes.all())await box.check();
  await mark('existing-materials-selected',expected);
  const previewPromise=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/v1/automation-material-previews'&&response.request().method()==='POST');
  await page.getByRole('button',{name:'최신 저장본 확인',exact:true}).click();
  const preview=await previewPromise;assert.equal(preview.status(),200);
  const materialView=await preview.json();assert.equal(materialView.status,'ready_for_field_review');
  assert.equal(materialView.inputAuthorized,false);assert.equal(materialView.submissionAuthorized,false);
  assert.deepEqual({profile:materialView.materials.filter(row=>row.kind==='profile').length,
    answers:materialView.materials.filter(row=>row.kind==='answer').length,
    files:materialView.materials.filter(row=>row.kind==='file').length},expected,'CENTRAL_SELECTED_MATERIALS_DIFFER');
  await mark('central-preview-confirmed',{status:preview.status(),resultStatus:materialView.status});
  const approval=page.getByRole('region',{name:'선택 자료 자동 입력 승인',exact:true});
  await approval.waitFor();
  const pc=page.getByRole('combobox',{name:'작업할 PC',exact:true});
  await pc.locator('option[value="'+deviceId+'"]').waitFor({state:'attached'});
  await page.waitForFunction(id=>document.querySelector('select[aria-label="작업할 PC"] option[value="'+id+'"]')?.textContent.endsWith('· 연결됨'),deviceId);
  await pc.selectOption(deviceId);
  await approval.getByRole('checkbox').check();
  const start=approval.getByRole('button',{name:'이 자료로 PC 자동 입력 승인',exact:true});
  const buttonDeadline=Date.now()+5000;while(await start.isDisabled()&&Date.now()<buttonDeadline)await wait(100);
  assert.equal(await start.isEnabled(),true);
  const ready=JSON.parse(await readFile(join(root,'model-ready.json'),'utf8'));
  assert.equal(ready.ready,true);assert.equal(ready.modelRef,flow.expectedModelRef);
  assert.equal(createHash('sha256').update(await readFile(flow.candidateMarkerPath)).digest('hex'),flow.candidateMarkerSha256);
  await mark('single-approval-ready',{expectedModelRef:flow.expectedModelRef});
  const createResponse=page.waitForResponse(response=>response.request().method()==='POST'&&/\/automation-input\/jobs\/[a-f0-9-]{36}\/action-program$/.test(new URL(response.url()).pathname));
  // 전송 래퍼가 UUID를 먼저 디스크에 기록한다. 응답을 잃더라도 다시 생성하지 않는다.
  await start.click();
  let response;
  try{response=await createResponse;}catch{throw Error('PACKAGE_FLOW_CREATION_UNCERTAIN');}
  const checkpoint=JSON.parse(await readFile(flow.checkpointPath,'utf8'));assert.match(checkpoint.jobId,/^[a-f0-9-]{36}$/);
  await mark('job-id-preserved',{jobId:checkpoint.jobId,creationStatus:response.status()});
  process.stdout.write(JSON.stringify({event:'package-job-created',jobId:checkpoint.jobId,outDir})+'\n');
  assert.equal(response.ok(),true,'PACKAGE_FLOW_CREATION_REJECTED');
  const program=await response.json();assert.equal(program.jobId,checkpoint.jobId);assert.equal(program.submissionAuthorized,false);
  const deadline=Date.now()+10*60_000;let latest=null,lastState='';
  while(Date.now()<deadline){
    const found=await get('/automation-input/jobs/'+checkpoint.jobId);assert.equal(found.status,200);
    latest=found.value;
    assert.equal(latest.applicationUrl,flow.origin+'/jobis214/form/'+flow.caseId);
    assert.equal(latest.submissionAuthorized,false);
    if(latest.state!==lastState){lastState=latest.state;await mark('central-state',{state:lastState,errorCode:latest.errorCode??null});}
    if(!active.has(latest.state))break;
    await wait(1500);
  }
  const receipts=latest?.result?.receipts??[],readback=latest?.result?.readback;
  const report={schema:'package-real-pc-agent-flow.v1',syntheticOnly:true,transportInjected:true,
    realEmployerVerified:false,installedServiceDeploymentVerified:false,wholeFeatureComplete:false,
    jobId:checkpoint.jobId,modelRef:flow.expectedModelRef,state:latest?.state??null,
    errorCode:latest?.errorCode??null,errorBoundary:packageFailureBoundary(latest?.errorCode),
    timedOut:!latest||active.has(latest.state),finalSubmissionAuthorized:false,
    receipts:receipts.map(row=>({operationId:row.operationId,action:row.action,verified:row.verified,
      saveRequested:row.saveRequested,alreadyMatched:row.alreadyMatched,materialRef:row.materialRef,
      status:row.status,fileMaterials:row.fileMaterials,network:row.network})),
    readback:readback??null,completion:latest?.result?.completion??null,steps};
  await writeFile(join(outDir,'flow-result.json'),JSON.stringify(report,null,2));
  await writeFile(flow.checkpointPath,JSON.stringify({...checkpoint,phase:report.timedOut?'observation_timeout':'terminal_observed',
    state:report.state,errorCode:report.errorCode,resultPath:join(outDir,'flow-result.json'),updatedAt:new Date().toISOString()},null,2));
  return report;
}
