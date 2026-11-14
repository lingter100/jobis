import { draftManifestHash } from "./draft-save-runner.mjs";
import {confirmedMrsComplex,mrsComplexStored,mrsComplexProjection} from './mrs-complex-fields.mjs';
import {confirmedMrsBasic,mrsBasicStored,mrsBasicProjection} from './mrs-basic-fields.mjs';
import {confirmedMrsQuestion} from './mrs-question-fields.mjs';
import {verifyMrsAddressValue} from './mrs-address.mjs';
import {
  mrsTarget,
  mrsHash,
  readMrsStep,
  mrsFileBinding,
  MRS_ORIGIN,
} from "./mrs-transfer.mjs";
const require = (ok, code = "PC_DRAFT_MRS_UNSUPPORTED") => {
  if (!ok) throw Error(code);
};
const equal = (a, b) => draftManifestHash(a) === draftManifestHash(b);
export const MRS_ADAPTER = "mrs-step.v1";

/** 조회/저장 JSON의 문항 배열을 DOM의 questionSn/contentSn 경로와 동일하게 만든다. */
export function normalizeMrs(value) {
  if (Array.isArray(value)) return value.map(normalizeMrs);
  if (!value || typeof value !== "object") return value;
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    require(!["__proto__", "constructor", "prototype"].includes(key));
    if (/^question[A-Za-z]+AnswerList$/.test(key) && Array.isArray(item)) {
      out[key] = {};
      for (const row of item) {
        require(Number.isSafeInteger(row.questionSn) && row.questionSn > 0);
        const id = "questionSn-" + row.questionSn;
        require(!Object.hasOwn(out[key], id));
        if (row.answerContentsList) {
          const parts = {};
          for (const content of row.answerContentsList) {
            require(
              Number.isSafeInteger(content.questionContentsSn) &&
                content.questionContentsSn > 0,
            );
            const k = "contentSn-" + content.questionContentsSn;
            require(!Object.hasOwn(parts, k));
            parts[k] = normalizeMrs(content.answerContents);
          }
          out[key][id] = parts;
        } else out[key][id] = normalizeMrs(row.answerContents);
      }
    } else out[key] = normalizeMrs(item);
  }
  return out;
}
function empty(value) {
  if (value === null || value === undefined || value === "") return undefined;
  if (Array.isArray(value)) {
    const a = value.map((v) => empty(v) ?? null);
    return a.some((v) => v !== null) ? a : undefined;
  }
  if (typeof value === "object") {
    const a = Object.entries(value)
      .map(([k, v]) => [k, empty(v)])
      .filter(([, v]) => v !== undefined);
    return a.length ? Object.fromEntries(a) : undefined;
  }
  return value;
}
const at = (obj, path) => path.reduce((value, key) => value?.[key], obj);
// 새 행에 사이트가 발급하는 행 번호 키. 어학 등 실제 저장 상태에서 확인하지 않은 묶음은 넣지 않는다.
const MRS_STEP3_ROW_IDS = {'licenseGroupAnswer.licenseAnswers':'licenseActivitySn',awardAnswers:'awardSn',activityAnswers:'activitySn',
  'languageGroupAnswer.languageExamAnswers':'languageExamSn'};
