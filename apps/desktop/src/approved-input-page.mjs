import { createHash, randomUUID } from "node:crypto";
import { AgentError } from "./agent-client.mjs";
import { inputAuthenticationRequired } from "./input-authentication.mjs";
import { describeNextControl, isNextControl } from "./input-next-step.mjs";
import { repeatRowScope } from "./input-repeat-row.mjs";
import { describeNativeRadio, nativeRadioMember, nativeRadioValue } from "./native-radio.mjs";
import { describeHiddenFileSurface } from "./hidden-file-surface.mjs";
import { describeInputElement as metadata } from "./input-element-metadata.mjs";
import { mrsUploadDisplay } from "./mrs-upload-display.mjs";
import {captureMrsComplex,readMrsComplex,verifyMrsComplex,applyMrsComplex} from './mrs-complex-fields.mjs';
import {captureMrsPhoto,readMrsPhoto,applyMrsPhoto} from './mrs-photo.mjs';
import {captureFairyFields,readFairyField,verifyFairyField,applyFairyField} from './fairy-fields.mjs';
import {readFairyUpload,verifyFairyUpload,describeFairyUpload} from './fairy-upload.mjs';

const hash = (value) => createHash("sha256").update(value).digest("hex");
const purposePatterns = {
  PHOTO: /증명\s*사진|프로필\s*사진|반명함|\bphoto(?:graph)?\b/i,
  TRANSCRIPT: /성적\s*(?:증명|표|증빙|확인)|\btranscript\b/i,
  GRADUATION: /졸업|학위\s*취득|\bdiploma\b/i,
  CERTIFICATE: /자격증|자격\s*(?:취득|증빙)|\bcertification\b/i,
  PORTFOLIO: /포트폴리오|작품집|\bportfolio\b/i,
  RESUME: /이력서|\bresume\b|\bcv\b/i,
  CAREER_STATEMENT: /경력\s*기술서|\bcareer\s+statement\b/i,
  EMPLOYMENT_PROOF: /(?:경력|재직)\s*증명서|\bemployment\s+(?:certificate|verification)\b/i,
  COVER_LETTER: /자기\s*소개서|자소서|\bcover\s+letter\b/i,
  EDUCATION: /교육\s*(?:이수|수료|증명)|수료증|\btraining\s+certificate\b/i,
  AWARD: /수상|상장|입상|\baward\b/i,
  MILITARY: /병적\s*증명|병역\s*증명|군\s*경력\s*증명/i,
};
function purpose(label) {
  const candidates = Object.keys(purposePatterns).filter((key) =>
    purposePatterns[key].test(label),
  );
  return candidates.length === 1 ? candidates[0] : null;
}
function require(ok, code) {
  if (!ok) throw new AgentError(code);
}
function origin(frame) {
  while (
    ["about:blank", "about:srcdoc"].includes(frame.url()) &&
    frame.parentFrame()
  )
    frame = frame.parentFrame();
  return new URL(frame.url()).origin;
}
async function state(handle) {
  // 현재 값 원문은 PC 메모리 안에서만 비교하고 중앙 관찰이나 로그로 보내지 않는다.
  const value = await handle.evaluate((e) =>
    e.type === "file"
      ? e.files.length ? [...e.files].map((f) => [f.name, f.size, f.type])
        : [...(e.closest('[data-scope="file-upload"][data-part="root"]')?.querySelectorAll('[data-part="item-name"]') || [])]
            .map(item => ["saved-file-display", item.textContent])
      : e.tagName === "SELECT" ? { value: e.value, index: e.selectedIndex, label: e.selectedOptions[0]?.label.trim() ?? "" }
      : e.isContentEditable
        ? e.innerText
        : e.value,
  );
  return {
    hash: hash(JSON.stringify(value)),
    empty: Array.isArray(value) ? value.length === 0 : typeof value === "object" ? value.value === "" : value === "",
    value,
  };
}
async function targetState(target) {
  if(target.fairyUpload)return readFairyUpload(target);
  if(target.fairyField)return readFairyField(target);
  if(target.mrsPhoto)return readMrsPhoto(target);
  if(target.mrsComplex) return readMrsComplex(target);
  if (!target.radio) return state(target.handle);
  const value = await target.handle.evaluate(nativeRadioValue);
  return { value, hash: hash(JSON.stringify(value)), empty: value.length === 0 };
}
// 파일 선택 버튼이 업로드 완료 표시로 바뀌어도 같은 칸의 식별 정보는 보존한다.
function stableUploadSurface(surface) {
  if (!surface || !["group_chooser", "group_uploaded", "mrs_chooser", "mrs_uploaded"].includes(surface.mode)) return surface;
  const {triggerId: _triggerId, ...stable} = surface;
  return {...stable, mode: surface.mode.startsWith('mrs_')?'mrs_file':"group_file"};
}
async function targetVisible(target) {
  if(target.fairyUpload)return await target.handle.evaluate(describeFairyUpload)!==null;
  if (target.completedMrs) return target.uploadLabel.evaluate(mrsUploadDisplay, target.completedMrs);
  if (!target.uploadLabel) return target.handle.isVisible();
  const surface = await target.handle.evaluate(describeHiddenFileSurface, {label: target.uploadLabel, trigger: target.uploadTrigger, completed:target.uploaded===true});
  return surface !== null && JSON.stringify(stableUploadSurface(surface)) === JSON.stringify(stableUploadSurface(target.uploadSurface));
}
async function targetConnected(target) {
  return target.completedMrs ? targetVisible(target) : target.handle.evaluate(e=>e.isConnected);
}
async function radioUnchanged(target) {
  require(JSON.stringify(await target.handle.evaluate(describeNativeRadio)) === JSON.stringify(target.radio), "PC_INPUT_FIELD_CHANGED");
  for (let index = 0; index < target.members.length; index++) {
    const current = await target.handle.evaluateHandle(nativeRadioMember, index);
    try { require(await current.evaluate((element, previous) => element === previous, target.members[index]), "PC_INPUT_ELEMENT_CHANGED"); }
    finally { await current.dispose(); }
  }
}
const blockedLabel =
  /비밀번호|인증\s*(?:번호|코드)|보안\s*문자|주민\s*등록|계좌\s*번호|카드\s*번호|약관|개인정보.*동의|password|captcha|verification code|consent/i;

