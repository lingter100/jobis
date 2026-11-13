import { GENERIC_DRAFT, genericDigest, genericHash, genericIrreversibleUrl,genericPlanDigest, genericRequire } from './generic-action-policy.mjs';
import { describeGenericElement } from './generic-action-observer.mjs';
import { reconnectGenericTarget } from './generic-target-rebind.mjs';
import {captureNativeDraftForm,verifyNativeDraftForm,nativeFormText} from './generic-native-form-evidence.mjs';

const MAX_BODY=82*1024*1024;
const key=value=>String(value).toLowerCase().replace(/[^a-z0-9가-힣]/g,'');
const scalar=value=>value===null?'null':typeof value==='boolean'?String(value):String(value);
const isDraft=value=>/^(?:draft|temporary|temp|save_draft|임시저장)$/i.test(scalar(value));
const draftKey=value=>/^(?:draft|isdraft|temporary|istemporary|tempsave|istempsave|savetemporary|savetype|status|state|mode|action)$/.test(key(value));
const finalKey=value=>/^(?:final|isfinal|finalsubmit|finalsubmission|issubmitted|submitted|submit|submissionstatus|applicationstatus|applystatus)$/.test(key(value));
const draftFlag=value=>/^(?:draft|isdraft|temporary|istemporary|tempsave|istempsave|savetemporary)$/.test(key(value));

function add(set,value){if(value!==undefined&&value!==null&&scalar(value)!=='')set.add(scalar(value));}
function appendState(set,state){
  if(Array.isArray(state))for(const item of state){if(typeof item!=='object')add(set,item);}
  else if(state&&typeof state==='object'){add(set,state.value);for(const label of state.labels??[])add(set,label);}
  else add(set,state);
}

/** 원문·숨김 토큰은 PC 메모리에서만 보존한다. 반환 객체를 서버나 로그에 직렬화하지 않는다. */
export async function captureGenericRequestEvidence({page,snapshot,target,material,optionText,knownMaterials=[],uploadMaterials}) {
  const baseline=new Set(),named=new Map(),fields=[];
  for(const [ref,item] of snapshot.targets){
    appendState(baseline,item.meta.state);
    const wire=await item.handle.evaluate(element=>({name:element.getAttribute('name')??'',value:element.value??'',
      type:element.type??'',checked:element.checked??null}));
    if(wire.name&&!['button','submit','file'].includes(wire.type)&&(!['radio','checkbox'].includes(wire.type)||wire.checked)){
      const values=named.get(wire.name)??new Set();values.add(scalar(wire.value));named.set(wire.name,values);
    }
    if(ref!==target.element.ref && item.meta.state!=='' && item.meta.state!==false && !(Array.isArray(item.meta.state)&&!item.meta.state.length))
      fields.push({handle:item.handle,target:item,sha256:genericDigest(item.meta.state)});
  }
  for(const frame of page.frames()) {
    let parent=frame;while(['about:blank','about:srcdoc'].includes(parent.url())&&parent.parentFrame())parent=parent.parentFrame();
    // 아직 주소가 없는 iframe(빈 주소)은 출처를 알 수 없으므로 건너뛴다(2026-11-14 그리팅 공고: ERR_INVALID_URL로 중단).
    if(!URL.canParse(parent.url())||new URL(parent.url()).origin!==snapshot.context.allowedOrigin)continue;
    const hidden=await frame.locator('input[type="hidden"]').evaluateAll(elements=>elements.map(element=>({name:element.name,value:element.value})).slice(0,513));
    genericRequire(hidden.length<=512,'PC_GENERIC_REQUEST_BASELINE_TOO_LARGE');
    for(const value of hidden){genericRequire(value.value.length<=16384,'PC_GENERIC_REQUEST_BASELINE_TOO_LARGE');add(baseline,value.value);
      if(value.name){const values=named.get(value.name)??new Set();values.add(value.value);named.set(value.name,values);}}
  }
  const materials=new Map();
  for(const value of [...knownMaterials,...(material?[material]:[]),...(uploadMaterials??[])]) {
    genericRequire(value.approved===true&&value.ownerId===snapshot.context.ownerId&&value.jobId===snapshot.context.jobId&&
      /^[a-f0-9]{64}$/.test(value.sha256),'PC_GENERIC_REQUEST_SOURCE_INVALID');
    materials.set(value.materialRef,value);
  }
  const approved=new Map();
  for(const value of materials.values())if(value.kind!=='file'){
    const original=typeof value.boolean==='boolean'?String(value.boolean):value.text;
    genericRequire(typeof original==='string'&&genericHash(original)===value.sha256,'PC_GENERIC_REQUEST_SOURCE_INVALID');
    approved.set(original,value.sha256);
  }
  if(material && material.kind!=='file') {
    // 선택지 대응표로 고른 사이트 선택지 글자(예: 원문 '어머니' → '모')도 이 원문에서 나온 값으로 허용한다.
    const selected=typeof optionText==='string'?optionText:material.text;
    if(typeof optionText==='string')approved.set(optionText,material.sha256);
    if(target.meta.tag==='select')for(const option of target.meta.options)
      if(!option.disabled&&option.label===selected)approved.set(option.value,material.sha256);
    if(target.meta.type==='radio' && (selected===target.meta.name||material.boolean===true))
      approved.set(await target.handle.evaluate(element=>element.value),material.sha256);
  }
  const nativeForm=GENERIC_DRAFT.test(target.meta.name)?await captureNativeDraftForm(target):null;
  return {page,snapshot,target,baseline,named,fields,materials,approved,nativeForm,
    sourceSha256:material?.sha256??null,uploadSha256s:uploadMaterials?.map(item=>item.sha256),origin:snapshot.context.allowedOrigin,
    label:target.meta.name,elementRef:target.element.ref,wireName:await target.handle.getAttribute('name')};
}