function normalizeMrsAnswer(value) {
  const data=normalizeMrs(value);
  for(const row of data.licenseGroupAnswer?.licenseAnswers||[]){
    // 직접 등록한 자격의 번호가 존재하면 '번호 없음=false'는 그 값의 파생 상태다.
    // true 또는 번호가 비어 있는 경우는 제외하지 않아 승인하지 않은 변경을 검출한다.
    if(row.directInputRegistNumberNoneYn===false&&typeof row.registNumber==='string'&&row.registNumber.trim()!==''&&
      typeof row.licenseInfo?.name==='string'&&row.licenseInfo.name.trim()!=='')delete row.directInputRegistNumberNoneYn;
  }
  for(const row of data.careerGroupAnswers||[]) {
    // 조회 응답의 파생 플래그만 제외한다. 빈 행/true는 완료 행으로 승격하지 않는다.
    if(row.isEmptyAnswer===false) {
      require(typeof row.company?.name==='string'&&row.company.name.length>0,'PC_DRAFT_SERVER_META_INVALID');
      delete row.isEmptyAnswer;
    }
  }
  return data;
}
function without(data, fields) {
  const out = structuredClone(data);
  for (const { path } of fields) {
    const p = at(out, path.slice(0, -1));
    if (p && typeof p === "object") delete p[path.at(-1)];
  }
  return empty(out) ?? {};
}
function normalizeMrsDerivedContact(data,fields){
  for(const field of fields){
    if(field.basic?.mode!=='code_name'||field.path.join('.')!=='basicInfoGroupAnswers.emergencyContact.emergencyPhoneNumberRelationshipCodeName')continue;
    const contact=data.basicInfoGroupAnswers?.emergencyContact,value=contact?.emergencyPhoneNumberRelationshipCodeName;
    // 저장 응답이 공개 선택 코드의 표시명을 별도 comment에 채운다. 다른 문구는 보존·검출한다.
    if(value?.code&&typeof contact.resumeContactComment==='string'&&contact.resumeContactComment!==''&&
      contact.resumeContactComment===mrsBasicStored(value,field.basic))delete contact.resumeContactComment;
  }
  return data;
}
function fieldValue(data, field) {
  const value = at(data, field.path);
  if (field.kind === "TEXT") {
    if(field.addressSelection){
      const postal=at(data,['addressGroupResumeItemAnswers','currentAddress','zipCode']);
      if((value==null||value==='')&&(postal==null||postal===''))return '';
      return verifyMrsAddressValue(value,postal,field.addressSelection);
    }
    if(field.basic)return mrsBasicStored(value,field.basic);
    if(field.complex){
      const text=mrsComplexStored(value,field.complex);
      if(text && field.reference) require(equal({code:value.code,name:value.name},field.reference),'PC_DRAFT_SEARCH_SELECTION_INVALID');
      return text;
    }
    if (value == null) return "";
    if (field.numeric && typeof value === "number" && Number.isFinite(value))
      return String(value);
    require(typeof value === "string");
    return value;
  }
  if (value == null) return null;
  if(field.photo){require(typeof value==='string'&&value.length>0&&value.length<500);return {photoUid:value};}
  require(
    typeof value === "object" &&
      ["attachFileName,attachFileUid", "attachFileName,attachFileSn,attachFileUid"].includes(Object.keys(value).sort().join()) &&
      (value.attachFileSn == null || Number.isSafeInteger(value.attachFileSn) && value.attachFileSn > 0) &&
      typeof value.attachFileName === "string" &&
      typeof value.attachFileUid === "string",
  );
  // 서버 저장 뒤 붙는 행 번호는 파일 바이트 식별자인 UID와 구분한다.
  return {attachFileName:value.attachFileName,attachFileUid:value.attachFileUid};
}
export function mrsDraftManifest(
  { answer, config, principal },
  target,
  fields,
  assignedRows = [],
) {
  require(String(answer.recruitNoticeSn) === target.notice);
  const data = normalizeMrsDerivedContact(normalizeMrsAnswer(answer.stepResumeItemAnswerDto),fields);
  const principalValue=normalizeMrsDerivedContact(structuredClone(principal.stepResumeItemAnswerDto),fields).basicInfoGroupAnswers;
  for(const field of fields.filter(f=>(f.photo||f.basic)&&f.path[0]==='basicInfoGroupAnswers')){
    const parent=at(principalValue,field.path.slice(1,-1));
    if(parent&&typeof parent==='object')delete parent[field.path.at(-1)];
  }
  // 새 이력의 서버 발급 번호만 비교에서 제외한다. 기존 행 번호·값·순서·추가 행은 보존한다.
  for (const assigned of assignedRows) {
    // 복구가 만든 행의 미확인 사이트 기본값은 승인 칸처럼 양식 비교에서만 제외한다.
    // 새 전공 행에도 서버가 일련번호를 발급한다. 학력 행 번호와 같은 기준으로만 제외한다.
    if (assigned?.key === "collegeMajorSn") {
      require(["collegeGroupAnswers","graduateSchoolGroupAnswers"].includes(assigned.group) &&
        assigned.majorPath === (assigned.group === "collegeGroupAnswers" ? "collegeMajorList" : "graduateSchoolMajorList") &&
        [assigned.index, assigned.majorIndex].every((n) => Number.isSafeInteger(n) && n >= 0 && n < 100), "PC_DRAFT_SERVER_ID_INVALID");
      const major = data[assigned.group]?.[assigned.index]?.[assigned.majorPath]?.[assigned.majorIndex];
      if (major) {
        require(major.collegeMajorSn == null || (Number.isSafeInteger(major.collegeMajorSn) && major.collegeMajorSn > 0), "PC_DRAFT_SERVER_ID_INVALID");
        delete major.collegeMajorSn;
      }
      continue;
    }
    // 사용자가 말풍선으로 넣은 칸과 규약 밖 일반 칸의 승인 원문은 승인 칸처럼 양식 비교에서만 제외한다(2026-11-14 윈스 1단계 저장 승인).
    if (assigned?.entered === true) {
      require(Array.isArray(assigned.path) && assigned.path.length > 1 && assigned.path.length < 12, "PC_DRAFT_SERVER_ID_INVALID");
      const parent = at(data, assigned.path.slice(0, -1));
      if (parent && typeof parent === "object") delete parent[assigned.path.at(-1)];
      continue;
    }
    if (assigned?.siteDefault === true) {
      require(["2", "3"].includes(target.step) && Array.isArray(assigned.path) && assigned.path.length > 1, "PC_DRAFT_SERVER_ID_INVALID");
      const parent = at(data, assigned.path.slice(0, -1));
      if (parent && typeof parent === "object") delete parent[assigned.path.at(-1)];
      continue;
    }
    const {group,index,key}=typeof assigned==='number'
      ? {group:'educationAnswers',index:assigned,key:'educationActivitySn'} : assigned;
    require((group==='educationAnswers'&&key==='educationActivitySn'||['collegeGroupAnswers','highSchoolGroupAnswers','graduateSchoolGroupAnswers'].includes(group)&&key==='academyActivitySn'||
      group==='careerGroupAnswers'&&key==='careerActivitySn'||MRS_STEP3_ROW_IDS[group]===key)&&
      Number.isSafeInteger(index)&&index>=0&&index<100,'PC_DRAFT_SERVER_ID_INVALID');
    const row = at(data, group.split('.'))?.[index];
    if (!row) continue;
    const id = row[key];
    require(id == null ||
      (Number.isSafeInteger(id) && id > 0), "PC_DRAFT_SERVER_ID_INVALID");
    delete row[key];
    // 새 행의 빈 칸은 저장 요청(null·이름 없는 임시 키)과 조회 응답(키 없음·빈 문자열)의 표기가 다르다.
    // 새 행 안에서만 값이 없는 잎을 비교에서 뺀다. 값이 있는 칸의 차이는 그대로 잡는다
    // (2026-11-14 윈스 어학: 시험명만 넣은 새 행을 저장한 뒤 대조가 달라 멈춤).
    {const prune=value=>{if(!value||typeof value!=='object')return;
      for(const [name,item] of Object.entries(value)){prune(item);
        if(item==null||item===''||typeof item==='object'&&!Object.keys(item).length){if(Array.isArray(value))continue;delete value[name];}}};
      prune(row);}
    // 새 어학시험 행에 사이트가 붙이는 미인증 표시(false)와 빈 등급 칸은 승인 값이 아니므로 번호와 함께 제외한다. 인증됨(true)·등급 값은 그대로 대조한다.
    if(key==='languageExamSn'){
      if(row.certificationYn===false)delete row.certificationYn;
      if(row.examGradeCodeName&&row.examGradeCodeName.code==null&&row.examGradeCodeName.name==null)delete row.examGradeCodeName;
    }
    // 새로 발급된 학력 행의 전공 행도 새 행이다. 승인 칸이 있는 전공 행의 발급 번호만 함께 제외한다.
    const majorPath = group === "collegeGroupAnswers" ? "collegeMajorList" : group === "graduateSchoolGroupAnswers" ? "graduateSchoolMajorList" : null;
    if (key === "academyActivitySn" && majorPath) for (const f of fields) {
      if (f.path[0] !== group || Number(f.path[1]) !== index || f.path[2] !== majorPath) continue;
      const major = row[majorPath]?.[Number(f.path[3])];
      if (!major) continue;
      require(major.collegeMajorSn == null || (Number.isSafeInteger(major.collegeMajorSn) && major.collegeMajorSn > 0), "PC_DRAFT_SERVER_ID_INVALID");
      delete major.collegeMajorSn;
    }
  }
  return {
    // 승인한 사진·기본정보 칸만 제외한다. 이름·이메일 등 나머지 신원은 계속 대조한다.
    // 승인한 자식 값을 제외한 뒤 서버의 null → 빈 객체 정규화만 같게 본다.
    // 이름·이메일·전화 등 남은 비어 있지 않은 신원 값은 계속 비교한다.
    principalSha256: draftManifestHash(empty(principalValue) ?? {}),
    targetSha256: draftManifestHash([MRS_ADAPTER, target.notice, target.step]),
    formSha256: draftManifestHash([config, without(data, fields)]),
    state: "draft",
    fields: fields
      .map((f) => {
        const value = fieldValue(data, f);
        return f.kind === "TEXT"
          ? { key: f.key, kind: "TEXT", sha256: mrsHash(value) }
          : {
              key: f.key,
              kind: "FILE_REFERENCE",
              sha256: draftManifestHash(value),
              size: value ? f.size : 0,
            };
      })
      .sort((a, b) => a.key.localeCompare(b.key)),
  };
}
function uidPaths(value, uid, path = [], out = []) {
  if (!value || typeof value !== "object") return out;
  if (value.attachFileUid === uid) out.push(path);
  for (const [key, child] of Object.entries(value))
    uidPaths(child, uid, [...path, key], out);
  return out;
}

