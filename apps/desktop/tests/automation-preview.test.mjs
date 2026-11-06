import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createAutomationPreview } from '../src/automation-preview.mjs';

const jobId = '11111111-1111-4111-8111-111111111111';
function fixture() {
  let owner = '1', authentication = false, captured = 0, beforeScreenshot = async () => {};
  const page = Object.assign(new EventEmitter(), {
    url: () => 'https://careers.example.test/application', isClosed: () => false,
    frames: () => [{ locator: selector => ({selector}) }, { locator: selector => ({selector}) }],
    screenshot: async options => { captured++;
      const {mask,...rest}=options;
      assert.deepEqual(rest, { type: 'jpeg', quality: 65, fullPage: false, timeout: 3000, scale: 'css', maskColor:'#000000' });
      assert.equal(mask.length,2);for(const item of mask){assert.match(item.selector,/password/);assert.match(item.selector,/one-time-code/);}
      await beforeScreenshot(); return Buffer.from('synthetic JPEG'); },
  });
  const preview = createAutomationPreview({ getOwner: async () => owner, authenticationRequired: async () => authentication, now: () => 0 });
  const registration = preview.register({ ownerId: '1', jobId, kind: 'generic_question', page });
  return { page, preview, registration, captured: () => captured, owner: value => { owner = value; }, auth: value => { authentication = value; }, beforeScreenshot: fn => { beforeScreenshot = fn; } };
}
const request = state => ({ previewId: state.previewId, jobId: state.jobId, revision: state.revision });

test('명시적 요청 때만 현재 작업 화면을 메모리 이미지로 반환하고 페이지 조작·경로 저장은 없다', async () => {
  const f = fixture(), state = await f.preview.status();
  assert.equal(f.captured(), 0);
  assert.equal(state.kind, 'generic_question');
  assert.equal('ownerId' in state, false);
  assert.equal('url' in state, false);
  const result = await f.preview.capture(request(state));
  assert.equal(result.imageDataUrl, 'data:image/jpeg;base64,' + Buffer.from('synthetic JPEG').toString('base64'));
  assert.equal(result.capturedAt, '1970-01-01T00:00:00.000Z');
  assert.equal(f.captured(), 1);
  await assert.rejects(() => f.preview.capture({ ...request(state), path: 'private.jpg' }), /PC_PREVIEW_INVALID/);
  assert.equal(f.captured(), 1);
});

test('계정·작업·페이지가 바뀌면 이전 요청을 거부하고 화면 참조를 제거한다', async () => {
  const f = fixture(), state = await f.preview.status();
  f.owner('2');
  assert.deepEqual(await f.preview.status(), { available: false });
  await assert.rejects(() => f.preview.capture(request(state)), /PC_PREVIEW_CHANGED/);
  assert.equal(f.captured(), 0);
  assert.equal(f.page.listenerCount('framenavigated'), 0);
  f.owner('1');
  f.preview.register({ ownerId: '1', jobId, kind: 'generic_input', page: f.page });
  await assert.rejects(() => f.preview.capture(request(state)), /PC_PREVIEW_CHANGED/);
  const newState = await f.preview.status();
  f.page.emit('framenavigated');
  await assert.rejects(() => f.preview.capture(request(newState)), /PC_PREVIEW_CHANGED/);
  f.page.emit('close');
  assert.deepEqual(await f.preview.status(), { available: false });
});

test('인증 단계나 인증 화면은 캡처하지 않고 캡처 중 인증·탐색·계정 변경 결과도 버린다', async () => {
  const f = fixture();
  f.registration.setPhase('authentication');
  const state = await f.preview.status();
  assert.equal(state.captureAllowed, false);
  await assert.rejects(() => f.preview.capture(request(state)), /PC_PREVIEW_AUTHENTICATION/);
  f.registration.setPhase('observing'); f.auth(true);
  await assert.rejects(async () => f.preview.capture(request(await f.preview.status())), /PC_PREVIEW_AUTHENTICATION/);
  assert.equal(f.captured(), 0);
  for (const change of [() => f.auth(true), () => f.page.emit('framenavigated'), () => f.owner('2')]) {
    f.auth(false); f.owner('1'); f.beforeScreenshot(async () => change());
    await assert.rejects(async () => f.preview.capture(request(await f.preview.status())), /PC_PREVIEW_AUTHENTICATION|PC_PREVIEW_CHANGED/);
  }
});

test('화면 캡처 오류에 포함된 사이트 원문·주소를 IPC로 내보내지 않는다', async () => {
  const f = fixture(); f.beforeScreenshot(async () => { throw Error('private input at https://private.example'); });
  await assert.rejects(async () => f.preview.capture(request(await f.preview.status())), error => error.message === 'PC_PREVIEW_UNAVAILABLE');
});