/** 현재 입력칸과 제한된 다음 버튼을 읽는다. 관찰 자체로 클릭 권한을 주지 않는다. */
export async function captureInputPage(page, context) {
  require(new URL(context.allowedOrigin).protocol === "https:" &&
    new URL(page.url()).origin ===
      context.allowedOrigin, "PC_INPUT_ORIGIN_CHANGED");
  require(!await inputAuthenticationRequired(page, context.allowedOrigin), "PC_LOGIN_REQUIRED");
  const targets = new Map(),
    controlTargets = new Map(),
    controls = [],
    fields = [],
    descriptors = [],
    unread = new Set(),
    acquired = new Set();
  try {
    const fairy=await captureFairyFields(page);
    if(fairy){fields.push(...fairy.fields);descriptors.push(...fairy.descriptors);controls.push(...fairy.controls);for(const [ref,t] of fairy.targets){targets.set(ref,t);acquired.add(t.handle);}for(const [ref,t] of fairy.controlTargets){controlTargets.set(ref,t);acquired.add(t.handle);}for(const reason of fairy.unreadReasons)unread.add(reason);}
    const photo=await captureMrsPhoto(page);
    if(photo){fields.push(photo.target.field);targets.set(photo.target.field.ref,photo.target);descriptors.push(photo.descriptor);acquired.add(photo.target.handle);}
    const complex=await captureMrsComplex(page);
    if(complex){
      fields.push(...complex.fields);descriptors.push(...complex.descriptors);controls.push(...complex.controls);
      for(const [ref,target] of complex.targets){targets.set(ref,target);acquired.add(target.handle);acquired.add(target.row);}
      for(const [ref,target] of complex.controlTargets){controlTargets.set(ref,target);acquired.add(target.handle);acquired.add(target.mrsRepeat.container);}
      unread.add('MRS_COMPLEX_FIELDS_PARTIAL');
    }
    let frameIndex = 0;
    for (const frame of page.frames()) {
      const frameId = frameIndex++;
      if (origin(frame) !== context.allowedOrigin) {
        unread.add("CROSS_ORIGIN_FRAME");
        continue;
      }
      const buttons = await frame.locator('button').elementHandles();
      buttons.forEach(handle=>acquired.add(handle));
      require(buttons.length <= 256, "PC_FORM_TOO_LARGE");
      for(let i=0;i<buttons.length;i++) {
        const handle=buttons[i], meta=await handle.evaluate(describeNextControl);
        if(meta.requiresDraftSave&&await handle.isVisible())unread.add('NAVIGATION_REQUIRES_DRAFT_SAVE');
        const rowScope=repeatRowScope(meta);
        if(!await handle.isVisible() || (!isNextControl(meta)&&!rowScope)) {await handle.dispose();continue;}
        require(controls.length<10,"PC_FORM_TOO_LARGE");
        const ref=`next${frameId}_${i}`;
        controls.push({ref,action:rowScope?"ADD_ROW":"NEXT",label:meta.label});
        descriptors.push({frame:frameId,url:frame.url(),button:i,meta});
        controlTargets.set(ref,{handle,meta,frame,url:frame.url()});
      }
      const rawHandles = await frame
        .locator('input,textarea,select,[contenteditable="true"]')
        .elementHandles();
      const handles=[];
      for(const handle of rawHandles){
        // 사진 업로드 뒤 사라지는 선택기는 일반 필드 번호에 포함하지 않는다.
        if(photo&&await handle.evaluate((e,group)=>e.type==='file'&&group.contains(e),photo.target.handle)){await handle.dispose();continue;}
        handles.push(handle);
      }
      handles.forEach((handle) => acquired.add(handle));
      if (handles.length > 256) {
        await Promise.all(handles.map((h) => h.dispose()));
        throw new AgentError("PC_FORM_TOO_LARGE");
      }
      for (let i = 0; i < handles.length; i++) {
        const handle = handles[i];
        let retained = false;
        try {
          const meta = await handle.evaluate(metadata);
          // Fairy의 이름 있는 칸은 서버 양식 정의와 대조한 전용 관찰만 사용한다.
          if(fairy&&await handle.evaluate(e=>!!e.name||e.type==='file'))continue;
          if(complex && await handle.evaluate((e,rows)=>rows.some(r=>r.contains(e)),complex.rows)) continue;
          if (meta.type === "radio") {
            const radio = await handle.evaluate(describeNativeRadio);
            if (radio.index !== 0) continue;
            descriptors.push({frame: frameId, url: frame.url(), index: i, radio});
            if (!radio.valid || radio.label.length > 10000 || radio.options.some((o) => !o.label || o.label.length > 500 || !o.visible) ||
                blockedLabel.test([radio.label, ...radio.options.map((o) => o.label)].join(" ")) ||
                /동의|agree|accept terms/i.test([radio.label, ...radio.options.map((o) => o.label)].join(" "))) {
              unread.add("RADIO_REQUIRES_REVIEW");
              continue;
            }
            const ref = `f${frameId}_${i}`;
            const field = { ref, kind: "RADIO", label: radio.label, required: radio.required,
              maxLength: null, lengthUnit: null, filePurpose: null, accept: [], maxBytes: null,
              options: radio.options.map(({ref,label,disabled}) => ({ref,label,disabled})) };
            const members = [handle];
            for (let index = 1; index < radio.options.length; index++) {
              const candidate = await handle.evaluateHandle(nativeRadioMember, index);
              acquired.add(candidate);
              const member = candidate.asElement();
              require(member, "PC_INPUT_ELEMENT_CHANGED");
              acquired.add(member);members.push(member);
            }
            const target = {handle,meta,field,frame,url:frame.url(),radio,members};
            target.state = await targetState(target);
            require(fields.length < 100, "PC_FORM_TOO_LARGE");fields.push(field);targets.set(ref,target);
            retained = true;
            continue;
          }
          if (
            meta.disabled ||
            meta.readonly ||
            ["hidden", "password", "submit", "reset", "button"].includes(
              meta.type,
            )
          )
            continue;
          let uploadSurface = null;
          if (!(await handle.isVisible()) || (meta.type === "file" && meta.groupBinding)) {
            if (meta.type === "file") uploadSurface = await handle.evaluate(describeHiddenFileSurface);
            if (!uploadSurface) {
              if (meta.type === "file") unread.add("HIDDEN_UPLOAD_CONTROL");
              continue;
            }
          }
          descriptors.push({
            frame: frameId,
            url: frame.url(),
            index: meta.platformBinding?.platform === 'mrs2' ? 'mrs-' + hash(JSON.stringify(meta)) : i,
            meta,
            uploadSurface: stableUploadSurface(uploadSurface),
          });
          if (
            !meta.label ||
            meta.label.length > 9000 ||
            meta.group.length > 500
          ) {
            unread.add("LABEL_REQUIRES_REVIEW");
            continue;
          }
          if (blockedLabel.test(meta.label + " " + meta.group)) {
            unread.add("SENSITIVE_CONTROL");
            continue;
          }
          // input/contenteditable은 선택·날짜 위젯의 내부 칸이기도 하다. 단순 fill로 선택을 대신하지 않는다.
          if ((meta.editable || meta.tag === "input") && !["", "textbox"].includes(meta.role)) {
            unread.add("CUSTOM_WIDGET_REQUIRES_REVIEW");
            continue;
          }
          const isFile = meta.type === "file";
          const isSelect = meta.tag === "select";
          const isText =
            meta.tag === "textarea" ||
            meta.editable ||
            (meta.tag === "input" &&
              ["text", "search", "email", "tel", "url"].includes(meta.type));
          if (!isFile && !isText && !isSelect) {
            unread.add("CONTROL_REQUIRES_PROFILE_MAPPING");
            continue;
          }
          if (isFile && meta.multiple) {
            unread.add("MULTIPLE_UPLOAD_REQUIRES_REVIEW");
            continue;
          }
          if (isSelect && (meta.multiple || meta.optionsCount > 100 || !meta.options.length ||
              meta.options.some((o) => o.label.length > 500 || /동의|agree|consent|accept terms/i.test(o.label)) ||
              /동의|agree|consent|accept terms/i.test(meta.label + " " + meta.group))) {
            unread.add("SELECT_REQUIRES_REVIEW");
            continue;
          }
          if (
            meta.limitRequiresReview ||
            (meta.maxLength !== null &&
              (!Number.isSafeInteger(meta.maxLength) ||
                meta.maxLength < 0 ||
                meta.maxLength > 1000000))
          ) {
            unread.add("LENGTH_REQUIRES_REVIEW");
            continue;
          }
          if (
            meta.accept.some(
              (s) =>
                !/^(?:\.[a-zA-Z0-9]{1,12}|[a-zA-Z0-9.+-]+\/(?:[a-zA-Z0-9.+-]+|\*))$/.test(
                  s,
                ),
            ) ||
            meta.accept.length > 20
          ) {
            unread.add("FILE_TYPE_REQUIRES_REVIEW");
            continue;
          }
          const ref = `f${frameId}_${i}`;
          const label = meta.group
            ? `${meta.group}\n${meta.label}`
            : meta.label;
          const field = {
            ref,
            kind: isFile ? "FILE" : isSelect ? "SELECT" : "TEXT",
            label,
            required: meta.required,
            maxLength: isText ? meta.maxLength : null,
            lengthUnit: isText && meta.maxLength !== null ? "UTF16" : null,
            filePurpose: isFile ? purpose(label) : null,
            accept: isFile ? meta.accept : [],
            maxBytes: null,
            options: isSelect ? meta.options.map(({ref,label,disabled}) => ({ref,label,disabled})) : [],
            controlType: isText ? meta.editable ? "EDITOR" : meta.tag === "textarea" ? "TEXTAREA" : "INPUT" : null,
          };
          require(fields.length < 100, "PC_FORM_TOO_LARGE");
          let uploadLabel, uploadTrigger;
          if (uploadSurface) {
            uploadLabel = uploadSurface.mrsDepth
              ? await handle.evaluateHandle((e,depth)=>{let box=e;for(let i=0;i<depth;i++)box=box.parentElement;return box.querySelector(':scope > span[aria-hidden="true"]').nextElementSibling.querySelector(':scope > p')},uploadSurface.mrsDepth)
              : await handle.evaluateHandle(e => e.labels[0] || e.closest('[role="group"]')?.querySelector('label'));
            acquired.add(uploadLabel);
            if (["group_chooser","mrs_chooser"].includes(uploadSurface.mode)) {
              const candidate = uploadSurface.mrsDepth
                ? await handle.evaluateHandle((e,depth)=>{let box=e;for(let i=0;i<depth;i++)box=box.parentElement;return [...box.querySelectorAll('button')].find(b=>b.innerText.trim()==='첨부파일 추가')},uploadSurface.mrsDepth)
                : await handle.evaluateHandle(e => e.closest('[data-scope="file-upload"][data-part="root"]')?.querySelector('[data-part="dropzone"][role="button"],[data-scope="file-upload"][data-part="trigger"]'));
              acquired.add(candidate);
              uploadTrigger = candidate.asElement();
              require(uploadTrigger, "PC_INPUT_ELEMENT_CHANGED");
            }
            require(JSON.stringify(await handle.evaluate(describeHiddenFileSurface, {label: uploadLabel, trigger: uploadTrigger})) ===
              JSON.stringify(uploadSurface), "PC_INPUT_ELEMENT_CHANGED");
          }
          fields.push(field);
          targets.set(ref, {
            handle,
            meta,
            field,
            frame,
            url: frame.url(),
            state: {...await state(handle),...(uploadSurface?.mode==='mrs_uploaded'?{empty:false}: {})},
            uploadSurface,
            uploadLabel,
            uploadTrigger,
          });
          retained = true;
        } finally {
          if (!retained) await handle.dispose();
        }
      }
    }
    for (const completed of context.completedMrsUploads || []) {
      require(await targetVisible(completed), "PC_UPLOAD_DISPLAY_CHANGED");
      descriptors.push(completed.completedDescriptor);
    }
    // 완료 파일의 input은 서버 응답 뒤 제거된다. 같은 살아 있는 제목과 전송 영수증을 유지한다.
    if (context.completedMrsUploads?.length) descriptors.sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
    else if (descriptors.some(d=>d.meta?.platformBinding?.platform==='mrs2')) descriptors.sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
    require(fields.length > 0 || context.completedMrsUploads?.length, "PC_NO_SUPPORTED_FIELDS");
    return {
      input: {
        id: randomUUID(),
        expectedOwnerId: context.expectedOwnerId,
        postingId: context.postingId,
        positionId: context.positionId,
        pageUrl: page.url(),
        siteSessionId: context.siteSessionId,
        pageRevision: hash(JSON.stringify(descriptors)),
        fields,
        controls,
      },
      targets,
      controlTargets,
      fieldRevision: hash(JSON.stringify(descriptors.filter(d=>!("button" in d)))),
      descriptors,
      context,
      unreadReasons: [...unread].sort(),
      busy: false,
      blocked: false,
      async close() {
        this.blocked = true;
        await Promise.all(
          [...targets.values()].flatMap((t) => [...(t.members || [t.handle]), ...(t.row ? [t.row] : []), ...(t.uploadLabel ? [t.uploadLabel] : []), ...(t.uploadTrigger ? [t.uploadTrigger] : [])].map((h) => h.dispose().catch(() => {}))),
        );
        targets.clear();
        await Promise.all([...controlTargets.values()].flatMap(t=>[t.handle,...(t.mrsRepeat?[t.mrsRepeat.container]:[])].map(h=>h.dispose().catch(()=>{}))));
        controlTargets.clear();
      },
    };
  } catch (error) {
    await Promise.all(
      [...acquired].map((handle) => handle.dispose().catch(() => {})),
    );
    throw error;
  }
}

