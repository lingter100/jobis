import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(new URL('../../../desktop/package.json', import.meta.url));
const { chromium } = require('playwright');
const { build } = require('esbuild');
const web = fileURLToPath(new URL('../..', import.meta.url));
const selection = { expectedOwnerId: '1', postingId: 'posting-1', positionId: 'position-1', answers: [{ documentId: 'answer-doc', itemId: 'answer-item', revision: 2 }], files: [{ materialId: 'material', fileId: 'file', revision: 3 }], profile: [] };
const materials = [{ materialRef: 'answer:1', kind: 'answer', question: '지원 동기', text: ' 원문 😀\n그대로 ', sha256: 'a'.repeat(64) }, { materialRef: 'file:1', kind: 'file', purpose: 'TRANSCRIPT', title: '성적', file: { name: 'transcript.pdf', mimeType: 'application/pdf', sizeBytes: 123, sha256: 'b'.repeat(64) } }];

async function setup() {
  const bundle = await build({ stdin: { contents: `import React from 'react'; import {createRoot} from 'react-dom/client'; import {InputJobPanel} from './src/features/auto-apply/components/InputJobPanel'; const root=createRoot(document.getElementById('root')); window.mount=props=>root.render(<InputJobPanel {...props} grants={[]} onObserved={id=>window.observed.push(id)}/>);window.unmount=()=>root.unmount();window.mount(window.props);`, resolveDir: web, loader: 'tsx' }, bundle: true, write: false, format: 'iife', jsx: 'automatic', plugins: [{ name: 'test-api', setup(b) { b.onResolve({ filter: /^@\/features\/personal-api$/ }, () => ({ path: 'api', namespace: 'test' })); b.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: `export class PersonalApiError extends Error {constructor(message,status,code){super(message);this.status=status;this.code=code;}} export async function personalRequest(path,signal,method='GET',body){const r=await fetch(path,{signal,method,headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});if(!r.ok){const e=await r.json();throw new PersonalApiError(e.message,r.status,e.code);}return r.status===204?undefined:r.json();}` })); } }] });
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const requests = [], state = { jobs: [], programs: {}, failFirst: false, failAfterCommit: false, posts: 0 };
  await page.route('**/*', async (route) => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' });
    requests.push({ method: req.method(), path, query: url.search, body: req.postDataJSON() });
    if (path === '/pc-question-devices') return route.fulfill({ json: [{ deviceId: 'pc-1', label: '내 PC', online: true, capabilities: ['generic-action.v1','generic-protocol-recovery.v1'] }, { deviceId: 'pc-2', label: '이전 PC', online: true, capabilities: [] }] });
    if (path === '/automation-drafts') return route.fulfill({ json: [] });
    if (path === '/automation-input/jobs') return route.fulfill({ json: state.jobs });
    const recheck = path.match(/^\/automation-input\/jobs\/([^/]+)\/action-rechecks(?:\/([^/]+))?$/);
    if (recheck) {
      const program = state.programs[recheck[1]];
      if (req.method() === 'POST') program.recheck = {id:req.postDataJSON().id,jobId:recheck[1],state:'queued',readOnly:true,result:null};
      else if (req.method() === 'DELETE') program.recheck = {...program.recheck,state:'cancelled'};
      return route.fulfill({json:program.recheck});
    }
    const match = path.match(/^\/automation-input\/jobs\/([^/]+)\/action-program$/);
    if (match) {
      const id = match[1];
      if (req.method() === 'POST') {
        state.posts++;
        if (state.failFirst && state.posts === 1) return route.fulfill({ status: 503, json: { message: '통신 확인 필요', code: 'UNAVAILABLE' } });
        const body = req.postDataJSON();
        state.programs[id] = { id: body.id, jobId: id, ownerId: body.expectedOwnerId, deviceId: body.deviceId, origin: 'https://careers.example.test', expiresAt: '2099-01-01T00:00:00Z', materialScopeHash: 'c'.repeat(64), allowedActions: ['click', 'fill', 'select', 'check', 'upload', 'done', 'needs_user_input'], maxSteps: body.maxSteps, inputAuthorized: true, submissionAuthorized: false, state: 'active', persisted: false };
        if(body.sourceAllocationPolicy)Object.assign(state.programs[id],{sourceAllocationContract:'source-record-allocation.v1',sourceAllocationPolicy:body.sourceAllocationPolicy});
        if(body.protocolRecoverySourceJobId)state.programs[id].protocolRecoverySourceJobId=body.protocolRecoverySourceJobId;
        state.jobs = [{ id, ownerId: body.expectedOwnerId, deviceId: body.deviceId, postingId: body.selection.postingId, positionId: body.selection.positionId, state: 'awaiting_approval', executionMode: 'generic-action.v1', actionProgram: { id: body.id }, observationId: 'generic-observation', approvalId: null, expiresAt: '2099-01-01T00:00:00Z', errorCode: null, result: null }];
        if (state.failAfterCommit && state.posts === 1) return route.fulfill({ status: 503, json: { message: '응답 유실', code: 'UNAVAILABLE' } });
        return route.fulfill({ json: state.programs[id] });
      }
      if (req.method() === 'DELETE') {
        state.programs[id] = { ...state.programs[id], state: 'revoked', inputAuthorized: false };
        state.jobs[0].state = 'needs_review';
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({ json: state.programs[id] });
    }
    throw new Error(`Unexpected ${req.method()} ${path}`);
  });
  await page.goto('https://jobis.example.test/');
  await page.evaluate((props) => { window.props = props; window.observed = []; }, { selection, materials, previewHash: 'd'.repeat(64), targetSummary: { company: '시험 회사', posting: '개발자 채용', position: '백엔드' } });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.getByRole('combobox', { name: '작업할 PC' }).selectOption('pc-1');
  return { browser, page, requests, state };
}

