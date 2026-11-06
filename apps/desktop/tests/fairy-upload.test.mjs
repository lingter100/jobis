import {test} from 'node:test';import assert from 'node:assert/strict';
import {createFairyTransfer,verifyFairyUploadRequest,fairyFileReference} from '../src/fairy-upload.mjs';
import {fairyTarget,fairyBinding,fairyHash} from '../src/fairy-form.mjs';
import {buildFairyDraftPlan,fairyDraftManifest} from '../src/fairy-draft-state.mjs';
import {chromium} from 'playwright';
import {captureFairyUploads,fairyUploadPolicy} from '../src/fairy-upload.mjs';
const target=fairyTarget('https://kimm.fairy.im/application/application-forms/7?page=2');
const group={id:9,formId:'career_9',title:'직장경력',code:'career',desc:'',limitAppendCount:3,sections:[{id:12,title:'경력증명서',formType:'file',value:'',isRequired:true}]};
const form={isSubmitted:false,pages:[{page_idx:2}],forms:[{code:'career',subCtgs:[group]}],values:{}};
const binding=fairyBinding(form,'career_9.0.sections.0.value'),bytes=Buffer.from('MOCK EMPLOYMENT PROOF');
const file={name:'mock-employment.pdf',mimeType:'application/pdf',sizeBytes:bytes.length,sha256:fairyHash(bytes)},field={ref:'fairy'+fairyHash(binding.name).slice(0,24),kind:'FILE',label:binding.label,filePurpose:'EMPLOYMENT_PROOF',maxBytes:10485760};
const reference={id:123,filename:file.name,filepath:'synthetic/mock.pdf',filesize:bytes.length};
async function payload(extra=false){const d=new FormData();for(const [k,v] of Object.entries({itemId:'12',taskId:'7','filenames[]':file.name,'filetypes[]':file.mimeType,'filesizes[]':String(bytes.length)}))d.append(k,v);if(extra)d.append('prevFiles[]','existing');const r=new Response(d);return {body:Buffer.from(await r.arrayBuffer()),type:r.headers.get('content-type')};}
test('숨김 첨부를 실제 양식 항목에 연결하고 중앙 FILE 관찰 형식을 유지한다',async()=>{
 const browser=await chromium.launch({headless:true});try{const page=await browser.newPage();await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<meta charset="utf-8"><div><input type="file" id="proof" hidden multiple><input type="text" hidden name="fileCount.career_9.0.sections.0.value" value="0"><label for="proof" role="button">파일 첨부하기</label></div>'}));await page.goto(target.pageUrl);
 const source=structuredClone(form);source.forms[0].subCtgs[0].sections[0].attrs={guideDesc:{allowedFileFormat:'pdf,image',allowedFileSize:'100'}};const c=await captureFairyUploads(page,source);
 assert.equal(c.fields.length,1);assert.equal(c.fields[0].controlType,null);assert.equal(c.fields[0].filePurpose,'EMPLOYMENT_PROOF');assert.equal(c.targets.get(c.fields[0].ref).state.empty,true);
 await page.locator('input[name^="fileCount."]').evaluate(e=>e.name='fileCount.career_99.0.sections.0.value');assert.equal((await captureFairyUploads(page,source)).fields.length,0);
 }finally{await browser.close();}
});
test('파일 업로드 요청의 항목·원본·기존 파일 교체 경계를 확인한다',async()=>{
 const p=await payload();await verifyFairyUploadRequest(p.body,p.type,target,binding,file,bytes);
 await assert.rejects(()=>verifyFairyUploadRequest(p.body,p.type,target,{...binding,sectionId:99},file,bytes));
 const extra=await payload(true);await assert.rejects(()=>verifyFairyUploadRequest(extra.body,extra.type,target,binding,file,bytes));
 assert.throws(()=>fairyFileReference([{...reference,filepath:'../other'}]));
});