const binaryKeys=new Set(['data','base64','filedata','filecontent','dataurl']);
const fileContainers=new Set(['files','file','attachments','attachment','documents','document','data']);

/** JSON 파일도 복호화한 실제 원본을 검사한다. 알 수 없는 속성은 아래 일반 값 검사에 남긴다. */
function jsonFile(value,path,approvedNames){
  const names=Object.entries(value).filter(([name])=>['filename','name'].includes(key(name)));
  const blobs=Object.entries(value).filter(([name,item])=>binaryKeys.has(key(name))&&typeof item==='string');
  if(!names.length||!blobs.length)return null;
  if(!names.some(([name,item])=>key(name)==='filename'||approvedNames.has(item))&&
    !path.some(part=>fileContainers.has(key(part)))&&!blobs.some(([,item])=>item.startsWith('data:')))return null;
  genericRequire(names.every(([,item])=>typeof item==='string'&&item===names[0][1])&&blobs.length===1,
    'PC_GENERIC_JSON_FILE_METADATA_AMBIGUOUS');
  const [blobKey,encoded]=blobs[0];let payload=encoded,mimeType=null;
  if(encoded.startsWith('data:')){
    const match=/^data:([a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+);base64,([A-Za-z0-9+/]*={0,2})$/i.exec(encoded);
    genericRequire(match,'PC_GENERIC_JSON_FILE_ENCODING_INVALID');mimeType=match[1].toLowerCase();payload=match[2];
  }
  genericRequire(payload.length>0&&payload.length%4===0&&/^[A-Za-z0-9+/]*={0,2}$/.test(payload),
    'PC_GENERIC_JSON_FILE_ENCODING_INVALID');
  const bytes=Buffer.from(payload,'base64');
  genericRequire(bytes.length>0&&bytes.toString('base64')===payload,'PC_GENERIC_JSON_FILE_ENCODING_INVALID');
  const types=Object.entries(value).filter(([name])=>['mimetype','contenttype','type'].includes(key(name)));
  for(const [,type] of types){
    genericRequire(typeof type==='string'&&(!mimeType||mimeType===type.toLowerCase()),'PC_GENERIC_JSON_FILE_METADATA_CHANGED');
    mimeType=type.toLowerCase();
  }
  for(const [,size] of Object.entries(value).filter(([name])=>['size','sizebytes'].includes(key(name)))){
    genericRequire((Number.isSafeInteger(size)||typeof size==='string'&&/^(?:0|[1-9]\d*)$/.test(size))&&Number(size)===bytes.length,
      'PC_GENERIC_JSON_FILE_METADATA_CHANGED');
  }
  // 일반 컨테이너/배열 외에 명시된 필드 경로는 실제 input 이름과 대조한다.
  const binding=path.filter(part=>!/^\d+$/.test(part)&&!fileContainers.has(key(part))).at(-1)??null;
  return {blobKey,part:{name:binding,filename:names[0][1],mimeType,bytes,json:true}};
}

function flatten(value,path=[],result=[],depth=0,files=[],approvedNames=new Set()){
  genericRequire(depth<=15&&result.length<5000,'PC_GENERIC_REQUEST_TOO_COMPLEX');
  if(Array.isArray(value)){for(let i=0;i<value.length;i++)flatten(value[i],[...path,String(i)],result,depth+1,files,approvedNames);}
  else if(value!==null&&typeof value==='object'){
    const encoded=jsonFile(value,path,approvedNames);
    if(encoded){genericRequire(files.length<128,'PC_GENERIC_REQUEST_TOO_COMPLEX');files.push(encoded.part);}
    for(const [name,item] of Object.entries(value))if(name!==encoded?.blobKey)flatten(item,[...path,name],result,depth+1,files,approvedNames);
  }
  else{genericRequire(value===null||['string','boolean'].includes(typeof value)||Number.isFinite(value),'PC_GENERIC_REQUEST_VALUE_UNSUPPORTED');result.push({path,value});}
  return result;
}

function disposition(header){
  genericRequire(/^form-data(?:;|$)/i.test(header),'PC_GENERIC_MULTIPART_UNSUPPORTED');
  const parts=header.split(';').slice(1).map(value=>value.trim()),result={};
  for(const part of parts){const match=/^(name|filename)="([^"\r\n\\]*)"$/.exec(part);
    genericRequire(match&&!Object.hasOwn(result,match[1]),'PC_GENERIC_MULTIPART_UNSUPPORTED');result[match[1]]=match[2];}
  genericRequire(typeof result.name==='string'&&result.name.length>0,'PC_GENERIC_MULTIPART_UNSUPPORTED');return result;
}