test('재개 뒤 결과 미수락은 현재 ACK와 미확정 동작을 구분하고 이전 점검을 재사용하지 않는다', async () => {
  const {browser,page,requests,state}=await setup();
  try {
    state.programs['stopped']={id:'program',state:'active',expiresAt:'2099-01-01T00:00:00Z',inputAuthorized:false,submissionAuthorized:false};
    state.jobs=[{id:'stopped',ownerId:'1',deviceId:'pc-1',postingId:'posting-1',positionId:'position-1',state:'needs_review',
      executionMode:'generic-action.v1',actionProgram:{id:'program'},observationId:null,approvalId:null,expiresAt:'2099-01-01T00:00:00Z',
      errorCode:'PC_INPUT_ACTION_UNCONFIRMED',result:{latestResultAccepted:false,receipts:Array.from({length:4},(_,i)=>({fieldRef:`e${i}`,action:'fill',materialRef:`profile:${i}`,verified:true})),
        unconfirmedActions:[{fieldRef:'e8',action:'select',state:'issued'}]},
      previousResult:{errorCode:'PC_INPUT_TOKENIZER_UNAVAILABLE',receipts:[],readback:{schemaVersion:'generic-readback.v1',freshContext:true,writeRequests:0,fields:[{status:'exact_match'}],files:[]}}}];
    await page.getByText('확인한 입력·첨부 동작 4건 · 당시 임시저장 미확인',{exact:true}).waitFor();
    await page.getByText(/완료 여부가 미확정인 동작 1건은 자동으로 반복하지 않습니다/).waitFor();
    assert.equal(await page.getByText(/이번에 입력한 항목의 새 연결 재조회/).count(),0);
    assert.equal(await page.getByText(/모델의 입력 분량을 확인하지 못해/).count(),0);
    assert.equal(requests.filter(request=>request.method==='POST').length,0);
  } finally {await browser.close();}
});

