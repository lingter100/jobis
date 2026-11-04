import {fairyTarget,fairyGroups,fairyBinding,fairyHash,fairyAt,fairySet,readFairyState,FAIRY_ADAPTER} from './fairy-form.mjs';
import {captureFairyFields,applyFairyField,validateFairyText,readFairyField} from './fairy-fields.mjs';
import {fairyDraftManifest,buildFairyDraftPlan,verifyFairyPreparedPlan} from './fairy-draft-state.mjs';
import {draftManifestHash} from './draft-save-runner.mjs';
import {captureInputState,inputSessionPolicy} from './input-site-session.mjs';
import {runLiveDraftJob} from './live-draft-job.mjs';
import {recheckFairyStoredSelection} from './fairy-search-recovery.mjs';
const require=(ok,code='PC_DRAFT_RECOVERY_INVALID')=>{if(!ok)throw Error(code);};
const equal=(a,b)=>draftManifestHash(a)===draftManifestHash(b);
const rowFor=g=>Object.fromEntries(['id','title','code','desc','formId','ctgCode','sections'].map(k=>[k,structuredClone(g[k])]));

/** 이미 확인한 영수증과 중앙 원본을 대조한다. 현재 화면에 다시 입력했다는 영수증은 만들지 않는다. */
export function proposeFairyInterruptedDraft({target,before,receipts,source,selectionProofs={}}){
 require(source.inputJobState==='needs_review'&&source.submissionAuthorized===false&&/^[a-f0-9]{64}$/.test(source.sourceHash));
 require(receipts.length>0&&receipts.length<=30&&new Set(receipts.map(r=>r.fieldRef)).size===receipts.length);
 const names=new Map(),groups=fairyGroups(before.form);
 // 정의에 있는 다음 행의 이름만 만든다. 기존 행 갱신·임의 깊이/그룹 생성은 지원하지 않는다.
 for(const group of groups){const row=before.form.values[group.formId]?.length??0;if(row>=group.limitAppendCount)continue;
  const visit=(value,path)=>{if(value&&typeof value==='object')for(const [k,v] of Object.entries(value))visit(v,[...path,k]);
   const name=path.join('.'),b=fairyBinding(before.form,name);if(b)names.set('fairy'+fairyHash(name).slice(0,24),b);};
  visit(rowFor(group),[group.formId,String(row)]);
 }
 const originals=new Map(source.bindings.map(b=>[b.fieldRef,b.materialRef])),materials=new Map(source.materials.map(m=>[m.materialRef,m]));
 const recovered=new Map();let groupId;
 for(const r of receipts){const b=names.get(r.fieldRef),m=materials.get(originals.get(r.fieldRef));
  require(r.inputVerified===true&&r.persisted===false&&r.submissionAuthorized===false&&b&&b.mode!=='file'&&m?.kind==='profile'&&m.sha256===r.sha256&&fairyHash(m.text)===r.sha256&&r.materialRef===m.materialRef,'PC_DRAFT_RECOVERY_RECEIPT_MISMATCH');
  if(b.search){const proof=selectionProofs[r.fieldRef];require(proof?.proofKind==='live_exact_choice'&&proof.value===m.text&&typeof proof.code==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(proof.code),'PC_DRAFT_SEARCH_RECHECK_REQUIRED');}
  groupId??=b.groupId;require(groupId===b.groupId,'PC_DRAFT_RECOVERY_SCOPE_UNSUPPORTED');recovered.set(r.fieldRef,{...m,receipt:r});
 }
 const entries=[];
 for(const [ref,materialRef] of originals){const b=names.get(ref);if(b?.groupId!==groupId)continue;const m=materials.get(materialRef);
  require(m?.kind==='profile'&&fairyHash(m.text)===m.sha256&&b.mode!=='file');validateFairyText(b,m.text);
  entries.push({ref,binding:b,material:m,recovered:recovered.has(ref),...(recovered.has(ref)&&b.search?{selectionProof:structuredClone(selectionProofs[ref])}:{})});
 }
 // 승인 자료의 학점은 성적 기준 라디오가 연 단 하나의 숫자 칸에만 연결한다.
 for(const e of [...entries])if(e.binding.mode==='radio'&&e.material.materialRef.endsWith(':gpaScale')){
  const m=materials.get(e.material.materialRef.replace(/:gpaScale$/,':gpa'));if(!m)continue;
  const group=groups.find(g=>g.formId===groupId),s=group.sections[e.binding.section],option=s.options.findIndex(o=>o.label===e.material.text);
  const items=s.options[option]?.conditionalItems;require(items?.length===1,'PC_DRAFT_RECOVERY_CONDITIONAL_AMBIGUOUS');
  const name=`${groupId}.${e.binding.row}.sections.${e.binding.section}.options.${option}.conditionalItems.0.value`,b=fairyBinding(before.form,name);
  require(b?.mode==='number'&&m.kind==='profile'&&fairyHash(m.text)===m.sha256);validateFairyText(b,m.text);
  entries.push({ref:'fairy'+fairyHash(name).slice(0,24),binding:b,material:m,recovered:false});
 }
 require(entries.length<=30&&entries.length>=receipts.length&&receipts.every(r=>entries.some(e=>e.ref===r.fieldRef)));
 const group=groups.find(g=>g.formId===groupId),row=before.form.values[groupId]?.length??0,values=structuredClone(before.form.values);
 values[groupId]??=[];values[groupId].push(rowFor(group));
 for(const e of entries){fairySet(values,e.binding.path,e.binding.mode==='radio'?e.binding.options.find(o=>o.label===e.material.text).value:e.material.text);
  if(e.selectionProof)fairyAt(values,e.binding.path.slice(0,-1))[e.binding.search.codeKey]=e.selectionProof.code;
 }
 const fields=entries.map(e=>({key:'fairy-'+e.ref.slice(5),binding:e.binding,...(e.selectionProof?{searchSelection:true}:{})})),added=[{groupId,count:row+1}];
 const beforeManifest=fairyDraftManifest(before,target,fields,added),afterManifest=fairyDraftManifest({...before,form:{...before.form,values}},target,fields,added);
 require(beforeManifest.formSha256===afterManifest.formSha256,'PC_DRAFT_UNAPPROVED_CHANGE');
 const body=Buffer.from(JSON.stringify({...values,btnMode:'tempSave'}));
 return {adapterId:FAIRY_ADAPTER,sectorId:target.sectorId,before:beforeManifest,after:afterManifest,
  questions:entries.map(e=>({key:'fairy-'+e.ref.slice(5),label:e.binding.label,minLength:e.binding.minLength,maxLength:e.binding.maxLength,...(e.selectionProof?{siteSelectionSha256:fairyHash(e.selectionProof.code)}:{})})),
  recovery:{sourceHash:source.sourceHash,fields:receipts.map(r=>({key:'fairy-'+r.fieldRef.slice(5),materialRef:r.materialRef,sha256:r.sha256}))},
  private:{target,fields,added,body,bodySha256:fairyHash(body),before,entries,receipts,groupId}};
}

