import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recoveredMrsPhoto,verifyMrsPhotoReference} from '../src/mrs-upload-recovery.mjs';
const proof={uid:'already-uploaded',name:'mock.png',size:33,sha256:'a'.repeat(64),systemItem:117};
test('사진 복구는 같은 회원·기기·지원서·원본의 단일 참조만 사용한다',async()=>{
 const device={ownerId:'1',deviceId:'pc'},job={id:'new',applicationUrl:'https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=1'},field={ref:'mrs_photo_117',filePurpose:'PHOTO'},file={name:proof.name,sizeBytes:33,sha256:proof.sha256};
 const row={...device,jobId:'previous',applicationUrl:job.applicationUrl,transferredUploads:[{materialRef:'file:m',fieldRef:field.ref,proof}]};
 let rows=[row];const store={listKeys:async()=>rows.map((_,i)=>String(i)),read:async key=>rows[Number(key)]};
 const read=()=>recoveredMrsPhoto(store,device,job,field,'file:m',file);
 assert.deepEqual(await read(),proof);
 for(const key of ['ownerId','deviceId','applicationUrl']){rows=[{...row,[key]:'other'}];assert.equal(await read(),null);}
 rows=[{...row,jobId:'new'}];assert.equal(await read(),null);
 rows=[row,{...row,transferredUploads:[{...row.transferredUploads[0],proof:{...proof,uid:'ambiguous'}}]}];await assert.rejects(read,/REQUIRES_REVIEW/);
 rows=[row];file.sha256='b'.repeat(64);await assert.rejects(read,/REQUIRES_REVIEW/);
});
test('이전 사진은 현재 세션의 바이트 대조가 맞을 때만 재사용한다',async()=>{
 const page=hash=>({evaluate:async(_,arg)=>typeof arg==='string'?'https://files.example/photo':hash});
 let allowed=0,released=0;
 await verifyMrsPhotoReference(page(proof.sha256),proof,{allowFile:async url=>{assert.equal(url,'https://files.example/photo');allowed++;return()=>released++;}});
 assert.equal(allowed,1);assert.equal(released,1);
 await assert.rejects(()=>verifyMrsPhotoReference(page('b'.repeat(64)),proof,{allowFile:async()=>()=>released++}),/CONTENT_MISMATCH/);
 assert.equal(released,2);
 await assert.rejects(()=>verifyMrsPhotoReference({evaluate:async()=>{throw Error('PC_LOGIN_REQUIRED');}},proof),/LOGIN_REQUIRED/);
});
