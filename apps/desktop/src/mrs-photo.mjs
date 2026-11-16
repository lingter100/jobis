import {mrsTarget,mrsHash,readMrsStep} from './mrs-transfer.mjs';
const require=(ok,code='PC_MRS_PHOTO_UNCONFIRMED')=>{if(!ok)throw Error(code);};
const cache=new WeakMap();

/** 4:5 비율인가. 사이트가 잘라 만든 사진의 반올림 오차(가로·세로 2픽셀)는 같은 비율로 본다. */
export const mrsPhotoRatioOk=({width,height},tolerance=0)=>Math.abs(width*5-height*4)<=tolerance*5;

/**
 * 사진 크기를 읽는다. ratio=true면 4:5가 아닐 때 멈춘다.
 * 4:5가 아닌 원본은 사이트의 자르기 창이 4:5로 잘라 올리게 둔다(2026-11-13 사용자 결정: 자동 자르기).
 */
export function mrsPhotoDimensions(bytes,mime,{ratio=true}={}){
 let width,height;
 if(mime==='image/png'){
  require(bytes.length>=33&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&bytes.toString('ascii',12,16)==='IHDR');
  width=bytes.readUInt32BE(16);height=bytes.readUInt32BE(20);
 }else if(mime==='image/jpeg'){
  require(bytes.length>4&&bytes[0]===255&&bytes[1]===216);
  for(let p=2;p+4<bytes.length;){
   require(bytes[p]===255);while(bytes[p]===255)p++;const marker=bytes[p++];
   if(marker===217||marker===218)break;
   if(marker===1||(marker>=208&&marker<=215))continue;
   const length=bytes.readUInt16BE(p);require(length>=2&&p+length<=bytes.length);
   if([192,193,194].includes(marker)){require(length>=8);height=bytes.readUInt16BE(p+3);width=bytes.readUInt16BE(p+5);break;}
   p+=length;
  }
 }else require(false,'PC_MRS_PHOTO_TYPE_UNSUPPORTED');
 require(Number.isSafeInteger(width)&&width>0&&width<=10000&&Number.isSafeInteger(height)&&height>0&&height<=10000&&width*height<=25000000);
 if(ratio)require(mrsPhotoRatioOk({width,height}),'PC_MRS_PHOTO_RATIO_REQUIRES_REVIEW');
 return {width,height};
}

export function mrsPhotoBinding(config){
 const matches=[];const walk=(i,parent)=>{if(i.itemSn===117&&i.activeStatus==='ACTIVE')matches.push({i,parent});for(const c of i.childrenItemList||[])walk(c,i);};walk(config.item);
 require(matches.length===1&&matches[0].parent.itemSn===11&&matches[0].i.title==='사진'&&Number.isSafeInteger(matches[0].parent.sn));
 return {systemItem:117,path:['basicInfoGroupAnswers','resumePictureFileUid'],groupSn:matches[0].parent.sn};
}