async function unchanged(page, snapshot, target, allowMatchingAutofill=false) {
  require(!snapshot.blocked &&
    page.url() === snapshot.input.pageUrl &&
    target.frame.url() === target.url, "PC_INPUT_PAGE_CHANGED");
  require((await target.handle.evaluate((e) => e.isConnected)) &&
    (await targetVisible(target)), "PC_INPUT_ELEMENT_CHANGED");
  if(target.fairyUpload)await verifyFairyUpload(target);
  else if(target.fairyField)await verifyFairyField(target);
  else if(target.mrsComplex) await verifyMrsComplex(target);
  else if(!target.mrsPhoto) require(JSON.stringify(await target.handle.evaluate(metadata)) ===
    JSON.stringify(target.meta), "PC_INPUT_FIELD_CHANGED");
  if (target.radio) await radioUnchanged(target);
  const current=await targetState(target);
  require(current.hash===target.state.hash || allowMatchingAutofill&&target.fairyField?.mode==='text'&&target.state.empty,
    "PC_INPUT_VALUE_CHANGED");
  const latest = await captureInputPage(page, snapshot.context);
  try {
    require(latest.input.pageRevision ===
      snapshot.input.pageRevision, "PC_INPUT_PAGE_CHANGED");
  } finally {
    await latest.close();
  }
  return current;
}

