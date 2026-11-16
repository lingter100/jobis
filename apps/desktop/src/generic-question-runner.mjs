import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { AgentError } from './agent-client.mjs';
import { captureGenericActionPage, assertGenericSnapshot } from './generic-action-observer.mjs';
import { genericDigest, genericOrigin, genericRequire } from './generic-action-policy.mjs';
import { inputAuthenticationRequired } from './input-authentication.mjs';
import { assertQuestionNavigation } from './generic-question-policy.mjs';

/** 모델에는 입력된 답변·선택값·쿠키·파일을 보내지 않는다. 관찰된 라벨과 제약만 전달한다. */
export function questionModelObservation(snapshot, history = [], names = new Map()) {
  return {schema_version:'generic-question-model-observation.v1',history:history.slice(-20),
    elements:snapshot.observation.elements.map(e=>({ref:e.ref,tag:e.tag,role:e.role,name:(names.get(e.ref)??e.name).slice(0,1000),context:e.context,type:e.type,
      required:e.required,readonly:e.readonly,disabled:e.disabled,options:e.options.map(o=>o.label),
      accept:e.accept,multiple:e.multiple,limits:e.limits}))};
}

/** 모델이 반환한 원문을 쓰지 않는다. 현재 DOM의 연결된 label/ARIA를 다시 읽는다. */
export function exactQuestionText(element) {
  const root=element.getRootNode(),doc=element.ownerDocument;
  const text=node=>{
    if(!node)return '';
    const copy=node.cloneNode(true);
    copy.querySelectorAll('input,textarea,select,[contenteditable],script,style,[role="listbox"],[role="option"],datalist,output,[role="status"],[hidden],[aria-hidden="true"]').forEach(node=>node.remove());
    return (copy.innerText??copy.textContent??'').trim();
  };
  const named=attribute=>(element.getAttribute(attribute)??'').split(/\s+/).filter(Boolean)
    .map(id=>text(root.getElementById?.(id)??doc.getElementById(id))).filter(Boolean);
  let base=named('aria-labelledby').join('\n')||element.getAttribute('aria-label')?.trim()||
    [...(element.labels??[])].map(text).filter(Boolean).join('\n')||element.getAttribute('placeholder')?.trim()||element.getAttribute('title')?.trim()||'';
  if(!base){
    // 사이트 이름·CSS 클래스 대신, 정확히 이 입력칸 하나를 감싼 작은 DOM 구역만 연결한다.
    const controls='input:not([type="hidden"]),textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="combobox"]';
    let parent=element.parentElement;
    for(let depth=0;parent&&depth<4;depth++,parent=parent.parentElement){
      if(['FORM','BODY','HTML','MAIN'].includes(parent.tagName))break;
      const fields=[...parent.querySelectorAll(controls)];
      if(fields.length!==1||fields[0]!==element)break;
      const copy=parent.cloneNode(true);
      const originals=[...parent.querySelectorAll('*')],copies=[...copy.querySelectorAll('*')];
      originals.forEach((node,index)=>{const style=doc.defaultView.getComputedStyle(node);
        if(style.display==='none'||['hidden','collapse'].includes(style.visibility)||style.opacity==='0')copies[index].remove();});
      copy.querySelectorAll(controls+',button,a,[role="button"],summary,script,style,output,[role="status"],[role="listbox"],[role="option"],[hidden],[aria-hidden="true"]').forEach(node=>node.remove());
      // 칸 바로 옆의 글자 수 표시('0/500', '0 / 500자')는 문항이 아니다. 그 줄을 빼고, 남는 글이 없으면 한 단계 더 바깥에서 문항을 찾는다
      // (2026-11-16 그리팅 자소서 칸: 문항 대신 '0/500'이 이름으로 잡혀 모델이 문항으로 고르지 못했다).
      // 복사본은 화면에 붙어 있지 않아 줄바꿈이 없으므로, 글자 수 표시만 담은 요소를 통째로 뺀다.
      copy.querySelectorAll('*').forEach(node=>{if(/^\s*[\d,]+\s*\/\s*[\d,]+\s*(?:자|bytes?|바이트)?\s*$/i.test(node.textContent??''))node.remove();});
      const value=(copy.innerText??copy.textContent??'').trim();
      if(value&&value.length<=4000){base=value;break;}
      if(value.length>4000)break;
    }
  }
  // 연결된 설명에 본문·분량 안내가 있는 경우에도 정해진 DOM 문자열만 보존한다.
  return [base,...named('aria-describedby').filter(value=>value!==base&&!base.includes(value))].filter(Boolean).join('\n');
}

