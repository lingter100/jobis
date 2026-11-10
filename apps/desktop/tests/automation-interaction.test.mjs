import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import { createAutomationInteraction } from '../src/automation-interaction.mjs';

const jobId = '11111111-1111-4111-8111-111111111111';
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const request = state => ({ jobId: state.jobId, controlId: state.controlId, revision: state.revision });
function fixture({ supported = true } = {}) {
  let owner = '1', expired = false, closed = false;
  const operations = [], controller = new AbortController();
  const page = Object.assign(new EventEmitter(), { isClosed: () => closed });
  const interaction = createAutomationInteraction({ getOwner: async () => { if (owner instanceof Error) throw owner; return owner; }, pollMs: 5 });
  const registration = () => ({ ownerId: '1', jobId, kind: 'generic_input', page, signal: controller.signal,
    assertCurrent: async () => { if (expired) throw Error('INPUT_JOB_LEASE_EXPIRED'); },
    window: { supported, show: async () => { operations.push('show'); }, hide: async () => { operations.push('hide'); } } });
  const handle = interaction.register(registration());
  return { interaction, handle, operations, controller, page, registration,
    owner: value => { owner = value; }, expire: () => { expired = true; },
    closePage: () => { closed = true; page.emit('close'); } };
}
async function stateIs(f, expected) {
  for (let i = 0; i < 100; i++) {
    const state = await f.interaction.status(); if (state.state === expected) return state;
    await wait(5);
  }
  assert.fail(`state did not become ${expected}`);
}
const inspect = promise => promise.then(value => ({ value }), error => ({ error }));

test('계정 조회 장애는 창을 숨겨 보존하고 새 소유자 확인 전에는 제어와 재개를 허용하지 않는다', async () => {
  const f = fixture();
  await f.handle.hold();
  await f.interaction.takeControl(request(await f.interaction.status()));
  f.owner(Error('fetch failed'));
  assert.deepEqual(await f.interaction.status(), { available: false });
  assert.deepEqual(f.operations, ['show', 'hide']);
  await f.handle.hold();
  assert.equal(f.page.listenerCount('close'), 1, '장애는 창 등록을 닫지 않는다');
  await assert.rejects(f.interaction.reserveResume(jobId, { ownerId: '1', assertCurrent: async () => {} }), /OWNER_UNAVAILABLE/);
  f.owner('1');
  assert.deepEqual(await f.interaction.status(), { available: false });
  await assert.rejects(f.interaction.reserveResume(jobId), /OWNER_UNAVAILABLE/);
  let checks = 0;
  const reservation = await f.interaction.reserveResume(jobId, { ownerId: '1', assertCurrent: async () => { checks++; } });
  assert.ok(checks >= 1); assert.equal((await f.interaction.status()).state, 'resuming');
  assert.equal(f.operations.filter(value => value === 'show').length, 1);
  await reservation.close();
});

test('실행 경계의 계정 조회 장애는 취소 없이 중단하고 확인된 로그아웃과 다른 계정은 닫는다', async () => {
  const f = fixture(); f.owner(Error('PC_APP_SESSION_UNAVAILABLE'));
  await assert.rejects(f.handle.checkpoint(), /PC_INTERACTION_OWNER_UNAVAILABLE/);
  await f.handle.hold(); assert.equal(f.controller.signal.aborted, false);
  f.owner(null); assert.deepEqual(await f.interaction.status(), { available: false });
  assert.equal(f.page.listenerCount('close'), 0);
  const other = fixture(); await other.handle.hold(); other.owner(Error('offline'));
  await other.interaction.status(); other.owner('2');
  await assert.rejects(other.interaction.reserveResume(jobId, { ownerId: '1', assertCurrent: async () => {} }), /ACCOUNT_CHANGED/);
  assert.equal(other.page.listenerCount('close'), 0);
});

