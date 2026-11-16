import { assertGenericSnapshot, describeGenericElement,readGenericTarget } from './generic-action-observer.mjs';
import { fillDateSegments } from './generic-date-segments.mjs';
import { pickCalendarTriggerDate } from './generic-calendar-trigger.mjs';
import { pickAddressFromSearch,genericAddressKey } from './generic-address-search.mjs';
import { captureGenericRequestEvidence } from './generic-request-validator.mjs';
import { selectGenericCombobox,inspectGenericComboboxSelection,probeGenericComboboxOptions } from './generic-combobox.mjs';
import { genericOptionAlias } from './generic-option-alias.mjs';

/** 선택지 대응표로 고른 사이트 선택지 글자. 승인 원문(material.text·해시)은 바꾸지 않고 실행기 안에서만 쓴다. */
export const genericOptionProjections=new WeakMap();
import { languageEvidenceStatus,genericFilePurposeEvidence } from './generic-file-purpose.mjs';
import { reconnectGenericTarget } from './generic-target-rebind.mjs';
import { captureGenericGroupTransition } from './generic-group-transition.mjs';
import { captureGenericConditionalTransition,inspectGenericConditionalTransition } from './generic-conditional-transition.mjs';
import { genericFileSelection,inspectGenericSelectedFiles,genericFilesMatch,
  assertGenericAttachmentAreaEmpty,loadGenericFileBytes } from './generic-file-selection.mjs';
import { GENERIC_DRAFT, GENERIC_RISK, GENERIC_LEAVE_FORM, assertGenericLease, genericDigest, genericHash,
  genericOrigin, genericPlanDigest, genericRequire, validateGenericAction } from './generic-action-policy.mjs';

const purposes={PHOTO:/증명\s*사진|프로필\s*사진|\bphoto(?:graph)?\b/i,TRANSCRIPT:/성적\s*(?:증명|표)|\btranscript\b/i,
  GRADUATION:/졸업\s*증명|\bdiploma\b|graduation certificate/i,CERTIFICATE:/자격증|자격\s*증빙|\bcertification\b|qualification certificate/i,
  RESUME:/이력서|\bresume\b|\bcv\b/i,PORTFOLIO:/포트폴리오|\bportfolio\b/i,
  EMPLOYMENT_PROOF:/(?:경력|재직)\s*증명|employment (?:certificate|verification)/i,
  COVER_LETTER:/자기\s*소개서|자소서|cover letter/i,CAREER_STATEMENT:/경력\s*기술서|career statement/i,
  EDUCATION:/교육\s*(?:이수|수료)|수료증|training certificate/i,AWARD:/수상|상장|\baward\b/i};

export const genericFilePurposes=meta=>{
  const description=meta.name+' '+(meta.description??''),language=languageEvidenceStatus(description);
  return language==='ambiguous'?[]:language==='language_test'?['LANGUAGE_TEST']:
    Object.entries(purposes).filter(([,pattern])=>pattern.test(description)).map(([purpose])=>purpose);
};

async function optionControl(snapshot,target){
  const controls=[];
  for(const other of snapshot.targets.values())if(other.frame===target.frame&&other.meta.role==='combobox'&&
    await target.handle.evaluate((option,control)=>{
      const list=option.closest('[role="listbox"]');
      return !!list?.id && ['aria-controls','aria-owns'].some(name=>(control.getAttribute(name)??'').split(/\s+/).includes(list.id));
    },other.handle))controls.push(other);
  genericRequire(controls.length===1,'PC_GENERIC_OPTION_CONTROL_UNCONFIRMED');return controls[0];
}

/** 옵션 클릭도 실제 소유 combobox의 자료 묶음으로 연결한다. 일반 버튼은 자료 대상이 아니다. */
export async function genericActionMaterialTarget(snapshot,action){
  const target=snapshot.targets.get(action.element_ref);if(!target)return null;
  if(action.action!=='click')return ['fill','select','check'].includes(action.action)?target:null;
  if(target.meta.role==='option')return optionControl(snapshot,target);
  return ['checkbox','radio'].includes(target.meta.type)||['checkbox','radio'].includes(target.meta.role)?target:null;
}

function checkMaterial(material, context) {
  genericRequire(material && material.approved===true && material.ownerId===context.ownerId && material.jobId===context.jobId &&
    typeof material.materialRef==='string' && material.materialRef && typeof material.revision==='string' && material.revision &&
    /^[a-f0-9]{64}$/.test(material.sha256),'PC_GENERIC_MATERIAL_NOT_AUTHORIZED');
  if(material.kind!=='file') {
    const original=typeof material.boolean==='boolean'?JSON.stringify(material.boolean):material.text;
    genericRequire(['answer','profile'].includes(material.kind) && typeof original==='string' && genericHash(original)===material.sha256,'PC_GENERIC_ORIGINAL_CHANGED');
  }
}

