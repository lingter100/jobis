import { assertGenericSnapshot, describeGenericElement } from './generic-action-observer.mjs';
import { captureGenericRequestEvidence } from './generic-request-validator.mjs';
import { selectGenericCombobox } from './generic-combobox.mjs';
import { GENERIC_DRAFT, GENERIC_RISK, assertGenericLease, genericDigest, genericHash,
  genericOrigin, genericPlanDigest, genericRequire, validateGenericAction } from './generic-action-policy.mjs';

const purposes={PHOTO:/증명\s*사진|프로필\s*사진|\bphoto(?:graph)?\b/i,TRANSCRIPT:/성적\s*(?:증명|표)|\btranscript\b/i,
  GRADUATION:/졸업\s*증명|\bdiploma\b|graduation certificate/i,CERTIFICATE:/자격증|자격\s*증빙|\bcertification\b|qualification certificate/i,
  RESUME:/이력서|\bresume\b|\bcv\b/i,PORTFOLIO:/포트폴리오|\bportfolio\b/i,
  EMPLOYMENT_PROOF:/(?:경력|재직)\s*증명|employment (?:certificate|verification)/i,
  COVER_LETTER:/자기\s*소개서|자소서|cover letter/i,CAREER_STATEMENT:/경력\s*기술서|career statement/i,
  EDUCATION:/교육\s*(?:이수|수료)|수료증|training certificate/i,AWARD:/수상|상장|\baward\b/i};

export const genericFilePurposes=meta=>Object.entries(purposes).filter(([,pattern])=>pattern.test(meta.name+' '+meta.description)).map(([purpose])=>purpose);