async function disposeCapture(c){await Promise.all([...c.targets.values(),...c.controlTargets.values()].map(t=>t.handle.dispose().catch(()=>{})));}

/** 새 저장 승인을 받은 뒤 미완료 칸만 실행한다. 기존 7개처럼 잃은 화면 값은 본문에 원본 그대로 합친다. */
export async function finishFairyInterruptedDraft({plan,consumed,checkApproval,preserve}){
 const p=plan.private,page=p.page;require(consumed.materials.length===p.entries.length);
 for(const e of p.entries){const approved=consumed.materials.find(m=>m.key==='fairy-'+e.ref.slice(5))?.material;
  require(approved?.materialRef===e.material.materialRef&&approved.sha256===e.material.sha256&&approved.text===e.material.text,'PC_DRAFT_APPROVAL_CHANGED');}
 for(const e of p.entries.filter(e=>e.selectionProof))await recheckFairyStoredSelection(page,e.binding,e.selectionProof);
 await checkApproval();let capture=await captureFairyFields(page);const receipts=[...p.receipts],targets=new Map();
 try{
  const add=[...capture.controlTargets.values()].filter(t=>t.fairyRepeat.group.formId===p.groupId);
  require(add.length===1&&add[0].fairyRepeat.description.count===p.added[0].count-1,'PC_DRAFT_EXISTING_STATE_CHANGED');
  await add[0].handle.click({timeout:5000});
 }finally{await disposeCapture(capture);}
 for(const e of p.entries.filter(e=>!e.recovered)){
  await checkApproval();await page.locator(`input[name="${e.binding.name}"],textarea[name="${e.binding.name}"]`).first().waitFor({state:'visible',timeout:5000});capture=await captureFairyFields(page);
  try{const t=capture.targets.get(e.ref);require(t&&equal(t.fairyField,e.binding)&&t.state.empty,'PC_DRAFT_RECOVERY_FIELD_CHANGED');
   await applyFairyField(page,t,e.material.text,checkApproval);t.state=await readFairyField(t);
   require(t.state.value===e.material.text,'PC_EXACT_FILL_MISMATCH');
   const receipt={fieldRef:e.ref,materialRef:e.material.materialRef,sha256:e.material.sha256,inputVerified:true,persisted:false,submissionAuthorized:false};
   receipts.push(receipt);targets.set(e.ref,{field:t.field,fairyField:t.fairyField,state:t.state,fairySelection:t.fairySelection});
   await preserve({phase:'remaining_input',completedReceipts:receipts,newInputs:receipts.length-p.receipts.length,writeAttempted:false});
  }finally{await disposeCapture(capture);}
 }
 // 사이트가 실제 생성하는 본문을 먼저 차단한다. 완료한 칸을 DOM에 다시 채우지 않는다.
 let body;const handler=async route=>{const r=route.request();if(r.url()===p.target.apiUrl&&r.method()==='POST'){if(!body&&!r.redirectedFrom()&&r.frame()===page.mainFrame())body=r.postDataBuffer();return route.abort();}return route.fallback();};
 await page.context().route('**/*',handler);
 try{await checkApproval();await page.getByRole('button',{name:'임시저장',exact:true}).click({timeout:5000});
  const until=Date.now()+10000;while(!body&&Date.now()<until)await new Promise(r=>setTimeout(r,100));require(body,'PC_DRAFT_REQUEST_UNOBSERVED');
 }finally{await page.context().unroute('**/*',handler);}
 let values;const recoveredValues=new Map();
 try{
  require(Buffer.isBuffer(body)&&body.length>0&&body.length<2000000,'PC_DRAFT_RECOVERY_INVALID');
  // 검증 실패도 완료 입력을 잃지 않도록 차단된 원본만 보호 보관한다.
  // prepared 본문과 분리하며 이 기록만으로 승인·전송·자동 재시도를 허용하지 않는다.
  await preserve({phase:'captured_unverified',completedReceipts:receipts,newInputs:receipts.length-p.receipts.length,
   unverifiedRequest:{schema:'fairy-unverified-draft-request.v1',bodyBase64:body.toString('base64'),bodySha256:fairyHash(body),
    receipts:structuredClone(receipts),validated:false,writeAuthorized:false,writeAttempted:false,submissionAuthorized:false},writeAttempted:false});
  values=JSON.parse(body.toString());
 }finally{body?.fill(0);}
 require(values.btnMode==='tempSave','PC_DRAFT_FINAL_SUBMISSION_BLOCKED');
 for(const e of p.entries.filter(e=>e.recovered)){
  const current=fairyAt(values,e.binding.path);require(current===''||current==null,'PC_DRAFT_EXISTING_STATE_CHANGED');
  fairySet(values,e.binding.path,e.binding.mode==='radio'?e.binding.options.find(o=>o.label===e.material.text).value:e.material.text);
  if(e.selectionProof){const parent=fairyAt(values,e.binding.path.slice(0,-1));require(parent[e.binding.search.codeKey]==null||parent[e.binding.search.codeKey]==='','PC_DRAFT_EXISTING_STATE_CHANGED');parent[e.binding.search.codeKey]=e.selectionProof.code;}
  targets.set(e.ref,{field:{kind:e.binding.mode==='radio'?'RADIO':'TEXT',label:e.binding.label},fairyField:e.binding,fairySelection:e.selectionProof});recoveredValues.set(e.ref,e.material);
 }
 body=Buffer.from(JSON.stringify(values));
 const checked=buildFairyDraftPlan({target:p.target,before:p.before,body,snapshot:{targets},receipts,recoveredValues});
 require(equal(checked.before,plan.before)&&equal(checked.after,plan.after),'PC_DRAFT_RECOVERY_BODY_CHANGED');
 p.body.fill(0);p.body=body;p.bodySha256=fairyHash(body);checked.private.body.fill(0);
 await preserve({phase:'prepared',completedReceipts:receipts,bodyBase64:body.toString('base64'),bodySha256:p.bodySha256,newInputs:receipts.length-p.receipts.length,restoredOriginals:p.receipts.length,writeAttempted:false});
}

