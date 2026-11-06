import test from "node:test";
import assert from "node:assert/strict";
import { AgentClient } from "../src/agent-client.mjs";
const device={deviceId:"00000000-0000-4000-8000-000000000001",credential:"SYNTHETIC_DEVICE_TOKEN"};
test("기기 전용 경로·출처·자격만 사용하고 사용자 쿠키/리다이렉트는 전달하지 않음",async()=>{
  const requests=[];const client=new AgentClient("https://k15b103.p.ssafy.io:28443",async(url,options)=>{requests.push({url,options});return new Response('{"job":{}}',{status:200});});
  await client.claim(device);assert.equal(requests[0].options.credentials,"omit");assert.equal(requests[0].options.redirect,"error");
  assert.ok(requests[0].options.headers['X-Jobis-Capabilities'].split(',').includes('generic-question.v1'));
  assert.equal(requests[0].options.headers.Authorization,"Bearer SYNTHETIC_DEVICE_TOKEN");
  assert.throws(()=>new AgentClient("http://127.0.0.1"));await assert.rejects(client.call("/api/v1/auth/me"));
});
test('문항 모델 호출은 기존 기기·임대·세대에 묶이며 브라우저 인증정보를 보내지 않음',async()=>{
  let request;
  const client=new AgentClient('https://k15b103.p.ssafy.io:28443',async(url,options)=>{request={url,options};return Response.json({suggestion:{question_refs:[],next_action:{action:'done',element_ref:null}},modelRef:'synthetic'});});
  const job={jobId:'00000000-0000-4000-8000-000000000002',generation:2,leaseToken:'A'.repeat(40)+'_-A'};
  await client.questionSuggestions(device,job,{pageOrigin:'https://forms.example',observation:{elements:[]}},new AbortController().signal);
  assert.ok(request.url.endsWith('/jobs/'+job.jobId+'/question-suggestions'));assert.equal(request.options.credentials,'omit');assert.equal(request.options.redirect,'error');
  const body=JSON.parse(request.options.body);assert.equal(body.generation,2);assert.equal(body.leaseToken,job.leaseToken);assert.equal(request.options.headers.Cookie,undefined);
  await assert.rejects(client.questionSuggestions(device,{...job,generation:0},{},new AbortController().signal),/PC_QUESTION_REQUEST_INVALID/);
  await assert.rejects(client.questionSuggestions(device,{...job,generation:4},{},new AbortController().signal),/PC_QUESTION_REQUEST_INVALID/);
  await assert.rejects(client.questionSuggestions(device,{...job,leaseToken:'a'.repeat(64)},{},new AbortController().signal),/PC_QUESTION_REQUEST_INVALID/);
  await assert.rejects(client.questionSuggestions(device,{...job,leaseToken:'A'.repeat(42)+'='},{},new AbortController().signal),/PC_QUESTION_REQUEST_INVALID/);
  // 입력 행동은 별도 원장의 hex64 계약을 그대로 유지한다.
  await client.actionCall(device,{id:job.jobId,leaseToken:'a'.repeat(64)},'suggest',{},new AbortController().signal);
  await assert.rejects(client.actionCall(device,{id:job.jobId,leaseToken:job.leaseToken},'suggest',{},new AbortController().signal),/PC_INPUT_ACTION_REQUEST_INVALID/);
});
test("결과 재전송은 같은 바이트이며 오류의 원문·개인정보는 메시지로 전달하지 않음",async()=>{
  const bodies=[];const client=new AgentClient("https://k15b103.p.ssafy.io:28443",async(url,options)=>{bodies.push(options.body);return new Response('{"stored":true}');});
  const job={jobId:"00000000-0000-4000-8000-000000000002",generation:2,leaseToken:"synthetic-lease"},body='{ "synthetic": true }';
  await client.result(device,job,body);await client.result(device,job,body);assert.deepEqual(bodies,[body,body]);
  const bad=new AgentClient("https://k15b103.p.ssafy.io:28443",async()=>new Response('{"message":"PRIVATE_ACCOUNT","code":"unsafe private text"}',{status:403}));
  await assert.rejects(bad.claim(device),e=>e.message==="PC_REQUEST_FAILED"&&!e.message.includes("PRIVATE"));
});