/** 승인한 한 칸만 입력한다. 받은 문자열을 코드나 요소 선택자로 해석하지 않는다. */
export async function applyApprovedField({
  page,
  snapshot,
  client,
  device,
  approvalId,
  observationHash,
  action,
  assertOwner,
  signal,
  prepareUpload,
  onUploadTransferred,
}) {
  require(action &&
    Object.keys(action).sort().join(",") === "action,fieldRef,materialRef" &&
    ["fill", "upload", "select", "check"].includes(action.action), "PC_INPUT_ACTION_INVALID");
  require(!snapshot.busy &&
    !snapshot.blocked, "PC_INPUT_SESSION_BUSY_OR_BLOCKED");
  const target = snapshot.targets.get(action.fieldRef);
  require(target, "PC_INPUT_FIELD_UNKNOWN");
  require(typeof assertOwner === "function", "PC_INPUT_OWNER_CHECK_REQUIRED");
  snapshot.busy = true;
  let inputStage='check_owner', bytes, option, transfer,
    started = false;
  const request = {
    observationHash,
    siteSessionId: snapshot.input.siteSessionId,
    pageRevision: snapshot.input.pageRevision,
    fieldRef: action.fieldRef,
  };
  try {
    signal?.throwIfAborted();
    await assertOwner();
    inputStage='check_before_resolve';
    const observed=await unchanged(page, snapshot, target,true);
    inputStage='resolve_material';
    let result = await client.resolve(device, approvalId, request);
    const verify = (result) =>
      require(result.approvalId === approvalId &&
        result.fieldRef === action.fieldRef &&
        result.observationHash === observationHash &&
        result.material?.materialRef ===
          action.materialRef, "PC_APPROVED_MATERIAL_MISMATCH");
    verify(result);
    let material = result.material;
    if(observed.hash!==target.state.hash){
      // 검색 선택이 발급기관 등을 자동 채운 경우, 승인 원문과 같은 값만 읽어 인정한다.
      // 다른 값·파일·검색 코드·날짜·라디오를 이 예외로 덮어쓰지 않는다.
      require(action.action==='fill'&&material.kind==='profile'&&target.fairyField?.mode==='text'&&target.state.empty&&
        observed.value===material.text&&hash(material.text)===material.sha256,'PC_INPUT_VALUE_CHANGED');
      target.state=observed;
    }
    if (action.action === "upload") {
      require(target.field.kind === "FILE" &&
        material.kind === "file", "PC_INPUT_KIND_MISMATCH");
      require(target.field.filePurpose &&
        target.field.filePurpose ===
          material.purpose, "PC_FILE_PURPOSE_MISMATCH");
      require(target.state.empty, "PC_EXISTING_FILE_REQUIRES_REVIEW");
      bytes = await client.file(
        device,
        approvalId,
        request,
        material.file,
        signal,
      );
      // 다운로드 도중 원본 변경/승인 철회가 있으면 업로드를 시작하지 않는다.
      result = await client.resolve(device, approvalId, request);
      verify(result);
      require(JSON.stringify(result.material) ===
        JSON.stringify(material), "PC_APPROVED_MATERIAL_MISMATCH");
    } else if (action.action === "select" || action.action === "check") {
      require(target.field.kind === (action.action === "select" ? "SELECT" : "RADIO") && material.kind === "profile" && typeof material.text === "string", "PC_INPUT_KIND_MISMATCH");
      require(hash(material.text) === material.sha256, "PC_ANSWER_CONTENT_CHANGED");
      const matches = (target.fairyField || target.radio || target.meta).options.filter((o) => !o.disabled && o.label === material.text);
      require(matches.length === 1 && material.text.trim(), "PC_INPUT_OPTION_REQUIRES_REVIEW");
      option = matches[0];
      require(target.state.empty || (target.fairyField ? target.state.value===material.text : target.radio ? target.state.value.length === 1 && target.state.value[0].index === option.index : target.state.value.index === option.index), "PC_EXISTING_VALUE_REQUIRES_REVIEW");
    } else {
      require(target.field.kind === "TEXT" &&
        (material.kind === "answer" || material.kind === "profile") &&
        typeof material.text === "string", "PC_INPUT_KIND_MISMATCH");
      require(hash(material.text) ===
        material.sha256, "PC_ANSWER_CONTENT_CHANGED");
      require(target.state.empty || target.defaultChoice ||
        target.state.value ===
          material.text, "PC_EXISTING_VALUE_REQUIRES_REVIEW");
      require(target.field.maxLength === null ||
        material.text.length <=
          target.field.maxLength, "PC_ANSWER_LENGTH_EXCEEDED");
    }
    signal?.throwIfAborted();
    await assertOwner();
    inputStage='check_before_input';
    await unchanged(page, snapshot, target);
    signal?.throwIfAborted();
    started = true;
    inputStage='apply_field';
    if(target.fairyField){
      require(action.action===(target.fairyField.mode==='radio'?'check':'fill'),'PC_INPUT_KIND_MISMATCH');
      await applyFairyField(page,target,material.text,async()=>{signal?.throwIfAborted();await assertOwner();});
    } else if(target.mrsComplex) {
      require(action.action==='fill'&&material.kind==='profile','PC_INPUT_KIND_MISMATCH');
      await applyMrsComplex(page,target,material.text,async()=>{signal?.throwIfAborted();await assertOwner();});
    } else if (action.action === "fill") {
      await target.handle.fill(material.text, { timeout: 5000 });
      require((await state(target.handle)).value ===
        material.text, "PC_EXACT_FILL_MISMATCH");
    } else if (action.action === "select") {
      await target.handle.selectOption({ index: option.index }, { timeout: 5000 });
      const actual = (await state(target.handle)).value;
      require(actual.index === option.index && actual.label === material.text && actual.value === option.value, "PC_INPUT_SELECTION_MISMATCH");
    } else if (action.action === "check") {
      await target.members[option.index].check({ timeout: 5000 });
      await radioUnchanged(target);
      const actual = (await targetState(target)).value;
      require(actual.length === 1 && actual[0].index === option.index && actual[0].value === option.value, "PC_INPUT_SELECTION_MISMATCH");
    } else {
      if (prepareUpload) transfer = await prepareUpload({file: material.file, bytes, field: target.field,
        record: onUploadTransferred ? proof=>onUploadTransferred({fieldRef:action.fieldRef,materialRef:action.materialRef,proof}) : undefined,
        check: async () => {
          signal?.throwIfAborted(); await assertOwner();
          const current = await client.resolve(device, approvalId, request); verify(current);
          require(JSON.stringify(current.material) === JSON.stringify(material), "PC_APPROVED_MATERIAL_MISMATCH");
        }});
      if(target.fairyUpload)require(transfer,'PC_FAIRY_UPLOAD_TRANSFER_REQUIRED');
      if(target.mrsPhoto){
        require(transfer,'PC_MRS_PHOTO_TRANSFER_REQUIRED');
        await applyMrsPhoto(page,target,material.file,bytes,async()=>{signal?.throwIfAborted();await assertOwner();});
        await transfer.verify();
        const until=Date.now()+5000;
        while((await readMrsPhoto(target)).empty&&Date.now()<until)await new Promise(r=>setTimeout(r,50));
        require(!(await readMrsPhoto(target)).empty,'PC_UPLOAD_DISPLAY_CHANGED');
        target.uploaded=true;
      }else{
      if (target.uploadTrigger) {
        const [chooser] = await Promise.all([
          page.waitForEvent("filechooser", {timeout: 5000}),
          target.uploadTrigger.click({timeout: 5000}),
        ]);
        require(await chooser.element().evaluate((element, expected) => element === expected, target.handle), "PC_UPLOAD_CHOOSER_MISMATCH");
        await unchanged(page, snapshot, target);
        await assertOwner();
        signal?.throwIfAborted();
      }
      await target.handle.setInputFiles(
        {
          name: material.file.name,
          mimeType: material.file.mimeType,
          buffer: bytes,
        },
        { timeout: 5000 },
      );
      const actual = await target.handle.evaluate(async (e) => {
        if (e.files.length !== 1) return null;
        const f = e.files[0];
        return {
          name: f.name,
          sizeBytes: f.size,
          mimeType: f.type,
          sha256: [
            ...new Uint8Array(
              await crypto.subtle.digest("SHA-256", await f.arrayBuffer()),
            ),
          ]
            .map((x) => x.toString(16).padStart(2, "0"))
            .join(""),
        };
      });
      require(actual &&
        actual.name === material.file.name &&
        actual.sizeBytes === material.file.sizeBytes &&
        actual.mimeType === material.file.mimeType &&
        actual.sha256 === material.file.sha256, "PC_UPLOAD_CONTENT_MISMATCH");
      if (transfer) await transfer.verify();
      target.uploaded = true;
      if (target.uploadSurface?.mode === 'mrs_chooser' && transfer) {
        const deadline=Date.now()+5000;
        while(await target.handle.evaluate(e=>e.isConnected) && Date.now()<deadline) {
          signal?.throwIfAborted();await new Promise(resolve=>setTimeout(resolve,50));
        }
        require(!await target.handle.evaluate(e=>e.isConnected), "PC_UPLOAD_DISPLAY_CHANGED");
        target.completedMrs = {label:target.field.label,name:material.file.name,pageUrl:page.url()};
        require(await targetVisible(target), "PC_UPLOAD_DISPLAY_CHANGED");
        target.completedDescriptor = snapshot.descriptors.find(d=>d.meta?.platformBinding?.platform==='mrs2' &&
          d.meta.label===target.meta.label && d.meta.type==='file');
        require(target.completedDescriptor, "PC_UPLOAD_DISPLAY_CHANGED");
        snapshot.context.completedMrsUploads ??= [];
        require(!snapshot.context.completedMrsUploads.some(t=>t.uploadLabel===target.uploadLabel), "PC_UPLOAD_DISPLAY_CHANGED");
        snapshot.context.completedMrsUploads.push(target);
      }
      }
    }
    inputStage='verify_field';
    require(page.url() === snapshot.input.pageUrl &&
      target.frame.url() === target.url &&
      await targetConnected(target) && await targetVisible(target), "PC_INPUT_PAGE_CHANGED");
    if(target.mrsComplex) await verifyMrsComplex(target);
    if(target.fairyField)await verifyFairyField(target);
    if(target.fairyUpload)await verifyFairyUpload(target);
    require(target.fairyUpload || target.fairyField || target.mrsComplex || target.mrsPhoto || target.completedMrs || JSON.stringify(await target.handle.evaluate(metadata)) ===
      JSON.stringify(target.meta), "PC_INPUT_FIELD_CHANGED");
    target.state = await targetState(target);
    return {
      fieldRef: action.fieldRef,
      materialRef: action.materialRef,
      sha256: material.kind === "file" ? material.file.sha256 : material.sha256,
      inputVerified: true,
      persisted: false,
      submissionAuthorized: false,
    };
  } catch (error) {
    error.inputStage=inputStage;
    if (started) snapshot.blocked = true;
    error.reobserve = !started && ["PC_INPUT_PAGE_CHANGED", "PC_INPUT_FIELD_CHANGED", "PC_INPUT_ELEMENT_CHANGED"].includes(error.message) && page.url() === snapshot.input.pageUrl;
    throw error;
  } finally {
    try { await transfer?.close(); }
    finally { bytes?.fill(0); snapshot.busy = false; }
  }
}