export function buildMrsDraftPlan({
  target,
  before,
  body,
  snapshot,
  receipts,
  proofFor,
  siteDefaults = {},
  userPaths = [],
  approvedTexts = [],
}) {
  require(
    equal(target, mrsTarget(target.pageUrl)) &&
      ["1","2", "3", "4"].includes(target.step),
  );
  require(
    Buffer.isBuffer(body) &&
      body.length < 2000000 &&
      // 사용자가 말풍선으로 넣은 칸이나 규약 밖 승인 원문만 있는 단계는 규약 입력 영수증이 없다(2026-11-14 윈스 4단계 자기소개서).
      (receipts.length > 0 || userPaths.length > 0 || approvedTexts.length > 0) &&
      receipts.length <= 180,
  );
  const payload = JSON.parse(body.toString());
  require(
    Object.keys(payload).sort().join() ===
      "recruitNoticeSn,stepResumeItemAnswerDto" &&
      String(payload.recruitNoticeSn) === target.notice,
  );
  const previous = normalizeMrsAnswer(before.answer.stepResumeItemAnswerDto),
    next = normalizeMrsAnswer(payload.stepResumeItemAnswerDto),
    fields = [],
    questions = [];
  for (const receipt of receipts) {
    require(
      receipt.inputVerified === true &&
        receipt.persisted === false &&
        receipt.submissionAuthorized === false,
    );
    const t = snapshot.targets.get(receipt.fieldRef);
    require(t?.meta.platformBinding?.platform === "mrs2");
    const meta = t.field;
    let field;
    if (meta.kind === "TEXT") {
      const name = t.meta.platformBinding.name;
      require(
        (target.step==='1' && t.mrsBasic &&
          equal(confirmedMrsBasic(before.config,name),t.mrsBasic)) ||
        (['2','3'].includes(target.step) && t.mrsComplex &&
          equal(confirmedMrsComplex(before.config,name),t.mrsComplex)) ||
        (target.step === "4" &&
          /^selfIntroductionGroupAnswer\.additionalQuestionAnswers\.questionDescriptiveAnswerList\.questionSn-[1-9][0-9]*\.contentSn-[1-9][0-9]*$/.test(
            name,
          )) ||
          (target.step === "3" &&
            /^educationAnswers\.[0-9]{1,2}\.(?:educationName|organization|comment|time)$/.test(
              name,
            )),
      );
      field = {
        path: name.split("."),
        kind: "TEXT",
        numeric: name.endsWith(".time"),
        ...(t.mrsBasic?{basic:confirmedMrsBasic(before.config,name)}:{}),
        ...(t.mrsComplex?{complex:confirmedMrsComplex(before.config,name)}:{}),
      };
      if(target.step==='4'){
        const question=confirmedMrsQuestion(before.config,name);
        require(meta.label===question.label&&meta.maxLength===question.maxLength,'PC_DRAFT_QUESTION_CHANGED');
        require(t.state.value.length>=question.minLength&&t.state.value.length<=question.maxLength,'PC_DRAFT_QUESTION_LENGTH_INVALID');
      }
      if(t.mrsComplex && ['school','company','major','catalog'].includes(t.mrsComplex.mode)) {
        const selected=at(next,field.path);
        require(selected && typeof selected.code==='string' && typeof selected.name==='string','PC_DRAFT_SEARCH_SELECTION_INVALID');
        field.reference={code:selected.code,name:selected.name};
      }
      if(field.basic?.mode==='address'){
        require(t.mrsAddress?.source===t.state.value,'PC_DRAFT_ADDRESS_UNCONFIRMED');
        field.addressSelection=t.mrsAddress;
        const postal=confirmedMrsBasic(before.config,'addressGroupResumeItemAnswers.currentAddress.zipCode');
        require(mrsBasicStored(at(next,postal.path),postal)===t.mrsAddress.zipCode,'PC_DRAFT_ADDRESS_UNCONFIRMED');
        fields.push({path:postal.path,kind:'TEXT',basic:postal,key:'mrs-'+mrsHash(postal.name).slice(0,24),derivedFrom:name});
      }
      const value = fieldValue(next, field);
      require(field.basic?
        mrsHash(t.state.value)===receipt.sha256&&value===mrsBasicProjection(t.state.value,field.basic):
        field.complex?mrsHash(t.state.value)===receipt.sha256&&value===mrsComplexProjection(t.state.value,field.complex):
        mrsHash(value)===receipt.sha256&&value===t.state.value, "PC_DRAFT_INPUT_NOT_READY");
      const min = t.meta.platformBinding.minLength;
      require(
        !value.includes("\r") &&
          (min == null || value.length >= min) &&
          (meta.maxLength == null || value.length <= meta.maxLength),
      );
      field.key = "mrs-" + mrsHash(name).slice(0, 24);
      questions.push({
        key: field.key,
        label: meta.label,
        minLength: min,
        maxLength: meta.maxLength,
      });
    } else {
      require(
        meta.kind === "FILE" &&
          ["PHOTO","TRANSCRIPT", "GRADUATION","PORTFOLIO"].includes(meta.filePurpose),
      );
      const proof = proofFor(receipt.sha256);
      require(proof && proof.sha256 === receipt.sha256);
      const paths=meta.filePurpose==='PHOTO'&&next.basicInfoGroupAnswers?.resumePictureFileUid===proof.uid
        ? [['basicInfoGroupAnswers','resumePictureFileUid']]:uidPaths(next,proof.uid);
      require(paths.length === 1, "PC_DRAFT_UPLOAD_REFERENCE_MISMATCH");
      const binding = mrsFileBinding(before.config, meta);
      require(target.step === (meta.filePurpose==='PHOTO'?'1':'2') &&
        proof.systemItem === binding.systemItem &&
        equal(paths[0], binding.path), "PC_DRAFT_UPLOAD_REFERENCE_MISMATCH");
      field = { path: paths[0], kind: "FILE_REFERENCE", size: proof.size,...(meta.filePurpose==='PHOTO'?{photo:true}:{}) };
      field.key = "mrs-" + mrsHash(field.path.join(".")).slice(0, 24);
      const value = fieldValue(next, field);
      require(field.photo?value.photoUid===proof.uid:value.attachFileName===proof.name);
      questions.push({
        key: field.key,
        label: meta.label,
        minLength: null,
        maxLength: null,
        kind: "FILE_REFERENCE",
        purpose: meta.filePurpose,
        sourceSha256: receipt.sha256,
        referenceSha256: draftManifestHash(value),
        size: proof.size,
      });
    }
    fields.push(field);
  }
  require(new Set(fields.map((f) => f.key)).size === fields.length);
  // 복구가 새로 만든 행에는 사이트가 기본 선택값을 함께 넣는다. 행 추가 직후 기록한 기본값과
  // 공개 설정의 같은 선택지일 때만 저장 본문에 허용하고, 승인 자료가 아닌 미확인 값으로 따로 남긴다.
  const defaults = [];
  for (const [name, initial] of Object.entries(siteDefaults ?? {})) {
    if (fields.some((f) => f.path.join(".") === name)) continue;
    const path = name.split("."), value = at(next, path);
    if (value === undefined || value === null || value === "" || at(previous, path) !== undefined) continue;
    require(target.step === "2" && typeof initial?.value === "string", "PC_DRAFT_UNAPPROVED_CHANGE");
    const spec = confirmedMrsComplex(before.config, name);
    require(["tab", "dropdown"].includes(spec.mode) &&
      spec.options.filter((o) => String(o.value) === String(value) && o.label === initial.value).length === 1,
      "PC_DRAFT_UNAPPROVED_CHANGE");
    defaults.push({ path, kind: "SITE_DEFAULT" });
  }
  // 공인외국어시험을 목록에서 고르면 화면이 그 시험의 만점기준을 함께 넣는다(2026-11-12 실제 저장 본문에서 확인).
  // 승인한 시험 선택의 목록 값과 같을 때만 같은 미확인 기본값으로 다루고, 다른 값이면 승인하지 않은 변경으로 막는다.
  if (target.step === "3") for (const f of fields) {
    if (f.complex?.mode !== "catalog" || f.path[0] !== "languageGroupAnswer" || f.path.at(-1) !== "languageExamInfo") continue;
    const selected = at(next, f.path), path = [...f.path.slice(0, -1), "examScore", "perfectScore"], value = at(next, path);
    if (value === undefined || value === null || value === "" || fields.some((x) => x.path.join(".") === path.join("."))) continue;
    const old = at(previous, path);
    require((old === undefined || old === null || old === "") && typeof selected?.perfactGrade === "string" && selected.perfactGrade !== "" &&
      String(value) === selected.perfactGrade, "PC_DRAFT_UNAPPROVED_CHANGE");
    defaults.push({ path, kind: "SITE_DEFAULT" });
  }
  // 저장본에 비어 있던 탭 선택 칸에 화면이 기본 선택지를 넣는 경우가 있다(예: 본교/분교).
  // 앱은 승인 칸만 쓰므로, 빈 값에서 공개 설정의 탭 선택지로 바뀐 것만 같은 미확인 기본값으로 다룬다.
  if (target.step === "2") {
    const leaves = (value, path, out) => {
      if (value && typeof value === "object") for (const [key, item] of Object.entries(value)) leaves(item, [...path, key], out);
      else if (typeof value === "string" && value !== "") out.push(path);
      return out;
    };
    for (const path of leaves(without(next, [...fields, ...defaults]), [], [])) {
      const old = at(previous, path);
      if (old !== undefined && old !== null && old !== "") continue;
      let spec;
      try { spec = confirmedMrsComplex(before.config, path.join(".")); } catch { continue; }
      if (spec.mode === "tab" && spec.options.filter((o) => String(o.value) === at(next, path)).length === 1)
        defaults.push({ path, kind: "SITE_DEFAULT" });
    }
  }
  const extras = userPaths.map((path) => ({ path, kind: "USER_INPUT" }));
  {
    // 사용자가 다람쥐 말풍선으로 직접 넣은 칸(userPaths)과, 규약에 묶이지 않은 일반 칸에 실행기가 넣고 확인한 승인 원문(approvedTexts)은
    // 승인 없는 변경으로 보지 않는다(2026-11-13 윈스: 지원분야·지원경로·제대구분, URL 주소). 그 밖의 변경은 그대로 막는다.
    const texts = new Set(approvedTexts.filter((text) => typeof text === "string" && text !== ""));
    if (texts.size) {
      const walk = (value, path) => {
        if (value && typeof value === "object") for (const [key, item] of Object.entries(value)) walk(item, [...path, Array.isArray(value) ? Number(key) : key]);
        else if (typeof value === "string" && texts.has(value)) {
          const old = at(previous, path);
          if (old === undefined || old === null || old === "") {
            // 새로 생긴 목록 행이면 그 행 전체를 허용한다. 승인 원문과 함께 고른 유형(예: URL 종류)이 같은 행에 들어간다.
            const row = path.slice(0, -1);
            extras.push({ path: path.length > 2 && typeof path.at(-2) === "number" && at(previous, row) == null ? row : path, kind: "APPROVED_UNBOUND" });
          }
        }
      };
      walk(without(next, [...fields, ...defaults, ...extras]), []);
    }
    const left = without(previous, [...fields, ...defaults, ...extras]), right = without(next, [...fields, ...defaults, ...extras]);
    if (!equal(left, right)) {
      // 진단: 승인 없이 바뀐 칸의 경로만 오류에 붙인다(값은 담지 않는다).
      const leaves = (value, path, out) => {
        if (value && typeof value === "object" && Object.keys(value).length) for (const [key, item] of Object.entries(value)) leaves(item, [...path, key], out);
        else out.set(path.join("."), JSON.stringify(value ?? null));
        return out;
      };
      const a = leaves(left, [], new Map()), b = leaves(right, [], new Map());
      const paths = [...new Set([...a.keys(), ...b.keys()])].filter((key) => a.get(key) !== b.get(key)).slice(0, 30);
      throw Object.assign(Error("PC_DRAFT_UNAPPROVED_CHANGE"), { unapprovedPaths: paths });
    }
  }
  const assignedRows = [
    ...new Set(
      fields
        .filter(
          (f) =>
            f.path[0] === "educationAnswers" &&
            previous.educationAnswers?.[Number(f.path[1])]
              ?.educationActivitySn == null,
        )
        .map((f) => Number(f.path[1])),
    ),
  ];
  for(const index of new Set(fields.filter(f=>f.path[0]==='collegeGroupAnswers'&&
    previous.collegeGroupAnswers?.[Number(f.path[1])]?.academyActivitySn==null).map(f=>Number(f.path[1]))))
    assignedRows.push({group:'collegeGroupAnswers',index,key:'academyActivitySn'});
  for(const group of ['highSchoolGroupAnswers','graduateSchoolGroupAnswers'])
    for(const index of new Set(fields.filter(f=>f.path[0]===group&&previous[group]?.[Number(f.path[1])]?.academyActivitySn==null).map(f=>Number(f.path[1]))))
      assignedRows.push({group,index,key:'academyActivitySn'});
  for(const index of new Set(fields.filter(f=>f.path[0]==='careerGroupAnswers'&&
    previous.careerGroupAnswers?.[Number(f.path[1])]?.careerActivitySn==null).map(f=>Number(f.path[1]))))
    assignedRows.push({group:'careerGroupAnswers',index,key:'careerActivitySn'});
  // 3단계의 자격·수상·활동 새 행에도 사이트가 행 번호를 발급한다(2026-11-12 실제 저장 상태에서 확인한 키만).
  for(const [group,key] of Object.entries(MRS_STEP3_ROW_IDS)){const path=group.split('.');
    for(const index of new Set(fields.filter(f=>path.every((part,i)=>f.path[i]===part)&&
      at(previous,path)?.[Number(f.path[path.length])]?.[key]==null).map(f=>Number(f.path[path.length]))))
      assignedRows.push({group,index,key});}
  const majors = new Set();
  for (const f of fields) {
    const [group, row, majorPath, majorRow] = f.path;
    if (!["collegeMajorList", "graduateSchoolMajorList"].includes(majorPath) || !/^(0|[1-9][0-9]?)$/.test(majorRow ?? "")) continue;
    if (previous[group]?.[Number(row)]?.[majorPath]?.[Number(majorRow)]?.collegeMajorSn != null) continue;
    const id = [group, row, majorPath, majorRow].join(".");
    if (majors.has(id)) continue;
    majors.add(id);
    assignedRows.push({ group, index: Number(row), key: "collegeMajorSn", majorPath, majorIndex: Number(majorRow) });
  }
  for (const field of defaults) assignedRows.push({ path: field.path, siteDefault: true });
  for (const field of extras) assignedRows.push({ path: field.path, entered: true });
  return {
    adapterId: MRS_ADAPTER,
    sectorId: target.step,
    before: mrsDraftManifest(before, target, fields, assignedRows),
    after: mrsDraftManifest(
      { ...before, answer: payload },
      target,
      fields,
      assignedRows,
    ),
    questions,
    private: { target, fields, assignedRows, body: Buffer.from(body), siteDefaults: defaults.map((f) => f.path.join(".")) },
  };
}

