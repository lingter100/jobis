import test from 'node:test';
import assert from 'node:assert/strict';
import {inputReadOrigins,inputSessionPolicy,scopedInputState} from '../src/input-site-session.mjs';

test('확인한 MRS 조회 API만 읽기 출처에 추가하고 세션·쓰기 출처와 분리한다',()=>{
 const origin='https://wins21.recruiter.co.kr',api='https://api-mrs-apl.recruiter.co.kr';
 assert.deepEqual(inputReadOrigins(origin),[origin,'https://api-recruiter.recruiter.co.kr',api]);
 assert.deepEqual(inputReadOrigins('https://other.recruiter.co.kr'),['https://other.recruiter.co.kr']);
 assert.deepEqual(inputSessionPolicy(origin).origins,[origin]);
 const scoped=scopedInputState({cookies:[],origins:[{origin:api,localStorage:[{name:'token',value:'SYNTHETIC'}]}]},inputSessionPolicy(origin));
 assert.deepEqual(scoped.origins,[]);
});
