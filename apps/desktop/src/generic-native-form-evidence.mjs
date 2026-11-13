import {genericHash,genericPlanDigest,genericRequire} from './generic-action-policy.mjs';
import {randomUUID} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';

const bindings=new WeakMap();
async function bridge(page){
  if(bindings.has(page))return bindings.get(page);
  const result={name:'__jobis_native_'+randomUUID().replaceAll('-',''),rows:new Map()};
  await page.exposeBinding(result.name,(source,{token,proof,diagnostic})=>{const row=result.rows.get(token);
    if(row&&source.frame===row.frame){row.latest=proof;row.received=true;row.diagnostic=diagnostic;}});
  bindings.set(page,result);return result;
}

export const nativeFormText=value=>String(value).replace(/\r\n|\r|\n/g,'\r\n');

/** 실제 브라우저의 native 제출만 묶는다. 원문은 메모리에만 보관하고 외부 증명에는 hash만 쓴다. */
export async function captureNativeDraftForm(target){
  if(target.meta.type!=='submit'||!['button','input'].includes(target.meta.tag))return null;
  const channel=await bridge(target.frame.page()),token=randomUUID(),record={frame:target.frame,received:false};channel.rows.set(token,record);
  let handle;
  try{handle=await target.handle.evaluateHandle(async(button,{binding,token})=>{
    const form=button.form;if(!form)return null;
    const normalize=value=>String(value).replace(/\r\n|\r|\n/g,'\r\n');
    const securityControl=control=>control.type!=='file'&&(control.type==='password'||
      /(?:^|\s)(?:current-password|new-password|one-time-code)(?:\s|$)/i.test(control.autocomplete??'')||
      /password|passwd|(?:^|[_-])(?:pwd|otp|pin)(?:$|[_-])|captcha|verification\s*code|security\s*code|(?:access|refresh)[_-]?token|client[_-]?secret|비밀번호|인증\s*(?:번호|코드)|보안\s*문자/i.test(
        [control.name,control.id,control.getAttribute('aria-label'),...[...(control.labels??[])].map(label=>label.textContent)].join(' ')));
    // 성공 controls의 보안 입력은 원문을 읽기 전에 거절한다. CSRF 같은 기존 숨김 메타데이터는 이력 자료가 아니다.
    if([...form.elements].some(control=>control.name&&!control.matches(':disabled')&&securityControl(control)))
      throw Error('PC_GENERIC_NATIVE_FORM_AUTH_BLOCKED');
    const files=new WeakMap();
    const digest=async file=>({kind:'file',name:file.name,mimeType:file.type,sizeBytes:file.size,
      sha256:[...new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()))].map(x=>x.toString(16).padStart(2,'0')).join('')});
    const properties=()=>({action:button.hasAttribute('formaction')?button.formAction:form.action,
      method:(button.hasAttribute('formmethod')?button.formMethod:form.method).toUpperCase(),
      enctype:button.hasAttribute('formenctype')?button.formEnctype:form.enctype,
      target:button.hasAttribute('formtarget')?button.formTarget:form.target,
      submitter:{tag:button.tagName,type:button.type,name:button.name,value:button.value,text:button.textContent,
        labelledTexts:(button.getAttribute('aria-labelledby')??'').split(/\s+/).filter(Boolean).map(id=>
          (button.getRootNode().getElementById?.(id)??button.ownerDocument.getElementById(id))?.textContent??null),
        disabled:button.matches(':disabled')},formAttributes:['action','method','enctype','target','id'].map(name=>form.getAttribute(name)),
      submitterAttributes:['form','formaction','formmethod','formenctype','formtarget','name','value','aria-label','aria-labelledby','title'].map(name=>button.getAttribute(name))});
    let fileBytes=0,fileCount=0;
    for(const control of [...form.elements])if(control.type==='file')for(const file of [...control.files]){
      fileBytes+=file.size;if(file.size>10*1024*1024||fileBytes>80*1024*1024||++fileCount>128)return null;
      files.set(file,await digest(file));}
    const empty={kind:'file',name:'',mimeType:'application/octet-stream',sizeBytes:0,
      sha256:'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'};
    const fileEntry=file=>{const meta=files.get(file);if(!meta)throw Error('FORM_FILE_CHANGED');return meta;};
    function read(){
      if(!button.isConnected||!form.isConnected||button.form!==form||button.type!=='submit'||button.matches(':disabled'))throw Error('FORM_CHANGED');
      const props=properties();
      if(props.method!=='POST'||!['application/x-www-form-urlencoded','multipart/form-data'].includes(props.enctype)||
        props.target&&!['_self'].includes(props.target)||new URL(props.action).origin!==location.origin)throw Error('FORM_UNSUPPORTED');
      const entries=[],names=new Set();
      for(const control of [...form.elements]){
        if(control.matches(':disabled')||!control.name||['reset','button','image'].includes(control.type)||
          control.type==='submit'&&control!==button||['radio','checkbox'].includes(control.type)&&!control.checked)continue;
        if(securityControl(control))throw Error('FORM_AUTH_CHANGED');
        if(!['INPUT','TEXTAREA','SELECT','BUTTON'].includes(control.tagName)||control.hasAttribute('dirname')||control.name==='_charset_'||names.has(control.name))throw Error('FORM_FIELD_AMBIGUOUS');
        names.add(control.name);
        if(control.type==='file'){
          const files=[...control.files];if(files.length>8||files.some(file=>file.size>10*1024*1024))throw Error('FORM_FILE_LIMIT');
          if(files.length&&props.enctype!=='multipart/form-data')throw Error('FORM_FILE_ENCODING');
          if(!files.length)entries.push({key:normalize(control.name),...empty});
          else for(const file of files)entries.push({key:normalize(control.name),...fileEntry(file)});
        }else if(control.tagName==='SELECT'){
          for(const option of [...control.selectedOptions].filter(row=>!row.disabled&&!row.closest('optgroup')?.disabled))
            entries.push({key:normalize(control.name),kind:'text',value:normalize(option.value)});
        }else entries.push({key:normalize(control.name),kind:'text',value:normalize(control.value)});
      }
      if(entries.length>512)throw Error('FORM_FIELD_LIMIT');
      return {...props,entries};
    }
    let frozen;try{frozen=read();}catch{return null;}
    const state={clicks:[],submits:[],formdatas:[],frozen,read,form,button};
    const publish=()=>{
      let proof=null,reason=null;
      try{const click=state.clicks[0],submit=state.submits[0];
        if(state.clicks.length!==1||state.submits.length!==1||state.formdatas.length<1||state.formdatas.length>4||
          !click.isTrusted||click.defaultPrevented||!submit.isTrusted||submit.defaultPrevented||submit.submitter!==button)throw Error('FORM_EVENT_CHANGED');
        const current=read();
        // 브라우저가 entry list를 여러 번 구성해도 모든 실제 이벤트의 내용이 같아야 한다.
        for(const data of state.formdatas){const actual=[];
          for(const [name,value] of data.formData)actual.push(typeof value==='string'?
            {key:normalize(name),kind:'text',value:normalize(value)}:{key:normalize(name),...(value.size===0&&value.name===''?empty:fileEntry(value))});
          if(JSON.stringify(actual)!==JSON.stringify(current.entries))throw Error('FORM_DATA_CHANGED');}
        proof=current;
      }catch(error){reason=error.message;}
      void globalThis[binding]({token,proof,diagnostic:{reason,clicks:state.clicks.length,submits:state.submits.length,formdatas:state.formdatas.length}}).catch(()=>{});
    };
    const click=event=>{if(event.composedPath().includes(button))state.clicks.push(event);};
    const submit=event=>{if(event.target===form)state.submits.push(event);};
    const formdata=event=>{if(event.target===form){state.formdatas.push(event);queueMicrotask(publish);}};
    form.ownerDocument.addEventListener('click',click,true);form.ownerDocument.addEventListener('submit',submit,true);
    form.addEventListener('formdata',formdata,true);
    state.close=()=>{form.ownerDocument.removeEventListener('click',click,true);form.ownerDocument.removeEventListener('submit',submit,true);form.removeEventListener('formdata',formdata,true);};
    return state;
  },{binding:channel.name,token});
  const frozen=await handle.evaluate(state=>state?.frozen??null);
  if(!frozen){channel.rows.delete(token);await handle.dispose();return null;}
  return {handle,record,frame:target.frame,frozen,used:false,async close(){channel.rows.delete(token);await handle.evaluate(state=>state.close()).catch(()=>{});await handle.dispose();}};
  }catch(error){channel.rows.delete(token);await handle?.dispose().catch(()=>{});throw error;}
}