/** 미저장 화면 복구용: 확인한 기본정보만 현재 저장본에 합친다. 화면 기본 선택은 승인이 아니다. */
export function buildMrsPreservedInputCheckpoint({target,before,body,snapshot,receipts}) {
  require(target.step==='1'&&Buffer.isBuffer(body)&&body.length<2000000,'PC_DRAFT_CHECKPOINT_UNSUPPORTED');
  const captured=JSON.parse(body.toString());
  require(Object.keys(captured).sort().join()==='recruitNoticeSn,stepResumeItemAnswerDto'&&
    String(captured.recruitNoticeSn)===target.notice,'PC_DRAFT_CHECKPOINT_TARGET_CHANGED');
  const next=structuredClone(before.answer.stepResumeItemAnswerDto),paths=new Set();
  for(const receipt of receipts){
    const field=snapshot.targets.get(receipt.fieldRef),basic=field?.mrsBasic;
    require(basic&&field.field.kind==='TEXT'&&equal(confirmedMrsBasic(before.config,basic.name),basic)&&
      !paths.has(basic.name),'PC_DRAFT_CHECKPOINT_FIELD_UNCONFIRMED');paths.add(basic.name);
    const value=at(captured.stepResumeItemAnswerDto,basic.path);
    require(value!==undefined,'PC_DRAFT_CHECKPOINT_VALUE_MISSING');
    let parent=next;
    for(const key of basic.path.slice(0,-1)){
      require(!['__proto__','constructor','prototype'].includes(key),'PC_DRAFT_CHECKPOINT_FIELD_UNCONFIRMED');
      if(parent[key]==null)parent[key]={};
      require(typeof parent[key]==='object'&&!Array.isArray(parent[key]),'PC_DRAFT_CHECKPOINT_STRUCTURE_CHANGED');parent=parent[key];
    }
    parent[basic.path.at(-1)]=structuredClone(value);
  }
  const checkpointBody=Buffer.from(JSON.stringify({recruitNoticeSn:captured.recruitNoticeSn,stepResumeItemAnswerDto:next}));
  // 원문 해시·현재 공개 필드·기존 값 보존 검사는 일반 저장과 같은 경로로 수행한다.
  return buildMrsDraftPlan({target,before,body:checkpointBody,snapshot,receipts,proofFor:()=>null});
}

