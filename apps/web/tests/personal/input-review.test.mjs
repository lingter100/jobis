import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
const exports = {};
vm.runInNewContext(
  ts.transpileModule(
    readFileSync(new URL("../../src/features/auto-apply/input-review.ts", import.meta.url), "utf8"),
    {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    },
  ).outputText,
  { exports, TextEncoder },
);
const { bindingProblem, suggestBindings, canReviewObservation, checkedSuggestions } = exports;

test("저장 후 값 일치와 첨부 표시를 구분하고 누락·불일치·미확정은 성공 요약에서 제외한다", () => {
  const result = {
    receipts: [{fieldRef:'save',verified:true,saveRequested:true,network:{writeRequests:1,requestMethods:['POST']}}],
    readback: {schemaVersion:'generic-readback.v1',status:'partial',freshContext:true,writeRequests:0,
      fields:[{status:'exact_match'}],files:[{status:'display_match',verificationLevel:'display'}]},
  };
  const original=JSON.stringify(result);
  const summary=exports.savedActionReadback(result);
  assert.equal(summary.fields,1);assert.equal(summary.byteVerifiedFiles,0);assert.equal(summary.displayOnlyFiles,1);
  for(const alter of [
    r=>{r.receipts=[]},r=>{r.receipts[0].verified=false},r=>{r.receipts[0].network.requestMethods=['PUT']},
    r=>{delete r.receipts[0].network.requestMethods},r=>{r.receipts.push(structuredClone(r.receipts[0]))},
    r=>{r.readback.freshContext=false},r=>{r.readback.writeRequests=1},r=>{r.readback.status='needs_review'},
    r=>{r.latestResultAccepted=false},r=>{r.unconfirmedActions=[{}]},
    r=>{r.readback.fields[0].status='missing'},r=>{r.readback.fields[0].status='mismatch'},
    r=>{r.readback.files[0].status='ambiguous'},r=>{r.readback.files[0].status='mismatch'},
    r=>{r.readback.files[0].verificationLevel='bytes'},
  ]) {const changed=structuredClone(result);alter(changed);assert.equal(exports.savedActionReadback(changed),null);}
  assert.equal(JSON.stringify(result),original);
});

test("중앙이 원문 보존을 확인한 MRS PUT 저장도 새 연결 재조회와 함께 표시한다", () => {
  const result={completion:{blocked:true,missingRequired:[{label:'남은 항목'}]},
    receipts:[{fieldRef:'save',verified:true,saveRequested:true,network:{writeRequests:1,requestMethods:['PUT']},
      protocolPreservation:{adapter:'mrs-step.v1',originalPreserved:true,wholeFormComplete:false,
        principalSha256:'a'.repeat(64),beforeFormSha256:'b'.repeat(64),afterFormSha256:'b'.repeat(64)}}],
    readback:{schemaVersion:'generic-readback.v1',status:'verified',freshContext:true,writeRequests:0,
      fields:[{status:'exact_match'}],files:[{status:'bytes_match',verificationLevel:'bytes'}]}};
  const original=JSON.stringify(result),summary=exports.savedActionReadback(result);
  assert.equal(summary.fields,1);assert.equal(summary.byteVerifiedFiles,1);assert.equal(JSON.stringify(result),original);
  for(const alter of [r=>delete r.receipts[0].protocolPreservation,
    r=>r.receipts[0].protocolPreservation.adapter='fairy-step.v1',r=>r.receipts[0].protocolPreservation.originalPreserved=false,
    r=>r.receipts[0].protocolPreservation.wholeFormComplete=true,r=>r.receipts[0].protocolPreservation.principalSha256='invalid',
    r=>r.receipts[0].protocolPreservation.afterFormSha256='c'.repeat(64),r=>r.receipts[0].network.requestMethods=['PATCH'],
    r=>r.readback.fields[0].status='mismatch',r=>r.latestResultAccepted=false]){
    const changed=structuredClone(result);alter(changed);assert.equal(exports.savedActionReadback(changed),null);
  }
});

