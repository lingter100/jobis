import {createHash} from 'node:crypto';
export const FAIRY_ORIGIN='https://kimm.fairy.im';
export const FAIRY_API='https://app.fairy.im';
export const FAIRY_ADAPTER='fairy-step.v1';
export const fairyHash=value=>createHash('sha256').update(value).digest('hex');
const require=(ok,code='PC_FAIRY_FORM_CHANGED')=>{if(!ok)throw Error(code);};

/** 현재 검증한 회사의 작성 단계만 허용한다. 제출 화면과 임의 API를 받지 않는다. */
export function fairyTarget(value){
 const u=new URL(value),m=/^\/application\/application-forms\/([1-9][0-9]{0,9})$/.exec(u.pathname);
 require(u.origin===FAIRY_ORIGIN&&!u.username&&!u.password&&!u.hash&&m&&
  [...u.searchParams.keys()].join()==='page'&&/^(?:0|[1-9]|1[0-9])$/.test(u.searchParams.get('page')),'PC_FAIRY_TARGET_INVALID');
 const step=u.searchParams.get('page');
 return {pageUrl:u.href,project:m[1],step,sectorId:String(Number(step)+1),apiUrl:`${FAIRY_API}/api/project/${m[1]}/${step}/forms`};
}

function assertFairyReadTarget(page,target){
 const current=new URL(page.url());
 if(current.origin===FAIRY_ORIGIN&&/(?:^|\/)(?:login|log-in|signin|sign-in|auth|authentication)(?:[/._-]|$)/i.test(current.pathname))
  throw Error('PC_LOGIN_REQUIRED');
 require(page.url()===target.pageUrl&&JSON.stringify(fairyTarget(page.url()))===JSON.stringify(target));
}

async function withinReadDeadline(promise,deadline){
 let timer;
 try{return await Promise.race([promise,new Promise((_,reject)=>{
  timer=setTimeout(()=>reject(Error('PC_FAIRY_READ_TIMEOUT')),Math.max(1,deadline-Date.now()));
 })]);}finally{clearTimeout(timer);}
}

/** 공개 클라이언트의 정상 읽기 계약을 사용한다. 인증값은 페이지 안에서만 사용한다. */
export async function readFairyForm(page,target,index=Number(target.step)){
 require(Number.isSafeInteger(index)&&index>=0&&index<20);
 const deadline=Date.now()+15000;let result;
 for(let attempt=0;attempt<3;attempt++){
  assertFairyReadTarget(page,target);
  try{
   result=await withinReadDeadline(page.evaluate(async({url,pageUrl,timeout})=>{
    if(location.href!==pageUrl)throw Error('PC_FAIRY_FORM_CHANGED');
    const get=key=>{try{return JSON.parse(sessionStorage.getItem(key)||'""');}catch{return '';}};
    const token=get('access_token'),workspace=get('workspace');
    if(typeof token!=='string'||!token||typeof workspace!=='string'||!workspace)throw Error('PC_LOGIN_REQUIRED');
    const r=await fetch(url,{method:'GET',headers:{Authorization:'Bearer '+token,workspace},redirect:'error',signal:AbortSignal.timeout(timeout)});
    if(!r.ok)throw Error([401,403].includes(r.status)?'PC_LOGIN_REQUIRED':'PC_FAIRY_READ_FAILED');
    const text=await r.text();if(text.length>4000000)throw Error('PC_FAIRY_FORM_TOO_LARGE');return JSON.parse(text);
   },{url:`${FAIRY_API}/api/project/${target.project}/${index}/forms`,pageUrl:target.pageUrl,
    timeout:Math.max(1,deadline-Date.now())}),deadline);
   assertFairyReadTarget(page,target);break;
  }catch(error){
   assertFairyReadTarget(page,target);
   // GET만 재조회한다. 인증·응답·파싱 실패나 단순 연결 오류에는 재시도하지 않는다.
   if(!/^(?:page\.evaluate:\s*)?Execution context was destroyed, most likely because of a navigation\.?\s*$/.test(error?.message??''))throw error;
   if(attempt===2||Date.now()>=deadline)throw Error('PC_FAIRY_READ_NAVIGATION_UNSTABLE');
   await withinReadDeadline(page.waitForLoadState('domcontentloaded',{timeout:Math.max(1,deadline-Date.now())}),deadline);
  }
 }
 require(result&&result.isSubmitted===false&&Array.isArray(result.pages)&&result.pages.length<=20&&
  result.pages.some(p=>p.page_idx===index)&&Array.isArray(result.forms)&&result.forms.length<=20&&
  result.values&&typeof result.values==='object'&&!Array.isArray(result.values),'PC_FAIRY_NOT_EDITABLE');
 fairyGroups(result);return result;
}

export function fairyGroups(form){
 const result=[];
 for(const parent of form.forms){
  require(Array.isArray(parent.subCtgs)&&parent.subCtgs.length<=100);
  for(const g of parent.subCtgs){
   require(/^[a-z_]+_[1-9][0-9]*$/.test(g.formId)&&typeof g.title==='string'&&g.title.length<1000&&
    Array.isArray(g.sections)&&g.sections.length<=100&&Number.isInteger(g.limitAppendCount)&&g.limitAppendCount>=1&&g.limitAppendCount<=100);
   result.push({...g,ctgCode:parent.code});
  }
 }
 require(new Set(result.map(g=>g.formId)).size===result.length&&result.length<=100);return result;
}