export function mrsPhotoSurface(group){
 const boxes=[...group.querySelectorAll('[tabindex="0"]')].filter(b=>
   b.querySelector('input[type="file"]')&&[...b.querySelectorAll('p')].some(p=>p.textContent.trim()==='사진 등록')||
   b.querySelector(':scope > img')&&b.querySelector('#resume-picture-unregister-button'));
 if(boxes.length!==1||!boxes[0].checkVisibility({visibilityProperty:true}))return null;
 const box=boxes[0],inputs=box.querySelectorAll('input[type="file"]'),images=box.querySelectorAll(':scope > img');
 if(inputs.length+images.length!==1)return null;
 return {src:images[0]?.getAttribute('src')||null,empty:inputs.length===1};
}
export async function readMrsPhoto(target){
 const value=await target.handle.evaluate(mrsPhotoSurface);require(value);
 // 같은 파일의 서명 만료시간만 갱신되어도 값 변경으로 오인하지 않는다.
 if(value.src){const url=new URL(value.src);require(url.protocol==='https:','PC_MRS_PHOTO_PREVIEW_PENDING');
  // 파일 식별 쿼리는 보존하고, S3 서명 인증에만 쓰이는 매개변수만 제외한다.
  for(const name of ['X-Amz-Algorithm','X-Amz-Credential','X-Amz-Date','X-Amz-Expires','X-Amz-SignedHeaders','X-Amz-Signature','X-Amz-Security-Token'])url.searchParams.delete(name);
  url.searchParams.sort();value.src=url.href;}
 return {value,empty:value.empty,hash:mrsHash(JSON.stringify(value))};
}
export async function captureMrsPhoto(page){
 let target;try{target=mrsTarget(page.url());}catch{return null;}
 if(target.step!=='1')return null;
 let config=cache.get(page);if(!config){config=await readMrsStep(page,target,'config');cache.set(page,config);}
 const binding=mrsPhotoBinding(config),handle=await page.locator(`[id="${binding.groupSn}"]`).elementHandle();
 if(!handle)return null;
 const surface=await handle.evaluate(mrsPhotoSurface);if(!surface){await handle.dispose();return null;}
 const field={ref:'mrs_photo_117',kind:'FILE',label:'증명사진',required:true,maxLength:null,lengthUnit:null,filePurpose:'PHOTO',accept:['image/png','image/jpeg'],maxBytes:10485760,options:[],controlType:null};
 const meta={platformBinding:{platform:'mrs2',name:binding.path.join('.'),minLength:null},photo:binding};
 const t={handle,field,meta,mrsPhoto:binding,frame:page.mainFrame(),url:page.url()};t.state=await readMrsPhoto(t);
 return {target:t,descriptor:{mrsPhoto:binding}};
}

/** 사진 창의 전송 파일은 사이트가 변형하지만 전송 게이트는 승인한 원본으로 고정한다. */
export async function applyMrsPhoto(page,target,file,bytes,check){
 // 비율이 달라도 넣는다. 사이트 자르기 창이 4:5로 자르고, 업로드 요청은 mrsOriginalPhotoMultipart가 확인한다.
 mrsPhotoDimensions(bytes,file.mimeType,{ratio:false});
 require(mrsHash(bytes)===file.sha256&&(await readMrsPhoto(target)).empty,'PC_EXISTING_FILE_REQUIRES_REVIEW');
 const inputs=await target.handle.$$('input[type="file"]');require(inputs.length===1);
 try{
  await check();await inputs[0].setInputFiles({name:file.name,mimeType:file.mimeType,buffer:bytes});
  const digest=await inputs[0].evaluate(async e=>e.files.length===1?[...new Uint8Array(await crypto.subtle.digest('SHA-256',await e.files[0].arrayBuffer()))].map(b=>b.toString(16).padStart(2,'0')).join(''):null);
  require(digest===file.sha256,'PC_UPLOAD_CONTENT_MISMATCH');
  // 자르기 창은 사진을 읽어 보여 주기까지 5초보다 오래 걸릴 수 있다(2026-11-13 윈스). 20초까지 기다린다.
  const preview=page.getByAltText('Crop me',{exact:true});await preview.waitFor({timeout:20000});
  await preview.evaluate(img=>img.decode());
  require(await preview.evaluate(img=>img.complete&&img.naturalWidth>0&&img.naturalHeight>0),'PC_MRS_PHOTO_PREVIEW_FAILED');
  const dialog=await preview.evaluateHandle(img=>{for(let e=img.parentElement;e&&e.tagName!=='BODY';e=e.parentElement){const b=[...e.querySelectorAll('button')];if(b.filter(v=>v.textContent.trim()==='저장').length===1&&b.filter(v=>v.textContent.trim()==='취소').length===1)return e;}return null;});
  try{
   require(dialog.asElement(),'PC_MRS_PHOTO_DIALOG_CHANGED');
   const save=(await dialog.evaluateHandle(e=>[...e.querySelectorAll('button')].find(b=>b.textContent.trim()==='저장'))).asElement();
   require(save);try{await check();await save.click({timeout:5000});}finally{await save.dispose();}
  }finally{await dialog.dispose();}
  target.photoSourceSha256=file.sha256;
 }finally{await Promise.all(inputs.map(e=>e.dispose()));}
}
