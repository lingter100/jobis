import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mrsOriginalPhotoMultipart } from '../src/mrs-transfer.mjs';
import { mrsPhotoDimensions } from '../src/mrs-photo.mjs';

// SOF0 머리만 있는 최소 JPEG. 크기 읽기 시험용이다.
const jpeg=(width,height)=>Buffer.from([0xff,0xd8,0xff,0xc0,0x00,0x11,0x08,height>>8,height&255,width>>8,width&255,3,1,0x22,0,2,0x11,1,3,0x11,1,0xff,0xd9]);
const multipart=async(bytes,name='photo.jpg')=>{
  const data=new FormData();data.append('file',new Blob([bytes],{type:'image/jpeg'}),name);
  const response=new Response(data);return {body:Buffer.from(await response.arrayBuffer()),type:response.headers.get('content-type')};
};

// 2026-11-13 사용자 결정: 4:5가 아닌 승인 사진은 사이트 자르기 창이 4:5로 자른 결과를 그대로 보낸다.
test('4:5가 아닌 원본은 사이트가 4:5로 자른 결과를 보내고, 자른 결과도 4:5가 아니면 멈춘다',async()=>{
  const original=jpeg(400,400),file={name:'photo.jpg',mimeType:'image/jpeg',sha256:createHash('sha256').update(original).digest('hex')};
  assert.deepEqual(mrsPhotoDimensions(original,'image/jpeg',{ratio:false}),{width:400,height:400});
  assert.throws(()=>mrsPhotoDimensions(original,'image/jpeg'),/RATIO_REQUIRES_REVIEW/);

  const cropped=await multipart(jpeg(320,400));
  const sent=await mrsOriginalPhotoMultipart(cropped.body,cropped.type,file,original);
  assert.equal(sent.cropped,true);
  assert.equal(sent.body,cropped.body);

  // 반올림 오차(가로·세로 2픽셀 안)는 같은 비율로 본다.
  const rounded=await multipart(jpeg(321,400));
  assert.equal((await mrsOriginalPhotoMultipart(rounded.body,rounded.type,file,original)).cropped,true);

  const wrong=await multipart(jpeg(400,400));
  await assert.rejects(mrsOriginalPhotoMultipart(wrong.body,wrong.type,file,original),/RATIO_REQUIRES_REVIEW/);
});