/** 브라우저 안에서 실행: 이 칸 하나만 감싼 구역에 보이는 글자 수 표시('0/500')의 상한을 읽는다. 없으면 null. */
export function displayedCounterLimit(element) {
  const controls='input:not([type="hidden"]),textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="combobox"]';
  let parent=element.parentElement;
  for(let depth=0;parent&&depth<4;depth++,parent=parent.parentElement){
    if(parent.querySelectorAll(controls).length!==1)break;
    for(const node of parent.querySelectorAll('*')){
      const match=/^\s*[\d,]+\s*\/\s*([\d,]+)\s*(자|bytes?|바이트)?\s*$/i.exec(node.textContent??'');
      if(match)return {unit:/byte|바이트/i.test(match[2]??'')?'UTF8_BYTE':'UTF16',max:Number(match[1].replaceAll(',','')),basis:'displayed'};
    }
  }
  return null;
}

function resultValid(result,snapshot) {
  const suggestion=result?.suggestion;
  genericRequire(suggestion&&Object.keys(suggestion).sort().join(',')==='next_action,question_refs'&&
    Array.isArray(suggestion.question_refs)&&suggestion.question_refs.length<=100&&
    new Set(suggestion.question_refs).size===suggestion.question_refs.length&&
    suggestion.question_refs.every(ref=>typeof ref==='string'&&snapshot.targets.has(ref))&&
    typeof result.modelRef==='string'&&result.modelRef.length>0&&result.modelRef.length<=200,'PC_QUESTION_MODEL_RESPONSE_INVALID');
  const action=suggestion.next_action;
  genericRequire(action&&Object.keys(action).sort().join(',')==='action,element_ref'&&
    ['click','done','needs_user_input'].includes(action.action)&&
    (action.action==='click'?typeof action.element_ref==='string'&&snapshot.targets.has(action.element_ref):action.element_ref===null),
    'PC_QUESTION_MODEL_RESPONSE_INVALID');
  for(const ref of suggestion.question_refs){const m=snapshot.targets.get(ref).meta;
    genericRequire(!m.disabled&&(m.tag==='textarea'||m.role==='textbox'||m.tag==='input'&&['','text'].includes(m.type)),
      'PC_QUESTION_MODEL_TARGET_INVALID');}
  return suggestion;
}

async function stableSnapshot(page,context,signal) {
  const until=Date.now()+5000;let prior=null,since=0;
  while(Date.now()<until){signal.throwIfAborted();let snapshot;
    try{snapshot=await captureGenericActionPage(page,context);}catch(error){if(error.message!=='PC_GENERIC_OBSERVATION_EMPTY')throw error;}
    if(snapshot){const revision=snapshot.observation.pageRevision;
      if(revision===prior&&Date.now()-since>=150)return snapshot;
      if(prior!==revision){prior=revision;since=Date.now();}await snapshot.close();}
    await wait(50,undefined,{signal});
  }
  throw new AgentError('PC_QUESTION_PAGE_UNREADABLE');
}