test('저장 후 값 일치와 첨부 표시만 확인된 작업은 원래 상태를 보존하고 파일 내용 미검증을 표시한다', {timeout:20000}, async () => {
  const {browser,page,requests,state}=await setup();
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  try {
    state.programs['saved']={id:'program',state:'needs_review',expiresAt:'2099-01-01T00:00:00Z',inputAuthorized:false,submissionAuthorized:false};
    const job={id:'saved',ownerId:'1',deviceId:'pc-1',postingId:'posting-1',positionId:'position-1',state:'needs_review',
      executionMode:'generic-action.v1',actionProgram:{id:'program'},observationId:null,approvalId:null,expiresAt:'2099-01-01T00:00:00Z',errorCode:'PC_GENERIC_READBACK_PARTIAL',
      result:{receipts:[{fieldRef:'save',action:'click',verified:true,saveRequested:true,network:{writeRequests:1,requestMethods:['POST']}}],
        readback:{schemaVersion:'generic-readback.v1',status:'partial',freshContext:true,writeRequests:0,
          fields:Array.from({length:4},()=>({status:'exact_match'})),files:[{status:'display_match',verificationLevel:'display'}]}}};
    state.jobs=[job];const original=JSON.stringify(job);
    await page.getByRole('status').filter({hasText:'임시저장 후 값 확인 · 첨부 표시 확인 · 파일 내용 미검증'}).waitFor();
    await page.getByText('작업 대상 항목의 새 연결 재조회: 원문 일치 4/4개',{exact:true}).waitFor();
    await page.getByText('첨부 원본 비교 0개 · 화면 표시만 확인 1개',{exact:true}).waitFor();
    await page.getByText('작업 기록은 확인 필요 상태로 유지합니다. 파일 내용 비교는 아직 확인되지 않았으며 입력·첨부·저장을 반복하지 않습니다.',{exact:true}).waitFor();
    assert.equal(await page.getByText(/임시저장·재조회 완료는 아직 확인되지 않았습니다/).count(),0);
    assert.equal(JSON.stringify(job),original);
    job.result.readback.files[0]={status:'mismatch',verificationLevel:'none'};
    await page.getByRole('status').filter({hasText:'임시저장·재조회 완료는 아직 확인되지 않았습니다'}).waitFor();
    assert.equal(await page.getByText('임시저장 후 값 확인 · 첨부 표시 확인 · 파일 내용 미검증',{exact:true}).count(),0);
    assert.equal(requests.filter(request=>request.method!=='GET').length,0);
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
});

test('범위 승인만 전송하며 응답 유실 재확인은 같은 ID/자료이고 완료·저장으로 표시하지 않는다', async () => {
  const { browser, page, requests, state } = await setup();
  try {
    state.failFirst = true;
    const approve = page.getByRole('button', { name: '이 자료로 PC 자동 입력 승인', exact: true });
    assert.equal(await approve.isDisabled(), true);
    await page.getByText('시험 회사 · 개발자 채용 · 백엔드', { exact: true }).waitFor();
    await page.getByText('성적증명서 · transcript.pdf', { exact: true }).waitFor();
    await page.getByRole('checkbox').check();
    await approve.click();
    await page.getByRole('alert').waitFor();
    assert.equal(await page.getByRole('combobox').isDisabled(), true);
    assert.equal(await page.getByRole('button', { name: 'PC에서 지원 양식 확인', exact: true }).isDisabled(), true);
    await page.getByRole('button', { name: '같은 자동 입력 요청 다시 확인' }).click();
    await page.getByText('PC가 현재 양식과 승인 자료를 비교하며 입력하고 있습니다. 저장 완료는 아직 확인되지 않았습니다.', { exact: true }).waitFor();
    const writes = requests.filter((r) => r.method === 'POST');
    assert.equal(writes.length, 2);
    assert.deepEqual(writes[0], writes[1]);
    assert.deepEqual(writes[0].body.selection, selection);
    assert.deepEqual(writes[0].body.sourceAllocationPolicy,{version:'source-record-allocation.v1',defaultOrder:'approved_display_order',constraintsFirst:true});
    assert.equal(JSON.stringify(writes[0]).includes(materials[0].text), false);
    assert.equal(JSON.stringify(writes[0]).includes('transcript.pdf'), false);
    assert.deepEqual(await page.evaluate(() => window.observed), []);
    state.jobs[0].state = 'input_verified';
    state.jobs[0].result = { receipts: [], readback: { schemaVersion: 'generic-readback.v1', status: 'partial', freshContext: true, writeRequests: 0, fields: [{ status: 'exact_match' }, { status: 'missing' }], files: [{ status: 'display_match', verificationLevel: 'display' }] } };
    state.programs[state.jobs[0].id].state = 'needs_review';
    await page.getByText('자동 작업이 멈췄습니다. 입력 기록과 실제 지원서를 확인해야 하며 임시저장·재조회 완료는 아직 확인되지 않았습니다.', { exact: true }).waitFor();
    await page.getByText('이번에 입력한 항목의 새 연결 재조회: 원문 일치 1/2개', { exact: true }).waitFor();
    await page.getByText('첨부 원본 비교 0개 · 화면 표시만 확인 1개', { exact: true }).waitFor();
    assert.equal(requests.filter((r) => r.method === 'POST').length, 2);
    assert.equal(await page.getByRole('button', { name: /승인한 .*칸 입력/ }).count(), 0);
  } finally { await browser.close(); }
});

test('승인 철회는 전용 취소만 보내며 계정 변경/화면 종료는 자료·동의를 지운다', async () => {
  const { browser, page, requests } = await setup();
  try {
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: '이 자료로 PC 자동 입력 승인', exact: true }).click();
    await page.getByRole('button', { name: '자동 입력 승인 철회' }).click();
    await page.getByText('자동 입력 승인을 철회했습니다. 이미 입력된 내용은 남아 있을 수 있으며 저장 여부는 미확인입니다.', { exact: true }).waitFor();
    const deletes = requests.filter((r) => r.method === 'DELETE');
    assert.equal(deletes.length, 1);
    assert.equal(deletes[0].query, '?expectedOwnerId=1');
    assert.match(deletes[0].path, /\/action-program$/);
    await page.evaluate(() => window.mount({ ...window.props, selection: { ...window.props.selection, expectedOwnerId: '2' } }));
    assert.equal(await page.getByRole('checkbox').isChecked(), false);
    assert.equal(await page.getByRole('combobox').inputValue(), '');
    await page.getByText('자동 입력 승인을 철회했습니다. 이미 입력된 내용은 남아 있을 수 있으며 저장 여부는 미확인입니다.', { exact: true }).waitFor({ state: 'detached' });
    await page.evaluate(() => window.unmount());
    const count = requests.length;
    await new Promise((resolve) => setTimeout(resolve, 2200));
    assert.equal(requests.length, count);
    assert.equal(requests.filter((r) => r.method === 'POST').length, 1);
  } finally { await browser.close(); }
});