test('자격증 그룹 증빙은 경력·어학과 구분하고 지원하는 형식만 공개한다',async()=>{
 const browser=await chromium.launch({headless:true});try{
  const page=await browser.newPage();await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<meta charset="utf-8"><div><input type="file" id="proof" hidden multiple><input type="text" hidden name="fileCount.certificate_8.0.sections.1.value" value="0"><label for="proof">파일 첨부하기</label></div>'}));await page.goto(target.pageUrl);
  const g={formId:'certificate_8',title:'자격증',code:'certificate',limitAppendCount:10,sections:[{id:1,title:'자격증명',formType:'certificates',code:'certificate_name'},{id:2,title:'파일첨부',code:'attach_file',formType:'file',attrs:{guideDesc:{allowedFileFormat:'doc,pdf,image',allowedFileSize:'100'}},rules:{minCount:{value:0},maxCount:{value:100}}}]};
  const source={forms:[{code:'skill',subCtgs:[g]}]};let c=await captureFairyUploads(page,source);assert.equal(c.fields[0].filePurpose,'CERTIFICATE');assert.deepEqual(c.fields[0].accept,['.pdf','.png','.jpg','.jpeg']);assert.equal(c.fields[0].maxBytes,10485760);
  g.sections[0].formType='languageTests';c=await captureFairyUploads(page,source);assert.equal(c.fields[0].filePurpose,'LANGUAGE_TEST');assert.equal(c.fields[0].maxBytes,10485760);
  g.sections[1].code='unconfirmed_file';assert.equal((await captureFairyUploads(page,source)).fields.length,0);g.sections[1].code='attach_file';
  g.sections[0].formType='certificates';g.sections[1].attrs.guideDesc.allowedFileFormat='doc';assert.equal((await captureFairyUploads(page,source)).fields.length,0);
  g.sections[1].attrs.guideDesc.allowedFileFormat='pdf';g.sections[1].rules.minCount.value=2;assert.equal((await captureFairyUploads(page,source)).fields.length,0);
 }finally{await browser.close();}
});
test('자격증 안내 생략 시 제품 상한과 DOM 형식 제한을 함께 지킨다',()=>{
 const section={attrs:{guideDesc:{allowedFileCount:''}},rules:{minCount:{value:1}}};
 assert.deepEqual(fairyUploadPolicy(section,{accept:''},'CERTIFICATE'),{accept:['.pdf','.png','.jpg','.jpeg'],maxBytes:10485760});
 assert.deepEqual(fairyUploadPolicy(section,{accept:'image/*'},'CERTIFICATE').accept,['.png','.jpg','.jpeg']);
 assert.deepEqual(fairyUploadPolicy(section,{accept:'application/pdf'},'CERTIFICATE').accept,['.pdf']);
 assert.equal(fairyUploadPolicy(section,{accept:'.docx'},'CERTIFICATE'),null);
 assert.equal(fairyUploadPolicy(section,{accept:''},'EMPLOYMENT_PROOF'),null);
 section.attrs.guideDesc.allowedFileFormat='pdf';assert.equal(fairyUploadPolicy(section,{accept:''},'CERTIFICATE'),null);
 section.attrs.guideDesc.allowedFileSize='2';assert.equal(fairyUploadPolicy(section,{accept:'application/pdf'},'CERTIFICATE').maxBytes,2097152);
});

test('전송 주소와 바이트·권한·중복을 검사하고 확정 참조만 보호 기록에 전달한다',async()=>{
 for(const mode of ['ok','revoked','wrong-bytes','redirect','wrong-name','duplicate']){
  let handler,forwards=0,aborts=0,recorded;const frame={},context={route:async(_,h)=>handler=h,unroute:async()=>{}};
  const page={url:()=>target.pageUrl,mainFrame:()=>frame,context:()=>context};let checkCount=0;
  const gate=await createFairyTransfer(page,{binding,file,field,bytes,check:async()=>{checkCount++;if(mode==='revoked')throw Error('revoked');},record:async p=>recorded=p});
  const p=await payload(),url='https://files.example.test/synthetic/mock.pdf?signature=synthetic';
  const route=(put=false)=>({request:()=>({url:()=>put?url:'https://app.fairy.im/api/project/uploadStorage/7',method:()=>put?'PUT':'POST',redirectedFrom:()=>null,isNavigationRequest:()=>false,frame:()=>frame,headers:()=>({'content-type':put?file.mimeType:p.type}),postDataBuffer:()=>put?(mode==='wrong-bytes'?Buffer.from('wrong'):bytes):p.body}),fallback:async()=>{},abort:async()=>aborts++,fulfill:async()=>{},fetch:async opt=>{assert.equal(opt.maxRedirects,0);forwards++;return {ok:()=>mode!=='redirect',body:async()=>Buffer.from(JSON.stringify({uploads:[{...reference,filename:mode==='wrong-name'?'other.pdf':file.name,presignedUrl:url}]}))};}});
  await handler(route());if(!['revoked','redirect','wrong-name'].includes(mode))await handler(route(true));
  if(['ok','duplicate'].includes(mode)){const proof=await gate.verify();assert.equal(proof.sha256,file.sha256);assert.deepEqual(recorded.reference,reference);assert.equal(JSON.stringify(recorded).includes('signature'),false);await handler(route(true));assert.equal(forwards,2);assert.equal(aborts,1);assert.equal(checkCount,2);}
  else{await assert.rejects(()=>gate.verify());assert.equal(recorded,undefined);assert.equal(aborts,1);}
  await gate.close();
 }
});
test('저장 후 파일 참조를 바이트 검증과 구분하고 승인 밖 첨부를 거절한다',()=>{
 const values={career_9:[{...structuredClone(group),ctgCode:'career'}]};values.career_9[0].sections[0].value=[reference];
 const t={fairyUpload:{binding},field},proof={reference,sha256:file.sha256,size:bytes.length,fieldName:binding.name,sectionId:binding.sectionId};
 const receipts=[{fieldRef:field.ref,sha256:file.sha256,inputVerified:true,persisted:false,submissionAuthorized:false}],before={form,principalSha256:'a'.repeat(64)};
 const make=()=>buildFairyDraftPlan({target,before,body:Buffer.from(JSON.stringify({btnMode:'tempSave',...values})),snapshot:{targets:new Map([[field.ref,t]])},receipts,uploadProof:()=>proof});
 const plan=make();assert.equal(plan.after.fields[0].kind,'FILE_REFERENCE');assert.equal(plan.questions[0].purpose,'EMPLOYMENT_PROOF');assert.equal(plan.before.fields[0].size,0);
 assert.deepEqual(fairyDraftManifest({...before,form:{...form,values}},target,plan.private.fields,plan.private.added),plan.after);
 values.career_9[0].sections[0].value=[{...reference,id:124}];assert.throws(make,/FILE_PROOF/);assert.throws(()=>fairyDraftManifest({...before,form:{...form,values}},target,plan.private.fields,plan.private.added),/FILE_REFERENCE_CHANGED/);
});
