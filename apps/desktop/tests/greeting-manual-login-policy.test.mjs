import test from 'node:test';
import assert from 'node:assert/strict';
import { inputLoginRequestAllowed, inputPageRequestAllowed, inputReadbackRequestAllowed } from '../src/input-page-policy.mjs';
import { inputSessionPolicy } from '../src/input-site-session.mjs';

const origin = 'https://radexel-hr.career.greetinghr.com';
const endpoint = 'https://api.greetinghr.com/service/ats/recruit/applicant/auth/v1.0/login';
function request(url = endpoint, options = {}) {
  return {
    url: () => url,
    method: () => options.method ?? 'POST',
    isNavigationRequest: () => options.navigation ?? false,
    resourceType: () => options.resourceType ?? 'xhr',
    frame: () => ({ url: () => options.frameUrl ?? origin + '/ko/a/login?returnTo=synthetic' }),
    postData: () => { throw new Error('인증 본문을 읽으면 안 됨'); },
    postDataBuffer: () => { throw new Error('인증 본문을 읽으면 안 됨'); },
  };
}

test('확인한 회사 로그인 화면의 공식 로그인 POST만 인증 본문을 읽지 않고 허용', () => {
  for (const resourceType of ['xhr', 'fetch']) {
    assert.equal(inputLoginRequestAllowed(request(endpoint, { resourceType }), origin), true);
  }
});

test('다른 회사·프레임·화면·탐색에서 공식 로그인 API 쓰기를 허용하지 않음', () => {
  for (const options of [
    { frameUrl: 'https://other.career.greetinghr.com/ko/a/login' },
    { frameUrl: origin + '/ko/o/244713/apply' },
    { frameUrl: 'https://evil.example/ko/a/login' },
    { navigation: true }, { resourceType: 'document' },
  ]) assert.equal(inputLoginRequestAllowed(request(endpoint, options), origin), false);
  assert.equal(inputLoginRequestAllowed(request(), 'https://other.career.greetinghr.com'), false);
  assert.equal(inputLoginRequestAllowed({ ...request(), frame: () => { throw new Error('프레임 없음'); } }, origin), false);
});

test('로그인과 비슷한 경로·외부 출처·비표준 주소를 허용하지 않음', () => {
  for (const url of [
    endpoint + '/extra', endpoint + '?redirect=other', endpoint + '#fragment',
    endpoint.replace('api.greetinghr.com', 'api.greetinghr.com.evil.example'),
    endpoint.replace('https:', 'http:'), endpoint.replace('api.greetinghr.com', 'api.greetinghr.com:8443'),
    endpoint.replace('api.greetinghr.com', 'user:pass@api.greetinghr.com'),
  ]) assert.equal(inputLoginRequestAllowed(request(url), origin), false);
});

test('별도 API의 가입·암호 변경·갱신·지원서 저장 쓰기를 허용하지 않음', () => {
  for (const path of ['signup', 'reset-password', 'refresh', 'application', 'submit']) {
    assert.equal(inputLoginRequestAllowed(request(endpoint.replace('/login', '/' + path)), origin), false);
  }
  for (const method of ['PUT', 'PATCH', 'DELETE']) {
    assert.equal(inputLoginRequestAllowed(request(endpoint, { method }), origin), false);
  }
});

test('자동 입력·읽기 재조회와 세션 저장 출처에는 로그인 예외를 적용하지 않음', () => {
  assert.equal(inputPageRequestAllowed(request(), origin), false);
  assert.equal(inputReadbackRequestAllowed(request(), origin), false);
  assert.deepEqual(inputSessionPolicy(origin).origins, [origin]);
  assert.deepEqual(inputSessionPolicy(origin).cookieDomains, ['radexel-hr.career.greetinghr.com']);
});