/** 뒤의 입력 이벤트가 앞서 확인한 값을 바꾸지 않았는지 결과 전달 전에 다시 읽는다. */
export async function verifyAppliedFields(page, snapshot, receipts) {
  for (const receipt of receipts) {
    const target = snapshot.targets.get(receipt.fieldRef);
    require(target && page.url() === snapshot.input.pageUrl && target.frame.url() === target.url &&
      await targetConnected(target) && await targetVisible(target), "PC_INPUT_PREVIOUS_FIELD_CHANGED");
    if(target.mrsComplex) await verifyMrsComplex(target);
    if(target.fairyField)await verifyFairyField(target);
    if(target.fairyUpload)await verifyFairyUpload(target);
    require(target.fairyUpload || target.fairyField || target.mrsComplex || target.mrsPhoto || target.completedMrs || JSON.stringify(await target.handle.evaluate(metadata)) === JSON.stringify(target.meta), "PC_INPUT_PREVIOUS_FIELD_CHANGED");
    if (target.radio) await radioUnchanged(target);
    require((await targetState(target)).hash === target.state.hash, "PC_INPUT_PREVIOUS_VALUE_CHANGED");
    if (target.field.kind === "FILE") {
      if(target.mrsPhoto){require(target.photoSourceSha256===receipt.sha256&&!target.state.empty,'PC_UPLOAD_CONTENT_MISMATCH');continue;}
      const digest = await target.handle.evaluate(async (e) => e.files.length === 1 ?
        [...new Uint8Array(await crypto.subtle.digest("SHA-256", await e.files[0].arrayBuffer()))].map(b=>b.toString(16).padStart(2,"0")).join("") : null);
      require(digest === receipt.sha256, "PC_UPLOAD_CONTENT_MISMATCH");
    }
  }
}

