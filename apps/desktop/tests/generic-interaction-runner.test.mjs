import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright';
import { createAutomationInteraction } from '../src/automation-interaction.mjs';
import { runGenericActionJob } from '../src/generic-action-runner.mjs';
import { runGenericQuestionTask } from '../src/generic-question-runner.mjs';
import { installQuestionReadPolicy } from '../src/generic-question-policy.mjs';
import { genericDigest, genericHash, genericPlanDigest } from '../src/generic-action-policy.mjs';

const executablePath = process.env.JOBIS_TEST_BROWSER ?? fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe', import.meta.url));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const request = state => ({ jobId: state.jobId, controlId: state.controlId, revision: state.revision });
const inspect = promise => promise.then(value => ({ value }), error => ({ error }));
async function reached(promise, running) {
  return Promise.race([promise, running.then(outcome => { throw outcome.error ?? Error('RUNNER_ENDED_BEFORE_CHECKPOINT'); })]);
}
async function stateIs(interaction, desired, running) {
  return reached((async () => {
    for (let i = 0; i < 300; i++) {
      const state = await interaction.status(); if (state.state === desired) return state;
      await wait(10);
    }
    assert.fail(`interaction did not reach ${desired}`);
  })(), running);
}

/** 실제 로컬 Chromium/DOM/네트워크 실행기, 중앙·모델 응답과 창 표시만 시험 대역이다. */
async function inputFixture(mode) {
  const original = 'Approved original', bytes = Buffer.from('%PDF-1.7\nSynthetic certificate only\n');
  const counts = { uploads: 0, saves: 0, unauthorized: 0, fileReads: 0 }, windows = [], entries = new Map();
  const modelPending = deferred(), modelRelease = deferred(), ackPending = deferred(), ackRelease = deferred();
  const server = createServer((req, res) => {
    if (req.method === 'POST') {
      const chunks = []; req.on('data', chunk => chunks.push(chunk)); req.on('end', () => {
        const body = Buffer.concat(chunks);
        if (req.url === '/upload') { counts.uploads++; assert.ok(body.includes(bytes)); }
        else if (req.url === '/draft') { counts.saves++; assert.equal(JSON.parse(body).name, original); }
        else counts.unauthorized++;
        res.setHeader('Content-Type', 'application/json'); res.end('{}');
      }); return;
    }
    res.setHeader('Content-Type', 'text/html;charset=utf-8');
    res.end(`<label>Name<input name="name" required oninput="window.inputWrites=(window.inputWrites??0)+1"></label>
      <label>자격증 증빙<input name="certificate" type="file" accept="application/pdf" required
        onchange="window.fileChanges=(window.fileChanges??0)+1;const body=new FormData();body.append(this.name,this.files[0]);fetch('/upload',{method:'POST',body})"></label>
      <button type="button" onclick="fetch('/draft',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:document.querySelector('input[name=name]').value})})">Save draft</button>`);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port, expiresAt = new Date(Date.now() + 120000).toISOString();
  const browser = await chromium.launch({ headless: true, executablePath }), context = await browser.newContext(), page = await context.newPage();
  await page.goto(origin + '/form');
  const device = { deviceId: randomUUID(), ownerId: '7', expiresAt };
  const job = { id: randomUUID(), deviceId: device.deviceId, ownerId: '7', expiresAt, state: 'observing',
    executionMode: 'generic-action.v1', applicationUrl: origin + '/form' };
  const material = { approved: true, ownerId: '7', jobId: job.id, revision: '1', kind: 'profile',
    materialRef: 'profile:name', text: original, sha256: genericHash(original) };
  const attachment = { approved: true, ownerId: '7', jobId: job.id, revision: '1', kind: 'file',
    materialRef: 'file:certificate', purpose: 'CERTIFICATE', sha256: genericHash(bytes),
    file: { name: 'certificate.pdf', mimeType: 'application/pdf', sizeBytes: bytes.length, sha256: genericHash(bytes) } };
  const program = { id: randomUUID(), jobId: job.id, deviceId: device.deviceId, ownerId: '7', origin, expiresAt,
    inputAuthorized: true, submissionAuthorized: false, materialScopeHash: 'a'.repeat(64),
    approvedMaterials: [material, attachment].map(({ materialRef, kind, sha256 }) => ({ materialRef, kind, sha256 })),
    allowedActions: ['fill', 'upload', 'click', 'done', 'needs_user_input'], maxSteps: 12 };
  const interaction = createAutomationInteraction({ getOwner: async () => '7', pollMs: 50 });
  const handle = interaction.register({ ownerId: '7', jobId: job.id, kind: 'generic_input', page, assertCurrent: async () => {},
    window: { supported: true, show: async () => { windows.push('show'); }, hide: async () => { windows.push('hide'); } } });
  const proposed = [], authorized = [], receipts = [], results = []; let selected, finalDom;
  const transport = {
    program: async () => program,
    suggest: async (_device, _job, body) => {
      proposed.push(structuredClone(body));
      const index = proposed.length;
      if (mode === 'model' && index === 1) { modelPending.resolve(); await modelRelease.promise; }
      // 재개 직후 이미 완료한 첨부를 한 번 더 제안해도 실행기가 재전송하지 않아야 한다.
      const kind = mode === 'model' ? (index <= 2 ? 'fill' : index <= 4 ? 'upload' : 'click') :
        (index === 1 ? 'fill' : index <= 3 ? 'upload' : 'click');
      selected = kind;
      const target = body.elements.find(e => e.name === (kind === 'fill' ? 'Name' : kind === 'upload' ? '자격증 증빙' : 'Save draft'));
      assert.ok(target);
      return { contractVersion: 'web-action-suggestion.v1', jobId: job.id, siteSessionId: body.siteSessionId,
        pageRevision: body.pageRevision, sequence: body.sequence, observationHash: genericDigest(body.elements),
        inputAuthorized: false, submissionAuthorized: false, suggestion: { action: kind, element_ref: target.ref } };
    },
    resolve: async () => selected === 'upload' ? attachment : material,
    file: async () => { counts.fileReads++; return Buffer.from(bytes); },
    authorize: async (_device, _job, body) => {
      authorized.push(structuredClone(body));
      return { leaseId: 'lease-' + body.sequence, requestSha256: genericPlanDigest(body.plan),
        expiresAt: new Date(Date.now() + 30000).toISOString(), requests: [] };
    },
    authorizeRequest: async (_device, _job, body) => ({ leaseId: body.leaseId, ...body.request,
      maxBytes: body.request.sizeBytes, count: 1, proofSha256: body.proof.proofSha256,
      expiresAt: new Date(Date.now() + 20000).toISOString() }),
    receipt: async (_device, _job, body) => {
      receipts.push(structuredClone(body.receipt));
      if (mode === 'ack' && body.receipt.action === 'upload') { ackPending.resolve(); await ackRelease.promise; }
      return { accepted: true, operationId: body.receipt.operationId, receiptSha256: genericPlanDigest(body.receipt),
        persisted: false, submissionAuthorized: false };
    },
    result: async (_device, _job, body) => { results.push(structuredClone(body)); return { accepted: true }; },
  };
  const run = () => inspect(runGenericActionJob({ job, device, transport, assertOwner: async () => {}, allowLoopbackForTest: true,
    interactionCheckpoint: options => handle.checkpoint(options),
    store: { read: async key => structuredClone(entries.get(key) ?? null), write: async (key, value) => entries.set(key, structuredClone(value)) },
    jobs: { event: async () => ({ id: job.id, ownerId: '7', deviceId: device.deviceId, state: 'observing' }) },
    openPage: async () => ({ page, close: async () => {
      finalDom = await page.evaluate(() => ({ inputWrites: window.inputWrites ?? 0, fileChanges: window.fileChanges ?? 0,
        value: document.querySelector('input[name=name]').value, files: document.querySelector('input[type=file]').files.length }));
      await context.close();
    } }),
  }));
  return { page, original, job, interaction, handle, counts, windows, proposed, authorized, receipts, results,
    modelPending, modelRelease, ackPending, ackRelease, run, finalDom: () => finalDom,
    journal: () => entries.get('generic-job-' + job.id),
    close: async () => { modelRelease.resolve(); ackRelease.resolve(); await handle.close(); await browser.close(); await new Promise(resolve => server.close(resolve)); } };
}

test('모델 응답 대기 중 수동 인계는 이전 제안을 버리고 현재 값 재관찰 후 입력·첨부·저장을 반복하지 않는다', { timeout: 45000 }, async () => {
  const f = await inputFixture('model'), running = f.run();
  try {
    await reached(f.modelPending.promise, running);
    await f.interaction.takeControl(request(await f.interaction.status()));
    assert.deepEqual(f.windows, []); assert.equal(f.authorized.length, 0);
    f.modelRelease.resolve(); const held = await stateIs(f.interaction, 'user_control', running);
    await f.page.getByLabel('Name', { exact: true }).fill(f.original);
    await f.interaction.returnControl(request(held));
    const outcome = await running; if (outcome.error) throw outcome.error;
    assert.equal(outcome.value.status, 'save_requested_unverified');
    assert.equal(f.proposed[1].elements.find(e => e.name === 'Name').valuePresent, true);
    assert.ok(f.proposed[1].history.some(line => line.includes('manual_return')));
    assert.ok(f.authorized.every(body => body.sequence !== f.proposed[0].sequence), '중단 전 제안은 실행권을 받지 않는다');
    assert.deepEqual(f.finalDom(), { inputWrites: 1, fileChanges: 1, value: f.original, files: 1 });
    assert.deepEqual(f.counts, { uploads: 1, saves: 1, unauthorized: 0, fileReads: 1 });
    assert.equal(f.receipts.filter(row => row.action === 'fill')[0].alreadyMatched, true);
    assert.equal(f.receipts.filter(row => row.action === 'fill')[0].writeAttempted, false);
    assert.equal(f.journal().manualReturns.length, 1); assert.equal(f.journal().manualReturns[0].requiresReview, false);
    assert.equal(f.results.length, 1); assert.equal(f.results[0].submissionAuthorized, false);
  } finally { await f.close(); }
});

test('첨부는 전송됐지만 중앙 ACK가 대기 중이면 창을 넘기지 않고 ACK 후 이어가도 입력·업로드·저장은 각각 한 번이다', { timeout: 45000 }, async () => {
  const f = await inputFixture('ack'), running = f.run();
  try {
    await reached(f.ackPending.promise, running);
    assert.equal(f.counts.uploads, 1);
    await f.interaction.takeControl(request(await f.interaction.status())); await wait(30);
    assert.deepEqual(f.windows, []); assert.equal((await f.interaction.status()).state, 'pause_requested');
    f.ackRelease.resolve(); const held = await stateIs(f.interaction, 'user_control', running);
    assert.equal(f.journal().acknowledgedOperations.length, 2);
    await f.interaction.returnControl(request(held));
    const outcome = await running; if (outcome.error) throw outcome.error;
    assert.equal(outcome.value.status, 'save_requested_unverified');
    assert.deepEqual(f.counts, { uploads: 1, saves: 1, unauthorized: 0, fileReads: 1 });
    assert.deepEqual(f.finalDom(), { inputWrites: 1, fileChanges: 1, value: f.original, files: 1 });
    assert.equal(f.receipts.filter(row => row.action === 'upload').length, 1);
    assert.equal(f.receipts.filter(row => row.saveRequested).length, 1);
    assert.equal(f.journal().manualReturns[0].requiresReview, false);
  } finally { await f.close(); }
});

test('문항 조회도 모델 대기 중 인계 후 바뀐 문항을 새로 읽고 이전 후보와 클릭을 실행하지 않는다', { timeout: 30000 }, async () => {
  let posts = 0;
  const server = createServer((req, res) => {
    if (req.method !== 'GET') posts++;
    req.resume(); res.setHeader('Content-Type', 'text/html;charset=utf-8');
    res.end('<div id="questions"><label>Old essay question<textarea></textarea></label></div><button type="button" onclick="document.querySelector(\'#questions\').innerHTML=\'<label>New essay question<textarea maxlength=600 required></textarea></label>\'">Other section</button>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port, browser = await chromium.launch({ headless: true, executablePath });
  const context = await browser.newContext(), page = await context.newPage(); await page.goto(origin);
  const guard = await installQuestionReadPolicy({ page, allowedOrigin: origin, allowLoopbackForTest: true, assertCurrent: async () => {} });
  const job = { adapterId: 'generic-question.v1', ownerId: '7', jobId: randomUUID(), requestId: randomUUID(), applicationUrl: origin };
  const interaction = createAutomationInteraction({ getOwner: async () => '7', pollMs: 50 });
  const handle = interaction.register({ ownerId: '7', jobId: job.jobId, kind: 'generic_question', page, assertCurrent: async () => {},
    window: { supported: true, show: async () => {}, hide: async () => {} } });
  const model = deferred(), release = deferred(); let calls = 0;
  const running = inspect(runGenericQuestionTask({ job, device: { ownerId: '7' }, session: { page, audit: guard.audit },
    assertCurrent: async () => {}, signal: new AbortController().signal, allowLoopbackForTest: true,
    interactionCheckpoint: options => handle.checkpoint(options), transport: { suggest: async (_device, _job, body) => {
      calls++; const field = body.observation.elements.find(e => e.tag === 'textarea');
      if (calls === 1) { model.resolve(); await release.promise; }
      else assert.equal(field.name, 'New essay question');
      return { suggestion: { question_refs: [field.ref], next_action: { action: 'done', element_ref: null } }, modelRef: 'synthetic-model' };
    } } }));
  try {
    await reached(model.promise, running); await interaction.takeControl(request(await interaction.status())); release.resolve();
    const held = await stateIs(interaction, 'user_control', running);
    await page.getByRole('button', { name: 'Other section' }).click();
    await interaction.returnControl(request(held)); const outcome = await running; if (outcome.error) throw outcome.error;
    assert.equal(calls, 2); assert.equal(outcome.value.pages.length, 1);
    assert.equal(outcome.value.pages[0].questions[0].text, 'New essay question');
    assert.equal(outcome.value.pages[0].questions[0].maxLength, 600);
    assert.equal(JSON.stringify(outcome.value).includes('Old essay question'), false);
    assert.equal(posts, 0); assert.equal(guard.audit.allowedWriteRequests, 0);
  } finally { release.resolve(); await handle.close(); guard.close(); await browser.close(); await new Promise(resolve => server.close(resolve)); }
});