function checkLength(meta, text) {
  for(const limit of meta.limits) {
    genericRequire(Number.isSafeInteger(limit.max) && limit.max>=0 && limit.max<=1_000_000,'PC_GENERIC_LENGTH_UNCONFIRMED');
    genericRequire(['UTF16','UTF8_BYTE'].includes(limit.unit),'PC_GENERIC_LENGTH_UNCONFIRMED');
    const size=limit.unit==='UTF8_BYTE'?Buffer.byteLength(text,'utf8'):text.length;
    genericRequire(size<=limit.max,'PC_GENERIC_LENGTH_EXCEEDED');
  }
}

/** 고정 머리/하단 바에 가린 제어를 중앙에 놓고, 클릭 없이 실제 접근 가능성을 먼저 확인한다. */
export async function prepareGenericPointerTarget(target) {
  // 직전 선택으로 칸이 새로 나타나며 배치가 움직이는 동안에는 한 번 실패할 수 있다. 다시 중앙에 놓고 한 번만 더 확인한다.
  // 이미 화면 안에 다 보이면 처음에는 움직이지 않는다. 우리 스크롤만으로 '맨 위로' 같은 버튼이 나타나면
  // 관찰한 화면과 달라져 PC_GENERIC_PAGE_CHANGED로 멈춘다(윈스 공고). 가려졌을 때만 중앙으로 옮긴다.
  const inView=await target.handle.evaluate(element=>{const r=element.getBoundingClientRect();
    return r.width>0&&r.height>0&&r.top>=0&&r.left>=0&&r.bottom<=innerHeight&&r.right<=innerWidth;});
  for(let attempt=0;;attempt++){
    const stay=attempt===0&&inView;
    if(!stay)await target.handle.evaluate(element=>element.scrollIntoView({block:'center',inline:'center',behavior:'instant'}));
    try { await target.handle.click({trial:true,timeout:stay?1000:5000}); return; }
    catch(error) {
      if(/detached|not attached|not connected/i.test(error.message))throw Error('PC_GENERIC_TARGET_CHANGED');
      // 화면 구석에 떠 있는 구글 reCAPTCHA 배지가 고정 하단 바의 버튼을 덮는 일이 있다(2026-11-13 윈스 '다음').
      // 배지는 안내 표시일 뿐이므로, 대상의 가운데를 덮은 것이 배지일 때만 배지가 마우스 입력을 가로채지 않게 하고 다시 확인한다.
      const badge=await target.handle.evaluate(element=>{const r=element.getBoundingClientRect();
        const top=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2),box=top?.closest?.('.grecaptcha-badge');
        if(!box||box.contains(element))return false;box.style.pointerEvents='none';return true;}).catch(()=>false);
      if(badge){try{await target.handle.click({trial:true,timeout:3000});return;}catch{/* 아래 기존 처리로 넘어간다. */}}
      if(attempt>=1)throw Error('PC_GENERIC_TARGET_OCCLUDED');
      await new Promise(resolve=>setTimeout(resolve,700));
    }
  }
}

/**
 * 다음 행동과 대상은 모델이 고른다. 모델이 만든 코드·본문·파일 경로는 받지 않는다.
 * 호출자가 중앙 승인에 연결한 journal/checkAction을 제공해야 하며 기본 허용은 없다.
 */
/**
 * 전화번호처럼 숫자와 구분 기호로만 된 값은, 사이트가 하이픈·공백·괄호를 지우거나 넣어도 숫자가 같으면 같은 값으로 본다
 * (2026-11-14 그리팅 '연락처': 010-0000-0000을 넣자 01000000000으로 바뀌어 PC_GENERIC_EXACT_INPUT_MISMATCH).
 * 숫자가 7자리 미만이거나 다른 글자가 섞이면 적용하지 않는다.
 */
export function genericSameDigits(left,right){
  if(typeof left!=='string'||typeof right!=='string'||left===right)return left===right;
  const shape=/^[0-9\s()+.\-]+$/,digits=value=>value.replace(/[^0-9]/g,'');
  return shape.test(left)&&shape.test(right)&&digits(left).length>=7&&digits(left)===digits(right);
}

