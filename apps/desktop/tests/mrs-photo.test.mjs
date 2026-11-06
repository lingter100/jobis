import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mrsPhotoDimensions,mrsPhotoBinding,readMrsPhoto} from '../src/mrs-photo.mjs';
import {mrsOriginalPhotoMultipart,mrsHash,mrsTarget} from '../src/mrs-transfer.mjs';
import {buildMrsDraftPlan,mrsDraftManifest} from '../src/mrs-draft-state.mjs';
import {mrsReadbackFields} from '../src/mrs-readback.mjs';
function png(w=400,h=500){const b=Buffer.alloc(33);Buffer.from([137,80,78,71,13,10,26,10]).copy(b);b.write('IHDR',12);b.writeUInt32BE(w,16);b.writeUInt32BE(h,20);return b;}
const config={item:{itemSn:11,sn:77,childrenItemList:[{itemSn:117,title:'사진',activeStatus:'ACTIVE'}]}};

test('사진 서명 갱신은 같은 값으로 읽지만 파일 식별 쿼리 변경은 구분한다',async()=>{
 let src='https://files.example/photo?id=one&X-Amz-Signature=before&X-Amz-Date=1';
 const target={handle:{evaluate:async()=>({src,empty:false})}};
 const first=await readMrsPhoto(target);
 src='https://files.example/photo?X-Amz-Date=2&X-Amz-Signature=after&id=one';
 assert.equal((await readMrsPhoto(target)).hash,first.hash);
 src='https://files.example/photo?id=two&X-Amz-Signature=after';
 assert.notEqual((await readMrsPhoto(target)).hash,first.hash);
});
test('사진은 승인한 비율만 허용하고 사이트가 잘라낸 파일을 원본으로 검증한다',async()=>{
 const bytes=png(),file={name:'mock.png',mimeType:'image/png',sha256:mrsHash(bytes)};
 assert.deepEqual(mrsPhotoDimensions(bytes,file.mimeType),{width:400,height:500});
 assert.throws(()=>mrsPhotoDimensions(png(400,400),'image/png'),/RATIO_REQUIRES_REVIEW/);
 assert.throws(()=>mrsPhotoDimensions(png(40000,50000),'image/png'));
 const data=new FormData();data.append('file',new Blob(['site-cropped'],{type:'image/jpeg'}),file.name);
 const response=new Response(data),body=Buffer.from(await response.arrayBuffer()),type=response.headers.get('content-type');
 const result=await mrsOriginalPhotoMultipart(body,type,file,bytes);
 const original=(await new Response(result.body,{headers:{'content-type':result.contentType}}).formData()).get('file');
 assert.equal(original.type,'image/png');assert.equal(original.name,file.name);
 assert.deepEqual(Buffer.from(await original.arrayBuffer()),bytes);
 await assert.rejects(()=>mrsOriginalPhotoMultipart(body,type,{...file,sha256:'0'.repeat(64)},bytes));
 await assert.rejects(()=>mrsOriginalPhotoMultipart(body,type,{...file,name:'another.png'},bytes));
 assert.throws(()=>mrsPhotoBinding({item:{...config.item,itemSn:12}}));
});
test('사진 저장은 새 UID만 허용하고 기존 기본정보 변경·다른 단계·파일 슬롯을 거절한다',()=>{
 const before={config,principal:{stepResumeItemAnswerDto:{basicInfoGroupAnswers:{name:'목업',resumePictureFileUid:null}}},answer:{recruitNoticeSn:12,stepResumeItemAnswerDto:{basicInfoGroupAnswers:{name:'목업',resumePictureFileUid:null}}}};
 const payload=structuredClone(before.answer);payload.stepResumeItemAnswerDto.basicInfoGroupAnswers.resumePictureFileUid='photo-new';
 const proof={uid:'photo-new',name:'mock.png',sha256:'a'.repeat(64),size:33,systemItem:117};
 const args={target:mrsTarget('https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=1'),before,snapshot:{targets:new Map([['p',{meta:{platformBinding:{platform:'mrs2'}},field:{kind:'FILE',label:'증명사진',filePurpose:'PHOTO'}}]])},receipts:[{fieldRef:'p',sha256:proof.sha256,inputVerified:true,persisted:false,submissionAuthorized:false}],proofFor:()=>proof};
 const build=()=>buildMrsDraftPlan({...args,body:Buffer.from(JSON.stringify(payload))});
 const plan=build(),after={...before,answer:payload,principal:{stepResumeItemAnswerDto:payload.stepResumeItemAnswerDto}};
 assert.deepEqual(mrsDraftManifest(after,args.target,plan.private.fields),plan.after);
 const fields=mrsReadbackFields(after,args.target,{adapterId:'mrs-step.v1',sectorId:'1',questions:plan.questions},{after:plan.after});
 assert.deepEqual(mrsDraftManifest(after,args.target,fields),plan.after);
 payload.stepResumeItemAnswerDto.basicInfoGroupAnswers.name='다른 사람';assert.throws(build,/UNAPPROVED/);
 payload.stepResumeItemAnswerDto.basicInfoGroupAnswers.name='목업';proof.systemItem=143;assert.throws(build);proof.systemItem=117;
 args.target=mrsTarget('https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=2');assert.throws(build);
});
