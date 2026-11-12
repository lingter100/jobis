import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildMrsDraftPlan,
  normalizeMrs,
  mrsDraftManifest,
  prepareMrsDraft,
} from "../src/mrs-draft-state.mjs";
import { mrsTarget, mrsHash } from "../src/mrs-transfer.mjs";

function fixture() {
  const target = mrsTarget(
    "https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=3",
  );
  const dto = { educationAnswers: [], unrelated: { value: "keep" } };
  const before = {
    answer: { recruitNoticeSn: 12, stepResumeItemAnswerDto: dto },
    config: { item: {} },
    principal: {
      stepResumeItemAnswerDto: { basicInfoGroupAnswers: { name: "mock" } },
    },
  };
  const fields = [
    ["educationName", "mock course"],
    ["organization", "mock school"],
    ["time", "40"],
    ["comment", "mock details"],
  ];
  const snapshot = {
    targets: new Map(
      fields.map(([key, value], i) => [
        "f" + i,
        {
          field: { kind: "TEXT", label: key, maxLength: 100 },
          meta: {
            platformBinding: {
              platform: "mrs2",
              name: "educationAnswers.0." + key,
              minLength: null,
            },
          },
          state: { value },
        },
      ]),
    ),
  };
  const receipts = fields.map(([, value], i) => ({
    fieldRef: "f" + i,
    sha256: mrsHash(value),
    inputVerified: true,
    persisted: false,
    submissionAuthorized: false,
  }));
  const payload = {
    recruitNoticeSn: 12,
    stepResumeItemAnswerDto: {
      ...structuredClone(dto),
      educationAnswers: [
        {
          educationName: "mock course",
          organization: "mock school",
          time: 40,
          comment: "mock details",
        },
      ],
    },
  };
  return { target, before, snapshot, receipts, payload, proofFor: () => null };
}
const build = (f) =>
  buildMrsDraftPlan({ ...f, body: Buffer.from(JSON.stringify(f.payload)) });

test('저장 준비 대조 실패도 미전송 요청을 보존하고 원래 버퍼·라우트를 정리한다',async()=>{
  const f=fixture(),frame={},body=Buffer.from(JSON.stringify(f.payload)),original=body.toString('base64');
  f.receipts[0].sha256='0'.repeat(64);
  let handler,aborted=0,removed=0,checkpoint;
  const context={route:async(_pattern,h)=>{handler=h;},unroute:async(_pattern,h)=>{assert.equal(h,handler);removed++;}};
  const page={url:()=>f.target.pageUrl,mainFrame:()=>frame,context:()=>context,
    evaluate:async(_fn,url)=>url===f.target.configUrl?f.before.config:url.includes('step1?')?f.before.principal:f.before.answer,
    getByRole:()=>({click:async()=>handler({request:()=>({url:()=>f.target.saveUrl,method:()=>'PUT',redirectedFrom:()=>null,frame:()=>frame,postDataBuffer:()=>body}),abort:async()=>{aborted++;},fallback:async()=>{throw Error('unexpected request');}})}),
  };
  await assert.rejects(()=>prepareMrsDraft(page,f.snapshot,f.receipts,f.proofFor,async value=>{checkpoint=value;}),/INPUT_NOT_READY/);
  assert.equal(aborted,1);assert.equal(removed,1);assert.ok(body.every(b=>b===0));
  assert.equal(checkpoint.bodyBase64,original);assert.equal(checkpoint.writeAttempted,false);
  assert.equal(checkpoint.submissionAuthorized,false);assert.equal(checkpoint.receipts.length,4);
  assert.equal(checkpoint.headers,undefined);assert.equal(checkpoint.storageState,undefined);
});
test("MRS 단계 저장은 승인 원문과 숫자의 정확한 표기만 허용한다", () => {
  const f = fixture(),
    p = build(f);
  assert.equal(p.questions.length, 4);
  assert.equal(p.before.formSha256, p.after.formSha256);
  assert.equal(p.sectorId, "3");
  f.payload.stepResumeItemAnswerDto.educationAnswers[0].time = 41;
  assert.throws(() => build(f), /PC_DRAFT_INPUT_NOT_READY/);
});