test('생성 응답만 유실되면 읽기 조회로 원래 작업을 복구하고 다시 입력 요청을 보내지 않는다', async () => {
  const { browser, page, requests, state } = await setup();
  try {
    state.failAfterCommit = true;
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: '이 자료로 PC 자동 입력 승인', exact: true }).click();
    await page.getByText('기존 승인 요청을 확인했습니다. 새 입력 요청은 만들지 않았습니다.', { exact: true }).waitFor();
    assert.equal(requests.filter((r) => r.method === 'POST').length, 1);
    assert.equal(await page.getByRole('alert').count(), 0);
    assert.equal(await page.getByRole('checkbox').isChecked(), false);
    assert.equal(await page.getByRole('button', { name: '이 자료로 PC 자동 입력 승인', exact: true }).isDisabled(), true);
  } finally { await browser.close(); }
});

test('이전 PC 앱은 새 자동 입력 승인을 받지 못하고 기존 양식 확인 기능만 유지한다', async () => {
  const { browser, page, requests } = await setup();
  try {
    await page.getByRole('combobox').selectOption('pc-2');
    await page.getByRole('checkbox').check();
    assert.equal(await page.getByRole('button', { name: '이 자료로 PC 자동 입력 승인', exact: true }).isDisabled(), true);
    assert.equal(await page.getByRole('button', { name: 'PC에서 지원 양식 확인', exact: true }).isEnabled(), true);
    assert.equal(requests.filter((r) => r.method !== 'GET').length, 0);
  } finally { await browser.close(); }
});

test('범용 중단 결과에 행동 목록이 없어도 표시하고 확인된 입력 동작만 센다', async () => {
  const { browser, page, requests, state } = await setup();
  const errors = [];page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: '이 자료로 PC 자동 입력 승인', exact: true }).click();
    await page.getByRole('button', { name: '자동 입력 승인 철회' }).waitFor();
    state.jobs[0].state = 'needs_review';
    state.jobs[0].result = { status: 'needs_review', persisted: false, submissionAuthorized: false };
    state.programs[state.jobs[0].id].state = 'needs_review';
    await page.getByText('행동별 확인 기록이 아직 없습니다. 임시저장 여부는 미확인입니다.', { exact: true }).waitFor();
    state.jobs[0].result.receipts = [
      { fieldRef: 'e0', action: 'fill', materialRef: 'profile:synthetic', verified: true },
      { fieldRef: 'e1', action: 'upload', materialRef: 'file:synthetic', verified: false },
      { fieldRef: 'e2', action: 'click', materialRef: null, verified: true },
    ];
    await page.getByText('확인한 입력·첨부 동작 1건 · 당시 임시저장 미확인', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    assert.equal(requests.filter((request) => request.method === 'POST').length, 1);
    assert.equal(await page.getByRole('button', { name: /승인한 .*칸 입력/ }).count(), 0);
  } finally { await browser.close(); }
});

test('중단 뒤 별도 읽기 재조회와 취소를 연결하고 일치 결과만 화면에서 정정한다', async () => {
  const {browser,page,requests,state}=await setup();
  try {
    await page.getByRole('checkbox').check();
    await page.getByRole('button',{name:'이 자료로 PC 자동 입력 승인',exact:true}).click();
    await page.getByRole('button',{name:'자동 입력 승인 철회'}).waitFor();
    const job=state.jobs[0],program=state.programs[job.id];job.state='needs_review';job.errorCode='PC_INPUT_RESTART_REQUIRES_REVIEW';program.state='expired';program.canRecheck=true;
    await page.getByRole('button',{name:'입력 없이 저장 상태 다시 확인'}).click();
    await page.getByText('PC의 읽기 전용 재조회를 기다립니다. 기존 입력·첨부·저장은 반복하지 않습니다.',{exact:true}).waitFor();
    await page.getByRole('button',{name:'읽기 재조회 취소'}).click();
    await page.getByRole('button',{name:'입력 없이 저장 상태 다시 확인'}).click();
    await page.getByRole('button',{name:'읽기 재조회 취소'}).waitFor();
    program.recheck={...program.recheck,state:'needs_review',result:{fieldsTotal:2,fieldsVerified:1,wholeFormComplete:false,writeAttempted:false,submissionAuthorized:false}};
    await page.getByText('재조회에서 일부 항목을 확인하지 못했습니다. 기존 입력은 그대로 보존했으며 첨부 표시만으로 성공 처리하지 않습니다.',{exact:true}).waitFor();
    program.recheck={...program.recheck,state:'readback_verified',result:{...program.recheck.result,fieldsVerified:2}};
    await page.getByText('기존 입력 자료를 새 연결에서 읽어 원문과 모두 일치함을 확인했습니다. 전체 양식 완성·최종 제출을 뜻하지 않습니다.',{exact:true}).waitFor();
    await page.getByText('별도 읽기 재조회: 원본 일치 2/2개. 원래 실행 기록은 그대로 보관합니다.',{exact:true}).waitFor();
    assert.equal(await page.getByText('앱이 다시 시작돼 기존 실행 기록을 확인해야 합니다. 이전 입력·업로드는 자동으로 반복하지 않습니다.',{exact:true}).count(),0);
    assert.equal(requests.filter(r=>r.method==='POST'&&r.path.endsWith('/action-program')).length,1);
    assert.equal(requests.filter(r=>r.method==='POST'&&r.path.endsWith('/action-rechecks')).length,2);
    assert.equal(requests.filter(r=>r.method==='DELETE'&&r.path.includes('/action-rechecks/')).length,1);
    assert.equal(job.state,'needs_review');
  } finally {await browser.close();}
});