export async function resumeFairyInterruptedDraft(options){
 const {device,job,store,client,session}=options,key='input-recovery-'+job.id;
 require(job.state==='needs_review'&&job.ownerId===device.ownerId&&job.deviceId===device.deviceId);
 require(!await store.read(key),'PC_DRAFT_RECOVERY_ALREADY_STARTED');
 const record=await store.read('input-interrupted-'+job.id),legacy=record?null:await store.read('input-job-'+job.id);
 require(record?record.ownerId===device.ownerId&&record.deviceId===device.deviceId&&record.inputJobId===job.id:legacy?.ownerId===device.ownerId&&legacy.jobId===job.id);
 require(!(record??legacy).transferredUploads?.length,'PC_DRAFT_RECOVERY_SCOPE_UNSUPPORTED');
 const receipts=record?record.rounds.flatMap(r=>r.fields.map(f=>f.receipt)):legacy.receipts;
 const source=await client.recoverySource(device,job.id),target=fairyTarget(session.page.url()),before=await readFairyState(session.page,target);
 const selectionProofs=Object.fromEntries((record?.rounds??[]).flatMap(r=>r.fields.filter(f=>f.selectionProof).map(f=>[f.receipt.fieldRef,f.selectionProof])));
 const plan=proposeFairyInterruptedDraft({target,before,receipts,source,selectionProofs});
 for(const e of plan.private.entries.filter(e=>e.selectionProof))await recheckFairyStoredSelection(session.page,e.binding,e.selectionProof);
 plan.private.page=session.page;plan.private.state=await captureInputState(session.page,inputSessionPolicy(target.pageUrl));
 const preserve=async value=>store.write(key,{...await store.read(key),schema:'fairy-interrupted-recovery.v1',ownerId:device.ownerId,deviceId:device.deviceId,inputJobId:job.id,sourceHash:source.sourceHash,at:Date.now(),submissionAuthorized:false,...value});
 await preserve({phase:'preparing',originalReceipts:receipts,writeAttempted:false});
 return runLiveDraftJob({...options,job:{...job,expiresAt:new Date(Date.now()+600000).toISOString()},session:{...session,prepareDraft:async()=>plan},snapshot:null,receipts:[],
  verify:()=>verifyFairyPreparedPlan(session.page,plan),afterConsume:async args=>{
    try{await finishFairyInterruptedDraft({...args,preserve});}catch(error){await preserve({phase:'interrupted',reason:/^PC_[A-Z_]+$/.test(error.message)?error.message:'PC_DRAFT_RECOVERY_INTERRUPTED'});throw error;}
  }});
}
