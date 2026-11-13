import {FAIRY_ADAPTER,fairyTarget,fairyHash,fairyBinding,fairyAt,readFairyState,readFairyForm} from './fairy-form.mjs';
import {fairyDraftManifest} from './fairy-draft-state.mjs';
import {fairyFilePurpose} from './fairy-upload.mjs';
const require=ok=>{if(!ok)throw Error('PC_DRAFT_RECHECK_UNSUPPORTED');};

/** 승인 키에 대응하는 경로만 저장된 값과 현재 양식 정의로 복원한다. */
export function fairyReadbackFields(state,target,preparation,approval){
 require(preparation.adapterId===FAIRY_ADAPTER&&preparation.sectorId===target.sectorId);
 const expected=approval?.after?.fields,questions=preparation.questions;
 require(Array.isArray(expected)&&expected.length>0&&expected.length<=30&&Array.isArray(questions)&&questions.length===expected.length&&new Set(expected.map(f=>f.key)).size===expected.length);
 const wanted=new Map(expected.map(f=>[f.key,f])),found=new Map();let count=0;
 const visit=(value,path=[])=>{
  require(++count<=100000&&path.length<=20);const name=path.join('.'),key='fairy-'+fairyHash(name).slice(0,24);
  if(wanted.has(key)){
   const binding=fairyBinding(state.form,name),field=wanted.get(key),q=questions.find(q=>q.key===key);
   require(binding&&q&&q.label===binding.label&&!found.has(key));
   if(field.kind==='FILE_REFERENCE')require(binding.mode==='file'&&q.kind==='FILE_REFERENCE'&&q.purpose===fairyFilePurpose(binding));
   else require(field.kind==='TEXT'&&binding.mode!=='file'&&binding.minLength===(q.minLength??null)&&binding.maxLength===(q.maxLength??null));
   const selection=field.siteSelectionSha256!==undefined;
   if(selection)require(binding.search&&field.kind==='TEXT'&&q.siteSelectionSha256===field.siteSelectionSha256&&/^[a-f0-9]{64}$/.test(field.siteSelectionSha256));
   else if(binding.search)require((fairyAt(state.form.values,[...binding.path.slice(0,-1),binding.search.codeKey])??'')==='');
   found.set(key,{key,binding,kind:field.kind,...(selection?{searchSelection:true}:{})});return;
  }
  if(value&&typeof value==='object')for(const [k,v] of Object.entries(value)){require(!['__proto__','constructor','prototype'].includes(k));visit(v,[...path,k]);}
 };
 visit(state.form.values);require(found.size===wanted.size);return expected.map(f=>found.get(f.key));
}
export function fairyNextUrl(form,target){
 require(form.isSubmitted===false&&Array.isArray(form.pages)&&form.pages.length>0&&form.pages.length<=20);
 const indexes=form.pages.map(p=>p.page_idx);
 require(indexes.every(n=>Number.isInteger(n)&&n>=0&&n<20)&&new Set(indexes).size===indexes.length&&indexes.includes(Number(target.step)));
 const next=Number(target.step)+1;
 if(!indexes.includes(next))return null;
 const url=new URL(target.pageUrl);url.searchParams.set('page',String(next));return fairyTarget(url.href).pageUrl;
}
export async function readFairyRecheck(session,job){
 const target=fairyTarget(job.applicationUrl);
 if(session.page.url()!==target.pageUrl)throw Error('PC_DRAFT_RECHECK_LOGIN_REQUIRED');
 const state=await readFairyState(session.page,target);
 return fairyDraftManifest(state,target,fairyReadbackFields(state,target,job.preparation,job.approval));
}
export async function readFairyNextUrl(session,job){
 const target=fairyTarget(job.applicationUrl);return fairyNextUrl(await readFairyForm(session.page,target),target);
}