test('성공한 최신 읽기 재조회를 우선 표시하고 이전 미확인 기록과 재개 안내를 분리한다', {timeout:20000},async () => {
  const {browser,page,requests,state}=await setup();
  try {
    await page.evaluate(()=>{window.resumeCalls=[];window.jobisDesktop={isDesktop:true};window.jobisAutomation={
      genericPause:async()=>({available:true,browserPreserved:true,persisted:false}),resumeGeneric:async id=>window.resumeCalls.push(id)};});
    const readback={schemaVersion:'generic-readback.v1',status:'verified',freshContext:true,writeRequests:0,
      fields:Array.from({length:2},()=>({status:'exact_match'})),files:[{status:'bytes_match',verificationLevel:'bytes'}]};
    const recheck={id:'read-only-check',jobId:'saved-job',state:'readback_verified',readOnly:true,
      result:{fieldsTotal:3,fieldsVerified:3,wholeFormComplete:false,writeAttempted:false,submissionAuthorized:false,readback}};
    const program={id:'program',jobId:'saved-job',ownerId:'1',deviceId:'pc-1',state:'needs_review',
      expiresAt:'2099-01-01T00:00:00Z',submissionAuthorized:false,recheck};
    const job={id:'saved-job',ownerId:'1',deviceId:'pc-1',postingId:'posting-1',positionId:'position-1',state:'needs_review',
      executionMode:'generic-action.v1',errorCode:'PC_GENERIC_INCOMPLETE_FORM',result:{receipts:[],
        readback:{...readback,status:'partial',files:[{status:'ambiguous',verificationLevel:'none'}]},
        completion:{schemaVersion:'generic-completion.v1',blocked:false,approvedFileCount:1,missingRequired:[],mismatchedApproved:[],pendingUploads:[],unresolvedFiles:[]}}};
    const original=structuredClone(job);state.jobs=[job];state.programs[job.id]=program;
    const latest=page.getByRole('region',{name:'최신 저장 상태 확인'});await latest.waitFor();
    await latest.getByText('원문 대조 기록 2/2건 · 첨부 원본 바이트 일치 1/1개',{exact:true}).waitFor();
    assert.match(await latest.innerText(),/전체 양식 완성·최종 제출을 뜻하지 않습니다/);
    const previous=page.locator('details').filter({has:page.getByText('이전 실행 당시 기록',{exact:true})});
    assert.equal(await previous.getAttribute('open'),null);
    assert.equal(await page.getByRole('button',{name:'기존 입력 확인 후 남은 작업 이어가기'}).count(),0);
    assert.equal(await page.getByText('승인한 첨부 자료 1개 · 첨부 완료 수를 뜻하지 않습니다.',{exact:true}).isVisible(),false);
    await previous.locator('summary').first().click();
    await previous.getByText('첨부 원본 비교 0개 · 화면 표시만 확인 0개',{exact:true}).waitFor();
    await previous.getByText('승인한 첨부 자료 1개 · 첨부 완료 수를 뜻하지 않습니다.',{exact:true}).waitFor();
    recheck.result.writeAttempted=true;
    await latest.waitFor({state:'detached'});
    await page.getByRole('button',{name:'기존 입력 확인 후 남은 작업 이어가기'}).waitFor();
    assert.equal(await page.getByText('이전 실행 당시 기록',{exact:true}).count(),0);
    recheck.result.writeAttempted=false;recheck.state='needs_review';readback.status='partial';
    await page.getByText('재조회에서 일부 항목을 확인하지 못했습니다. 기존 입력은 그대로 보존했으며 첨부 표시만으로 성공 처리하지 않습니다.',{exact:true}).waitFor();
    assert.equal(await latest.count(),0);assert.deepEqual(job,original);
    assert.deepEqual(await page.evaluate(()=>window.resumeCalls),[]);
    assert.equal(requests.filter(request=>request.method!=='GET').length,0);
  } finally {await browser.close();}
});