test('종료된 실행의 보존 화면은 열고 닫아도 자동 실행을 재개하지 않는다', async () => {
  const f = fixture();
  await f.handle.hold();
  const paused = await f.interaction.status();
  assert.equal(paused.state, 'paused'); assert.equal(paused.executionPaused, true);
  await f.interaction.takeControl(request(paused));
  assert.equal((await f.interaction.status()).state, 'user_control');
  await assert.rejects(() => f.handle.checkpoint(), /PC_INTERACTION_REVIEW_REQUIRED/);
  await f.interaction.returnControl(request(await f.interaction.status()));
  assert.equal((await f.interaction.status()).state, 'paused');
  assert.deepEqual(f.operations, ['show', 'hide']); await f.handle.close();
});

test('보존 화면 재개를 예약하면 수동 인계가 경합하지 않고 실패 시 보존 상태로 돌아온다', async () => {
  const f = fixture(); await f.handle.hold();
  const reservation = await f.interaction.reserveResume(jobId);
  assert.equal((await f.interaction.status()).state, 'resuming');
  await assert.rejects(async () => f.interaction.takeControl(request(await f.interaction.status())), /PC_INTERACTION_CHANGED/);
  await reservation.release(); assert.equal((await f.interaction.status()).state, 'paused');
  const next = await f.interaction.reserveResume(jobId); await next.close();
  const fresh = f.interaction.register(f.registration()); await next.release();
  assert.equal((await f.interaction.status()).state, 'ai_running'); await fresh.close();
});

test('같은 회원의 갱신 승인으로만 만료된 보존 창을 예약하고 실제 실행은 별도로 둔다',async()=>{
  const f=fixture();await f.handle.hold();f.expire();
  assert.equal((await f.interaction.status()).reasonCode,'PC_INTERACTION_EXPIRED');
  await assert.rejects(f.interaction.reserveResume(jobId,{ownerId:'2',assertCurrent:async()=>{}}),/PC_INTERACTION_CHANGED/);
  await assert.rejects(f.interaction.reserveResume(jobId,{ownerId:'1',assertCurrent:async()=>{throw Error('PC_INPUT_SESSION_EXPIRED');}}),/EXPIRED/);
  assert.equal((await f.interaction.status()).reasonCode,'PC_INTERACTION_EXPIRED');
  const reserved=await f.interaction.reserveResume(jobId,{ownerId:'1',assertCurrent:async()=>{}});
  assert.equal((await f.interaction.status()).state,'resuming');assert.deepEqual(f.operations,[]);
  await reserved.release();assert.equal((await f.interaction.status()).state,'paused');
  f.handle.invalidate();await assert.rejects(f.interaction.reserveResume(jobId,{ownerId:'1',assertCurrent:async()=>{}}),/CHANGED/);
  await f.handle.close();
});

test('수동 확인 중이거나 다른 작업인 보존 화면은 재개할 수 없다', async () => {
  const f = fixture(); await f.handle.hold();
  await assert.rejects(() => f.interaction.reserveResume('22222222-2222-4222-8222-222222222222'), /PC_INTERACTION_CHANGED/);
  await f.interaction.takeControl(request(await f.interaction.status()));
  await assert.rejects(() => f.interaction.reserveResume(jobId), /PC_INTERACTION_CHANGED/);
  await f.handle.close();
});

test('보존 화면에도 원래 계정과 승인 만료 경계를 유지한다', async () => {
  const f = fixture(); await f.handle.hold(); const prior = request(await f.interaction.status()); f.expire();
  await assert.rejects(() => f.interaction.takeControl(prior), /PC_INTERACTION_EXPIRED/);
  await assert.rejects(() => f.interaction.reserveResume(jobId), /PC_INTERACTION_EXPIRED/);
  assert.deepEqual(f.operations, []); await f.handle.close();
  const g = fixture(); await g.handle.hold(); g.owner('2');
  assert.deepEqual(await g.interaction.status(), { available: false });
});