test('저장 세션 만료로 PUT이 생성되지 않아도 확인한 입력값을 보호 기록한다',async()=>{
 const f=fixture(),frame={};let handler,removed=0,checkpoint;
 const page={url:()=>f.target.pageUrl,mainFrame:()=>frame,
  context:()=>({route:async(_,h)=>handler=h,unroute:async()=>removed++}),
  evaluate:async(_fn,url)=>url===f.target.configUrl?f.before.config:url.includes('step1?')?f.before.principal:f.before.answer,
  getByRole:()=>({click:async()=>handler({request:()=>({url:()=>'https://wins21.recruiter.co.kr/app/applicant/v2/keepLogin',
    method:()=>'POST',postData:()=>null,redirectedFrom:()=>null,frame:()=>frame}),
    fetch:async()=>({status:()=>401}),fulfill:async()=>{},fallback:async()=>{throw Error('unexpected');}})})};
 await assert.rejects(prepareMrsDraft(page,f.snapshot,f.receipts,f.proofFor,async value=>checkpoint=value),/PC_LOGIN_REQUIRED/);
 assert.equal(removed,1);assert.equal(checkpoint.schema,'mrs-unsaved-preparation.v2');
 assert.equal(checkpoint.fields[0].value,'mock course');assert.equal(checkpoint.bodyBase64,undefined);
 assert.equal(checkpoint.writeAttempted,false);assert.equal(checkpoint.reason,'PC_LOGIN_REQUIRED');
 assert.equal(checkpoint.storageState,undefined);
});