test("자동입력 승인 응답은 계정·PC·작업·최종제출 범위를 검사하고 종료를 저장 성공으로 바꾸지 않는다", () => {
  const request = { jobId: "job", body: { id: "program", deviceId: "pc", expectedOwnerId: "1", maxSteps: 100 } };
  const program = { id: "program", jobId: "job", ownerId: "1", deviceId: "pc", maxSteps: 100, submissionAuthorized: false, allowedActions: ["fill", "upload", "done"] };
  assert.equal(exports.checkedActionProgram(program, request), program);
  const recoveryRequest={...request,body:{...request.body,protocolRecoverySourceJobId:'previous-job'}};
  assert.equal(exports.checkedActionProgram({...program,protocolRecoverySourceJobId:'previous-job'},recoveryRequest).protocolRecoverySourceJobId,'previous-job');
  assert.throws(()=>exports.checkedActionProgram(program,recoveryRequest),/승인한 작업 범위/);
  assert.throws(()=>exports.checkedActionProgram({...program,protocolRecoverySourceJobId:'other-job'},recoveryRequest),/승인한 작업 범위/);
  assert.throws(()=>exports.checkedActionProgram({...program,protocolRecoverySourceJobId:'unexpected'},request),/승인한 작업 범위/);
  for (const changed of [{ ownerId: "2" }, { deviceId: "other" }, { jobId: "other" }, { id: "other" }, { maxSteps: 200 }, { submissionAuthorized: true }, { allowedActions: ["submit"] }]) {
    assert.throws(() => exports.checkedActionProgram({ ...program, ...changed }, request), /승인한 작업 범위/);
  }
  assert.match(exports.actionProgramStatus("input_verified", { ...program, state: "needs_review" }), /임시저장·재조회 완료는 아직 확인되지/);
  assert.match(exports.actionProgramStatus("unknown", program), /완료로 확인된 상태가 아닙니다/);
});
const field = {
  ref: "f1",
  kind: "TEXT",
  label: "지원 동기",
  required: true,
  maxLength: 20,
  lengthUnit: "UTF16",
  filePurpose: null,
  accept: [],
  maxBytes: null,
};
const answer = {
  materialRef: "answer:1",
  kind: "answer",
  question: "지원 동기",
  text: " 원문 😀 ",
  sha256: "test",
};
const fileField = {
  ...field,
  ref: "f2",
  kind: "FILE",
  label: "성적증명서",
  maxLength: null,
  lengthUnit: null,
  filePurpose: "TRANSCRIPT",
  accept: [".pdf"],
};
const file = {
  materialRef: "file:1",
  kind: "file",
  purpose: "TRANSCRIPT",
  title: "내 성적",
  file: { name: "transcript.pdf", mimeType: "application/pdf", sizeBytes: 10, sha256: "test" },
};
test("모델 자료 제안은 현재 원문·관찰에만 적용하며 입력 승인을 만들지 않는다", () => {
  const observation = {
    id: "obs",
    observationHash: "revision",
    observation: { fields: [field, fileField] },
  };
  const result = {
    observationId: "obs",
    observationHash: "revision",
    previewHash: "materials",
    inputAuthorized: false,
    submissionAuthorized: false,
    suggestions: [
      { fieldRef: "f1", materialRef: answer.materialRef },
      { fieldRef: "f2", materialRef: null },
    ],
  };
  const check = (value, materialRows = [answer, file]) =>
    checkedSuggestions(value, observation, "materials", ["f1", "f2"], materialRows);
  assert.equal(check(result).f1, answer.materialRef);
  assert.equal(check(result).f2, undefined);
  for (const invalid of [
    { ...result, observationId: "old" },
    { ...result, observationHash: "old" },
    { ...result, previewHash: "old" },
    { ...result, inputAuthorized: true },
    { ...result, submissionAuthorized: true },
    { ...result, suggestions: result.suggestions.slice(0, 1) },
    { ...result, suggestions: [result.suggestions[0], result.suggestions[0]] },
    { ...result, suggestions: [result.suggestions[0], { fieldRef: "other", materialRef: null }] },
    {
      ...result,
      suggestions: [{ fieldRef: "f1", materialRef: "other-answer" }, result.suggestions[1]],
    },
    {
      ...result,
      suggestions: [result.suggestions[0], { fieldRef: "f2", materialRef: answer.materialRef }],
    },
  ])
    assert.throws(() => check(invalid));
  assert.throws(() => check(result, [{ ...answer, text: "x".repeat(21) }, file]));
  assert.equal(answer.text, " 원문 😀 ");
});
test("같은 전공 라벨로 다른 학력 원문을 추측하지 않고 승인 후보와 분량만 검사한다", () => {
  const a = {
    materialRef: "profile:row1:major",
    kind: "profile",
    label: "학력 · 학교 1 · 전공",
    text: "전공 A",
  };
  const b = {
    ...a,
    materialRef: "profile:row2:major",
    label: "학력 · 학교 2 · 전공",
    text: "전공 B",
  };
  const major = { ...field, label: "전공" };
  assert.equal(suggestBindings([major], [a, b]).f1, undefined);
  assert.equal(bindingProblem(major, b), null);
  assert.ok(bindingProblem({ ...major, maxLength: 1 }, b));
  assert.ok(bindingProblem(fileField, b));
});
test("문항 이름 또는 파일 용도가 일치하는 유일한 자료만 제안한다", () => {
  const result = suggestBindings([field, fileField], [answer, file]);
  assert.equal(result.f1, answer.materialRef);
  assert.equal(result.f2, file.materialRef);
  assert.equal(
    suggestBindings([field], [answer, { ...answer, materialRef: "answer:2" }]).f1,
    undefined,
  );
  assert.equal(
    suggestBindings([field], [{ ...answer, question: "다른 회사 지원 동기" }]).f1,
    undefined,
  );
  assert.equal(
    suggestBindings([fileField], [file, { ...file, materialRef: "file:2" }]).f2,
    undefined,
  );
  assert.equal(answer.text, " 원문 😀 ");
});
test("선택형 칸은 원문과 유일한 활성 선택지가 맞는 이력만 승인 후보로 허용한다", () => {
  const status = {
    ...field,
    kind: "SELECT",
    options: [{ ref: "o0", label: "졸업", disabled: false }],
  };
  const profile = {
    materialRef: "profile:1:graduationStatus",
    kind: "profile",
    label: "학교 · 졸업 상태",
    text: "졸업",
  };
  assert.equal(bindingProblem(status, profile), null);
  assert.equal(bindingProblem({ ...status, kind: "RADIO" }, profile), null);
  assert.ok(bindingProblem({ ...status, kind: "RADIO" }, answer));
  assert.ok(bindingProblem(status, answer));
  assert.ok(bindingProblem(status, { ...profile, text: " 졸업 " }));
  assert.ok(
    bindingProblem(
      { ...status, options: [...status.options, { ...status.options[0], ref: "o1" }] },
      profile,
    ),
  );
  assert.ok(
    bindingProblem({ ...status, options: [{ ...status.options[0], disabled: true }] }, profile),
  );
});
test("UTF16·코드포인트·UTF8 byte 제한을 구분하고 원문을 줄이지 않는다", () => {
  const item = { ...answer, text: "😀가" };
  assert.ok(bindingProblem({ ...field, maxLength: 2 }, item));
  assert.equal(bindingProblem({ ...field, maxLength: 2, lengthUnit: "CODE_POINT" }, item), null);
  assert.ok(bindingProblem({ ...field, maxLength: 6, lengthUnit: "UTF8_BYTE" }, item));
  assert.equal(bindingProblem({ ...field, maxLength: 7, lengthUnit: "UTF8_BYTE" }, item), null);
  assert.equal(item.text, "😀가");
});
test("동일 PDF라도 용도가 다르거나 형식·크기가 맞지 않으면 승인 준비를 막는다", () => {
  assert.ok(bindingProblem({ ...fileField, filePurpose: "GRADUATION" }, file));
  assert.ok(bindingProblem({ ...fileField, filePurpose: null }, file));
  assert.ok(bindingProblem({ ...fileField, accept: ["image/*"] }, file));
  assert.ok(bindingProblem({ ...fileField, maxBytes: 9 }, file));
  assert.equal(bindingProblem({ ...fileField, maxBytes: 10 }, file), null);
});
test("다른 계정·공고·직무·만료·다른 관찰 범위를 현재 후보로 표시하지 않는다", () => {
  const selection = { expectedOwnerId: "1", postingId: "p", positionId: "j" };
  const row = {
    ownerId: "1",
    observation: { postingId: "p", positionId: "j" },
    coverage: "visible_text_and_file_fields",
    expiresAt: "2026-10-31T15:00:00Z",
  };
  const now = Date.parse("2026-10-31T14:00:00Z");
  assert.equal(canReviewObservation(row, selection, now), true);
  for (const invalid of [
    { ...row, ownerId: "2" },
    { ...row, observation: { ...row.observation, postingId: "other" } },
    { ...row, observation: { ...row.observation, positionId: "other" } },
    { ...row, coverage: "public_questions" },
    { ...row, expiresAt: "2026-10-31T13:00:00Z" },
  ])
    assert.equal(canReviewObservation(invalid, selection, now), false);
});