test('요청은 창을 열지 않고 현재 행동 ACK 뒤 인계하며 재관찰 뒤에만 새 관찰로 복귀한다', async () => {
  const f = fixture(), ack = deferred(); let reobserved = 0;
  assert.deepEqual(await f.handle.checkpoint(), { yielded: false });
  const requested = await f.interaction.takeControl(request(await f.interaction.status()));
  assert.equal(requested.state, 'pause_requested'); assert.deepEqual(f.operations, []);
  const pending = inspect(f.handle.checkpoint({ beforeYield: () => ack.promise,
    afterReturn: async () => { reobserved++; return { resumeAllowed: true }; } }));
  await wait(15); assert.deepEqual(f.operations, []); assert.equal(reobserved, 0);
  ack.resolve(); const held = await stateIs(f, 'user_control');
  assert.deepEqual(f.operations, ['show']); assert.equal(reobserved, 0);
  const returning = await f.interaction.returnControl(request(held)); assert.equal(returning.state, 'resuming');
  assert.deepEqual((await pending).value, { yielded: true });
  assert.deepEqual(f.operations, ['show', 'hide']); assert.equal(reobserved, 1);
  assert.equal((await f.interaction.status()).state, 'ai_running'); await f.handle.close();
});

test('모델 대기 중 받은 인계 요청은 다음 실행 전 경계에서 소비하고 이전 제안을 재사용하지 않게 표시한다', async () => {
  const f = fixture(), model = deferred(); let applied = 0;
  const runner = (async () => {
    await f.handle.checkpoint(); await model.promise;
    const boundary = await f.handle.checkpoint({ afterReturn: async () => ({ resumeAllowed: true }) });
    if (!boundary.yielded) applied++;
    return boundary;
  })();
  await wait(5); await f.interaction.takeControl(request(await f.interaction.status())); model.resolve();
  await f.interaction.returnControl(request(await stateIs(f, 'user_control')));
  assert.equal((await runner).yielded, true); assert.equal(applied, 0); await f.handle.close();
});

test('오래된 버전·다른 작업·추가 인자는 거절하고 다른 계정에는 작업 식별자를 노출하지 않는다', async () => {
  const f = fixture(), original = request(await f.interaction.status());
  await assert.rejects(() => f.interaction.takeControl({ ...original, raw: 'private' }), /PC_INTERACTION_INVALID/);
  await assert.rejects(() => f.interaction.takeControl({ ...original, jobId: '22222222-2222-4222-8222-222222222222' }), /PC_INTERACTION_CHANGED/);
  await f.interaction.takeControl(original);
  await assert.rejects(() => f.interaction.takeControl(original), /PC_INTERACTION_CHANGED/);
  f.owner('2'); await assert.rejects(() => f.interaction.returnControl(original), /PC_INTERACTION_ACCOUNT_CHANGED/);
  assert.deepEqual(await f.interaction.status(), { available: false }); assert.equal(f.operations.includes('show'), false);
  assert.equal(f.page.listenerCount('close'), 0);
});

test('수동 변경 후 재검증이 막히면 needs_review를 유지하고 자동으로 재시도하지 않는다', async () => {
  const f = fixture(); let attempts = 0;
  await f.interaction.takeControl(request(await f.interaction.status()));
  const running = inspect(f.handle.checkpoint({ afterReturn: async () => { attempts++; return { resumeAllowed: false }; } }));
  await f.interaction.returnControl(request(await stateIs(f, 'user_control')));
  assert.equal((await running).error.message, 'PC_INTERACTION_REVIEW_REQUIRED');
  const state = await f.interaction.status(); assert.equal(state.state, 'needs_review');
  await assert.rejects(() => f.interaction.takeControl(request(state)), /PC_INTERACTION_REVIEW_REQUIRED/);
  assert.equal(attempts, 1); await f.handle.close();
  assert.equal((await f.interaction.status()).reasonCode, 'PC_INTERACTION_REVIEW_REQUIRED');
});