export async function executeGenericAction({page,snapshot,action,checkAction,resolveMaterial,resolveFile,journal,signal,knownMaterials=[],sourceScopeKey,sourceBinding,sourceAllocation}) {
  validateGenericAction(action,snapshot.observation);
  genericRequire(typeof checkAction==='function' && typeof journal?.begin==='function' && typeof journal?.complete==='function','PC_GENERIC_EXECUTION_BOUNDARY_REQUIRED');
  genericRequire(!snapshot.used && !snapshot.busy,'PC_GENERIC_SNAPSHOT_ALREADY_USED');
  snapshot.busy=true;
  const context=snapshot.context,target=snapshot.targets.get(action.element_ref);
  const checkType=['checkbox','radio'].includes(target?.meta.type)?target.meta.type:target?.meta.role;
  const operation=action.action==='click' && ['checkbox','radio'].includes(checkType)?'check':action.action;
  const operationId=genericDigest([context.jobId,snapshot.observation.id,action]);
  let material,uploadMaterials,payloads=[],lease,requestEvidence,selectionTarget,plan,reserved=false,attempted=false;
  const receipt={schema_version:'web-action.receipt.v1',operationId,ownerId:context.ownerId,jobId:context.jobId,
    observationId:snapshot.observation.id,pageRevision:snapshot.observation.pageRevision,action:action.action,
    elementRef:action.element_ref,status:'needs_review',writeAttempted:false,submissionAuthorized:false};
  try {
    signal?.throwIfAborted();
    await assertGenericSnapshot(page,snapshot,target);
    if(['done','needs_user_input'].includes(operation)) {
      snapshot.used=true;
      return {...receipt,status:operation==='done'?'model_stopped':'needs_user_input',verified:false};
    }
    const meta=target.meta;
    genericRequire(!meta.disabled,'PC_GENERIC_DISABLED_FIELD');
    genericRequire(!((operation==='click'||operation==='check') && GENERIC_RISK.test(meta.name+' '+meta.context)) &&
      !/비밀번호|인증\s*(?:번호|코드)|보안\s*문자|주민\s*등록|password|captcha|verification code/i.test(meta.name),'PC_GENERIC_COMMIT_OR_AUTH_BLOCKED');
    genericRequire(!(meta.type==='submit' && !GENERIC_DRAFT.test(meta.name)),'PC_GENERIC_FINAL_SUBMIT_BLOCKED');
    if(operation==='click') {
      genericRequire(!GENERIC_LEAVE_FORM.test(meta.name),'PC_GENERIC_EXIT_REQUIRES_USER');
      genericRequire(!!meta.name.trim(),'PC_GENERIC_CONTROL_INTENT_UNKNOWN');
      genericRequire(!meta.valueShortcut,'PC_GENERIC_TYPED_VALUE_REQUIRED');
      genericRequire(meta.type!=='file','PC_GENERIC_TYPED_UPLOAD_REQUIRED');
      if(meta.href) genericRequire(genericOrigin(new URL(meta.href,snapshot.pageUrl).href,context.allowLoopbackForTest)===context.allowedOrigin,'PC_GENERIC_LINK_ORIGIN_CHANGED');
      if(meta.role==='option'){
        genericRequire([...snapshot.targets.values()].filter(other=>other.meta.role==='option'&&other.meta.name===meta.name).length===1,'PC_GENERIC_OPTION_AMBIGUOUS');
        selectionTarget=await optionControl(snapshot,target);
      }
    } else {
      genericRequire(typeof resolveMaterial==='function','PC_GENERIC_MATERIAL_RESOLVER_REQUIRED');
      genericRequire(operation!=='fill'||(!meta.readonly && (meta.editable||['input','textarea'].includes(meta.tag)) && !['file','checkbox','radio'].includes(meta.type)),'PC_GENERIC_NOT_FILLABLE');
      genericRequire(operation!=='select'||(meta.tag==='select'||meta.role==='combobox')&&!meta.multiple,'PC_GENERIC_NOT_SELECTABLE');
      genericRequire(operation!=='upload'||meta.type==='file','PC_GENERIC_NOT_UPLOADABLE');
      genericRequire(operation!=='check'||['checkbox','radio'].includes(checkType),'PC_GENERIC_NOT_CHECKABLE');
    }
    const request={action,element:target.element,observationId:snapshot.observation.id,pageRevision:snapshot.observation.pageRevision,
      ownerId:context.ownerId,jobId:context.jobId,siteSessionId:context.siteSessionId};
    if(operation!=='click'||meta.role==='option') {
      genericRequire(typeof resolveMaterial==='function','PC_GENERIC_MATERIAL_RESOLVER_REQUIRED');
      material=await resolveMaterial(request,signal);
      genericRequire(material!==null,'PC_GENERIC_MATCH_REQUIRES_USER');
      checkMaterial(material,context);
      context.protocol?.validateMaterial?.(target,material);
      if(sourceAllocation)genericRequire(material.kind==='profile'&&sourceAllocation.sourceScopeKey===sourceScopeKey&&
        material.sourceRecordRef===sourceAllocation.sourceRecordRef,'PC_GENERIC_SOURCE_RECORD_CHANGED');
      if(material.kind==='profile'&&sourceScopeKey){
        genericRequire(/^[a-f0-9]{64}$/.test(sourceScopeKey),'PC_GENERIC_SOURCE_SCOPE_INVALID');
        if(sourceBinding)genericRequire(sourceBinding.sourceScopeKey===sourceScopeKey&&
          material.sourceRecordRef===sourceBinding.sourceRecordRef,'PC_GENERIC_SOURCE_RECORD_CHANGED');
        receipt.sourceScopeKey=sourceScopeKey;
        if(sourceAllocation)receipt.sourceAllocationId=sourceAllocation.allocationId;
      }
      receipt.materialRef=material.materialRef;receipt.sourceSha256=material.sha256;
    }
    let already=false,option,desired;
    // 원문과 사이트 선택지 표기가 다르면(예: '어머니'↔'모') 대응표로 선택지 하나가 정해질 때만 그 선택지 글자를 쓴다.
    let optionMaterial=material;
    if(material&&material.kind!=='file'&&typeof material.text==='string'&&(operation==='select'||operation==='check'&&(checkType==='radio'||meta.role==='radio'))){
      const labels=operation==='select'?(meta.options?.length?meta.options.filter(o=>!o.disabled).map(o=>o.label):
        (target.protocolBinding?.basic?.options??target.protocolBinding?.complex?.options??[]).map(o=>o.label)):[meta.name];
      const mapped=labels.length?genericOptionAlias(material.text,labels):null;
      if(mapped&&mapped!==material.text){optionMaterial={...material,text:mapped};genericOptionProjections.set(receipt,mapped);}
    }
    const inputText=operation==='fill'&&target.protocolBinding&&context.protocol?.inputText?
      context.protocol.inputText(target,material.text):material?.text;
    if(operation==='upload') {
      genericRequire(typeof resolveFile==='function','PC_GENERIC_FILE_RESOLVER_REQUIRED');
      uploadMaterials=genericFileSelection(material,meta,context,genericFilePurposes(meta));
      const existing=await inspectGenericSelectedFiles(target.handle);
      genericRequire(existing!==null,'PC_GENERIC_EXISTING_FILE_REQUIRES_REVIEW');
      already=genericFilesMatch(existing,uploadMaterials);
      genericRequire(!existing.length||already,'PC_GENERIC_EXISTING_FILE_REQUIRES_REVIEW');
      if(!already){await assertGenericAttachmentAreaEmpty(target);payloads=await loadGenericFileBytes(uploadMaterials,resolveFile,request,signal);}
      if(material.files)receipt.fileMaterials=uploadMaterials.map(item=>({materialRef:item.materialRef,sourceSha256:item.sha256}));
      receipt.filePurposeEvidence=uploadMaterials.map(item=>({materialRef:item.materialRef,...genericFilePurposeEvidence(item)}));
    } else if(operation==='check') {
      genericRequire(typeof meta.state==='boolean','PC_GENERIC_BOOLEAN_STATE_UNCONFIRMED');
      genericRequire(material.kind==='profile' && (typeof material.boolean==='boolean'||checkType==='radio'&&optionMaterial.text===meta.name),'PC_GENERIC_BOOLEAN_SOURCE_REQUIRED');
      desired=typeof material.boolean==='boolean'?material.boolean:true;
      genericRequire(!(meta.state===true && !desired),'PC_GENERIC_EXISTING_VALUE_REQUIRES_REVIEW');
      if(meta.type==='radio' && desired && !meta.state) genericRequire(!await target.handle.evaluate(element=>
        [...element.getRootNode().querySelectorAll('input[type="radio"]')].some(other=>other!==element && other.name===element.name &&
          element.name&&other.form===element.form && other.checked)),'PC_GENERIC_EXISTING_VALUE_REQUIRES_REVIEW');
      if(meta.role==='radio'&&meta.type!=='radio'&&desired&&!meta.state)genericRequire(target.protocolBinding&&context.protocol?.canCheck?
        await context.protocol.canCheck(target,optionMaterial):await target.handle.evaluate(element=>{
        const group=element.closest('[role="radiogroup"]');return !!group&&![...group.querySelectorAll('[role="radio"]')].some(other=>other!==element&&other.getAttribute('aria-checked')==='true');
      }),'PC_GENERIC_EXISTING_VALUE_REQUIRES_REVIEW');
      already=meta.state===desired;
    } else if(operation==='fill'||operation==='select'||meta.role==='option') {
      genericRequire(material.kind!=='file' && typeof material.text==='string','PC_GENERIC_TEXT_SOURCE_REQUIRED');
      checkLength(meta,material.text);
      if(meta.role==='option'){
        genericRequire(material.text===meta.name,'PC_GENERIC_OPTION_SOURCE_MISMATCH');
        genericRequire(selectionTarget.meta.state===''||selectionTarget.meta.state===material.text,'PC_GENERIC_EXISTING_VALUE_REQUIRES_REVIEW');
      }
      else if(operation==='select'&&meta.tag==='select') {
        const matches=meta.options.filter(item=>!item.disabled&&item.label===optionMaterial.text);
        genericRequire(matches.length===1,'PC_GENERIC_OPTION_AMBIGUOUS');option=matches[0];
        already=meta.state.index===option.index;
        genericRequire(already||meta.state.value==='','PC_GENERIC_EXISTING_VALUE_REQUIRES_REVIEW');
      }else if(operation==='select'&&meta.role==='combobox'){
        // 공개 옵션의 불일치는 실행권과 실패 영수증을 만들기 전에 판정한다.
        if(meta.options.length)genericRequire(meta.options.filter(o=>!o.disabled&&o.label===optionMaterial.text).length===1,'WEB_ACTION_MATERIAL_UNCERTAIN');
        // 선택지가 관찰에 없는 단추형 선택 칸은 허가 전에 목록을 한 번 열어 읽는다. 승인 값과 같은 선택지가 하나가 아니면 실행하지 않는다.
        else if(meta.tag==='button'&&meta.state===''&&!target.protocolBinding){
          const probed=await probeGenericComboboxOptions(target,signal);
          if(probed){const usable=probed.filter(option=>!option.disabled);
            // 열어 본 선택지에도 표기 대응표를 적용한다. 관찰에 선택지가 없는 단추형 칸은 위의 대응을 거치지 못해, 저장한 값('공학')과
            // 선택지('공학계열')의 글자가 다르면 값이 있는데도 물었다(2026-11-14 그리팅 다우데이타 전공계열·지원경로).
            const mapped=genericOptionAlias(material.text,usable.map(option=>option.name));
            if(mapped&&mapped!==material.text){optionMaterial={...material,text:mapped};genericOptionProjections.set(receipt,mapped);}
            genericRequire(usable.filter(option=>option.name===optionMaterial.text).length===1||
              usable.filter(option=>option.name===optionMaterial.text).length===0&&usable.filter(option=>option.primary===optionMaterial.text).length===1,
              'WEB_ACTION_MATERIAL_UNCERTAIN');}
        }
        genericRequire(meta.state===''||meta.state===optionMaterial.text||target.protocolBinding&&await context.protocol?.canSelect?.(target,optionMaterial),'PC_GENERIC_EXISTING_VALUE_REQUIRES_REVIEW');
        const selected=target.protocolBinding?.search?await context.protocol.selection(target,optionMaterial.text):await inspectGenericComboboxSelection(target,optionMaterial.text);
        if(selected){already=true;receipt.selection=selected;}
      } else {
        already=meta.state===inputText||genericSameDigits(meta.state,inputText)||!!meta.calendarDate&&meta.state.length===7&&String(inputText).startsWith(meta.state+'-')||
          !!meta.addressSearch&&meta.state!==''&&genericAddressKey(meta.state)===genericAddressKey(inputText);
        genericRequire(already||meta.state==='','PC_GENERIC_EXISTING_VALUE_REQUIRES_REVIEW');
        if(meta.minLength!==null&&meta.minLength!==undefined)genericRequire(Number.isSafeInteger(meta.minLength)&&meta.minLength>=0&&
          (!material.text.length||material.text.length>=meta.minLength),'PC_GENERIC_NATIVE_CONSTRAINT_MISMATCH');
        // 칸 이름에 '만원'·'(원)' 단위가 붙은 금액 칸에 숫자가 아닌 원문은 넣기 전에 확인 필요로 돌린다. type=number·pattern 칸은
        // 아래 브라우저 검사(NATIVE_CONSTRAINT)가 맡는다(2026-11-13 윈스 '희망연봉 (만원)'에 '회사 내규에 따름'을 넣은 뒤 PC_INPUT_MRS_FIELD_CHANGED로 멈춤).
        if(operation==='fill'&&meta.tag==='input'&&/\(\s*(?:만\s*)?원\s*\)|만원/.test(meta.name??''))
          genericRequire(/^[0-9][0-9,]*(?:\.[0-9]+)?$/.test(material.text.trim()),'WEB_ACTION_MATERIAL_UNCERTAIN');
        // 달력 단추 칸은 글 칸으로 내놓았을 뿐 실제 요소는 단추나 그 단추를 감싼 요소다. 브라우저 입력 검사 대상이 아니다.
        if(['input','textarea'].includes(meta.tag)&&!meta.calendarDate)genericRequire(await target.handle.evaluate((element,{text,allowImplicitDecimalStep})=>{
          const probe=element.cloneNode(false);probe.removeAttribute('id');probe.removeAttribute('name');probe.value=text;
          // 사이트의 공개 숫자 계약과 decimal 표시가 함께 확인된 경우만 기본 step=1을 보정한다.
          // 실제 입력칸은 바꾸지 않으며 명시 step·범위·기타 validity는 그대로 검사한다.
          if(allowImplicitDecimalStep&&element.type==='number'&&element.inputMode==='decimal'&&
            !element.hasAttribute('step')&&probe.validity.stepMismatch)probe.step='any';
          return probe.value===text&&probe.validity.valid;
        },{text:inputText,allowImplicitDecimalStep:context.protocol?.allowImplicitDecimalStep?.(target)===true}),'PC_GENERIC_NATIVE_CONSTRAINT_MISMATCH');
        if(meta.calendarDate)genericRequire(/^\d{4}-\d{2}(?:-\d{2})?$/.test(material.text)&&!Number.isNaN(Date.parse(material.text.length===7?material.text+'-01':material.text)),'PC_GENERIC_DATE_REQUIRES_REVIEW');
        else if(['date','month'].includes(meta.type)) genericRequire((meta.type==='date'?/^\d{4}-\d{2}-\d{2}$/:/^\d{4}-\d{2}$/).test(material.text) &&
          !Number.isNaN(Date.parse(material.text)) && (!meta.min||material.text>=meta.min)&&(!meta.max||material.text<=meta.max),'PC_GENERIC_DATE_REQUIRES_REVIEW');
      }
    }
    // 실행권 발급·시작 기록 전에 검사한다. 가려진 제어를 클릭한 것으로 기록하거나 강제 클릭하지 않는다.
    if(!already&&(['click','check'].includes(operation)||operation==='select'&&meta.role==='combobox'&&
      !meta.editable&&!['input','textarea'].includes(meta.tag)))await prepareGenericPointerTarget(target);
    await assertGenericSnapshot(page,snapshot,target);signal?.throwIfAborted();
    plan={operationId,ownerId:context.ownerId,jobId:context.jobId,siteSessionId:context.siteSessionId,
      origin:context.allowedOrigin,pageUrl:snapshot.pageUrl,pageRevision:snapshot.observation.pageRevision,action,operation,
      materialRef:material?.materialRef??null,sourceSha256:material?.sha256??null,
      ...(material?.kind==='profile'&&sourceScopeKey?{sourceScopeKey,...(sourceBinding?{sourceBinding}:{}),
        ...(sourceAllocation?{sourceAllocationId:sourceAllocation.allocationId}:{})}:{}),
      ...(receipt.fileMaterials?{fileMaterials:receipt.fileMaterials}:{}),
      ...(operation==='upload'&&already?{alreadyMatched:true,existingFileHashes:uploadMaterials.map(item=>item.sha256)}:{})};
    lease=await checkAction(plan);assertGenericLease(lease,plan);
    // 네트워크 승인 대기 중 계정·관찰·자료가 바뀌면 입력하지 않는다.
    if(material) {
      const again=await resolveMaterial(request,signal);checkMaterial(again,context);
      genericRequire(genericDigest(again)===genericDigest(material),'PC_GENERIC_ORIGINAL_CHANGED');
    }
    await assertGenericSnapshot(page,snapshot,target);signal?.throwIfAborted();
    if(already&&operation==='select'&&meta.role==='combobox'&&!target.protocolBinding?.search)genericRequire(
      genericDigest(await inspectGenericComboboxSelection(target,optionMaterial.text))===genericDigest(receipt.selection),
      'PC_GENERIC_OPTION_SELECTION_CHANGED');
    requestEvidence=await captureGenericRequestEvidence({page,snapshot,target,material,optionText:optionMaterial!==material?optionMaterial.text:undefined,knownMaterials,uploadMaterials});
    await context.protocol?.prepare({snapshot,target,material:optionMaterial,uploadMaterials,payloads,plan,evidence:requestEvidence});
    lease.bindEvidence(requestEvidence);
    let shownText,selectedProjection;
    const expectedState=operation==='fill'?inputText:operation==='check'?desired:
      operation==='select'?(meta.tag==='select'?{value:option.value,index:option.index,labels:[option.label]}:optionMaterial.text):
      operation==='upload'?uploadMaterials.map(item=>({name:item.file.name,sizeBytes:item.file.sizeBytes,mimeType:item.file.mimeType})):undefined;
    target.groupTransition=await captureGenericGroupTransition({snapshot,target,material:optionMaterial,expectedState,uploadMaterials});
    const conditionalTransition=await captureGenericConditionalTransition(snapshot,target,operation);
    const previous=await journal.begin({...plan,requestSha256:genericPlanDigest(plan)});
    if(previous?.status==='completed') {
      genericRequire(previous.receipt?.operationId===operationId,'PC_GENERIC_JOURNAL_MISMATCH');
      snapshot.used=true;return {...previous.receipt,replayedReceipt:true};
    }
    genericRequire(previous?.status==='reserved' && previous.fresh===true,'PC_GENERIC_PRIOR_ACTION_UNCERTAIN');reserved=true;
    await lease.consume();signal?.throwIfAborted();snapshot.used=true;
    if(!already) {
      attempted=true;receipt.writeAttempted=true;
      try{
      if(operation==='click') {
        const navigation=await context.protocol?.dispatchClick?.(target,async()=>{
          await assertGenericSnapshot(page,snapshot,target);signal?.throwIfAborted();
        });
        if(navigation)receipt.readOnlyStepNavigation=navigation;
        // 클릭은 끝났는데 그 클릭이 시작한 화면 이동이 5초 안에 끝나지 않은 경우는 실패가 아니다.
        // 이동과 요청의 완료·차단 여부는 아래 lease.verify()가 따로 기다려 판정한다(2026-11-12 토스 지원하기).
        else{
          // 누르기가 시작한 화면 이동이 사이트로 전송된 뒤 응답 없이 멈추는 일이 있다(2026-11-13 토스 지원하기: 전송 확인, 응답 없음).
          // 5초 안에 응답이 없으면 같은 주소를 새 연결로 한 번 다시 연다. 주소는 이미 요청 검사를 통과한 그 이동의 주소다.
          let pendingNavigation=null;const main=page.mainFrame();
          const started=request=>{if(request.isNavigationRequest()&&request.frame()===main&&request.method()==='GET')pendingNavigation=request;};
          const answered=response=>{if(response.request()===pendingNavigation)pendingNavigation=null;};
          const ended=request=>{if(request===pendingNavigation)pendingNavigation=null;};
          page.on('request',started);page.on('response',answered);page.on('requestfailed',ended);page.on('requestfinished',ended);
          try{
            await target.handle.click({timeout:5000}).catch(error=>{
              if(!/click action done[\s\S]*waiting for scheduled navigations to finish/.test(error?.message??''))throw error;
            });
            if(pendingNavigation){
              const url=pendingNavigation.url();pendingNavigation=null;
              await page.goto(url,{waitUntil:'domcontentloaded',timeout:20000});
            }
          }finally{page.off('request',started);page.off('response',answered);page.off('requestfailed',ended);page.off('requestfinished',ended);}
        }
      }
      else if(operation==='fill') {
        if(target.protocolBinding&&context.protocol?.fill){const selected=await context.protocol.fill(target,material.text,()=>context.assertCurrent(context));
          if(target.protocolBinding.search&&selected?.labelVerified)receipt.selection=selected;}
        // 년·월·일 조각 칸은 한 칸에 날짜 전체를 넣을 수 없어 조각별로 넣는다.
        else if(target.meta.dateSegments)await fillDateSegments(page,target.handle,material.text);
        // 달력 단추로만 받는 날짜는 달력을 열어 고른다. 연-월 선택판이면 연·월까지만 들어간다.
        else if(target.meta.calendarDate)await pickCalendarTriggerDate(page,target.handle,material.text,target.meta.calendarPart);
        // '주소 찾기'로만 받는 주소는 검색 창에서 승인한 주소와 같은 결과를 고른다.
        else if(target.meta.addressSearch)await pickAddressFromSearch(page,target.handle,material.text);
        else await target.handle.fill(material.text,{timeout:5000});
      }
      else if(operation==='select'){
        if(meta.tag==='select')await target.handle.selectOption({index:option.index},{timeout:5000});
        else if(target.protocolBinding?.search)receipt.selection=await context.protocol.select(target,optionMaterial.text,async()=>{
          await context.assertCurrent(context);const again=await resolveMaterial(request,signal);checkMaterial(again,context);
          genericRequire(genericDigest(again)===genericDigest(material),'PC_GENERIC_ORIGINAL_CHANGED');
        });
        else receipt.selection=await selectGenericCombobox({target,text:optionMaterial.text,signal,check:async()=>{
          await context.assertCurrent(context);const again=await resolveMaterial(request,signal);checkMaterial(again,context);
          genericRequire(genericDigest(again)===genericDigest(material),'PC_GENERIC_ORIGINAL_CHANGED');
        },reconnect:()=>reconnectGenericTarget(page,snapshot,target,signal)});
        // 법인 표기만 다른 회사 이름을 골랐으면 사이트에 들어간 글자를 대응 결과로 남긴다.
        if(typeof receipt.selection?.projected==='string'){
          selectedProjection=receipt.selection.projected;genericOptionProjections.set(receipt,selectedProjection);delete receipt.selection.projected;
          optionMaterial={...optionMaterial,text:selectedProjection};}
      }
      else if(operation==='check'){
        if(['checkbox','radio'].includes(meta.type))await target.handle.setChecked(desired,{timeout:5000});
        else await target.handle.click({timeout:5000});
      }
      else if(target.protocolBinding?.photo&&context.protocol?.upload)await context.protocol.upload(target,material,payloads,()=>context.assertCurrent(context));
      else await target.handle.setInputFiles(payloads,{timeout:5000});
      }catch(error){
        // 이미 일어난 클릭/입력을 반복하지 않는다. 교체된 동일 항목의 값 확인만 허용한다.
        if(!/not attached|detached|not connected/i.test(error.message))throw error;
        genericRequire((operation!=='click'||selectionTarget)&&!(operation==='select'&&meta.role==='combobox'),'PC_GENERIC_ACTION_DISPATCH_UNCONFIRMED');
        receipt.dispatchInterruptedByRender=true;
      }
    }
    if(operation!=='click'&&!target.protocolBinding?.photo&&!(await context.protocol?.reconnect?.(target)))await reconnectGenericTarget(page,snapshot,target,signal);
    if(target.reconnectedAfterRender)receipt.reconnectedAfterRender=true;
    if(target.groupReconnectedAfterRender)receipt.groupReconnectedAfterRender=true;
    if(operation==='click') {
      receipt.verified=false;receipt.saveRequested=GENERIC_DRAFT.test(meta.name);
      if(context.protocol?.isStepSave?.(target))receipt.stepSaveRequested=true;
      receipt.status=receipt.saveRequested?'save_requested_unverified':'action_dispatched';
      if(selectionTarget){
        await reconnectGenericTarget(page,snapshot,selectionTarget,signal);
        const selected=await selectionTarget.handle.evaluate(describeGenericElement);
        genericRequire(selected.state===material.text,'PC_GENERIC_OPTION_SELECTION_MISMATCH');
        receipt.verified=true;receipt.selection={controlledElementRef:selectionTarget.element.ref,labelVerified:true,
          stateSha256:genericDigest(selected.state),serverCodeVerified:false};
      }
    } else if(operation==='upload') {
      const protocolUpload=await context.protocol?.uploaded(plan);
      const protocolBytes=protocolUpload?.inputSourceSha256??protocolUpload?.multipartSourceSha256;
      const actual=target.protocolBinding&&protocolUpload?.sourceSha256===material.sha256&&protocolBytes===material.sha256?
        (await readGenericTarget(context,target)).state.map(file=>({...file,sha256:protocolBytes})):await inspectGenericSelectedFiles(target.handle);
      genericRequire(genericFilesMatch(actual,uploadMaterials),'PC_GENERIC_FILE_INPUT_MISMATCH');
      receipt.status='file_input_verified';receipt.verified=true;receipt.uploadCompleteVerified=false;
      if(protocolUpload){receipt.uploadCompleteVerified=true;receipt.protocolUpload=protocolUpload;}
    } else {
      const actual=await readGenericTarget(context,target);
      if(already&&operation==='select'&&meta.role==='combobox'&&!target.protocolBinding?.search)genericRequire(
        genericDigest(await inspectGenericComboboxSelection(target,optionMaterial.text))===genericDigest(receipt.selection),
        'PC_GENERIC_OPTION_SELECTION_CHANGED');
      genericRequire(operation==='select'&&meta.tag==='select'?actual.state.index===option.index&&actual.state.labels[0]===optionMaterial.text:
        operation==='check'?actual.state===desired:actual.state===(operation==='fill'?inputText:optionMaterial.text)||
          operation==='fill'&&genericSameDigits(actual.state,inputText)||
          // 연-월 선택판에는 승인 날짜의 연·월까지만 들어간다.
          operation==='fill'&&!!meta.calendarDate&&actual.state.length===7&&String(inputText).startsWith(actual.state+'-')||
          // 주소 검색 결과는 시·도 이름이 정식 표기로 들어온다('경기' → '경기도').
          operation==='fill'&&!!meta.addressSearch&&genericAddressKey(actual.state)===genericAddressKey(inputText),'PC_GENERIC_EXACT_INPUT_MISMATCH');
      // 구분 기호만 달라진 값은 화면에 보이는 형태를 최종 상태로 삼는다.
      if(operation==='fill'&&actual.state!==inputText)shownText=actual.state;
      receipt.status='input_verified';receipt.verified=true;
      if(operation==='select'&&meta.tag==='select')receipt.selection={labelVerified:true,selectedValueSha256:genericHash(option.value),serverCodeVerified:false};
      else if(operation==='select'&&meta.role==='combobox'&&!receipt.selection)receipt.selection={labelVerified:true,stateSha256:genericDigest(actual.state),serverCodeVerified:false};
    }
    receipt.alreadyMatched=already;
    if(receipt.verified&&expectedState!==undefined){
      const finalMeta=await readGenericTarget(context,target);
      genericRequire(genericDigest(finalMeta.state)===genericDigest(shownText??selectedProjection??expectedState),'PC_GENERIC_EXACT_INPUT_MISMATCH');
      receipt.afterStateSha256=genericDigest(finalMeta.state);
      if(shownText!==undefined)receipt.displayProjection={kind:'separator_format',sourceSha256:material.sha256,displaySha256:genericHash(shownText)};
      if(operation==='fill'&&inputText!==material.text)receipt.displayProjection={kind:'date_precision',
        sourceSha256:material.sha256,displaySha256:genericHash(inputText),precision:target.protocolBinding?.basic?.precision??target.protocolBinding?.complex?.mode};
      const effects=await inspectGenericConditionalTransition(page,target,conditionalTransition);if(effects.length)receipt.conditionalEffects=effects;
    }
    receipt.network=await lease.verify();
    if(receipt.saveRequested&&context.protocol){receipt.protocolPreservation=context.protocol.preservation();
      const recovery=context.protocol.recoverySummary?.();if(recovery)receipt.protocolRecovery=recovery;}
    await context.assertCurrent({ownerId:context.ownerId,jobId:context.jobId,siteSessionId:context.siteSessionId});
    await journal.complete(receipt);return receipt;
  } catch(error) {
    if(process.env.JOBIS_STEP_AUTOMATION==='1')globalThis.__jobisLastError=String(error?.stack??error).slice(0,1200)+
      (error?.networkFailure?'\nnetworkFailure='+JSON.stringify(error.networkFailure).slice(0,1500):'');
    snapshot.used=snapshot.used||attempted;
    if(reserved&&plan)await context.protocol?.failed?.(plan,error).catch(()=>{});
    // 실행권을 받은 뒤 시작 기록 전에 화면이 바뀌면 사이트에 쓴 것이 없다. 실패 영수증을 남겨 중앙이 이 실행권을 닫게 한다.
    // 영수증이 없으면 발급된 실행권이 남아 이후 입력이 모두 거절된다(2026-11-15 그리팅 다우데이타: 112번째 판단에서 종료).
    let undispatched=false;
    if(lease&&plan&&!reserved&&!attempted&&['PC_GENERIC_PAGE_CHANGED','PC_GENERIC_ELEMENT_CHANGED'].includes(error?.message)){
      const begun=await journal.begin({...plan,requestSha256:genericPlanDigest(plan)}).catch(()=>null);
      undispatched=begun?.status==='reserved'&&begun.fresh===true;
    }
    if(reserved||undispatched) await journal.complete({...receipt,status:'needs_review',errorCode:/^PC_[A-Z_]{1,100}$/.test(error.message)?error.message:'PC_GENERIC_ACTION_UNCONFIRMED',
      ...(error.networkFailure?{networkFailure:error.networkFailure}:{})}).catch(()=>{});
    throw error;
  } finally {
    snapshot.busy=false;for(const item of payloads)item.buffer.fill(0);await lease?.close();await requestEvidence?.nativeForm?.close();
    await target?.groupTransition?.close();if(target)delete target.groupTransition;
  }
}