test('문맥 초과와 입력 분량 확인 장애를 모델 오답으로 표시하지 않는다', async () => {
  const {browser,page,state,requests}=await setup();
  try {
    await page.getByRole('checkbox').check();await page.getByRole('button',{name:'이 자료로 PC 자동 입력 승인',exact:true}).click();
    await page.getByRole('button',{name:'자동 입력 승인 철회'}).waitFor();
    state.jobs[0].state='needs_review';state.jobs[0].errorCode='PC_INPUT_MODEL_CONTEXT_EXCEEDED';
    await page.getByText('양식이나 자료 정보가 현재 모델의 처리 범위를 넘었습니다. 항목을 빼거나 원문을 잘라 실행하지 않았습니다. 기존 입력·첨부는 자동으로 반복하지 않습니다.',{exact:true}).waitFor();
    state.jobs[0].errorCode='PC_INPUT_TOKENIZER_UNAVAILABLE';
    await page.getByText('모델의 입력 분량을 확인하지 못해 멈췄습니다. 분량 확인에 실패한 요청은 모델로 보내지 않았습니다. 기존 입력·첨부는 자동으로 반복하지 않습니다.',{exact:true}).waitFor();
    state.jobs[0].errorCode='PC_INPUT_MATERIAL_REQUEST_TOO_LARGE';
    await page.getByText('비교할 자료 설명이 한 번에 보낼 수 있는 크기를 넘었습니다. 자료를 잘라 진행하지 않고 멈췄으며 기존 입력·첨부는 자동으로 반복하지 않습니다.',{exact:true}).waitFor();
    state.jobs[0].errorCode='PC_INPUT_MATERIAL_UNCERTAIN';
    await page.getByText('어떤 승인 자료를 이 항목에 넣을지 확정하지 못했습니다. 해당 항목은 입력하지 않았으며 완료한 입력·첨부는 반복하지 않습니다.',{exact:true}).waitFor();
    assert.equal(requests.filter(r=>r.method==='POST'&&r.path.endsWith('/action-program')).length,1);
    assert.equal(requests.filter(r=>r.method==='POST'&&r.path.includes('/actions/')).length,0);
    assert.equal(await page.getByText('로그인을 마치지 못했거나 양식·승인·연결 상태가 바뀌었습니다. 현재 지원 페이지를 확인해 주세요.',{exact:true}).count(),0);
  } finally {await browser.close();}
});

