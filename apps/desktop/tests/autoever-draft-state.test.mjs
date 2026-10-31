import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  parseAutoeverDefaults,
  normalizeAutoeverData,
  buildAutoeverDraftPlan,
} from "../src/autoever-draft-state.mjs";
import {
  canonicalDraftManifest,
  draftManifestHash,
} from "../src/draft-save-runner.mjs";

const hash = (s) => createHash("sha256").update(s).digest("hex");
const pageUrl = "https://career.hyundai-autoever.com/ko/o/123/apply";
const protocol = { pageUrl, openingId: "123" };
const original = "  고정 원문\n😀  ";
const file = {
  fileToken: "synthetic-opaque-reference",
  originalFileName: "synthetic.pdf",
  fileSize: 123,
};
function data() {
  return {
    id: "synthetic",
    version: "V4",
    temporaryResumeId: null,
    applicationFormSnapshotKey: "synthetic-version",
    basicInformation: { name: "Synthetic applicant" },
    applicationDocument: { customAttributeAnswers: {} },
    additionalQuestion: { customAttributeAnswers: {} },
    educationalBackground: { universities: [] },
  };
}
const script = (v) =>
  "self.__next_f.push(" +
  JSON.stringify([
    1,
    "1:" +
      JSON.stringify(["$", null, null, { options: { defaultValues: v } }]) +
      "\n",
  ]) +
  ")";
function scenario() {
  const before = data(),
    form = normalizeAutoeverData(before);
  form.applicationDocument.resume = { file };
  form.additionalQuestion.customAttributeAnswers = [
    {
      applicationFormAttributeId: 12345678,
      type: "CUSTOM_LONG_ANSWER",
      text: original,
    },
  ];
  form.termAgreements = {
    customTerms: [],
    personalRequiredTerm: { id: 1, isAgree: false },
  };
  const bound = {
    openingId: 123,
    latestSnapshotKey: before.applicationFormSnapshotKey,
    temporaryResumeId: null,
    workspaceId: 10,
  };
  const targets = new Map([
    [
      "text",
      {
        field: { kind: "TEXT", label: "추가 설명", maxLength: 1000 },
        meta: { tag: "textarea" },
        handle: {
          getAttribute: async () =>
            "additionalQuestion.customAttributeAnswers.12345678",
        },
        state: { value: original },
      },
    ],
    [
      "file",
      { field: { kind: "FILE", label: "이력서", filePurpose: "RESUME" } },
    ],
  ]);
  const receipts = [
    { fieldRef: "text", sha256: hash(original) },
    { fieldRef: "file", sha256: hash("original file bytes") },
  ].map((r) => ({
    ...r,
    inputVerified: true,
    persisted: false,
    submissionAuthorized: false,
  }));
  return {
    before,
    form,
    bound,
    args: () => ({
      page: { url: () => pageUrl },
      protocol,
      before,
      body: Buffer.from(JSON.stringify([bound, form])),
      snapshot: { targets },
      receipts,
      uploadedReference: () => ({
        token: file.fileToken,
        name: file.originalFileName,
        size: file.fileSize,
      }),
    }),
  };
}
test("기존 동의가 있으면 미동의 값으로 바꾸는 저장을 거절한다", async () => {
  const s = scenario();
  s.before.termAgreements = {
    customTerms: [],
    personalRequiredTerm: { id: 1, isAgree: true },
  };
  await assert.rejects(
    buildAutoeverDraftPlan(s.args()),
    /PC_DRAFT_UNAPPROVED_CHANGE/,
  );
});