/** 같은 살아 있는 요소에서 재확인한 완료 칸만 새 승인 목록에서 제외한다. */
export async function remainingInputFields(page, next, completed) {
  for (const round of completed) await verifyAppliedFields(page, round.snapshot, round.receipts);
  const fields = [];
  for (const field of next.input.fields) {
    const target = next.targets.get(field.ref);
    if(target.mrsComplex||target.fairyField||target.fairyUpload){
      const done=completed.some(r=>r.receipts.some(receipt=>r.snapshot.targets.get(receipt.fieldRef)?.meta.platformBinding?.name===target.meta.platformBinding.name));
      if(!done) fields.push(field);
      continue;
    }
    const previous = completed.flatMap(round=>round.receipts.map(r=>round.snapshot.targets.get(r.fieldRef)))
      .filter(t=>t.frame === target.frame).map(t=>t.handle);
    if (!await target.handle.evaluate((e, prior)=>prior.some(p=>e===p), previous)) fields.push(field);
  }
  require(fields.length > 0, "PC_INPUT_NO_REMAINING_FIELDS");
  next.input.fields = fields;
}

/** 반복 줄 추가가 승인하지 않은 기존 칸까지 지우거나 바꾸지 않았는지 확인한다. */
export async function verifyExistingInputFields(page, snapshot) {
  for(const target of snapshot.targets.values()) {
    require(page.url()===snapshot.input.pageUrl&&target.frame.url()===target.url&&
      await target.handle.evaluate(e=>e.isConnected)&&await targetVisible(target),"PC_INPUT_PREVIOUS_FIELD_CHANGED");
    if(target.fairyUpload)await verifyFairyUpload(target);
    else if(target.fairyField)await verifyFairyField(target);
    else if(target.mrsComplex) await verifyMrsComplex(target);
    else if(!target.mrsPhoto) require(JSON.stringify(await target.handle.evaluate(metadata))===JSON.stringify(target.meta),"PC_INPUT_PREVIOUS_FIELD_CHANGED");
    if(target.radio)await radioUnchanged(target);
    require((await targetState(target)).hash===target.state.hash,"PC_INPUT_PREVIOUS_VALUE_CHANGED");
  }
}
