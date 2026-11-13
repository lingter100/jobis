import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyGenericRequest } from '../src/generic-request-validator.mjs';
import { genericHash,genericPlanDigest } from '../src/generic-action-policy.mjs';

const origin='https://forms.example',source='승인한 원문 그대로';
const profile={kind:'profile',sha256:genericHash(source)};
const evidence=()=>({elementRef:'e1',origin,label:'Save draft',wireName:null,fields:[],
  baseline:new Set(['original-token']),named:new Map([['csrf',new Set(['original-token'])]]),
  approved:new Map([[source,profile.sha256]]),materials:new Map([['p1',profile]]),sourceSha256:null});
const plan={operation:'click',action:{action:'click',element_ref:'e1'}};
function request(body,type='application/json',path='/draft'){
  const bytes=Buffer.isBuffer(body)?body:Buffer.from(typeof body==='string'?body:JSON.stringify(body));
  return {url:()=>origin+path,method:()=>'POST',postDataBuffer:()=>bytes,headers:()=>({'content-type':type})};
}

test('실제 JSON·form 본문과 승인 원문을 묶고 제출·변조·중복 키는 거절한다',async()=>{
  const result=await verifyGenericRequest({request:request({name:source,csrf:'original-token',draft:true}),plan,evidence:evidence()});
  const {proofSha256,...proof}=result.proof;
  assert.equal(proofSha256,genericPlanDigest({request:result.request,proof}));
  assert.deepEqual(proof.materialHashes,[profile.sha256]);assert.equal(proof.effect,'draft_save');
  const encoded=new URLSearchParams({name:source,csrf:'original-token',draft:'true'}).toString();
  assert.equal((await verifyGenericRequest({request:request(encoded,'application/x-www-form-urlencoded'),plan,evidence:evidence()})).proof.effect,'draft_save');
  for(const body of [{name:source,submit:true},{name:source,action:'completed'},{name:'다른 원문'},{name:source,csrf:'changed'}])
    await assert.rejects(verifyGenericRequest({request:request(body),plan,evidence:evidence()}),/PC_GENERIC_REQUEST_/);
  await assert.rejects(verifyGenericRequest({request:request('{"draft":true,"draft":false}'),plan,evidence:evidence()}),/DUPLICATE_JSON/);
  await assert.rejects(verifyGenericRequest({request:request('name=a&name=b','application/x-www-form-urlencoded'),plan,evidence:evidence()}),/DUPLICATE_FORM/);
  await assert.rejects(verifyGenericRequest({request:request({name:source},'application/json','/submit'),plan,evidence:evidence()}),/FINAL_EFFECT/);
  await assert.rejects(verifyGenericRequest({request:request({name:source},'application/json','/opaque'),plan,evidence:evidence()}),/DRAFT_EFFECT_UNCONFIRMED/);
  for(const body of [{draft:false},{isDraft:0},{temporary:'false'}])
    await assert.rejects(verifyGenericRequest({request:request({...body,name:source}),plan,evidence:evidence()}),/DRAFT_FLAG_CONFLICT/);
  const changed=evidence();changed.fields=[{handle:{evaluate:async()=>false},sha256:'a'.repeat(64)}];
  await assert.rejects(verifyGenericRequest({request:request({name:source}),plan,evidence:changed}),/EXISTING_DOM_CHANGED/);
});

test('multipart 파일의 실제 bytes·이름·MIME·입력 위치를 승인 자료와 대조한다',async()=>{
  const bytes=Buffer.from('%PDF-1.7\nprivate approved test bytes'),sha=genericHash(bytes);
  const file={kind:'file',sha256:sha,file:{name:'resume.pdf',mimeType:'application/pdf',sizeBytes:bytes.length}};
  const ev=evidence();ev.label='Resume';ev.wireName='resume';ev.sourceSha256=sha;ev.materials.set('f1',file);
  const upload={operation:'upload',action:{action:'upload',element_ref:'e1'}};
  const body=Buffer.concat([Buffer.from('--test-boundary\r\nContent-Disposition: form-data; name="resume"; filename="resume.pdf"\r\nContent-Type: application/pdf\r\n\r\n'),bytes,Buffer.from('\r\n--test-boundary--\r\n')]);
  const type='multipart/form-data; boundary=test-boundary';
  assert.equal((await verifyGenericRequest({request:request(body,type,'/upload'),plan:upload,evidence:ev})).proof.effect,'file_upload');
  const tampered=Buffer.from(body);tampered[tampered.indexOf(bytes)]^=1;
  await assert.rejects(verifyGenericRequest({request:request(tampered,type,'/upload'),plan:upload,evidence:ev}),/FILE_NOT_APPROVED/);
  await assert.rejects(verifyGenericRequest({request:request(Buffer.from(body.toString().replace('name="resume"','name="certificate"')),type,'/upload'),plan:upload,evidence:ev}),/FILE_TARGET_CHANGED/);
  await assert.rejects(verifyGenericRequest({request:request(body.subarray(0,body.length-6),type,'/upload'),plan:upload,evidence:ev}),/MULTIPART_INVALID/);
  const other=Buffer.from('%PDF-1.7\nother approved bytes'),otherSha=genericHash(other);
  ev.materials.set('f2',{kind:'file',sha256:otherSha,file:{name:'resume.pdf',mimeType:'application/pdf',sizeBytes:other.length}});
  const replaced=Buffer.concat([body.subarray(0,body.indexOf(bytes)),other,body.subarray(body.indexOf(bytes)+bytes.length)]);
  await assert.rejects(verifyGenericRequest({request:request(replaced,type,'/upload'),plan:upload,evidence:ev}),/FILE_SOURCE_CHANGED/);
  const closing=Buffer.from('\r\n--test-boundary--\r\n'),prefix=body.subarray(0,body.length-closing.length);
  const duplicate=Buffer.concat([prefix,Buffer.from('\r\n'),body]);
  await assert.rejects(verifyGenericRequest({request:request(duplicate,type,'/upload'),plan:upload,evidence:ev}),/DUPLICATE_FILE/);
  const group={...ev,reservedUploadFileHashes:new Set(),uploadSha256s:[sha,otherSha]};
  await verifyGenericRequest({request:request(body,type,'/upload'),plan:upload,evidence:group});
  await verifyGenericRequest({request:request(replaced,type,'/upload'),plan:upload,evidence:group});
  await assert.rejects(verifyGenericRequest({request:request(body,type,'/uploads/retry'),plan:upload,evidence:group}),/DUPLICATE_FILE/);
});