function multipart(body,contentType){
  const match=/^multipart\/form-data\s*;\s*boundary=(?:"([A-Za-z0-9'()+_,./:=?-]{1,70})"|([A-Za-z0-9'()+_,./:=?-]{1,70}))$/i.exec(contentType);
  genericRequire(match,'PC_GENERIC_MULTIPART_UNSUPPORTED');
  const boundary=Buffer.from('--'+(match[1]??match[2])),delimiter=Buffer.concat([Buffer.from('\r\n'),boundary]);
  genericRequire(body.subarray(0,boundary.length).equals(boundary),'PC_GENERIC_MULTIPART_INVALID');
  let cursor=boundary.length,count=0,closed=false;const values=[],files=[];
  while(cursor<body.length){
    if(body.subarray(cursor,cursor+2).equals(Buffer.from('--'))){
      genericRequire(body.subarray(cursor+2).length===0||body.subarray(cursor+2).equals(Buffer.from('\r\n')),'PC_GENERIC_MULTIPART_TRAILING_DATA');closed=true;break;}
    genericRequire(body.subarray(cursor,cursor+2).equals(Buffer.from('\r\n'))&&++count<=128,'PC_GENERIC_MULTIPART_INVALID');cursor+=2;
    const headerEnd=body.indexOf(Buffer.from('\r\n\r\n'),cursor);genericRequire(headerEnd>=cursor&&headerEnd-cursor<=8192,'PC_GENERIC_MULTIPART_INVALID');
    const headers={};for(const line of body.subarray(cursor,headerEnd).toString('utf8').split('\r\n')){
      const separator=line.indexOf(':');genericRequire(separator>0,'PC_GENERIC_MULTIPART_INVALID');
      const name=line.slice(0,separator).toLowerCase();genericRequire(!Object.hasOwn(headers,name)&&['content-disposition','content-type'].includes(name),'PC_GENERIC_MULTIPART_UNSUPPORTED');
      headers[name]=line.slice(separator+1).trim();}
    genericRequire(headers['content-disposition'],'PC_GENERIC_MULTIPART_INVALID');
    const meta=disposition(headers['content-disposition']),end=body.indexOf(delimiter,headerEnd+4);
    genericRequire(end>=0,'PC_GENERIC_MULTIPART_INVALID');const bytes=body.subarray(headerEnd+4,end);
    if(meta.filename!==undefined)files.push({name:meta.name,filename:meta.filename,mimeType:headers['content-type']??'application/octet-stream',bytes});
    else{genericRequire(bytes.length<=1_000_000,'PC_GENERIC_MULTIPART_VALUE_TOO_LARGE');const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);values.push({path:[meta.name],value:text});}
    cursor=end+delimiter.length;
  }
  genericRequire(count>0&&closed,'PC_GENERIC_MULTIPART_INVALID');rejectDuplicateFields(values);return {values,files};
}

function parsed(body,contentType,approvedNames){
  const mime=contentType.split(';')[0].trim().toLowerCase();
  if(mime==='multipart/form-data')return multipart(body,contentType);
  if(mime==='application/json'){
    const text=new TextDecoder('utf-8',{fatal:true}).decode(body);const data=JSON.parse(text);
    genericRequire(data!==null&&typeof data==='object','PC_GENERIC_REQUEST_OPAQUE');
    // 중복 JSON 키는 파서별 의미가 달라질 수 있어 정규 재직렬화와 독립 토큰 검사를 적용한다.
    rejectDuplicateJsonKeys(text);
    const values=[],files=[];flatten(data,[],values,0,files,approvedNames);return {values,files};
  }
  if(mime==='application/x-www-form-urlencoded'){
    const text=new TextDecoder('utf-8',{fatal:true}).decode(body);
    genericRequire(!/%(?![a-f0-9]{2})/i.test(text),'PC_GENERIC_REQUEST_ENCODING_INVALID');
    const values=[...new URLSearchParams(text)].map(([name,value])=>({path:[name],value}));rejectDuplicateFields(values);return {values,files:[]};
  }
  return {values:[],files:[{name:null,filename:null,mimeType:mime,bytes:body,raw:true}]};
}

function rejectDuplicateFields(values){
  const seen=new Set();for(const value of values){const path=JSON.stringify(value.path);
    genericRequire(!seen.has(path),'PC_GENERIC_DUPLICATE_FORM_FIELD');seen.add(path);}
}

/** JSON.parse가 마지막 값으로 덮는 중복 키를 거부한다. 문자열 내부의 괄호는 건너뛴다. */
function rejectDuplicateJsonKeys(text){
  const tokens=text.match(/"(?:[^"\\]|\\.)*"|[{}\[\]:,]|true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/g)??[];
  const stack=[];
  for(let i=0;i<tokens.length;i++){
    const token=tokens[i];
    if(token==='{')stack.push(new Set());else if(token==='[')stack.push(null);
    else if(token==='}'||token===']')stack.pop();
    else if(token.startsWith('"')&&tokens[i+1]===':'){
      const names=stack.at(-1),name=JSON.parse(token);genericRequire(names&&!names.has(name),'PC_GENERIC_DUPLICATE_JSON_KEY');names.add(name);
    }
  }
}

/** 실제로 보내려는 bytes만 검사한다. UI 성공이나 서버 저장 성공으로 판정하지 않는다. */
export async function verifyGenericRequest({request,plan,evidence}) {
  genericRequire(evidence&&plan.elementRef===undefined&&plan.action.element_ref===evidence.elementRef,'PC_GENERIC_REQUEST_EVIDENCE_MISSING');
  const url=new URL(request.url()),method=request.method(),body=request.postDataBuffer()??Buffer.alloc(0);
  const contentType=request.headers()['content-type']??'';
  genericRequire(url.origin===evidence.origin&&['POST','PUT','PATCH'].includes(method)&&body.length>0&&body.length<=MAX_BODY,'PC_GENERIC_REQUEST_SCOPE_MISMATCH');
  genericRequire(!genericIrreversibleUrl(url),'PC_GENERIC_REQUEST_FINAL_EFFECT');
  const approvedNames=new Set([...evidence.materials.values()].filter(item=>item.kind==='file').map(item=>item.file.name));
  const decoded=parsed(body,contentType,approvedNames),matched=new Set();let changedSource=false,draftMarker=false;
  const draftIntent=plan.operation==='click'&&GENERIC_DRAFT.test(evidence.label);
  const native=draftIntent?await verifyNativeDraftForm(evidence.nativeForm,request,decoded):null;
  const queryValues=[...url.searchParams].map(([name,value])=>({path:[name],value,query:true}));
  for(const item of [...decoded.values,...queryValues]){
    const leaf=item.path.at(-1),value=scalar(item.value),normal=key(leaf);
    genericRequire(!(finalKey(leaf)&&!['false','0','','null'].includes(value.toLowerCase())&&!isDraft(item.value)),'PC_GENERIC_REQUEST_FINAL_EFFECT');
    genericRequire(!(draftKey(leaf)&&/^(?:submit|submitted|final|finalized|complete|completed)$/i.test(value)),'PC_GENERIC_REQUEST_FINAL_EFFECT');
    genericRequire(!(draftIntent&&draftFlag(leaf)&&/^(?:false|0)$/i.test(value)),'PC_GENERIC_REQUEST_DRAFT_FLAG_CONFLICT');
    // native 증거는 form.action 전체 URL을 이미 대조했다. 이 예외는 본문 값에 적용하지 않는다.
    if(native&&item.query===true)continue;
    if(draftKey(leaf)&&(isDraft(item.value)||draftFlag(leaf)&&/^(?:true|1)$/.test(value))){draftMarker=true;continue;}
    if(evidence.approved.has(value)){matched.add(evidence.approved.get(value));changedSource=true;continue;}
    if(native){const original=[...evidence.approved].find(([text])=>nativeFormText(text)===value);
      if(original){matched.add(original[1]);changedSource=true;continue;}}
    if(evidence.named.get(leaf)?.has(value)||evidence.baseline.has(value))continue;
    if(native&&([...evidence.baseline].some(original=>nativeFormText(original)===value)||
      item.path.length===1&&leaf===native.submitter.key&&value===native.submitter.value))continue;
    if(item.value===null||value===''||value==='false')continue;
    // 파일 전송의 부수 메타데이터도 승인 원본에서 나온 값에 한한다.
    const file=[...evidence.materials.values()].find(material=>material.kind==='file'&&
      ['filename','name','mimetype','contenttype','type','size','sizebytes'].includes(normal)&&
      [material.file.name,material.file.mimeType,String(material.file.sizeBytes)].includes(value));
    if(file){matched.add(file.sha256);continue;}
    throw new Error('PC_GENERIC_REQUEST_UNKNOWN_VALUE');
  }
  const transmittedFiles=new Set();
  for(const part of decoded.files){
    // 비어 있는 native 파일칸의 표준 multipart 자리표시자는 첨부 성공이 아니다.
    if(native?.emptyFiles.has(part.name)&&part.filename===''&&part.bytes.length===0)continue;
    const sha=genericHash(part.bytes);
    const material=[...evidence.materials.values()].find(item=>item.kind==='file'&&item.sha256===sha&&
      item.file.sizeBytes===part.bytes.length&&(item.file.mimeType===part.mimeType||part.json&&part.mimeType===null)&&
      (part.raw||item.file.name===part.filename));
    genericRequire(material,'PC_GENERIC_REQUEST_FILE_NOT_APPROVED');
    genericRequire(!transmittedFiles.has(sha),'PC_GENERIC_REQUEST_DUPLICATE_FILE');transmittedFiles.add(sha);
    if(plan.operation==='upload'){
      genericRequire((evidence.uploadSha256s??[evidence.sourceSha256]).includes(sha),'PC_GENERIC_REQUEST_FILE_SOURCE_CHANGED');
      if(evidence.wireName&&!part.raw&&!(part.json&&part.name===null))
        genericRequire(part.name===evidence.wireName,'PC_GENERIC_REQUEST_FILE_TARGET_CHANGED');
      genericRequire(!evidence.reservedUploadFileHashes?.has(sha),'PC_GENERIC_REQUEST_DUPLICATE_FILE');
    }
    matched.add(sha);changedSource=true;
  }
  // 표준 폼의 기존 비어 있지 않은 값이 다른 값으로 바뀌어 전송되는 것도 막는다.
  for(const [name,originals] of evidence.named){
    if(![...originals].some(Boolean)||name===evidence.wireName)continue;
    const supplied=decoded.values.filter(item=>item.path.at(-1)===name);
    genericRequire(!supplied.length||originals.size===1&&supplied.every(item=>originals.has(scalar(item.value))||
      native&&[...originals].some(value=>nativeFormText(value)===scalar(item.value))),'PC_GENERIC_REQUEST_EXISTING_VALUE_CHANGED');
  }
  if(['fill','select','check','upload'].includes(plan.operation)&&evidence.target)
    await reconnectGenericTarget(evidence.page,evidence.snapshot,evidence.target);
  for(const original of native?[]:evidence.fields){
    let unchanged=false;
    try{const handle=original.target?(await reconnectGenericTarget(evidence.page,evidence.snapshot,original.target)).handle:original.handle;
      unchanged=await handle.evaluate(element=>element.isConnected)&&genericDigest((await handle.evaluate(describeGenericElement)).state)===original.sha256;}catch{}
    genericRequire(unchanged,'PC_GENERIC_REQUEST_EXISTING_DOM_CHANGED');
  }
  let effect;
  if(draftIntent){
    genericRequire(native||draftMarker||/(?:^|[/_-])(?:drafts?|temporary|temp-save|save-draft|autosave)(?:$|[/_.?-])/i.test(url.pathname),'PC_GENERIC_DRAFT_EFFECT_UNCONFIRMED');effect='draft_save';
  }else if(plan.operation==='upload'){genericRequire(decoded.files.length>0,'PC_GENERIC_REQUEST_FILE_BYTES_MISSING');effect='file_upload';}
  else if(['fill','select','check'].includes(plan.operation)){genericRequire(changedSource&&matched.has(evidence.sourceSha256),'PC_GENERIC_REQUEST_SOURCE_MISSING');effect='field_update';}
  else if(plan.operation==='click'&&/^(?:다음|다음 단계|이전|이전 단계|next|continue|previous|back)$/i.test(evidence.label))effect='navigation';
  else throw new Error('PC_GENERIC_REQUEST_EFFECT_UNCONFIRMED');
  const metadata={method,url:url.href,bodySha256:genericHash(body),sizeBytes:body.length,contentType:contentType.split(';')[0].trim().toLowerCase()};
  const proof={verifier:'generic-request.v1',effect,elementRef:evidence.elementRef,sourceSha256:evidence.sourceSha256,
    materialHashes:[...matched].sort(),originalPreserved:true,finalSubmission:false,draftIntentVerified:draftIntent};
  if(effect==='file_upload'){
    // 동일 행동에서 파일별 요청을 나눠 보내도 같은 원본은 한 번만 예약한다.
    // 뒤의 중앙 허가가 실패하면 행동 전체가 중단되어 자동 재전송하지 않는다.
    evidence.reservedUploadFileHashes??=new Set();for(const sha of transmittedFiles)evidence.reservedUploadFileHashes.add(sha);
  }
  return {request:metadata,proof:{...proof,proofSha256:genericPlanDigest({request:metadata,proof})}};
}
