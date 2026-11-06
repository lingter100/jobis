import {draftManifestHash} from './draft-save-runner.mjs';
import {FAIRY_ADAPTER,fairyTarget,fairyHash,fairyGroups,fairyBinding,fairyAt,fairySet,readFairyState} from './fairy-form.mjs';
import {validateFairyText} from './fairy-fields.mjs';
import {captureInputState,inputSessionPolicy} from './input-site-session.mjs';
import {fairyFileReference,fairyFilePurpose} from './fairy-upload.mjs';
import {recheckFairySearch} from './fairy-search-recovery.mjs';
const require=(ok,code='PC_DRAFT_FAIRY_UNSUPPORTED')=>{if(!ok)throw Error(code);};
const equal=(a,b)=>draftManifestHash(a)===draftManifestHash(b);
const defaultRow=g=>Object.fromEntries(['id','title','code','desc','formId','ctgCode','sections'].map(k=>[k,structuredClone(g[k])]));

function normalizedValues(form,added){
 const values=structuredClone(form.values),groups=fairyGroups(form);
 require(Object.entries(values).every(([k,v])=>groups.some(g=>g.formId===k)&&Array.isArray(v)&&v.length<=100));
 for(const [key,rows] of Object.entries(values)){
  const group=groups.find(g=>g.formId===key);
  for(const row of rows){
   // 새 행에서만 붙고 서버 조회에서는 생략되는 양식 정의는 실제 정의와 같아야 한다.
   for(const k of ['limitAppendCount','hasTitled','requiredCount','isRequired'])if(Object.hasOwn(row,k)){require(equal(row[k],group[k]),'PC_DRAFT_FORM_METADATA_CHANGED');delete row[k];}
   for(const s of row.sections||[]){
    // 검색 코드가 없는 기존 항목에 브라우저가 추가한 빈 숨김 칸은 선택 완료 증거가 아니다.
    const key={certificates:'certificates_code',majors:'majors_code',organizations:'organizations_code',languageTests:'languageTests_code'}[s.formType];if(key&&s[key]==='')delete s[key];
   }
  }
 }
 for(const item of added){
  const g=groups.find(g=>g.formId===item.groupId);require(g&&item.count<=g.limitAppendCount);
  values[g.formId]??=[];
  while(values[g.formId].length<item.count)values[g.formId].push(defaultRow(g));
 }
 // React의 빈 배열과 서버의 누락된 그룹은 모두 아직 추가하지 않은 상태다.
 return Object.fromEntries(Object.entries(values).filter(([,v])=>v.length));
}
function textValue(values,binding){
 const value=fairyAt(values,binding.path);if(value==null)return '';
 if(binding.mode==='number')require(typeof value==='string'||typeof value==='number');else require(typeof value==='string');
 if(binding.mode==='radio')return value===''?'':binding.options.find(o=>o.value===value)?.label??(()=>{throw Error('PC_DRAFT_FAIRY_UNSUPPORTED');})();
 return String(value);
}
export function fairyDraftManifest(state,target,fields,added=[]){
 require(state.form.isSubmitted===false,'PC_DRAFT_NOT_EDITABLE');
 const values=normalizedValues(state.form,added),masked=structuredClone(values);
 for(const f of fields){
  fairySet(masked,f.binding.path,null);
  if(f.searchSelection){
   const parent=fairyAt(masked,f.binding.path.slice(0,-1));require(f.binding.search&&parent);
   parent[f.binding.search.codeKey]=null;
  }
 }
 return {principalSha256:state.principalSha256,targetSha256:draftManifestHash([FAIRY_ADAPTER,target.project,target.sectorId]),
  formSha256:draftManifestHash([state.form.forms,state.form.pages,masked]),state:'draft',
  fields:fields.map(f=>{
   if(f.kind!=='FILE_REFERENCE'){
    const code=f.searchSelection?(fairyAt(values,[...f.binding.path.slice(0,-1),f.binding.search.codeKey])??''):null;
    require(code===null||typeof code==='string'||Number.isSafeInteger(code)&&code>0,'PC_DRAFT_SEARCH_SELECTION_INVALID');
    return {key:f.key,kind:'TEXT',sha256:fairyHash(textValue(values,f.binding)),...(code!==null?{siteSelectionSha256:fairyHash(String(code))}:{})};
   }
   const ref=fairyFileReference(fairyAt(values,f.binding.path));if(ref&&f.reference)require(equal(ref,f.reference),'PC_DRAFT_FILE_REFERENCE_CHANGED');
   return {key:f.key,kind:'FILE_REFERENCE',sha256:draftManifestHash(ref),size:ref?.filesize??0};
  }).sort((a,b)=>a.key.localeCompare(b.key))};
}
function validateFileCounts(counts,values,path=[]){
 if(counts==null)return;
 if(typeof counts==='string'||typeof counts==='number'){
  const files=fairyAt(values,path),length=Array.isArray(files)?files.length:(files===''||files==null)?0:null;
  require(length!==null&&String(length)===String(counts),'PC_DRAFT_FILE_COUNT_CHANGED');return;
 }
 require(typeof counts==='object');
 for(const [k,v] of Object.entries(counts)){require(!['__proto__','constructor','prototype'].includes(k));validateFileCounts(v,values,[...path,k]);}
}
/** 승인된 값 외의 변경·행 삭제·기존 첨부 변경은 전체 원본 해시 대조로 막는다. */
export function buildFairyDraftPlan({target,before,body,snapshot,receipts,uploadProof=()=>undefined,recoveredValues=new Map()}){
 require(equal(target,fairyTarget(target.pageUrl))&&Buffer.isBuffer(body)&&body.length<2000000&&receipts.length>0&&receipts.length<=30);
 const {btnMode,fileCount,...values}=JSON.parse(body.toString());require(btnMode==='tempSave','PC_DRAFT_FINAL_SUBMISSION_BLOCKED');
 validateFileCounts(fileCount,values);
 const fields=[],questions=[],added=[];
 for(const r of receipts){
  require(r.inputVerified===true&&r.persisted===false&&r.submissionAuthorized===false);
  const t=snapshot.targets.get(r.fieldRef),binding=t?.fairyField??t?.fairyUpload?.binding;
  require(binding&&equal(binding,fairyBinding(before.form,binding.name)));
  const key='fairy-'+fairyHash(binding.name).slice(0,24);
  require(!fields.some(f=>f.key===key),'PC_DRAFT_FIELDS_DUPLICATE');
  if(t.field.kind==='FILE'){
   const proof=uploadProof(r.fieldRef),ref=fairyFileReference(fairyAt(values,binding.path));
   require(binding.mode==='file'&&fairyFilePurpose(binding)===t.field.filePurpose&&proof?.sha256===r.sha256&&proof.fieldName===binding.name&&proof.sectionId===binding.sectionId&&ref&&equal(ref,proof.reference)&&proof.size===ref.filesize,'PC_DRAFT_FILE_PROOF_INVALID');
   fields.push({key,binding,kind:'FILE_REFERENCE',reference:ref});questions.push({key,label:t.field.label,kind:'FILE_REFERENCE',purpose:t.field.filePurpose,sourceSha256:r.sha256,referenceSha256:draftManifestHash(ref),size:ref.filesize});
  }else{
   require((t.field.kind==='TEXT'||t.field.kind==='RADIO'&&binding.mode==='radio')&&binding.mode!=='file'&&(binding.mode!=='search'||binding.search));
   const text=textValue(values,binding);validateFairyText(binding,text);
   const code=binding.search?t.fairySelection?.code:null;
   if(binding.search)require(t.fairySelection?.value===text&&typeof code==='string'&&
    (code===''||/^[A-Za-z0-9_-]{1,100}$/.test(code)&&t.fairySelection.proofKind==='live_exact_choice')&&
    String(fairyAt(values,[...binding.path.slice(0,-1),binding.search.codeKey])??'')===code,'PC_DRAFT_SEARCH_SELECTION_INVALID');
   const recovered=recoveredValues.get(r.fieldRef);
   if(recovered)require(recovered.sha256===r.sha256&&(!binding.search||t.fairySelection?.proofKind==='live_exact_choice'),'PC_DRAFT_RECOVERY_INVALID');
   require(text===(recovered?.text??t.state.value)&&fairyHash(text)===r.sha256,'PC_DRAFT_INPUT_NOT_READY');
   fields.push({key,binding,...(code?{searchSelection:true}:{})});questions.push({key,label:t.field.label,minLength:binding.minLength,maxLength:binding.maxLength,...(code?{siteSelectionSha256:fairyHash(code)}:{})});
  }
  if(binding.row>=(before.form.values[binding.groupId]?.length??0)){
   let row=added.find(a=>a.groupId===binding.groupId);if(!row){row={groupId:binding.groupId,count:0};added.push(row);}row.count=Math.max(row.count,binding.row+1);
  }
 }
 const after={...before,form:{...before.form,values}};
 const prior=fairyDraftManifest(before,target,fields,added),next=fairyDraftManifest(after,target,fields,added);
 require(prior.formSha256===next.formSha256,'PC_DRAFT_UNAPPROVED_CHANGE');
 return {adapterId:FAIRY_ADAPTER,sectorId:target.sectorId,before:prior,after:next,questions,private:{target,fields,added,body:Buffer.from(body)}};
}

