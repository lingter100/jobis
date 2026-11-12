import {draftManifestHash} from './draft-save-runner.mjs';
import {buildMrsDraftPlan} from './mrs-draft-state.mjs';
import {confirmedMrsBasic,mrsBasicStored,mrsBasicProjection} from './mrs-basic-fields.mjs';
import {mrsCanonicalDate} from './mrs-complex-fields.mjs';
import {mrsHash} from './mrs-transfer.mjs';

const require=(ok,code='PC_MRS_JOURNAL_RECOVERY_UNCONFIRMED')=>{if(!ok)throw Error(code);};
const same=(a,b)=>draftManifestHash(a)===draftManifestHash(b);
const at=(value,path)=>path.reduce((v,k)=>v?.[k],value);

function storedValue(text,basic){
 const projected=mrsBasicProjection(text,basic);
 let value;
 if(basic.mode==='date')value=mrsCanonicalDate(projected,basic.precision,basic.part);
 else if(basic.options){
  const options=basic.options.filter(o=>o.label===text);require(options.length===1);
  const code=options[0].value;
  if(basic.mode==='code_name')value={code,name:null};
  else if(basic.mode==='number_code')value=Number(code);
  else if(basic.mode==='boolean'){require(code==='true'||code==='false');value=code==='true';}
  else value=code;
 }else if(basic.mode==='number')value=Number(text);
 else value=text;
 require(mrsBasicStored(value,basic)===projected,'PC_MRS_JOURNAL_VALUE_CHANGED');
 return value;
}

/** 종료된 창의 ACK 기본정보를 저장 준비로 복구한다. 반환값은 새 저장 권한이 아니다. */
export function buildMrsJournalCheckpoint({journal,current,currentMaterials,ownerId,deviceId}){
 require(journal?.schema==='generic-action-job.v1'&&journal.ownerId===ownerId&&journal.deviceId===deviceId&&
  ['needs_review','cancelled','expired'].includes(journal.phase));
 const state=journal.protocol,target=state?.target;
 require(state?.adapter==='mrs-step.v1'&&target?.step==='1'&&same(state.before,current),'PC_MRS_JOURNAL_BASELINE_CHANGED');
 require(!state.draft&&!state.unverifiedDraft&&!Object.keys(state.uploads??{}).length&&
  !journal.receipts?.some(r=>r.saveRequested||r.network?.writeRequests>0),'PC_MRS_JOURNAL_SAVE_UNCERTAIN');
 require(Object.values(journal.actions??{}).every(a=>a.status==='completed'&&a.receipt?.status!=='needs_review'),
  'PC_MRS_JOURNAL_ACTION_UNCERTAIN');
 const rows=Object.values(state.fields??{}),targets=new Map(),receipts=[],payload=structuredClone(current.answer);
 require(rows.length>0&&rows.length<=30&&new Set(rows.map(r=>r.materialRef)).size===rows.length);
 for(const row of rows){
  const b=row.binding,receipt=journal.receipts.find(r=>r.operationId===row.operationId);
  const material=currentMaterials.find(m=>m.materialRef===row.materialRef&&m.sha256===row.sourceSha256&&m.kind==='profile');
  require(!row.file&&b?.basic&&same(confirmedMrsBasic(current.config,b.name),b.basic)&&!targets.has(b.name),
   'PC_MRS_JOURNAL_FIELD_CHANGED');
  require(receipt?.verified===true&&receipt.persisted!==true&&receipt.submissionAuthorized===false&&
   receipt.materialRef===row.materialRef&&receipt.sourceSha256===row.sourceSha256&&
   journal.acknowledgedOperations?.includes(row.operationId)&&same(journal.actions[row.operationId]?.receipt,receipt)&&material&&
   typeof row.text==='string'&&material.text===row.text&&mrsHash(row.text)===row.sourceSha256,'PC_MRS_JOURNAL_RECEIPT_CHANGED');
  require(['fill','select','check'].includes(receipt.action)||receipt.action==='click'&&['radio','tab','boolean'].includes(b.basic.mode));
  require(mrsBasicStored(at(current.answer.stepResumeItemAnswerDto,b.basic.path),b.basic)==='',
   'PC_MRS_JOURNAL_EXISTING_VALUE');
  let parent=payload.stepResumeItemAnswerDto;
  for(const key of b.basic.path.slice(0,-1)){
   require(!['__proto__','constructor','prototype'].includes(key));
   if(parent[key]==null)parent[key]={};require(typeof parent[key]==='object'&&!Array.isArray(parent[key]));parent=parent[key];
  }
  parent[b.basic.path.at(-1)]=storedValue(row.text,b.basic);
  targets.set(b.name,{field:{kind:'TEXT',label:b.basic.label},meta:{platformBinding:{platform:'mrs2',name:b.name}},mrsBasic:b.basic,state:{value:row.text}});
  receipts.push({fieldRef:b.name,inputVerified:true,persisted:false,submissionAuthorized:false,sha256:row.sourceSha256});
 }
 return buildMrsDraftPlan({target,before:current,body:Buffer.from(JSON.stringify(payload)),snapshot:{targets},receipts,proofFor:()=>null});
}