/** fetch/XHR, 다른 submitter, 취소된 submit, 변조된 폼은 이 경로로 승격할 수 없다. */
export async function verifyNativeDraftForm(native,request,decoded){
  if(!native||!request.isNavigationRequest?.()||request.resourceType?.()!=='document')return null;
  genericRequire(!native.used&&request.frame()===native.frame&&!request.redirectedFrom(), 'PC_GENERIC_NATIVE_FORM_REQUEST_CHANGED');
  // 이동 요청을 보류한 뒤 옛 문서에서 evaluate를 기다리면 교착된다. 실제 이벤트 때 받은 증거만 쓴다.
  const deadline=Date.now()+1000;while(!native.record.received&&Date.now()<deadline)await wait(10);
  const state=native.record.latest;
  genericRequire(state&&genericPlanDigest(state)===genericPlanDigest(native.frozen),'PC_GENERIC_NATIVE_FORM_CHANGED');
  const url=new URL(state.action);url.hash='';
  genericRequire(request.url()===url.href&&request.method()===state.method&&
    request.headers()['content-type']?.split(';')[0].trim().toLowerCase()===state.enctype,'PC_GENERIC_NATIVE_FORM_REQUEST_CHANGED');
  const values=decoded.values.map(item=>({key:item.path.length===1?item.path[0]:null,kind:'text',value:String(item.value)}));
  const files=decoded.files.map(item=>({key:item.name,kind:'file',name:item.filename,mimeType:item.mimeType,
    sizeBytes:item.bytes.length,sha256:genericHash(item.bytes)}));
  const expectedValues=state.entries.filter(row=>row.kind==='text'),expectedFiles=state.entries.filter(row=>row.kind==='file');
  genericRequire(genericPlanDigest(values)===genericPlanDigest(expectedValues)&&genericPlanDigest(files)===genericPlanDigest(expectedFiles),
    'PC_GENERIC_NATIVE_FORM_BODY_CHANGED');
  native.used=true;
  return {submitter:{key:state.submitter.name,value:nativeFormText(state.submitter.value)},
    emptyFiles:new Set(files.filter(row=>row.name===''&&row.sizeBytes===0).map(row=>row.key))};
}