test('사용자 조작 중 임대·승인 만료를 감지하면 대기를 깨우고 쓰기 재개를 거절한다', async () => {
  const f = fixture(); let reobserved = 0;
  await f.interaction.takeControl(request(await f.interaction.status()));
  const running = inspect(f.handle.checkpoint({ afterReturn: async () => { reobserved++; return { resumeAllowed: true }; } }));
  await stateIs(f, 'user_control'); f.expire();
  const outcome = await Promise.race([running, wait(500).then(() => ({ timedOut: true }))]);
  assert.equal(outcome.error?.message, 'PC_INTERACTION_EXPIRED'); assert.equal(reobserved, 0);
  const state = await f.interaction.status(); assert.equal(state.state, 'needs_review'); assert.equal(state.reasonCode, 'PC_INTERACTION_EXPIRED');
  await assert.rejects(() => f.interaction.returnControl(request(state)), /PC_INTERACTION_EXPIRED/);
  await f.handle.close();
});

test('닫기는 완료되지 않은 경계를 깨우며 이전 콜백이 새 작업의 상태나 창을 바꾸지 않는다', async () => {
  const f = fixture(), pendingAck = deferred();
  await f.interaction.takeControl(request(await f.interaction.status()));
  const running = inspect(f.handle.checkpoint({ beforeYield: () => pendingAck.promise, afterReturn: async () => ({ resumeAllowed: true }) }));
  await wait(5); await f.handle.close();
  assert.equal((await running).error.message, 'PC_INTERACTION_CLOSED');
  const next = f.interaction.register(f.registration()), nextId = (await f.interaction.status()).controlId;
  pendingAck.resolve(); await wait(10);
  assert.equal((await f.interaction.status()).controlId, nextId); assert.equal((await f.interaction.status()).state, 'ai_running');
  assert.equal(f.operations.includes('show'), false); await next.close();
});

test('재관찰 중 앱 취소는 AI 복귀를 막고 중복 return 요청은 한 번만 처리한다', async () => {
  const f = fixture(), read = deferred(); let reads = 0;
  await f.interaction.takeControl(request(await f.interaction.status()));
  const running = inspect(f.handle.checkpoint({ afterReturn: async () => { reads++; await read.promise; return { resumeAllowed: true }; } }));
  const held = request(await stateIs(f, 'user_control'));
  const requests = await Promise.allSettled([f.interaction.returnControl(held), f.interaction.returnControl(held)]);
  assert.equal(requests.filter(row => row.status === 'fulfilled').length, 1);
  assert.equal(requests.filter(row => row.status === 'rejected').length, 1);
  await wait(10); f.controller.abort();
  assert.equal((await running).error.message, 'PC_INTERACTION_CLOSED'); read.resolve(); await wait(5);
  assert.equal(reads, 1); assert.equal((await f.interaction.status()).state, 'closed');
});

test('지원하지 않는 창과 재관찰 콜백 누락은 직접 제어 가능으로 표시하지 않는다', async () => {
  const unsupported = fixture({ supported: false });
  const state = await unsupported.interaction.status(); assert.equal(state.available, false); assert.equal(state.reasonCode, 'PC_INTERACTION_UNSUPPORTED');
  await assert.rejects(() => unsupported.interaction.takeControl(request(state)), /PC_INTERACTION_UNSUPPORTED/);
  await unsupported.handle.close();
  const f = fixture(); await f.interaction.takeControl(request(await f.interaction.status()));
  await assert.rejects(() => f.handle.checkpoint(), /PC_INTERACTION_REVIEW_REQUIRED/);
  assert.equal(f.operations.includes('show'), false); await f.handle.close();
});

