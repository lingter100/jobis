import {fairyTarget,fairyHash,fairyBinding,fairyGroups,readFairyForm,FAIRY_API} from './fairy-form.mjs';
const require=(ok,code='PC_FAIRY_UPLOAD_INVALID')=>{if(!ok)throw Error(code);};
export function fairyFilePurpose(binding){
 if(binding?.mode!=='file')return null;
 if(binding.scope==='경력'&&/(경력|재직)증명서/.test(binding.label))return 'EMPLOYMENT_PROOF';
 if(binding.scope==='어학'&&binding.filePurpose==='LANGUAGE_TEST')return 'LANGUAGE_TEST';
 return binding.scope==='자격증'&&binding.filePurpose==='CERTIFICATE'?'CERTIFICATE':null;
}
/** 안내가 생략된 자격증 첨부도 DOM 제한과 제품의 10MiB 상한을 함께 적용한다. */
export function fairyUploadPolicy(section,dom,purpose){
 const guide=section.attrs?.guideDesc,formats=guide?.allowedFileFormat?.split(',');
 const omitted=purpose==='CERTIFICATE'&&guide&&guide.allowedFileFormat==null&&guide.allowedFileSize==null;
 if(!omitted&&(!Array.isArray(formats)||!formats.length||formats.some(f=>!['doc','pdf','image'].includes(f))||!/^\d+$/.test(guide.allowedFileSize)))return null;
 if(Number(section.rules?.minCount?.value??0)>1||Number(section.rules?.maxCount?.value??1)<1)return null;
 let accept=[...(omitted||formats.includes('pdf')?['.pdf']:[]),...(omitted||formats.includes('image')?['.png','.jpg','.jpeg']:[])];
 const declared=(dom.accept||'').toLowerCase().split(',').map(x=>x.trim()).filter(Boolean);
 const mime={'.pdf':'application/pdf','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg'};
 if(declared.length)accept=accept.filter(ext=>declared.includes(ext)||declared.includes(mime[ext])||ext!=='.pdf'&&declared.includes('image/*'));
 const maxBytes=omitted?10485760:Math.min(Number(guide.allowedFileSize)*1048576,10485760);
 return accept.length&&Number.isSafeInteger(maxBytes)&&maxBytes>0?{accept,maxBytes}:null;
}
export function describeFairyUpload(e){
 if(e.tagName!=='INPUT'||e.type!=='file'||!e.isConnected||e.disabled||!e.id)return null;
 const box=e.parentElement,files=box?.querySelectorAll('input[type=file]'),counts=box?.querySelectorAll('input[name^="fileCount."]'),labels=box?.querySelectorAll('label');
 if(files?.length!==1||files[0]!==e||counts?.length!==1||labels?.length!==1)return null;
 const label=labels[0],count=counts[0];
 if(label.htmlFor!==e.id||label.control!==e||label.innerText.trim()!=='파일 첨부하기'||!count.hidden||!count.name.endsWith('.value')||!label.checkVisibility({visibilityProperty:true,opacityProperty:true})||label.getAttribute('aria-disabled')==='true')return null;
 return {name:count.name.slice(10),id:e.id,multiple:e.multiple,accept:e.accept,label:label.innerText.trim()};
}
export async function readFairyUpload(target){
 const value=await target.handle.evaluate(e=>{const count=e.parentElement.querySelector('input[name^="fileCount."]');return {count:count?.value,files:[...e.files].map(f=>({name:f.name,size:f.size,type:f.type}))};});
 require(/^\d{1,3}$/.test(value.count),'PC_FAIRY_UPLOAD_CHANGED');return {value,hash:fairyHash(JSON.stringify(value)),empty:value.count==='0'&&value.files.length===0};
}
export async function verifyFairyUpload(target){require(JSON.stringify(await target.handle.evaluate(describeFairyUpload))===JSON.stringify(target.fairyUpload.dom),'PC_FAIRY_UPLOAD_CHANGED');}
export async function waitFairyUploadDisplay(page,proof){
 const end=Date.now()+5000;while(Date.now()<end){
  const ok=await page.evaluate(({name,filename})=>{const counts=[...document.getElementsByName('fileCount.'+name)];if(counts.length!==1||counts[0].value!=='1')return false;
   const box=counts[0].parentElement,expected=filename.length>20?filename.substring(0,18)+'...':filename;
   return [...box.querySelectorAll('span')].some(e=>e.childElementCount===0&&e.textContent===expected);
  },{name:proof.fieldName,filename:proof.name});if(ok)return;await new Promise(r=>setTimeout(r,50));
 }throw Error('PC_FAIRY_UPLOAD_DISPLAY_UNCONFIRMED');
}
export async function captureFairyUploads(page,form){
 const fields=[],targets=new Map(),descriptors=[],unreadReasons=[],handles=await page.locator('input[type=file]').elementHandles();
 try{for(const handle of handles){const dom=await handle.evaluate(describeFairyUpload),binding=dom&&fairyBinding(form,dom.name),purpose=fairyFilePurpose(binding);
  if(!purpose){unreadReasons.push('FAIRY_UPLOAD_REQUIRES_REVIEW');continue;}
  const section=fairyGroups(form).find(g=>g.formId===binding.groupId).sections[binding.section],policy=fairyUploadPolicy(section,dom,purpose);
  if(!policy){unreadReasons.push('FAIRY_UPLOAD_REQUIRES_REVIEW');continue;}
  const {accept,maxBytes}=policy;
  const field={ref:'fairy'+fairyHash(dom.name).slice(0,24),kind:'FILE',label:binding.label,required:binding.required,maxLength:null,lengthUnit:null,filePurpose:purpose,accept,maxBytes,options:[],controlType:null};
  const t={handle,frame:page.mainFrame(),url:page.url(),field,meta:{platformBinding:{platform:'fairy',name:dom.name}},fairyUpload:{dom,binding}};t.state=await readFairyUpload(t);
  fields.push(field);targets.set(field.ref,t);descriptors.push({fairyUpload:binding,dom,field});
 }return {fields,targets,descriptors,unreadReasons};}
 catch(e){await Promise.all(handles.map(h=>h.dispose()));throw e;}
 finally{await Promise.all(handles.filter(h=>![...targets.values()].some(t=>t.handle===h)).map(h=>h.dispose().catch(()=>{})));}
}
export async function fairyUploadBinding(page,field){
 const form=await readFairyForm(page,fairyTarget(page.url())),snapshot=await captureFairyUploads(page,form);
 try{const t=snapshot.targets.get(field.ref);require(t&&JSON.stringify(t.field)===JSON.stringify(field)&&t.state.empty);return t.fairyUpload.binding;}
 finally{await Promise.all([...snapshot.targets.values()].map(t=>t.handle.dispose()));}
}
export async function verifyFairyUploadRequest(body,contentType,target,binding,file,bytes){
 require(Buffer.isBuffer(body)&&body.length<8192&&/^multipart\/form-data;\s*boundary=[A-Za-z0-9-]{1,100}$/.test(contentType));
 const data=await new Response(body,{headers:{'Content-Type':contentType}}).formData();
 const expected={'itemId':String(binding.sectionId),'taskId':target.project,'filenames[]':file.name,'filetypes[]':file.mimeType,'filesizes[]':String(bytes.length)};
 require([...data.keys()].sort().join()===Object.keys(expected).sort().join());for(const [k,v] of Object.entries(expected))require(data.get(k)===v);
}
export function fairyFileReference(value){
 if(value===''||value==null||Array.isArray(value)&&value.length===0)return null;
 require(Array.isArray(value)&&value.length===1,'PC_FAIRY_FILE_REFERENCE_INVALID');const f=value[0];
 require((typeof f.id==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(f.id)||Number.isSafeInteger(f.id)&&f.id>0)&&typeof f.filename==='string'&&f.filename.length>0&&f.filename.length<=255&&
  typeof f.filepath==='string'&&f.filepath.length>0&&f.filepath.length<2000&&!f.filepath.includes('..')&&Number.isSafeInteger(f.filesize)&&f.filesize>0&&f.filesize<=10485760,'PC_FAIRY_FILE_REFERENCE_INVALID');
 return {id:f.id,filename:f.filename,filepath:f.filepath,filesize:f.filesize};
}

