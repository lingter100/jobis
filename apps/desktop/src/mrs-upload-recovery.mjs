const require=(ok,code='PC_UPLOAD_RECOVERY_REQUIRES_REVIEW')=>{if(!ok)throw Error(code);};

/** OS 보호 원장 안의 동일 회원·기기·지원서·자료만 사용한다. 외부 입력에서 UID를 받지 않는다. */
export async function recoveredMrsPhoto(store,device,job,field,material,file){
 if(field.filePurpose!=='PHOTO'||!store.listKeys)return null;
 const candidates=[];
 for(const key of await store.listKeys('input-upload-')){
  const row=await store.read(key);
  if(!row||row.ownerId!==device.ownerId||row.deviceId!==device.deviceId||row.applicationUrl!==job.applicationUrl||row.jobId===job.id)continue;
  for(const saved of row.transferredUploads||[])if(saved.materialRef===material&&saved.fieldRef===field.ref&&saved.proof?.systemItem===117){
   require(saved.proof.sha256===file.sha256&&saved.proof.name===file.name&&saved.proof.size===file.sizeBytes);
   candidates.push(saved.proof);
  }
 }
 const unique=[...new Map(candidates.map(p=>[p.uid,p])).values()];require(unique.length<=1);
 return unique[0]||null;
}

/** 이전 전송의 참조를 재사용하기 전에 현재 로그인으로 그 파일을 읽어 원본 해시를 대조한다. */
export async function verifyMrsPhotoReference(page,proof,{allowFile}={}){
 require(typeof proof.uid==='string'&&proof.uid.length>0&&proof.uid.length<500&&proof.size>0&&proof.size<=10485760&&/^[a-f0-9]{64}$/.test(proof.sha256));
 const url=await page.evaluate(async uid=>{
  const token=localStorage.getItem('nmrs-access-token');if(!token)throw Error('PC_LOGIN_REQUIRED');
  const r=await fetch('https://api-mrs-apl.recruiter.co.kr/applicant/v1/attach-file/presigned-url?fileUid='+encodeURIComponent(uid),{headers:{Authorization:'Bearer '+token},credentials:'include',redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error('PC_UPLOAD_RECOVERY_FILE_UNAVAILABLE');
  return (await r.json()).url;
 },proof.uid);
 const parsed=new URL(url);require(parsed.protocol==='https:'&&!parsed.username&&!parsed.password&&!parsed.hash,'PC_UPLOAD_RECOVERY_FILE_UNAVAILABLE');
 const release=await allowFile?.(url);
 try{
 const result=await page.evaluate(async({url,size})=>{
  const file=await fetch(url,{credentials:'omit',redirect:'error',signal:AbortSignal.timeout(15000)});if(!file.ok)throw Error('PC_UPLOAD_RECOVERY_FILE_UNAVAILABLE');
  const reader=file.body.getReader(),chunks=[];let count=0;
  try{while(true){const {value,done}=await reader.read();if(done)break;count+=value.length;if(count>size)throw Error('PC_UPLOAD_CONTENT_MISMATCH');chunks.push(value);}}finally{await reader.cancel();}
  if(count!==size)throw Error('PC_UPLOAD_CONTENT_MISMATCH');const bytes=new Uint8Array(count);let offset=0;for(const part of chunks){bytes.set(part,offset);offset+=part.length;}
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');
 },{url,size:proof.size});
 require(result===proof.sha256,'PC_UPLOAD_CONTENT_MISMATCH');
 }finally{await release?.();}
}