test('JSON 파일도 원본 바이트·자료·명시된 입력 위치를 대조하고 저장 의미는 별도로 확인한다',async()=>{
  const bytes=Buffer.from('%PDF-1.7\napproved JSON file'),sha=genericHash(bytes);
  const file={kind:'file',sha256:sha,file:{name:'resume.pdf',mimeType:'application/pdf',sizeBytes:bytes.length}};
  const fresh=()=>{const ev=evidence();ev.label='Resume';ev.wireName='resume';ev.sourceSha256=sha;ev.materials.set('f1',file);return ev;};
  const upload={operation:'upload',action:{action:'upload',element_ref:'e1'}};
  const encoded={name:'resume.pdf',type:'application/pdf',size:bytes.length,data:bytes.toString('base64')};
  const result=await verifyGenericRequest({request:request({files:{resume:encoded}},'application/json','/upload'),plan:upload,evidence:fresh()});
  assert.equal(result.proof.effect,'file_upload');assert.deepEqual(result.proof.materialHashes,[sha]);
  assert.equal(result.request.bodySha256,genericHash(JSON.stringify({files:{resume:encoded}})));
  for(const body of [encoded,{attachments:[encoded]},{name:encoded.name,data:'data:application/pdf;base64,'+encoded.data}])
    assert.equal((await verifyGenericRequest({request:request(body,'application/json','/upload'),plan:upload,evidence:fresh()})).proof.effect,'file_upload');
  for(const changed of [{...encoded,data:Buffer.from('other bytes').toString('base64')},{...encoded,type:'image/png'},
    {...encoded,size:bytes.length+1},{...encoded,name:'certificate.pdf'}, {...encoded,data:encoded.data+'\n'},
    {...encoded,data:encoded.data,base64:encoded.data}, {...encoded,submit:true}])
    await assert.rejects(verifyGenericRequest({request:request({files:{resume:changed}},'application/json','/upload'),plan:upload,evidence:fresh()}),/PC_GENERIC_/);
  await assert.rejects(verifyGenericRequest({request:request({files:{certificate:encoded}},'application/json','/upload'),plan:upload,evidence:fresh()}),/FILE_TARGET_CHANGED/);
  await assert.rejects(verifyGenericRequest({request:request({files:[encoded,encoded]},'application/json','/upload'),plan:upload,evidence:fresh()}),/DUPLICATE_FILE/);
  const differentSource=fresh();differentSource.sourceSha256='a'.repeat(64);
  await assert.rejects(verifyGenericRequest({request:request(encoded,'application/json','/upload'),plan:upload,evidence:differentSource}),/FILE_SOURCE_CHANGED/);
  const save=fresh();save.label='Save draft';
  await assert.rejects(verifyGenericRequest({request:request({files:[encoded]},'application/json','/opaque'),plan,evidence:save}),/DRAFT_EFFECT_UNCONFIRMED/);
  assert.equal((await verifyGenericRequest({request:request({files:[encoded],draft:true},'application/json','/opaque'),plan,evidence:save})).proof.effect,'draft_save');
});

test('파일이 아닌 JSON name/data는 파일로 임의 변환하지 않는다',async()=>{
  const ev=evidence();ev.approved.set('abcd',genericHash('abcd'));
  assert.equal((await verifyGenericRequest({request:request({name:source,data:'abcd',draft:true}),plan,evidence:ev})).proof.effect,'draft_save');
});