/** 실행기/네트워크 경계는 PC가 소유하고 모델은 현재 ref의 문항 판별·읽기 탐색만 제안한다. */
export async function runGenericQuestionTask({job,device,session,transport,assertCurrent,signal,
  allowLoopbackForTest=false,maxSteps=16,onPhase=(_phase)=>{},capture=stableSnapshot,authenticate,interactionCheckpoint}) {
  genericRequire(job.adapterId==='generic-question.v1'&&job.ownerId===device.ownerId&&typeof assertCurrent==='function'&&
    session?.audit?.readOnly===true&&session.audit.allowedWriteRequests===0,'PC_QUESTION_CONTEXT_REQUIRED');
  genericRequire(Number.isInteger(maxSteps)&&maxSteps>=1&&maxSteps<=20,'PC_QUESTION_LIMIT_INVALID');
  const started=Date.now(),origin=genericOrigin(job.applicationUrl,allowLoopbackForTest),pages=[],history=[],reasons=new Set();
  const context={allowedOrigin:origin,ownerId:device.ownerId,jobId:job.jobId,siteSessionId:randomUUID(),assertCurrent,
    allowLoopbackForTest,includeDisabled:true};
  const seen=new Set(),clicked=new Set();let snapshot,modelRef='',finished=false,authAttempts=0,resumeTarget=job.applicationUrl,staleRetries=0;
  const collectAudit=()=>{for(const reason of session.audit.unreadReasons??[])reasons.add(reason.replace(/^PC_/,''));
    genericRequire(session.audit.allowedWriteRequests===0,'PC_QUESTION_WRITE_DETECTED');};
  const phase=value=>{try{onPhase(value);}catch{/* 화면 갱신은 수집 결과에 영향을 주지 않는다. */}};
  const handoff=async()=>{
    if(!interactionCheckpoint)return false;
    const result=await interactionCheckpoint({signal,assertCurrent,beforeYield:async()=>{await snapshot?.close();snapshot=null;},
      afterReturn:async()=>{await assertCurrent();collectAudit();
        genericRequire(new URL(session.page.url()).origin===origin,'PC_QUESTION_ORIGIN_CHANGED');
        seen.clear();history.push('User inspected or changed the current page. Reobserve current labels; do not reuse previous refs.');
        return {resumeAllowed:true};}});
    return result?.yielded===true;
  };
  try {
    for(let step=0;step<maxSteps;step++){
      let clickStarted=false,observedKey=null;
      const previousReasons=new Set(reasons);
      try{
      signal.throwIfAborted();await assertCurrent();phase('observing');
      await handoff();
      if(await inputAuthenticationRequired(session.page,origin)){
        if(typeof authenticate!=='function'||authAttempts++>=1){reasons.add('LOGIN_REQUIRED');break;}
        phase('authentication');collectAudit();session=await authenticate({loginUrl:session.page.url(),applicationUrl:resumeTarget});
        genericRequire(session?.audit?.readOnly===true,'PC_QUESTION_CONTEXT_REQUIRED');seen.clear();continue;
      }
      snapshot=await capture(session.page,context,signal);
      for(const reason of snapshot.observation.unreadReasons)reasons.add(reason);
      const key=snapshot.observation.pageRevision;
      observedKey=key;
      if(seen.has(key)){reasons.add('NAVIGATION_NO_PROGRESS');break;}
      seen.add(key);phase('thinking');
      const names=new Map();
      for(const [ref,target]of snapshot.targets){const m=target.meta;
        if(['input','textarea','select'].includes(m.tag)||m.role==='textbox')names.set(ref,await target.handle.evaluate(exactQuestionText));}
      if(snapshot.observation.elements.some(e=>(e.tag==='textarea'||e.role==='textbox')&&!(names.get(e.ref)??e.name).trim()))reasons.add('UNLABELED_FIELDS');
      const response=await transport.suggest(device,job,{pageOrigin:origin,observation:questionModelObservation(snapshot,history,names)},signal);
      if(await handoff()){step--;continue;}
      const suggestion=resultValid(response,snapshot);
      await assertGenericSnapshot(session.page,snapshot);await assertCurrent();
      if(modelRef&&modelRef!==response.modelRef){reasons.add('MODEL_CHANGED');break;}modelRef=response.modelRef;
      const questions=[];
      for(const ref of suggestion.question_refs){
        if(pages.reduce((sum,p)=>sum+p.questions.length,0)+questions.length>=300){reasons.add('QUESTION_COUNT_LIMIT');break;}
        const target=snapshot.targets.get(ref);await assertGenericSnapshot(session.page,snapshot,target);
        const text=await target.handle.evaluate(exactQuestionText);
        if(!text||text.length>20000){reasons.add('QUESTION_TEXT_UNREADABLE');continue;}
        if(text.length>1000||target.meta.context.length>500)reasons.add('MODEL_LABEL_TRUNCATED');
        const counter=target.meta.limits.length?null:await target.handle.evaluate(displayedCounterLimit);
        const validLimits=[...target.meta.limits,...(counter?[counter]:[])].filter(limit=>Number.isSafeInteger(limit.max)&&limit.max>=0&&limit.max<=1000000);
        if(validLimits.some(limit=>!['UTF16','UTF8_BYTE','UNSUPPORTED_WORD'].includes(limit.unit)))reasons.add('QUESTION_LENGTH_UNIT_UNSUPPORTED');
        const limits=validLimits.filter(limit=>['UTF16','UTF8_BYTE','UNSUPPORTED_WORD'].includes(limit.unit));
        const units=new Set(limits.map(limit=>limit.unit));
        if(units.size>1)reasons.add('QUESTION_LENGTH_CONFLICT');
        const lengthUnit=units.size===1?[...units][0]:null;
        const required=target.meta.required===true?true:await target.handle.evaluate(element=>element.getAttribute('aria-required')==='false'?false:null);
        questions.push({fieldRef:ref,text,maxLength:lengthUnit?Math.min(...limits.map(limit=>limit.max)):null,lengthUnit,required});
      }
      // 모델을 기다리는 동안 DOM이 바뀌면 해당 페이지의 부분 선택도 확정하지 않는다.
      await assertGenericSnapshot(session.page,snapshot);await assertCurrent();
      const rememberPage=()=>{if(!pages.some(p=>p.pageHash===key&&p.pageUrl===snapshot.pageUrl))pages.push({pageUrl:snapshot.pageUrl,pageHash:key,questions});};
      if(suggestion.next_action.action!=='click'){
        rememberPage();
        if(suggestion.next_action.action==='needs_user_input')reasons.add('USER_ACTION_REQUIRED');
        finished=true;break;
      }
      const target=snapshot.targets.get(suggestion.next_action.element_ref),clickKey=genericDigest({key,ref:target.element.ref});
      if(clicked.has(clickKey)){reasons.add('NAVIGATION_NO_PROGRESS');break;}
      resumeTarget=assertQuestionNavigation(target,origin)??snapshot.pageUrl;await assertGenericSnapshot(session.page,snapshot,target);await assertCurrent();
      rememberPage();
      clicked.add(clickKey);history.push(JSON.stringify({action:'click',name:target.meta.name.slice(0,800),result:'read_navigation'}));
      phase('observing');clickStarted=true;await target.handle.click({timeout:5000,noWaitAfter:true});
      await snapshot.close();snapshot=null;
      await session.page.waitForLoadState('domcontentloaded',{timeout:5000}).catch(()=>{});
      await wait(150,undefined,{signal});
      }catch(error){
        // 아직 클릭하지 않은 읽기 제안만 최대 두 번 새 관찰로 버린다. 이전 ref를 재사용하지 않는다.
        if(!clickStarted&&['PC_GENERIC_PAGE_CHANGED','PC_GENERIC_ELEMENT_CHANGED'].includes(error?.message)&&staleRetries<2){
          staleRetries++;if(observedKey)seen.delete(observedKey);
          await snapshot?.close();snapshot=null;reasons.clear();for(const reason of previousReasons)reasons.add(reason);
          step--;continue;
        }
        throw error;
      }
    }
    if(!finished&&seen.size>=maxSteps)reasons.add('EXPLORATION_LIMIT_REACHED');
  } catch(error) {
    if(signal.aborted||/PC_APP_|PC_SESSION_OWNER|PC_JOB_CANCELLED|PC_INPUT_SESSION_EXPIRED/.test(error?.message??''))throw error;
    const code=error?.message??'';reasons.add(/^(?:PC_|QUESTION_|WEB_ACTION_|MATERIAL_)[A-Z_]{1,75}$/.test(code)?code:'QUESTION_COLLECTION_INTERRUPTED');
  } finally {await snapshot?.close();}
  collectAudit();
  phase('reading_back');
  return {contractVersion:'generic-question-collection.v1',requestId:job.requestId,applicationUrl:job.applicationUrl,
    observedAt:new Date().toISOString(),durationMs:Date.now()-started,coverage:'observed_pages_only',pages,
    unreadReasons:[...reasons],modelRef:modelRef||'unavailable'};
}