test('저장 전 누락·자료 충돌·업로드·파일 매칭 중단 이유를 원문 없이 표시한다', async () => {
  const {browser,page,state,requests}=await setup();
  try {
    await page.getByRole('checkbox').check();await page.getByRole('button',{name:'이 자료로 PC 자동 입력 승인',exact:true}).click();
    await page.getByRole('button',{name:'자동 입력 승인 철회'}).waitFor();
    state.jobs[0].state='needs_review';state.jobs[0].errorCode='PC_GENERIC_INCOMPLETE_FORM';
    state.jobs[0].result={receipts:[],completion:{schemaVersion:'generic-completion.v1',blocked:true,approvedFileCount:2,
      missingRequired:[{elementRef:'e1',label:'대학교 졸업일',kind:'field'}],
      mismatchedApproved:[{elementRef:'e2',label:'담당 업무',materialRef:'profile:work',reason:'changed'}],
      pendingUploads:[{elementRef:'e3',label:'포트폴리오'}],
      unresolvedFiles:[{elementRef:'e4',label:'<img src=x onerror=alert(1)>',required:false,approvedCandidateCount:1,reason:'approved_material_not_matched'}],
      remainingSourceRecords:[{sourceRecordRef:'profile:second-school',sourceGroupAlias:'g1',allocationId:'allocation',status:'unassigned'}]}};
    const summary=page.getByRole('region',{name:'저장 전 항목 점검'});await summary.waitFor();
    await summary.getByText('저장 전에 확인할 항목이 있어 멈췄습니다.',{exact:true}).waitFor();
    for(const label of ['필수 정보 미입력','승인 자료와 현재 값 재확인','업로드 완료 미확인','첨부 자료 연결 미확인'])await summary.getByText(label+' 1개',{exact:true}).click();
    await summary.getByText('대학교 졸업일',{exact:true}).waitFor();
    await summary.getByText('<img src=x onerror=alert(1)>',{exact:true}).waitFor();
    assert.equal(await summary.locator('img').count(),0);
    assert.equal(await summary.getByText('승인한 첨부 자료 2개 · 첨부 완료 수를 뜻하지 않습니다.',{exact:true}).count(),1);
    await summary.getByText('이 반복 양식에 넣을 수 있다고 확인한 승인 이력 중 1개가 아직 입력 확인되지 않았습니다. 현재 한 행만 채웠다는 이유로 저장하지 않습니다.',{exact:true}).waitFor();
    assert.equal((await summary.textContent()).includes('profile:second-school'),false);
    state.jobs[0].result.completion.coverage={schemaVersion:'generic-coverage.v1',pagesObserved:2,observedFields:3,confirmedFields:0,
      unprocessedFields:1,ambiguousFields:1,unavailableFields:0,existingUnverifiedFields:1,overflow:false,wholeFormComplete:false,items:[
        {fieldKey:'a'.repeat(64),pageKey:'1'.repeat(64),elementRef:'e9',label:'대학원 전공',kind:'field',required:false,status:'unprocessed'},
        {fieldKey:'b'.repeat(64),pageKey:'1'.repeat(64),elementRef:'e10',label:'담당 업무',kind:'field',required:false,status:'ambiguous'},
        {fieldKey:'c'.repeat(64),pageKey:'2'.repeat(64),elementRef:'e11',label:'기존 경력',kind:'field',required:true,status:'existing_unverified'}]};
    await summary.getByText('지금까지 확인한 화면 2개 · 필수·선택 입력 항목 3개 중 화면 입력 확인 0개',{exact:true}).waitFor();
    await summary.getByText('처리되지 않은 항목 확인',{exact:true}).click();
    await summary.getByText('대학원 전공 · 선택 · 아직 처리하지 않음',{exact:true}).waitFor();
    await summary.getByText('담당 업무 · 선택 · 항목 구분 또는 자료 연결이 불명확함',{exact:true}).waitFor();
    assert.equal(await summary.getByText('미처리 1개 · 구분 불명확 1개 · 승인 자료 없음 0개 · 기존 값 미확인 1개',{exact:true}).count(),1);
    const coverage=state.jobs[0].result.completion.coverage;
    coverage.observedFields=4;coverage.inactiveFields=1;
    coverage.items.push({fieldKey:'d'.repeat(64),pageKey:'2'.repeat(64),elementRef:'e12',label:'퇴사일',kind:'field',required:true,status:'inactive',
      triggerOperationId:'condition-operation',conditionStateSha256:'e'.repeat(64),conditionFieldKey:'f'.repeat(64)});
    await summary.getByText('현재 선택 조건으로 비활성인 항목 1개 · 입력 확인 수에는 포함하지 않습니다.',{exact:true}).waitFor();
    await summary.getByText('지금까지 확인한 화면 2개 · 필수·선택 입력 항목 4개 중 화면 입력 확인 0개',{exact:true}).waitFor();
    await summary.getByText('현재 조건에서 비활성인 항목',{exact:true}).click();
    await summary.getByText('퇴사일 · 조건을 다시 바꾸면 확인이 필요합니다.',{exact:true}).waitFor();
    assert.equal(await summary.getByText('퇴사일 · 필수 · 아직 처리하지 않음',{exact:true}).count(),0);
    assert.equal(requests.filter(r=>r.method==='POST').length,1);
    assert.equal(await page.getByText('로그인을 마치지 못했거나 양식·승인·연결 상태가 바뀌었습니다. 현재 지원 페이지를 확인해 주세요.',{exact:true}).count(),0);
  } finally {await browser.close();}
});

test('이전 전송은 같은 PC·공고 기록을 명시 선택하고 새 승인에만 결합한다', async () => {
  const {browser,page,state,requests}=await setup();
  try {
    const prior='21111111-1111-4111-8111-111111111111';
    const source={id:prior,ownerId:'1',deviceId:'pc-1',postingId:'posting-1',positionId:'position-1',state:'needs_review',
      executionMode:'generic-action.v1',observationId:null,approvalId:null,expiresAt:'2000-01-01T00:00:00Z',errorCode:'PC_GENERIC_COMMIT_OR_AUTH_BLOCKED',
      result:{receipts:[{fieldRef:'e1',action:'upload',materialRef:'file:1',verified:true}]}};
    state.programs[prior]={id:'old-program',jobId:prior,ownerId:'1',deviceId:'pc-1',submissionAuthorized:false,state:'expired'};
    state.jobs=[source,{...source,id:'other-owner',ownerId:'2'}, {...source,id:'other-posting',postingId:'posting-2'}];
    const reuse=page.getByRole('combobox',{name:'이전 전송 기록 재사용'});await reuse.waitFor();
    assert.equal(await reuse.locator('option').count(),2);
    assert.equal(await reuse.inputValue(),'');
    await page.getByRole('checkbox').check();await reuse.selectOption(prior);
    assert.equal(await page.getByRole('checkbox').isChecked(),false);
    assert.equal(requests.filter(r=>r.method==='POST').length,0);
    await page.getByRole('checkbox').check();
    await page.evaluate(()=>window.mount({...window.props,previewHash:'e'.repeat(64)}));
    await page.waitForFunction(()=>document.querySelector('select[aria-label="작업할 PC"]')?.value==='');
    assert.equal(await page.getByRole('checkbox').isChecked(),false);
    await page.getByRole('combobox',{name:'작업할 PC'}).selectOption('pc-1');
    await reuse.waitFor();assert.equal(await reuse.inputValue(),'');
    assert.equal(requests.filter(r=>r.method==='POST').length,0);
    await reuse.selectOption(prior);
    await page.getByRole('checkbox').check();await page.getByRole('button',{name:'이 자료로 PC 자동 입력 승인',exact:true}).click();
    await page.getByText('자동 입력 범위를 승인했습니다. PC 작업 상태를 확인하고 있습니다. 입력·저장 완료를 뜻하지 않습니다.',{exact:true}).waitFor();
    const writes=requests.filter(r=>r.method==='POST');assert.equal(writes.length,1);
    assert.equal(writes[0].body.protocolRecoverySourceJobId,prior);
    assert.ok(!writes[0].path.includes(prior));assert.deepEqual(writes[0].body.selection,selection);
  } finally {await browser.close();}
});

