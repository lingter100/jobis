import test from "node:test";
import assert from "node:assert/strict";
import { formMetadataResult } from "../src/lg-form-metadata.ts";

const row = { jobNoticeId: 123, recSectorId: 7, introduceSeq: 1, questionType: "합성 제목",
  questionText: "😀 합성 질문", guideText: "합성 작성 안내", minLength: 100, maxLength: 700, value: "PRIVATE_ANSWER_MUST_NOT_LEAVE" };
test("인증 문항은 응답의 직무에만 귀속하고 답변·개인 값은 투영에서 제외", async () => {
  const result = await formMetadataResult("authenticated", { status: "S", data: [row] }, "123", ["7", "9"]);
  assert.equal(result.status, "observed");
  assert.deepEqual(result.questions.map(q => q.sectorId), ["7"]);
  assert.equal(result.questions[0].minLength, 100);assert.equal(result.questions[0].required, null);
  assert.deepEqual(JSON.parse(result.sourceText), result.questions);
  assert.ok(!JSON.stringify(result).includes("PRIVATE_ANSWER"));
});
test("잘못된 공고·직무·중복 문항·역전 분량은 부분 성공으로 숨기지 않음", async () => {
  for(const rows of [[{...row,jobNoticeId:456}],[{...row,recSectorId:9}],[row,row],
    [{...row,minLength:800}],[{...row,minLength:"100"}],[{...row,questionText:""}]]) {
    assert.equal((await formMetadataResult("authenticated",{status:"S",data:rows},"123",["7"])).status,"failed");
  }
});
test("미인증·인증 확인 실패·빈 문항을 구분하고 필수 여부를 추론하지 않음", async () => {
  assert.equal((await formMetadataResult("anonymous",null,"123",["7"])).status,"needs_auth");
  assert.equal((await formMetadataResult("unavailable",null,"123",["7"])).status,"failed");
  assert.equal((await formMetadataResult("authenticated",{status:"S",data:[]},"123",["7"])).status,"unavailable");
  const q=await formMetadataResult("authenticated",{status:"S",data:[{...row,minLength:null,maxLength:null}]},"123",["7"]);
  assert.equal(q.questions[0].minLength,null);assert.equal(q.questions[0].required,null);
});