test('저장 전 조회부터 끊겨도 이미 확인한 입력 원문을 지우지 않는다',async()=>{
 const f=fixture();let checkpoint;
 const page={url:()=>f.target.pageUrl,evaluate:async()=>{throw Error('PC_MRS_READ_FAILED');}};
 await assert.rejects(prepareMrsDraft(page,f.snapshot,f.receipts,f.proofFor,async value=>checkpoint=value),/PC_MRS_READ_FAILED/);
 assert.equal(checkpoint.fields.length,4);assert.equal(checkpoint.fields[2].value,'40');
 assert.equal(checkpoint.before,undefined);assert.equal(checkpoint.writeAttempted,false);
});
test("승인하지 않은 변경·위치 이동·중복 영수증·다른 단계·주입 경로를 거절한다", () => {
  let f = fixture();
  f.payload.stepResumeItemAnswerDto.unrelated.value = "changed";
  assert.throws(() => build(f), /PC_DRAFT_UNAPPROVED_CHANGE/);
  f = fixture();
  f.before.answer.stepResumeItemAnswerDto.history = [{}, { name: "keep" }];
  f.payload.stepResumeItemAnswerDto.history = [{ name: "keep" }];
  assert.throws(() => build(f), /PC_DRAFT_UNAPPROVED_CHANGE/);
  f = fixture();
  f.receipts.push(f.receipts[0]);
  assert.throws(() => build(f));
  f = fixture();
  f.target = mrsTarget(
    "https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=4",
  );
  assert.throws(() => build(f));
  f = fixture();
  f.snapshot.targets.get("f0").meta.platformBinding.name =
    "__proto__.educationName";
  assert.throws(() => build(f));
  assert.throws(() => normalizeMrs(JSON.parse('{"__proto__":{}}')));
  assert.throws(() =>
    normalizeMrs({
      questionTextAnswerList: [
        { questionSn: 2, answerContents: "a" },
        { questionSn: 2, answerContents: "b" },
      ],
    }),
  );
});
test("파일 영수증은 설정의 해당 슬롯과 원본 이름·해시에 모두 묶인다", () => {
  const f = fixture();
  f.target = mrsTarget(
    "https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=2",
  );
  f.before.config = {
    item: {
      childrenItemList: [
        {
          itemSn: 143,
          activeStatus: "ACTIVE",
          questionType: "ATTACH_FILE",
          title: "성적증명서",
        },
      ],
    },
  };
  f.before.answer.stepResumeItemAnswerDto = {
    additionalAttachFileGroupAnswer: { resumeTranscriptFile: null },
  };
  f.payload.stepResumeItemAnswerDto = {
    additionalAttachFileGroupAnswer: {
      resumeTranscriptFile: {
        attachFileName: "mock.pdf",
        attachFileUid: "mock-id",
      },
    },
  };
  f.snapshot.targets = new Map([
    [
      "f0",
      {
        field: { kind: "FILE", label: "성적증명서", filePurpose: "TRANSCRIPT" },
        meta: { platformBinding: { platform: "mrs2" } },
      },
    ],
  ]);
  f.receipts = f.receipts.slice(0, 1);
  f.proofFor = () => ({
    uid: "mock-id",
    name: "mock.pdf",
    size: 123,
    sha256: f.receipts[0].sha256,
    systemItem: 143,
  });
  const plan=build(f);
  assert.equal(plan.questions[0].purpose, "TRANSCRIPT");
  const read={...f.before,answer:structuredClone(f.payload)};
  const saved=read.answer.stepResumeItemAnswerDto.additionalAttachFileGroupAnswer.resumeTranscriptFile;
  saved.attachFileSn=17;
  assert.deepEqual(mrsDraftManifest(read,f.target,plan.private.fields),plan.after);
  saved.attachFileUid='other';assert.notDeepEqual(mrsDraftManifest(read,f.target,plan.private.fields),plan.after);
  saved.attachFileUid='mock-id';saved.other='unconfirmed';assert.throws(()=>mrsDraftManifest(read,f.target,plan.private.fields));
  f.payload.stepResumeItemAnswerDto = {
    other:
      f.payload.stepResumeItemAnswerDto.additionalAttachFileGroupAnswer
        .resumeTranscriptFile,
  };
  assert.throws(() => build(f), /PC_DRAFT_UPLOAD_REFERENCE_MISMATCH/);
});
test("신규 교육 행의 서버 발급 번호만 허용하고 값·중복·기존 번호 변경은 탐지한다", () => {
  const f = fixture(),
    p = build(f),
    read = { ...f.before, answer: structuredClone(f.payload) };
  read.answer.stepResumeItemAnswerDto.educationAnswers[0].educationActivitySn = 31;
  const get = () =>
    mrsDraftManifest(read, f.target, p.private.fields, p.private.assignedRows);
  assert.deepEqual(get(), p.after);
  read.answer.stepResumeItemAnswerDto.educationAnswers.push(
    structuredClone(read.answer.stepResumeItemAnswerDto.educationAnswers[0]),
  );
  assert.notEqual(get().formSha256, p.after.formSha256);
  read.answer.stepResumeItemAnswerDto.educationAnswers.pop();
  read.answer.stepResumeItemAnswerDto.educationAnswers[0].educationActivitySn =
    "invalid";
  assert.throws(get, /PC_DRAFT_SERVER_ID_INVALID/);
  const existing = fixture();
  existing.before.answer.stepResumeItemAnswerDto.educationAnswers = [
    { educationActivitySn: 5 },
  ];
  existing.payload.stepResumeItemAnswerDto.educationAnswers[0].educationActivitySn = 5;
  const ep = build(existing);
  assert.deepEqual(ep.private.assignedRows, []);
  const er = { ...existing.before, answer: structuredClone(existing.payload) };
  er.answer.stepResumeItemAnswerDto.educationAnswers[0].educationActivitySn = 6;
  assert.notEqual(
    mrsDraftManifest(er, existing.target, ep.private.fields, []).formSha256,
    ep.after.formSha256,
  );
});
test("3단계 자격·수상·활동 새 행의 서버 발급 번호만 대조에서 제외한다", () => {
  const f = fixture(), p = build(f);
  const rows = [
    ...p.private.assignedRows,
    { group: "licenseGroupAnswer.licenseAnswers", index: 0, key: "licenseActivitySn" },
    { group: "awardAnswers", index: 0, key: "awardSn" },
    { group: "activityAnswers", index: 0, key: "activitySn" },
  ];
  const sent = structuredClone(f.payload);
  sent.stepResumeItemAnswerDto.licenseGroupAnswer = { licenseAnswers: [{ organization: "mock issuer" }] };
  sent.stepResumeItemAnswerDto.awardAnswers = [{ awardName: "mock award" }];
  sent.stepResumeItemAnswerDto.activityAnswers = [{ organization: "mock club" }];
  const expected = mrsDraftManifest({ ...f.before, answer: sent }, f.target, p.private.fields, rows);
  const read = { ...f.before, answer: structuredClone(sent) }, dto = read.answer.stepResumeItemAnswerDto;
  dto.educationAnswers[0].educationActivitySn = 31;
  dto.licenseGroupAnswer.licenseAnswers[0].licenseActivitySn = 41;
  dto.awardAnswers[0].awardSn = 42;
  dto.activityAnswers[0].activitySn = 43;
  const get = (assigned = rows) => mrsDraftManifest(read, f.target, p.private.fields, assigned);
  assert.deepEqual(get(), expected);
  // 번호 제외가 빠지면 같은 저장 상태도 불일치로 본다(2026-11-12 실제 저장에서 확인한 원인).
  assert.notEqual(get(rows.filter((r) => r?.key !== "awardSn")).formSha256, expected.formSha256);
  dto.awardAnswers[0].other = "unapproved";
  assert.notEqual(get().formSha256, expected.formSha256);
  delete dto.awardAnswers[0].other;
  dto.activityAnswers[0].activitySn = "invalid";
  assert.throws(() => get(), /PC_DRAFT_SERVER_ID_INVALID/);
  // 확인하지 않은 묶음·키 조합은 제외 대상으로 받지 않는다.
  assert.throws(() => get([{ group: "awardAnswers", index: 0, key: "activitySn" }]), /PC_DRAFT_SERVER_ID_INVALID/);
});
test("새 어학시험 행의 발급 번호와 미인증 표시·빈 등급만 대조에서 제외한다", () => {
  const f = fixture(), p = build(f);
  const rows = [...p.private.assignedRows, { group: "languageGroupAnswer.languageExamAnswers", index: 0, key: "languageExamSn" }];
  const sent = structuredClone(f.payload);
  sent.stepResumeItemAnswerDto.languageGroupAnswer = { languageExamAnswers: [{ registNumber: "mock-number" }] };
  const expected = mrsDraftManifest({ ...f.before, answer: sent }, f.target, p.private.fields, rows);
  const read = { ...f.before, answer: structuredClone(sent) }, row = read.answer.stepResumeItemAnswerDto.languageGroupAnswer.languageExamAnswers[0];
  read.answer.stepResumeItemAnswerDto.educationAnswers[0].educationActivitySn = 31;
  Object.assign(row, { languageExamSn: 51, certificationYn: false, examGradeCodeName: { code: null, name: null } });
  const get = () => mrsDraftManifest(read, f.target, p.private.fields, rows);
  assert.deepEqual(get(), expected);
  // 인증됨 표시나 등급 값은 승인하지 않은 차이로 남긴다.
  row.certificationYn = true;
  assert.notEqual(get().formSha256, expected.formSha256);
  row.certificationYn = false;
  row.examGradeCodeName = { code: "A", name: "mock grade" };
  assert.notEqual(get().formSha256, expected.formSha256);
});
