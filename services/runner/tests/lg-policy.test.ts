import { test } from "node:test";
import assert from "node:assert/strict";
import { lgReadRequest } from "../src/lg-policy.ts";
test("LG 읽기 POST만 허용하고 같은 호스트의 저장·완료 요청은 차단", () => {
  const read = "https://api.careers.lg.com/rmk/aplc/retrieveApplicantFormIntroduces";
  assert.equal(lgReadRequest("careers.lg.com", new URL(read), "POST"), true);
  for (const u of [read + "?operation=save", read.replace("api.careers.lg.com", "evil.test"),
    "https://api.careers.lg.com/rmk/aplc/saveApplicantFormIntroduces", "https://api.careers.lg.com/rmk/aplc/completeApplicantForm",
    "https://api.careers.lg.com/rmk/aplc/savePolicyAgreeInfo"])
    assert.equal(lgReadRequest("careers.lg.com", new URL(u), "POST"), false);
  assert.equal(lgReadRequest("other.example", new URL(read), "POST"), false);
});