export async function readMrsState(page, target) {
  const state={
    answer: await readMrsStep(page, target),
    config: await readMrsStep(page, target, "config"),
    principal: await readMrsStep(page, target, "principal"),
  };
  const hasSector=item=>item.itemSn===104&&item.activeStatus==='ACTIVE'||(item.childrenItemList??[]).some(hasSector);
  if(target.step==='1'&&hasSector(state.config.item))
    state.config={...state.config,jobisRecruitSectors:await readMrsStep(page,target,'sectors')};
  return state;
}

/** 준비 PUT은 전송하지 않고 관찰한다. 인증 연장만 허용하고 별도 승인 뒤 한 번 저장한다. */
export async function prepareMrsDraft(page, snapshot, receipts, proofFor, preservePreparation) {
  const target = mrsTarget(page.url());
  let body, before, authenticationExpired=false, routed=false;
  // 저장 요청 자체가 만들어지지 않아도 확인한 입력값과 파일 전송 증거를 잃지 않는다.
  // 복구 판단용 기록이며 재입력·재저장 권한이나 인증 상태를 포함하지 않는다.
  const preserve = async reason => {
    if(!preservePreparation)return;
    await preservePreparation({
      schema:'mrs-unsaved-preparation.v2',target,
      ...(body?{bodyBase64:body.toString('base64'),bodySha256:mrsHash(body)}:{}),
      ...(before?{before}:{}),receipts,
      fields:receipts.map(r=>{const t=snapshot.targets.get(r.fieldRef),proof=t?.field.kind==='FILE'?proofFor(r.sha256):null;return {
        ref:r.fieldRef,name:t?.meta.platformBinding?.name,kind:t?.field.kind,
        ...(t?.field.kind==='TEXT'?{value:t.state.value}:{}),
        ...(proof?{file:{uid:proof.uid,name:proof.name,size:proof.size,sha256:proof.sha256,systemItem:proof.systemItem}}:{}),
      };}),
      reason:/^PC_[A-Z_]+$/.test(reason||'')?reason:'PC_DRAFT_PREPARATION_FAILED',
      writeAttempted:false,submissionAuthorized:false,
    });
  };
  const handler = async (route) => {
    const r = route.request();
    if (
      r.url() === MRS_ORIGIN + "/app/applicant/v2/keepLogin" &&
      r.method() === "POST" &&
      !r.postData() &&
      !r.redirectedFrom() &&
      r.frame() === page.mainFrame()
    ) {
      const response = await route.fetch({ maxRedirects: 0, timeout: 15000 });
      if([401,403].includes(response.status()))authenticationExpired=true;
      return route.fulfill({ response });
    }
    if (
      r.url() === target.saveUrl &&
      r.method() === "PUT" &&
      !r.redirectedFrom() &&
      r.frame() === page.mainFrame()
    ) {
      if (!body) body = r.postDataBuffer();
      return route.abort();
    }
    return route.fallback();
  };
  try {
    await preserve('PC_DRAFT_PREPARING');
    before=await readMrsState(page,target);
    await page.context().route("**/*", handler);routed=true;
    await page
      .getByRole("button", { name: "임시저장", exact: true })
      .click({ timeout: 5000 });
    const until = Date.now() + 18000;
    while (!body && !authenticationExpired && Date.now() < until)
      await new Promise((r) => setTimeout(r, 100));
    require(!authenticationExpired,'PC_LOGIN_REQUIRED');
    require(body, "PC_DRAFT_REQUEST_UNOBSERVED");
    const plan=buildMrsDraftPlan({target,before,body,snapshot,receipts,proofFor});
    await preserve('PC_DRAFT_PREPARED_NOT_SENT');
    plan.private.page = page;
    plan.private.state = await page.context().storageState();
    return plan;
  } catch(error) {
    await preserve(error.message);
    throw error;
  } finally {
    if(routed)await page.context().unroute("**/*", handler);
    body?.fill(0);
  }
}

