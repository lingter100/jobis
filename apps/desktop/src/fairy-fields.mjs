import {fairyTarget,readFairyForm,fairyBinding,fairyHash,fairyGroups,fairyScope,FAIRY_ORIGIN} from './fairy-form.mjs';
import {readFairySearchCode,applyFairySearch} from './fairy-search.mjs';
import {captureFairyUploads} from './fairy-upload.mjs';
const require=(ok,code='PC_FAIRY_FIELD_CHANGED')=>{if(!ok)throw Error(code);};
const sensitive=/비밀번호|인증번호|주민등록|계좌|동의|password|consent/i;

// DOM에 값은 넣지 않고 이름·종류·제한·선택지의 현재 상태만 읽는다.
function describe(e){
 const peers=e.type==='radio'?[...e.ownerDocument.getElementsByName(e.name)]:[e];
 return {name:e.name,tag:e.tagName,type:e.type,disabled:e.disabled,readonly:e.readOnly,
  min:e.type==='date'?null:e.min??'',max:e.type==='date'?null:e.max??'',step:e.step??'',maxLength:e.maxLength??-1,
  peers:peers.map(p=>({type:p.type,value:p.type==='radio'?p.value:null,disabled:p.disabled,visible:!!p.getClientRects().length}))};
}
export async function readFairyField(target){
 const value=await target.handle.evaluate(e=>e.type==='radio'?[...e.ownerDocument.getElementsByName(e.name)].filter(p=>p.checked).map(p=>p.value):e.value);
 require(typeof value==='string'||Array.isArray(value)&&value.length<=1);
 const raw=Array.isArray(value)?value[0]??'':value;
 const text=target.fairyField.mode==='radio'&&raw?target.fairyField.options.find(o=>o.value===raw)?.label:raw;
 require(typeof text==='string');const code=target.fairyField.search?await readFairySearchCode(target):null;
 return {value:text,hash:fairyHash(JSON.stringify(code===null?text:{text,code})),empty:text===''&&(code===null||code==='')};
}
export async function verifyFairyField(target){
 require(await target.handle.evaluate(e=>e.isConnected)&&JSON.stringify(await target.handle.evaluate(describe))===JSON.stringify(target.fairyDom));
}
export async function captureFairyFields(page){
 if(new URL(page.url()).origin!==FAIRY_ORIGIN||!/^\/application\/application-forms\//.test(new URL(page.url()).pathname))return null;
 const target=fairyTarget(page.url()),form=await readFairyForm(page,target),fields=[],targets=new Map(),descriptors=[],unread=new Set();
 const handles=await page.locator('input[name],textarea[name]').elementHandles(),seen=new Set();
 require(handles.length<=256,'PC_FORM_TOO_LARGE');
 try{
  for(const handle of handles){
   const dom=await handle.evaluate(describe),binding=fairyBinding(form,dom.name);
   if(!binding||dom.type==='hidden'||dom.disabled||dom.readonly&&!binding.search||!await handle.isVisible())continue;
   if(seen.has(dom.name))continue;seen.add(dom.name);
   if(sensitive.test(binding.label)){unread.add('SENSITIVE_CONTROL');continue;}
   if(binding.mode==='file'||binding.mode==='search'&&!binding.search){unread.add(binding.mode==='search'?'FAIRY_SEARCH_REQUIRES_REVIEW':'FAIRY_UPLOAD_REQUIRES_REVIEW');continue;}
   if(binding.mode==='radio'&&(dom.peers.some(p=>p.type!=='radio'||p.disabled||!p.visible)||
    JSON.stringify(dom.peers.map(p=>p.value))!==JSON.stringify(binding.options.map(o=>o.value)))){unread.add('RADIO_REQUIRES_REVIEW');continue;}
   if(binding.mode!=='radio'&&!((binding.mode==='date'&&dom.type==='date')||(binding.mode==='number'&&dom.type==='number')||
    (binding.mode==='search'&&binding.search&&dom.type==='text'&&dom.readonly)||
    (binding.mode==='text'&&(dom.tag==='TEXTAREA'||['text','email','tel','url'].includes(dom.type))))){unread.add('CONTROL_REQUIRES_PROFILE_MAPPING');continue;}
   const ref='fairy'+fairyHash(dom.name).slice(0,24);
   if(binding.mode==='radio'&&binding.options.some(o=>o.label.length>500)){unread.add('RADIO_REQUIRES_REVIEW');continue;}
   const field={ref,kind:binding.mode==='radio'?'RADIO':'TEXT',label:binding.label,required:binding.required,maxLength:binding.mode==='radio'?null:binding.maxLength,lengthUnit:binding.mode==='radio'||binding.maxLength===null?null:'UTF16',
    filePurpose:null,accept:[],maxBytes:null,options:binding.mode==='radio'?binding.options.map((o,i)=>({ref:'o'+i,label:o.label,disabled:false})):[],controlType:binding.mode==='radio'?null:dom.tag==='TEXTAREA'?'TEXTAREA':'INPUT'};
   const t={handle,frame:page.mainFrame(),url:page.url(),field,meta:{platformBinding:{platform:'fairy',name:dom.name}},fairyField:binding,fairyDom:dom};
   t.state=await readFairyField(t);fields.push(field);targets.set(ref,t);descriptors.push({fairy:binding,dom});
  }
  const repeat=await captureFairyRepeat(page,form);
  const uploads=await captureFairyUploads(page,form);fields.push(...uploads.fields);for(const [ref,t] of uploads.targets)targets.set(ref,t);descriptors.push(...uploads.descriptors);for(const r of uploads.unreadReasons)unread.add(r);
  return {...repeat,fields,targets,descriptors:[...descriptors,...repeat.descriptors],unreadReasons:[...unread]};
 }catch(error){await Promise.all(handles.map(h=>h.dispose()));throw error;}
 finally{await Promise.all(handles.filter(h=>![...targets.values()].some(t=>t.handle===h)).map(h=>h.dispose().catch(()=>{})));}
}

export function repeatDescription(button,group){
 const box=button.parentElement?.parentElement;
 if(!box||button.type!=='button'||button.disabled||button.textContent.trim()!=='추가하기'||button.formAction&&button.hasAttribute('formaction'))return null;
 const titles=[...box.querySelectorAll('div')].filter(e=>e.childElementCount===0&&e.textContent.trim()===group.title);
 const add=[...box.querySelectorAll('button')].filter(b=>b.textContent.trim()==='추가하기');
 if(titles.length!==1||add.length!==1||add[0]!==button)return null;
 const names=[...box.querySelectorAll('input[name],textarea[name]')].map(e=>e.name).filter(n=>!n.startsWith('fileCount.'));
 if(names.some(n=>!n.startsWith(group.formId+'.')))return null;
 const rows=[...new Set(names.map(n=>Number(n.split('.')[1])))].sort((a,b)=>a-b);
 if(rows.some((r,i)=>r!==i)||rows.length>=group.limitAppendCount)return null;
 return {groupId:group.formId,title:group.title,count:rows.length};
}
async function captureFairyRepeat(page,form){
 const controls=[],controlTargets=new Map(),descriptors=[],handles=await page.getByRole('button',{name:'추가하기',exact:true}).elementHandles();
 try{
  for(const handle of handles){
   if(!await handle.isVisible())continue;
   const matches=[];
   // 학위논문처럼 아직 중앙 자료·첨부 계약이 없는 영역의 새 행은 자동 추가 대상으로 광고하지 않는다.
   for(const group of fairyGroups(form).filter(g=>fairyScope(g)!=='기타'&&(fairyScope(g)!=='학력'||['고등학교','대학교','대학원'].includes(g.title)))){const d=await handle.evaluate(repeatDescription,group);if(d)matches.push({group,d});}
   if(matches.length!==1)continue;
   const {group,d}=matches[0],ref='fairyAdd'+fairyHash(group.formId).slice(0,24);
   require(!controlTargets.has(ref));
   const scope=fairyScope(group);
   const meta={type:'button',disabled:false,formAction:null,formMethod:null,label:scope+(scope==='학력'?' '+group.title:'')+' 추가'};
   controls.push({ref,action:'ADD_ROW',label:meta.label});descriptors.push({button:ref,fairyRepeat:d});
   controlTargets.set(ref,{handle,meta,frame:page.mainFrame(),url:page.url(),fairyRepeat:{group,description:d}});
  }
  return {controls,controlTargets,descriptors};
 }catch(e){await Promise.all(handles.map(h=>h.dispose()));throw e;}
 finally{await Promise.all(handles.filter(h=>![...controlTargets.values()].some(t=>t.handle===h)).map(h=>h.dispose().catch(()=>{})));}
}
export async function verifyFairyRepeat(target){
 require(await target.handle.evaluate(e=>e.isConnected)&&
  JSON.stringify(await target.handle.evaluate(repeatDescription,target.fairyRepeat.group))===JSON.stringify(target.fairyRepeat.description),'PC_INPUT_CONTROL_CHANGED');
}

export function validateFairyText(binding,text){
 require(typeof text==='string'&&!text.includes('\r'),'PC_FAIRY_VALUE_INVALID');
 require((binding.minLength===null||text.length>=binding.minLength)&&(binding.maxLength===null||text.length<=binding.maxLength),'PC_ANSWER_LENGTH_EXCEEDED');
 if(binding.mode==='radio')require(binding.options.filter(o=>o.label===text).length===1,'PC_INPUT_OPTION_REQUIRES_REVIEW');
 if(binding.mode==='date')require(/^\d{4}-\d{2}-\d{2}$/.test(text)&&!Number.isNaN(Date.parse(text))&&new Date(text).toISOString().slice(0,10)===text&&
  (binding.min==null||text>=binding.min)&&(binding.max==null||text<=binding.max),'PC_INPUT_DATE_INVALID');
 if(binding.mode==='number')require(/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(text)&&Number.isFinite(Number(text))&&
  (binding.min==null||Number(text)>=Number(binding.min))&&(binding.max==null||Number(text)<=Number(binding.max)),'PC_INPUT_NUMBER_INVALID');
}
export async function applyFairyField(page,target,text,check){
 await verifyFairyField(target);validateFairyText(target.fairyField,text);
 if((await readFairyField(target)).value===text)return;
 await check();
 if(target.fairyField.search){await applyFairySearch(page,target,text,check);}
 else if(target.fairyField.mode==='radio'){
  const option=target.fairyField.options.find(o=>o.label===text),members=await page.locator('input[type="radio"]').elementHandles();
  try{const matched=[];for(const h of members)if(await h.evaluate((e,b)=>e.name===b.name&&e.value===b.value,{name:target.fairyField.name,value:option.value}))matched.push(h);
   require(matched.length===1);await matched[0].check({timeout:5000});
  }finally{await Promise.all(members.map(h=>h.dispose()));}
 }else{await target.handle.fill(text,{timeout:5000});await target.handle.press('Tab');}
 require((await readFairyField(target)).value===text,'PC_EXACT_FILL_MISMATCH');
 // 날짜 순서와 소수 간격 등 브라우저 제한도 충족해야 저장 후보가 된다.
 require(await target.handle.evaluate(e=>e.validity.valid),'PC_INPUT_VALUE_INVALID');
}