test("서버 초기값 JSON은 실행 없이 하나만 읽고 중복·큰 입력·미확인 버전을 거절한다", () => {
  assert.deepEqual(parseAutoeverDefaults([script(data())]), data());
  for (const input of [
    [script(data()), script(data())],
    ["a".repeat(4_000_001)],
    [script({ ...data(), version: "V5" })],
    ["self.__next_f.push((globalThis.pwned=true))"],
  ])
    assert.throws(() => parseAutoeverDefaults(input));
  assert.equal(globalThis.pwned, undefined);
});
test("저장 배열과 재조회 객체를 맞추되 원문 줄바꿈·공백을 변경하지 않는다", () => {
  const item = {
    applicationFormAttributeId: 123,
    type: "CUSTOM_LONG_ANSWER",
    text: original,
  };
  assert.deepEqual(
    normalizeAutoeverData({
      additionalQuestion: { customAttributeAnswers: [item] },
    }),
    normalizeAutoeverData({
      additionalQuestion: {
        customAttributeAnswers: { 123: { id: "server-generated", ...item } },
      },
    }),
  );
});
test("새 지원서는 같은 공고의 서버 양식 버전과 분할 JSON을 확인한다", () => {
  const blank = {
    basicInformation: { name: "Synthetic" },
    temporaryResumeId: null,
  };
  const stream =
    "1:" +
    JSON.stringify({ options: { defaultValues: blank } }) +
    "\n2:" +
    JSON.stringify({
      latestSnapshotKey: "snapshot",
      openingId: 123,
      workspaceId: 1,
    }) +
    "\n";
  const pieces = [stream.slice(0, 20), stream.slice(20)].map(
    (s) => "self.__next_f.push(" + JSON.stringify([1, s]) + ")",
  );
  assert.deepEqual(parseAutoeverDefaults(pieces, "123"), {
    ...blank,
    applicationFormSnapshotKey: "snapshot",
  });
  assert.throws(() => parseAutoeverDefaults(pieces, "999"));
  assert.throws(() => parseAutoeverDefaults(pieces));
});
test("빈 서버 기본 행만 정규화하고 실제 학교나 전공 변경은 거절한다", async () => {
  const s = scenario();
  s.before.educationalBackground = {
    universities: [{ majors: [{ majorClassification: "MAJOR" }] }],
    graduateSchools: [{ majors: [{ majorClassification: "MAJOR" }] }],
    theses: [{}],
  };
  s.form.educationalBackground = {
    universities: [],
    graduateSchools: [],
    theses: [],
    customAttributeAnswers: [],
  };
  s.form.basicInformation.customAttributeAnswers = [];
  const plan = await buildAutoeverDraftPlan(s.args());
  assert.equal(plan.before.formSha256, plan.after.formSha256);
  s.before.educationalBackground.universities[0].school = "Existing school";
  await assert.rejects(buildAutoeverDraftPlan(s.args()), /UNAPPROVED_CHANGE/);
});
test("승인 텍스트와 실제 전송한 파일 연결을 모두 저장 계획에 묶는다", async () => {
  const s = scenario(),
    plan = await buildAutoeverDraftPlan(s.args());
  assert.equal(plan.questions.length, 2);
  assert.equal(
    plan.after.fields.find((f) => f.kind === "TEXT").sha256,
    hash(original),
  );
  assert.deepEqual(
    plan.after.fields.find((f) => f.kind === "FILE_REFERENCE"),
    {
      key: "file-resume",
      kind: "FILE_REFERENCE",
      sha256: draftManifestHash(file),
      size: 123,
    },
  );
  assert.deepEqual(canonicalDraftManifest(plan.after), plan.after);
  assert.equal(plan.before.formSha256, plan.after.formSha256);
  assert.equal(plan.before.principalSha256, plan.after.principalSha256);
});
test("계정·학력·동의·파일 교체나 다른 공고의 저장 요청은 승인하지 않는다", async () => {
  const cases = [
    (s) => (s.form.basicInformation.name = "changed"),
    (s) => s.form.educationalBackground.universities.push({ name: "invented" }),
    (s) => (s.form.termAgreements.personalRequiredTerm.isAgree = true),
    (s) =>
      (s.form.applicationDocument.resume.file = {
        ...file,
        fileToken: "other",
      }),
    (s) => (s.bound.openingId = 999),
    (s) => (s.bound.temporaryResumeId = 987),
    (s) => (s.bound.latestSnapshotKey = "changed"),
  ];
  for (const change of cases) {
    const s = scenario();
    change(s);
    await assert.rejects(buildAutoeverDraftPlan(s.args()));
  }
});
test("서버가 원문을 축약하거나 첨부 전송 증거가 없으면 저장하지 않는다", async () => {
  const s = scenario();
  s.form.additionalQuestion.customAttributeAnswers[0].text = original.trim();
  await assert.rejects(buildAutoeverDraftPlan(s.args()));
  const fresh = scenario();
  await assert.rejects(
    buildAutoeverDraftPlan({
      ...fresh.args(),
      uploadedReference: () => undefined,
    }),
    /UPLOAD_REFERENCE_MISMATCH/,
  );
});