/** 사이트 발급 전송 주소 한 곳에 승인 원본 1개만 허용한다. 저장·제출은 별도다. */
export async function attachFairyTransfer(page,{file,bytes,field,check,record}){
 const binding=await fairyUploadBinding(page,field);return createFairyTransfer(page,{file,bytes,field,check,record,binding});
}
export async function createFairyTransfer(page,{file,bytes,field,check,record,binding}){
 const target=fairyTarget(page.url()),endpoint=`${FAIRY_API}/api/project/uploadStorage/${target.project}`;
 require(binding.mode==='file'&&fairyFilePurpose(binding)===field.filePurpose&&field.ref==='fairy'+fairyHash(binding.name).slice(0,24));
 require(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=field.maxBytes&&fairyHash(bytes)===file.sha256&&bytes.length===file.sizeBytes&&typeof check==='function');
 let issued=false,uploaded=false,closed=false,putUrl,reference,proof,error;
 const sameFrame=r=>!r.redirectedFrom()&&!r.isNavigationRequest()&&r.frame()===page.mainFrame()&&page.url()===target.pageUrl;
 const handler=async route=>{const r=route.request();if(r.url()!==endpoint&&r.url()!==putUrl)return route.fallback();
  if(r.method()==='OPTIONS')return route.fallback();
  try{
   require(!closed&&sameFrame(r));
   if(r.url()===endpoint){require(r.method()==='POST'&&!issued);issued=true;await verifyFairyUploadRequest(r.postDataBuffer(),r.headers()['content-type']||'',target,binding,file,bytes);await check();require(!closed);
    const response=await route.fetch({maxRedirects:0,timeout:15000}),raw=await response.body();require(response.ok()&&raw.length<64000);const result=JSON.parse(raw.toString());
    require(!result.errorMessage&&Array.isArray(result.uploads)&&result.uploads.length===1);const f=result.uploads[0];
    reference=fairyFileReference([{id:f.id,filename:f.filename??f.original_filename,filepath:f.filepath??f.key??f.path,filesize:f.filesize??bytes.length}]);
    require(reference.filename===file.name&&reference.filesize===bytes.length);const u=new URL(f.presignedUrl);
    require(u.protocol==='https:'&&!u.username&&!u.password&&!u.hash&&(!u.port||u.port==='443')&&u.search.length>0&&u.hostname.includes('.')&&!/^(?:localhost|127\.|0\.|\[)/.test(u.hostname));
    putUrl=u.href;await route.fulfill({response,body:raw});
   }else{
    require(r.method()==='PUT'&&!uploaded&&reference&&r.postDataBuffer()?.equals(bytes)&&r.headers()['content-type']===file.mimeType);uploaded=true;await check();require(!closed);
    const response=await route.fetch({maxRedirects:0,timeout:20000});require(response.ok(),'PC_FAIRY_UPLOAD_FAILED');
    proof={reference,sha256:file.sha256,size:bytes.length,name:file.name,fieldName:binding.name,sectionId:binding.sectionId};if(record)await record(structuredClone(proof));
    await route.fulfill({response});
   }
  }catch(e){error=e;await route.abort().catch(()=>{});}
 };
 await page.context().route('**/*',handler);
 return {async verify(){const end=Date.now()+35000;while(!proof&&!error&&Date.now()<end)await new Promise(r=>setTimeout(r,100));if(error)throw error;require(proof,'PC_FAIRY_UPLOAD_UNCONFIRMED');return structuredClone(proof);},proof:()=>proof&&structuredClone(proof),async close(){closed=true;putUrl=undefined;await page.context().unroute('**/*',handler);}};
}