/** 실제 항목 ID와 입력 이름을 대조한다. 공고별 번호는 코드에 넣지 않는다. */
export function fairyBinding(form,name){
 const m=/^([a-z_]+_[1-9][0-9]*)\.(0|[1-9][0-9]?)\.sections\.(0|[1-9][0-9]?)(?:\.options\.(0|[1-9][0-9]?)\.conditionalItems\.(0|[1-9][0-9]?))?\.value(?:\.(start_date|end_date))?$/.exec(name);
 if(!m)return null;
 const group=fairyGroups(form).find(g=>g.formId===m[1]);if(!group)return null;
 let section=group.sections[Number(m[3])];if(!section)return null;
 const conditional=m[4]!==undefined;
 if(conditional)section=section.options?.[Number(m[4])]?.conditionalItems?.[Number(m[5])];
 if(!section||typeof section.title!=='string')return null;
 const mode=section.formType==='radioGroup'?'radio':section.formType==='date'||section.formType==='dateRange'?'date':
  ['textField','textArea'].includes(section.formType)?section.attrs?.textFieldProps?.type==='number'?'number':'text':
  ['organizations','majors','certificates','languageTests'].includes(section.formType)?'search':section.formType==='file'?'file':null;
 if(!mode||section.formType==='dateRange'&&!m[6]||section.formType!=='dateRange'&&m[6])return null;
 const scope=fairyScope(group);
 const options=mode==='radio'?(section.options||[]).map(o=>({label:o.label,value:o.value})):[];
 if(mode==='radio'&&(!options.length||options.length>100||options.some(o=>typeof o.label!=='string'||typeof o.value!=='string')))return null;
 const number=value=>value==null||value===''?null:Number(value);
 const minLength=number(section.rules?.minLength?.value),maxLength=number(section.rules?.maxLength?.value);
 if([minLength,maxLength].some(v=>v!==null&&(!Number.isSafeInteger(v)||v<0||v>100000)))return null;
 return {name,path:name.split('.'),groupId:group.formId,row:Number(m[2]),section:Number(m[3]),sectionId:section.id,scope,
  mode,conditional,groupTitle:group.title,label:`${scope} ${group.title} ${Number(m[2])+1}행 ${section.title}${m[6]==='start_date'?' 시작일':m[6]==='end_date'?' 종료일':''}`,
  required:section.isRequired===true,minLength,maxLength,options,min:section.rules?.min?.value??null,max:section.rules?.max?.value??null,
  ...(mode==='file'&&section.code==='attach_file'&&group.code==='certificate'&&group.sections.some(s=>s.formType==='certificates')?{filePurpose:'CERTIFICATE'}:{}),
  ...(mode==='file'&&section.code==='attach_file'&&group.sections.some(s=>s.formType==='languageTests')&&
    !group.sections.some(s=>s.formType==='certificates')?{filePurpose:'LANGUAGE_TEST'}:{}),
  ...(section.formType==='organizations'&&section.code==='organization_name'?{search:{route:section.code,codeKey:'organizations_code',dialog:'기관 선택'}}:
    section.formType==='majors'&&section.code==='major'?{search:{route:section.code,codeKey:'majors_code',dialog:'전공 선택'}}:
    section.formType==='certificates'&&section.code==='certificate_name'?{search:{route:section.code,codeKey:'certificates_code',dialog:'자격증 선택'}}:
    section.formType==='languageTests'&&section.code==='certificate_name'?{search:{route:section.code,codeKey:'languageTests_code',dialog:'자격증 선택'}}:{})};
}
export const fairyScope=group=>group.ctgCode==='school'?'학력':group.ctgCode==='career'?'경력':group.code==='training_institute'?'교육':group.code==='experience'?'활동':group.code==='language_tests'||group.sections?.some(s=>s.formType==='languageTests')?'어학':group.code==='certificate'?'자격증':'기타';

export function fairyAt(value,path){let node=value;for(const key of path){if(node==null||!Object.hasOwn(node,key))return undefined;node=node[key];}return node;}
export function fairySet(value,path,next){let node=value;for(const key of path.slice(0,-1)){require(node&&Object.hasOwn(node,key));node=node[key];}require(node&&Object.hasOwn(node,path.at(-1)));node[path.at(-1)]=next;}
export function fairyPrincipal(form){
 const emails=[];
 for(const rows of Object.values(form.values))for(const row of rows||[])for(const s of row.sections||[])
  if(/^(이메일|이메일주소|E-?mail)$/i.test(s.title.replace(/\s/g,''))&&typeof s.value==='string'&&/^[^\s@]+@[^\s@]+$/.test(s.value))emails.push(s.value);
 require(emails.length===1,'PC_FAIRY_PRINCIPAL_UNCONFIRMED');return fairyHash(JSON.stringify(emails));
}

export async function readFairyState(page,target){
 const form=await readFairyForm(page,target),principal=Number(target.step)===0?form:await readFairyForm(page,target,0);
 return {form,principalSha256:fairyPrincipal(principal)};
}