/** 사이트 버튼이 만든 임시저장 본문을 차단해 대조한다. 이 단계는 저장을 전송하지 않는다. */
export async function prepareFairyDraft(page,snapshot,receipts,preserve,uploadProof=/** @type {(ref:string)=>any} */(()=>undefined)){
 const target=fairyTarget(page.url());let body,before,routed=false;
 const handler=async route=>{const r=route.request();if(r.url()===target.apiUrl&&r.method()==='POST'){
  if(!body&&!r.redirectedFrom()&&r.frame()===page.mainFrame())body=r.postDataBuffer();return route.abort();}return route.fallback();};
 try{
  before=await readFairyState(page,target);await page.context().route('**/*',handler);routed=true;
  await page.getByRole('button',{name:'임시저장',exact:true}).click({timeout:5000});
  const until=Date.now()+10000;while(!body&&Date.now()<until)await new Promise(r=>setTimeout(r,100));
  require(body,'PC_DRAFT_REQUEST_UNOBSERVED');
  const searchSelections=Object.fromEntries(receipts.flatMap(r=>{const t=snapshot.targets.get(r.fieldRef);return t?.fairySelection?[[r.fieldRef,t.fairySelection]]:[];}));
  const uploadProofs=Object.fromEntries(receipts.flatMap(r=>{const proof=uploadProof(r.fieldRef);return proof?[[r.fieldRef,proof]]:[];}));
  await preserve?.({schema:'fairy-unsaved-preparation.v1',target,before,bodyBase64:body.toString('base64'),bodySha256:fairyHash(body),receipts,searchSelections,uploadProofs,writeAttempted:false,submissionAuthorized:false});
  const plan=buildFairyDraftPlan({target,before,body,snapshot,receipts,uploadProof});
  plan.private.page=page;plan.private.state=await captureInputState(page,inputSessionPolicy(target.pageUrl));return plan;
 }finally{if(routed)await page.context().unroute('**/*',handler);body?.fill(0);}
}