async function optionControl(snapshot,target){
  const controls=[];
  for(const other of snapshot.targets.values())if(other.frame===target.frame&&other.meta.role==='combobox'&&
    await target.handle.evaluate((option,control)=>{
      const list=option.closest('[role="listbox"]');
      return !!list?.id && ['aria-controls','aria-owns'].some(name=>(control.getAttribute(name)??'').split(/\s+/).includes(list.id));
    },other.handle))controls.push(other);
  genericRequire(controls.length===1,'PC_GENERIC_OPTION_CONTROL_UNCONFIRMED');return controls[0];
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

function checkFile(meta, material, bytes) {
  const file=material.file;
  genericRequire(material.kind==='file' && file && Buffer.isBuffer(bytes) && Number.isSafeInteger(file.sizeBytes) &&
    file.sizeBytes>0 && file.sizeBytes<=10*1024*1024 && bytes.length===file.sizeBytes &&
    file.sha256===material.sha256 && genericHash(bytes)===file.sha256 &&
    typeof file.name==='string' && file.name.length<=200 && !/[\x00-\x1f\\/]/.test(file.name) &&
    ['image/png','image/jpeg','application/pdf'].includes(file.mimeType),'PC_GENERIC_FILE_CHANGED');
  const matches=genericFilePurposes(meta);
  genericRequire(matches.length===1 && matches[0]===material.purpose,'PC_GENERIC_FILE_PURPOSE_UNCONFIRMED');
  genericRequire(!meta.accept.length || meta.accept.some(accept=>accept.startsWith('.')?file.name.toLowerCase().endsWith(accept):
    accept.endsWith('/*')?file.mimeType.startsWith(accept.slice(0,-1)):accept===file.mimeType),'PC_GENERIC_FILE_TYPE_MISMATCH');
  genericRequire(meta.state.length===0,'PC_GENERIC_EXISTING_FILE_REQUIRES_REVIEW');
}

/**
 * 다음 행동과 대상은 모델이 고른다. 모델이 만든 코드·본문·파일 경로는 받지 않는다.
 * 호출자가 중앙 승인에 연결한 journal/checkAction을 제공해야 하며 기본 허용은 없다.
 */
export async function executeGenericAction({page,snapshot,action,checkAction,resolveMaterial,resolveFile,journal,signal,knownMaterials=[]}) {
  validateGenericAction(action,snapshot.observation);
  genericRequire(typeof checkAction==='function' && typeof journal?.begin==='function' && typeof journal?.complete==='function','PC_GENERIC_EXECUTION_BOUNDARY_REQUIRED');
  genericRequire(!snapshot.used && !snapshot.busy,'PC_GENERIC_SNAPSHOT_ALREADY_USED');
  snapshot.busy=true;
  const context=snapshot.context,target=snapshot.targets.get(action.element_ref);
  const checkType=['checkbox','radio'].includes(target?.meta.type)?target.meta.type:target?.meta.role;
  const operation=action.action==='click' && ['checkbox','radio'].includes(checkType)?'check':action.action;
  const operationId=genericDigest([context.jobId,snapshot.observation.id,action]);
  let material,bytes,lease,selectionTarget,reserved=false,attempted=false;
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
      receipt.materialRef=material.materialRef;receipt.sourceSha256=material.sha256;
    }
    let already=false,option,desired;
    if(operation==='upload') {
      genericRequire(typeof resolveFile==='function','PC_GENERIC_FILE_RESOLVER_REQUIRED');
      bytes=await resolveFile(material,request,signal);checkFile(meta,material,bytes);
    } else if(operation==='check') {
      genericRequire(typeof meta.state==='boolean','PC_GENERIC_BOOLEAN_STATE_UNCONFIRMED');
      genericRequire(material.kind==='profile' && (typeof material.boolean==='boolean'||checkType==='radio'&&material.text===meta.name),'PC_GENERIC_BOOLEAN_SOURCE_REQUIRED');
      desired=typeof material.boolean==='boolean'?material.boolean:true;
      genericRequire(!(meta.state===true && !desired),'PC_GENERIC_EXISTING_VALUE_REQUIRES_REVIEW');
      if(meta.type==='radio' && desired && !meta.state) genericRequire(!await target.handle.evaluate(element=>
        [...element.getRootNode().querySelectorAll('input[type="radio"]')].some(other=>other!==element && other.name===element.name &&
          element.name&&other.form===element.form && other.checked)),'PC_GENERIC_EXISTING_VALUE_REQUIRES_REVIEW');
      if(meta.role==='radio'&&meta.type!=='radio'&&desired&&!meta.state)genericRequire(await target.handle.evaluate(element=>{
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
        const matches=meta.options.filter(item=>!item.disabled&&item.label===material.text);
        genericRequire(matches.length===1,'PC_GENERIC_OPTION_AMBIGUOUS');option=matches[0];
        already=meta.state.index===option.index;
        genericRequire(already||meta.state.value==='','PC_GENERIC_EXISTING_VALUE_REQUIRES_REVIEW');
      }else if(operation==='select'&&meta.role==='combobox'){
        genericRequire(meta.state===''||meta.state===material.text,'PC_GENERIC_EXISTING_VALUE_REQUIRES_REVIEW');
      } else {
        already=meta.state===material.text;
        genericRequire(already||meta.state==='','PC_GENERIC_EXISTING_VALUE_REQUIRES_REVIEW');
        if(meta.minLength!==null&&meta.minLength!==undefined)genericRequire(Number.isSafeInteger(meta.minLength)&&meta.minLength>=0&&
          (!material.text.length||material.text.length>=meta.minLength),'PC_GENERIC_NATIVE_CONSTRAINT_MISMATCH');
        if(['input','textarea'].includes(meta.tag))genericRequire(await target.handle.evaluate((element,text)=>{
          const probe=element.cloneNode(false);probe.removeAttribute('id');probe.removeAttribute('name');probe.value=text;
          return probe.value===text&&probe.validity.valid;
        },material.text),'PC_GENERIC_NATIVE_CONSTRAINT_MISMATCH');
        if(['date','month'].includes(meta.type)) genericRequire((meta.type==='date'?/^\d{4}-\d{2}-\d{2}$/:/^\d{4}-\d{2}$/).test(material.text) &&
          !Number.isNaN(Date.parse(material.text)) && (!meta.min||material.text>=meta.min)&&(!meta.max||material.text<=meta.max),'PC_GENERIC_DATE_REQUIRES_REVIEW');
      }
    }
    const plan={operationId,ownerId:context.ownerId,jobId:context.jobId,siteSessionId:context.siteSessionId,
      origin:context.allowedOrigin,pageUrl:snapshot.pageUrl,pageRevision:snapshot.observation.pageRevision,action,operation,
      materialRef:material?.materialRef??null,sourceSha256:material?.sha256??null};
    lease=await checkAction(plan);assertGenericLease(lease,plan);
    // 네트워크 승인 대기 중 계정·관찰·자료가 바뀌면 입력하지 않는다.
    if(material) {
      const again=await resolveMaterial(request,signal);checkMaterial(again,context);
      genericRequire(genericDigest(again)===genericDigest(material),'PC_GENERIC_ORIGINAL_CHANGED');
    }
    await assertGenericSnapshot(page,snapshot,target);signal?.throwIfAborted();
    lease.bindEvidence(await captureGenericRequestEvidence({page,snapshot,target,material,knownMaterials}));
    const previous=await journal.begin({...plan,requestSha256:genericPlanDigest(plan)});
    if(previous?.status==='completed') {
      genericRequire(previous.receipt?.operationId===operationId,'PC_GENERIC_JOURNAL_MISMATCH');
      snapshot.used=true;return {...previous.receipt,replayedReceipt:true};
    }
    genericRequire(previous?.status==='reserved' && previous.fresh===true,'PC_GENERIC_PRIOR_ACTION_UNCERTAIN');reserved=true;
    await lease.consume();signal?.throwIfAborted();snapshot.used=true;
    if(!already) {
      attempted=true;receipt.writeAttempted=true;
      if(operation==='click') await target.handle.click({timeout:5000});
      else if(operation==='fill') await target.handle.fill(material.text,{timeout:5000});
      else if(operation==='select'){
        if(meta.tag==='select')await target.handle.selectOption({index:option.index},{timeout:5000});
        else receipt.selection=await selectGenericCombobox({target,text:material.text,signal,check:async()=>{
          await context.assertCurrent(context);const again=await resolveMaterial(request,signal);checkMaterial(again,context);
          genericRequire(genericDigest(again)===genericDigest(material),'PC_GENERIC_ORIGINAL_CHANGED');
        }});
      }
      else if(operation==='check'){
        if(['checkbox','radio'].includes(meta.type))await target.handle.setChecked(desired,{timeout:5000});
        else await target.handle.click({timeout:5000});
      }
      else await target.handle.setInputFiles({name:material.file.name,mimeType:material.file.mimeType,buffer:bytes},{timeout:5000});
    }
    if(operation==='click') {
      receipt.verified=false;receipt.saveRequested=GENERIC_DRAFT.test(meta.name);
      receipt.status=receipt.saveRequested?'save_requested_unverified':'action_dispatched';
      if(selectionTarget){
        const selected=await selectionTarget.handle.evaluate(describeGenericElement);
        genericRequire(selected.state===material.text,'PC_GENERIC_OPTION_SELECTION_MISMATCH');
        receipt.verified=true;receipt.selection={controlledElementRef:selectionTarget.element.ref,labelVerified:true,
          stateSha256:genericDigest(selected.state),serverCodeVerified:false};
      }
    } else if(operation==='upload') {
      const actual=await target.handle.evaluate(async element=>{
        if(element.files.length!==1)return null;const file=element.files[0];
        const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
        return {name:file.name,sizeBytes:file.size,mimeType:file.type,sha256:[...new Uint8Array(digest)].map(value=>value.toString(16).padStart(2,'0')).join('')};
      });
      genericRequire(actual && actual.name===material.file.name && actual.sizeBytes===material.file.sizeBytes &&
        actual.mimeType===material.file.mimeType && actual.sha256===material.sha256,'PC_GENERIC_FILE_INPUT_MISMATCH');
      receipt.status='file_input_verified';receipt.verified=true;receipt.uploadCompleteVerified=false;
    } else {
      const actual=await target.handle.evaluate(describeGenericElement);
      genericRequire(operation==='select'&&meta.tag==='select'?actual.state.index===option.index&&actual.state.labels[0]===material.text:
        operation==='check'?actual.state===desired:actual.state===material.text,'PC_GENERIC_EXACT_INPUT_MISMATCH');
      receipt.status='input_verified';receipt.verified=true;
      if(operation==='select'&&meta.tag==='select')receipt.selection={labelVerified:true,selectedValueSha256:genericHash(option.value),serverCodeVerified:false};
    }
    receipt.alreadyMatched=already;
    receipt.network=await lease.verify();
    await context.assertCurrent({ownerId:context.ownerId,jobId:context.jobId,siteSessionId:context.siteSessionId});
    await journal.complete(receipt);return receipt;
  } catch(error) {
    snapshot.used=snapshot.used||attempted;
    if(reserved) await journal.complete({...receipt,status:'needs_review',errorCode:/^PC_[A-Z_]{1,100}$/.test(error.message)?error.message:'PC_GENERIC_ACTION_UNCONFIRMED'}).catch(()=>{});
    throw error;
  } finally {
    snapshot.busy=false;bytes?.fill(0);await lease?.close();
  }
}