test('복구 후보는 확인한 입력과 전송 확인 실패 흔적을 포함하되 다른 범위와 근거 없는 기록을 제외한다', async () => {
  const {browser,page,state,requests}=await setup();
  try {
    const source={id:'confirmed-input',ownerId:'1',deviceId:'pc-1',postingId:'posting-1',positionId:'position-1',state:'needs_review',
      executionMode:'generic-action.v1',observationId:null,approvalId:null,expiresAt:'2000-01-01T00:00:00Z',errorCode:'PC_INPUT_INTERRUPTED',
      result:{receipts:[{fieldRef:'e1',action:'fill',materialRef:'profile:1',verified:true}]}};
    const failedUpload={fieldRef:'e2',action:'upload',materialRef:'file:1',writeAttempted:true,errorCode:'PC_GENERIC_PROTOCOL_UPLOAD_UNCONFIRMED'};
    state.jobs=[source,{...source,id:'expired-input',state:'expired'},
      {...source,id:'upload-review',result:{receipts:[failedUpload]}},
      {...source,id:'ledger-projection',result:{...source.result,latestResultAccepted:false,evidenceSource:'action_ledger'}},
      {...source,id:'other-owner-ledger',ownerId:'2',result:{...source.result,latestResultAccepted:false,evidenceSource:'action_ledger'}},
      {...source,id:'other-owner',ownerId:'2'}, {...source,id:'other-device',deviceId:'pc-2'},
      {...source,id:'other-posting',postingId:'posting-2'}, {...source,id:'other-position',positionId:'position-2'},
      {...source,id:'other-mode',executionMode:'legacy'}, {...source,id:'running',state:'applying'},
      {...source,id:'unaccepted',result:{...source.result,latestResultAccepted:false}},
      {...source,id:'unaccepted-other-evidence',result:{...source.result,latestResultAccepted:false,evidenceSource:'previous_result'}},
      {...source,id:'ledger-no-receipt',result:{receipts:[],latestResultAccepted:false,evidenceSource:'action_ledger'}},
      {...source,id:'no-receipt',result:{receipts:[]}},
      {...source,id:'unconfirmed-input',result:{receipts:[{...source.result.receipts[0],verified:false}]}},
      {...source,id:'no-material',result:{receipts:[{...source.result.receipts[0],materialRef:null}]}},
      {...source,id:'navigation-only',result:{receipts:[{fieldRef:'e3',action:'click',verified:true}]}},
      {...source,id:'upload-not-attempted',result:{receipts:[{...failedUpload,writeAttempted:false}]}},
      {...source,id:'upload-other-error',result:{receipts:[{...failedUpload,errorCode:'PC_INPUT_BLOCKED'}]}}];
    for(const job of state.jobs)state.programs[job.id]={id:`program-${job.id}`,jobId:job.id,ownerId:job.ownerId,deviceId:job.deviceId,
      submissionAuthorized:false,state:'expired'};
    const reuse=page.getByRole('combobox',{name:'이전 전송 기록 재사용'});await reuse.waitFor();
    assert.deepEqual(await reuse.locator('option').evaluateAll(options=>options.map(option=>option.value)),
      ['', 'confirmed-input', 'expired-input', 'upload-review', 'ledger-projection']);
    await page.getByText(/표시된 기록은 복구 후보입니다/).waitFor();
    await reuse.selectOption('upload-review');
    assert.equal(await page.getByRole('checkbox').isChecked(),false);
    assert.equal(requests.filter(request=>request.method!=='GET').length,0);
  } finally {await browser.close();}
});