/** 전송하지 못한 본문만 복구한다. 입력·행 추가·파일 전송을 재실행하지 않는다. */
export async function restoreFairyDraftPlan(page,checkpoint){
 require(checkpoint?.schema==='fairy-unsaved-preparation.v1'&&checkpoint.writeAttempted===false&&checkpoint.submissionAuthorized===false&&
  equal(checkpoint.target,fairyTarget(page.url()))&&typeof checkpoint.bodyBase64==='string'&&checkpoint.bodyBase64.length<2800000,'PC_DRAFT_RECOVERY_INVALID');
 const body=Buffer.from(checkpoint.bodyBase64,'base64');
 try{
  require(fairyHash(body)===checkpoint.bodySha256,'PC_DRAFT_RECOVERY_INVALID');
  const values=JSON.parse(body.toString()),targets=new Map();
  require(Array.isArray(checkpoint.receipts)&&checkpoint.receipts.length>0&&checkpoint.receipts.length<=30);
  function visit(value,path=[]){
   const name=path.join('.'),ref='fairy'+fairyHash(name).slice(0,24);
   if(checkpoint.receipts.some(r=>r.fieldRef===ref)){
    const binding=fairyBinding(checkpoint.before.form,name);require(binding,'PC_DRAFT_RECOVERY_INVALID');
    if(binding.mode==='file')targets.set(ref,{fairyUpload:{binding},field:{kind:'FILE',label:binding.label,filePurpose:fairyFilePurpose(binding)}});
    else targets.set(ref,{fairyField:binding,field:{kind:'TEXT',label:binding.label},state:{value:textValue(values,binding)},fairySelection:checkpoint.searchSelections?.[ref]});return;
   }
   if(value&&typeof value==='object')for(const [k,v] of Object.entries(value))visit(v,[...path,k]);
  }
  visit(values);require(targets.size===checkpoint.receipts.length,'PC_DRAFT_RECOVERY_INVALID');
  const searchRechecks=[];
  for(const [ref,t] of targets)if(t.fairyField?.search&&!t.fairySelection)
   searchRechecks.push(await recheckFairySearch(page,t,checkpoint.receipts.find(r=>r.fieldRef===ref),values));
  const plan=buildFairyDraftPlan({target:checkpoint.target,before:checkpoint.before,body,snapshot:{targets},receipts:checkpoint.receipts,uploadProof:ref=>checkpoint.uploadProofs?.[ref]});
  plan.private.searchRechecks=searchRechecks;
  plan.private.page=page;plan.private.state=await captureInputState(page,inputSessionPolicy(page.url()));
  plan.private.bodySha256=fairyHash(plan.private.body);return plan;
 }finally{body.fill(0);}
}
export async function verifyFairyPreparedPlan(page,plan){
 require(fairyHash(plan.private.body)===plan.private.bodySha256,'PC_DRAFT_RECOVERY_INVALID');
 const current=fairyDraftManifest(await readFairyState(page,plan.private.target),plan.private.target,plan.private.fields,plan.private.added);
 require(equal(current,plan.before)||equal(current,plan.after),'PC_DRAFT_EXISTING_STATE_CHANGED');
}
export function createFairyDraftAdapter({plan,openSession,checkApproval}){
 let attempted=false;
 return {id:FAIRY_ADAPTER,
  async openReadback({signal}){const s=await openSession({applicationUrl:plan.private.target.pageUrl,signal,storageState:plan.private.state});
   return {identity:s.page.context(),close:()=>s.close(),read:async()=>fairyDraftManifest(await readFairyState(s.page,plan.private.target),plan.private.target,plan.private.fields,plan.private.added)};},
  async writeOnce({approval}){
   require(!attempted&&equal(approval.before,plan.before)&&equal(approval.after,plan.after),'PC_DRAFT_APPROVAL_CHANGED');attempted=true;
   await checkApproval();const {page,target,body}=plan.private;let used=false;
   const handler=async route=>{const r=route.request();if(r.url()!==target.apiUrl)return route.fallback();
    if(['GET','HEAD','OPTIONS'].includes(r.method()))return route.fallback();
    try{require(!used&&r.method()==='POST'&&!r.redirectedFrom()&&!r.isNavigationRequest()&&r.frame()===page.mainFrame()&&
      page.url()===target.pageUrl&&r.postDataBuffer()?.equals(body),'PC_DRAFT_WRITE_PLAN_INVALID');used=true;await checkApproval();
     const response=await route.fetch({maxRedirects:0,timeout:15000});return route.fulfill({response});
    }catch{await route.abort();}};
   await page.context().route('**/*',handler);
   try{return await page.evaluate(async({url,body})=>{
    const get=k=>JSON.parse(sessionStorage.getItem(k)||'""');const token=get('access_token'),workspace=get('workspace');
    if(!token||!workspace)throw Error('PC_LOGIN_REQUIRED');
    const r=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+token,workspace,'Content-Type':'application/json'},body,redirect:'error',signal:AbortSignal.timeout(15000)});
    return {httpStatus:r.status};
   },{url:target.apiUrl,body:body.toString()});}finally{await page.context().unroute('**/*',handler);}
  }};
}
