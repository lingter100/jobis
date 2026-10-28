import test from "node:test";
import assert from "node:assert/strict";
import { lgNotice, officialSectors, previewResult, splitPreview } from "../src/lg-questions.ts";
import { trustedBridgeSource } from "../src/local-question-bridge.ts";

test("LG 공고 경로와 단일 숫자 ID만 허용", () => {
  assert.equal(lgNotice("https://careers.lg.com/apply/detail?id=123"), "123");
  for (const u of ["http://careers.lg.com/apply/detail?id=123", "https://careers.lg.com/apply/detail?id=1&id=2",
    "https://careers.lg.com/?id=1", "https://careers.lg.com/apply/detail?id=1&token=x",
    "https://careers.lg.com.evil.test/apply/detail?id=1", "https://a@careers.lg.com/apply/detail?id=1"])
    assert.throws(() => lgNotice(u));
});
test("Unicode 근거 위치, 여러 줄, 불연속 번호는 추측 분리하지 않음", () => {
  const text = "1. 😀 합성 동기\n설명\n2. 두 번째 질문";
  const q = splitPreview(text); assert.equal(q.length, 2);
  for (const item of q) assert.equal([...text].slice(item.start, item.end).join(""), item.text);
  assert.deepEqual(splitPreview("1. 합성\n3. 빠진 번호"), []);
  assert.deepEqual(splitPreview("안내\n1. 질문"), []);
  assert.deepEqual(splitPreview("번호 없는 미리보기"), []);
});
test("서비스 position 접미사를 쓰지 않고 공식 모집 분야를 검증", () => {
  const response = { status: "S", data: { jobNoticesDetail: { jobNoticesDetail: { jobNoticeId: 123 },
    recList: [{ jobNoticeId: 123, recSectorId: 7, orgName: "합성 조직", jobGroupName: "직무" }] } } };
  assert.equal(officialSectors(response, "123")[0].id, "7");
  assert.throws(() => officialSectors(response, "456"));
  response.data.jobNoticesDetail.recList.push(response.data.jobNoticesDetail.recList[0]);
  assert.throws(() => officialSectors(response, "123"));
});
test("분야별 문항과 빈 자료·인증 실패를 구분하고 개인 응답은 전달하지 않음", async () => {
  const sector = { id: "7", organization: "조직", job: "직무", location: "" };
  const good = { status: "S", data: { jobNoticeId: 123, recSectorId: 7, introducePreviewText: "1. 합성 질문", applicantAnswer: "전달 금지" } };
  const q = await previewResult(sector, good, "123"); assert.equal(q.status, "observed");
  assert.ok(!JSON.stringify(q).includes("전달 금지"));
  assert.equal((await previewResult(sector, good, "456")).status, "failed");
  assert.equal((await previewResult(sector, { msgCd: "INF_NODATA" }, "123")).status, "unavailable");
  assert.equal((await previewResult(sector, { msgCd: "NO_SESSION_DATA" }, "123")).status, "needs_auth");
  assert.equal((await previewResult(sector, { ...good, data: { ...good.data, introducePreviewText: "" } }, "123")).status, "unavailable");
});
test("PC 연결은 선택한 웹 주 프레임만 허용", () => {
  const frame = { url: () => "https://jobis.example/application-forms/" };
  const page = { mainFrame: () => frame } as any;
  assert.equal(trustedBridgeSource({ page, frame }, page, "https://jobis.example"), true);
  assert.equal(trustedBridgeSource({ page, frame: { url: frame.url } }, page, "https://jobis.example"), false);
  assert.equal(trustedBridgeSource({ page: {} as any, frame }, page, "https://jobis.example"), false);
  assert.equal(trustedBridgeSource({ page, frame }, page, "https://evil.example"), false);
});