test('사이트 오류 원문을 IPC 상태로 노출하지 않고 페이지 닫힘으로 대기를 해제한다', async () => {
  const f = fixture(); await f.interaction.takeControl(request(await f.interaction.status()));
  await assert.rejects(() => f.handle.checkpoint({ beforeYield: async () => { throw Error('private input https://secret.example'); },
    afterReturn: async () => ({ resumeAllowed: true }) }), error => error.message === 'PC_INTERACTION_REVIEW_REQUIRED');
  assert.equal((await f.interaction.status()).reasonCode, 'PC_INTERACTION_REVIEW_REQUIRED'); await f.handle.close();
  const g = fixture(); await g.interaction.takeControl(request(await g.interaction.status()));
  const running = inspect(g.handle.checkpoint({ afterReturn: async () => ({ resumeAllowed: true }) }));
  await stateIs(g, 'user_control'); g.closePage();
  assert.equal((await running).error.message, 'PC_INTERACTION_WINDOW_CLOSED');
});

test('실행기 내부 heartbeat 중단과 승인 만료도 기존 앱 신호와 별도로 대기를 깨운다', async () => {
  for (const mode of ['abort', 'expired']) {
    const f = fixture(), cycle = new AbortController(); let expired = false, returned = 0;
    await f.interaction.takeControl(request(await f.interaction.status()));
    const running = inspect(f.handle.checkpoint({ signal: cycle.signal,
      assertCurrent: async () => { if (expired) throw Error('WEB_ACTION_RESUME_APPROVAL_EXPIRED'); },
      afterReturn: async () => { returned++; return { resumeAllowed: true }; } }));
    await stateIs(f, 'user_control');
    if (mode === 'abort') cycle.abort(); else expired = true;
    const result = await Promise.race([running, wait(500).then(() => ({ timedOut: true }))]);
    assert.equal(result.error?.message, mode === 'abort' ? 'PC_INTERACTION_CLOSED' : 'PC_INTERACTION_EXPIRED');
    assert.equal(f.controller.signal.aborted, false); assert.equal(returned, 0); await f.handle.close();
  }
});

test('인계 준비가 대기하는 중 승인 만료도 재개하지 않고 준비 콜백 결과를 폐기한다', async () => {
  const f = fixture(), capture = deferred(); let expired = false;
  await f.interaction.takeControl(request(await f.interaction.status()));
  const running = inspect(f.handle.checkpoint({ beforeYield: () => capture.promise,
    assertCurrent: async () => { if (expired) throw Error('INPUT_JOB_LEASE_EXPIRED'); },
    afterReturn: async () => ({ resumeAllowed: true }) }));
  await wait(5); expired = true;
  const result = await Promise.race([running, wait(500).then(() => ({ timedOut: true }))]);
  assert.equal(result.error?.message, 'PC_INTERACTION_EXPIRED'); capture.resolve(); await wait(5);
  assert.equal(f.operations.includes('show'), false); await f.handle.close();
});

test('창 표시 도중 닫아도 늦은 show 뒤 hide하고 AI 실행 경계는 즉시 중단한다', async () => {
  const f = fixture(), showing = deferred(); await f.handle.close(); f.operations.length = 0;
  const registration = f.registration();
  registration.window.show = async () => { f.operations.push('show_requested'); await showing.promise; f.operations.push('show_completed'); };
  const handle = f.interaction.register(registration);
  await f.interaction.takeControl(request(await f.interaction.status()));
  const running = inspect(handle.checkpoint({ afterReturn: async () => ({ resumeAllowed: true }) }));
  await wait(5); const closing = handle.close();
  assert.equal((await running).error.message, 'PC_INTERACTION_CLOSED');
  showing.resolve(); await closing;
  assert.deepEqual(f.operations, ['show_requested', 'show_completed', 'hide']);
});

test('이미 닫힌 작업도 로그아웃·계정 전환 뒤에는 식별자와 검토 이유를 노출하지 않는다', async () => {
  const f = fixture(); await f.handle.close();
  assert.equal((await f.interaction.status()).state, 'closed');
  f.owner('2'); assert.deepEqual(await f.interaction.status(), { available: false });
  f.owner(null); assert.deepEqual(await f.interaction.status(), { available: false });
});
