import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifyPreviousStep} from '../src/verified-step-continuation.mjs';
import {draftManifestHash} from '../src/draft-save-runner.mjs';

function scenario(){
  const calls=[],controller=new AbortController();
  const after={state:'draft',principalSha256:'a'.repeat(64),targetSha256:'b'.repeat(64),formSha256:'c'.repeat(64),
    fields:[{key:'mrs-text',kind:'TEXT',sha256:'d'.repeat(64)},{key:'mrs-file',kind:'FILE_REFERENCE',sha256:'e'.repeat(64),size:3}]};
  const proof={schema:'verified-step.v1',applicationUrl:'https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=2',
    nextUrl:'https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=3',preparation:{adapterId:'mrs-step.v1',sectorId:'2'},approval:{ownerId:'1',after}};
  proof.approvalHash=draftManifestHash(proof.approval);
  const args={job:{ownerId:'1',applicationUrl:proof.nextUrl,continuation:proof},signal:controller.signal,
    session:{page:{context:()=>({storageState:async()=>({cookies:[]})})}},check:async()=>{calls.push('check')},
    openReadback:async({applicationUrl})=>{assert.equal(applicationUrl,proof.applicationUrl);calls.push('open');return {audit:()=>({readOnly:true,allowedWriteRequests:0}),close:async()=>calls.push('close')};},
    read:async()=>{calls.push('read');return {...structuredClone(after),formSha256:'f'.repeat(64),fields:[...after.fields].reverse()};}};
  return {args,calls,proof,after,controller};
}
test('next stage verifies saved text and file references with only fresh reads',async()=>{
  const s=scenario();await verifyPreviousStep(s.args);assert.deepEqual(s.calls,['check','open','check','read','check','close']);
});
test('wrong value, missing attachment and different principal stop before input',async()=>{
  for(const variant of ['text','file','principal']){
    const s=scenario();s.args.read=async()=>{const m=structuredClone(s.after);if(variant==='principal')m.principalSha256='f'.repeat(64);else m.fields[variant==='text'?0:1].sha256='f'.repeat(64);return m;};
    await assert.rejects(verifyPreviousStep(s.args),/PREVIOUS_STEP_DIFFERS/);assert.equal(s.calls.at(-1),'close');
  }
});
test('skipped stage, foreign notice, changed approval and final step never open browser',async()=>{
  for(const variant of ['skip','notice','approval','owner','final']){
    const s=scenario();if(variant==='approval')s.proof.approvalHash='0'.repeat(64);
    else if(variant==='owner')s.args.job.ownerId='2';
    else if(variant==='final'){s.proof.applicationUrl=s.proof.applicationUrl.replace('step=2','step=4');s.proof.nextUrl=s.args.job.applicationUrl=s.proof.nextUrl.replace('step=3','step=5');}
    else{s.proof.nextUrl=s.args.job.applicationUrl=s.proof.nextUrl.replace(variant==='skip'?'step=3':'/12?',variant==='skip'?'step=4':'/13?');}
    await assert.rejects(verifyPreviousStep(s.args));assert.deepEqual(s.calls,[]);
  }
});
test('expired login, cancellation and a write-capable read connection fail closed',async()=>{
  const a=scenario();a.args.read=async()=>{throw Error('PC_LOGIN_REQUIRED');};await assert.rejects(verifyPreviousStep(a.args),/PREVIOUS_STEP_UNAVAILABLE/);assert.equal(a.calls.at(-1),'close');
  const b=scenario();b.args.check=async()=>b.controller.abort();await assert.rejects(verifyPreviousStep(b.args));assert.equal(b.calls.length,0);
  const c=scenario();c.args.openReadback=async()=>({audit:()=>({readOnly:false,allowedWriteRequests:1}),close:async()=>c.calls.push('close')});await assert.rejects(verifyPreviousStep(c.args),/PREVIOUS_STEP_NOT_READONLY/);assert.equal(c.calls.at(-1),'close');
});

test('Fairy는 탭 로그인을 같은 회사에 한정해 새 읽기 연결에 전달하고 현재 단계 목록을 다시 확인한다',async()=>{
 for(const changed of [false,true]){
  const s=scenario();s.proof.applicationUrl='https://kimm.fairy.im/application/application-forms/12?page=2';s.proof.nextUrl=s.args.job.applicationUrl='https://kimm.fairy.im/application/application-forms/12?page=3';s.proof.preparation={adapterId:'fairy-step.v1',sectorId:'3'};
  s.args.session.page={url:()=>s.args.job.applicationUrl,context:()=>({storageState:async()=>({cookies:[],origins:[]})}),evaluate:async()=>[{name:'access_token',value:'synthetic-only'}]};
  s.args.openReadback=async({storageState})=>{assert.deepEqual(storageState.sessionStorage,[{origin:'https://kimm.fairy.im',entries:[{name:'access_token',value:'synthetic-only'}]}]);return {audit:()=>({readOnly:true,allowedWriteRequests:0}),close:async()=>s.calls.push('close')};};
  s.args.readNextUrl=async()=>changed?null:s.args.job.applicationUrl;
  if(changed)await assert.rejects(verifyPreviousStep(s.args),/PREVIOUS_STEP_CHANGED/);else await verifyPreviousStep(s.args);
  assert.equal(s.calls.at(-1),'close');
 }
});