export function createMrsDraftAdapter({ plan, openSession, checkApproval }) {
  let attempted = false;
  return {
    id: MRS_ADAPTER,
    async openReadback({ signal }) {
      const s = await openSession({
        applicationUrl: plan.private.target.pageUrl,
        signal,
        storageState: plan.private.state,
      });
      return {
        identity: s.page.context(),
        close: () => s.close(),
        read: async () =>
          mrsDraftManifest(
            await readMrsState(s.page, plan.private.target),
            plan.private.target,
            plan.private.fields,
            plan.private.assignedRows,
          ),
      };
    },
    async writeOnce({ approval }) {
      require(!attempted &&
        equal(approval.before, plan.before) &&
        equal(approval.after, plan.after), "PC_DRAFT_APPROVAL_CHANGED");
      attempted = true;
      const { page, target, body } = plan.private;
      await checkApproval();
      let used = false;
      const handler = async (route) => {
        const r = route.request();
        if (r.url() !== target.saveUrl) return route.fallback();
        try {
          require(!used &&
            r.method() === "PUT" &&
            !r.redirectedFrom() &&
            !r.isNavigationRequest() &&
            r.frame() === page.mainFrame() &&
            page.url() === target.pageUrl &&
            r.postDataBuffer()?.equals(body), "PC_DRAFT_WRITE_PLAN_INVALID");
          used = true;
          await checkApproval();
          const response = await route.fetch({
            maxRedirects: 0,
            timeout: 15000,
          });
          return route.fulfill({ response });
        } catch {
          await route.abort();
        }
      };
      await page.context().route("**/*", handler);
      try {
        return await page.evaluate(
          async ({ url, body }) => {
            const token = localStorage.getItem("nmrs-access-token");
            if (!token) throw Error("PC_LOGIN_REQUIRED");
            const r = await fetch(url, {
              method: "PUT",
              headers: {
                Authorization: "Bearer " + token,
                "Content-Type": "application/json",
              },
              body,
              credentials: "include",
              redirect: "error",
              signal: AbortSignal.timeout(15000),
            });
            return { httpStatus: r.status };
          },
          { url: target.saveUrl, body: body.toString() },
        );
      } finally {
        await page.context().unroute("**/*", handler);
      }
    },
  };
}
