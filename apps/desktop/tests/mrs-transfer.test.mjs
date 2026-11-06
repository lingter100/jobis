import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mrsTarget,
  mrsHash,
  verifyMrsMultipart,
  attachMrsTransfer,
  MRS_API,
} from "../src/mrs-transfer.mjs";
test("MRS2 단계 주소와 multipart 원문을 엄격히 제한한다", async () => {
  const url =
    "https://wins21.recruiter.co.kr/v1/applicant/resume-form/123?step=2";
  assert.equal(mrsTarget(url).notice, "123");
  for (const other of [
    url + "&step=3",
    url + "&other=1",
    url + "#x",
    url.replace("step=2", "step=final-check"),
    url.replace("wins21", "evil"),
    url.replace("https:", "http:"),
  ])
    assert.throws(() => mrsTarget(other));
  const bytes = Buffer.from("MOCK TRANSCRIPT");
  const file = {
    name: "mock.pdf",
    mimeType: "application/pdf",
    sha256: mrsHash(bytes),
  };
  const payload = async (extra = false) => {
    const form = new FormData();
    form.append("file", new Blob([bytes], { type: file.mimeType }), file.name);
    if (extra) form.append("submit", "true");
    const r = new Response(form);
    return [Buffer.from(await r.arrayBuffer()), r.headers.get("content-type")];
  };
  const [body, type] = await payload();
  await verifyMrsMultipart(body, type, file, bytes);
  await assert.rejects(
    verifyMrsMultipart(body, type, { ...file, name: "wrong.pdf" }, bytes),
  );
  await assert.rejects(
    verifyMrsMultipart(body, type, file, Buffer.from("WRONG")),
  );
  const [extra, extraType] = await payload(true);
  await assert.rejects(verifyMrsMultipart(extra, extraType, file, bytes));
});
test("MRS 파일 전송은 승인 취소·다른 본문·중복 요청·리다이렉트를 전달하지 않는다", async () => {
  const bytes = Buffer.from("MOCK FILE"),
    file = {
      name: "mock.pdf",
      mimeType: "application/pdf",
      sha256: mrsHash(bytes),
    };
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: file.mimeType }), file.name);
  const response = new Response(form);
  const body = Buffer.from(await response.arrayBuffer()),
    type = response.headers.get("content-type"),
    frame = {};
  for (const mode of ["ok", "revoked", "changed", "redirect", "wrong-slot"]) {
    let handler,
      forward = 0,
      aborted = 0,
      fulfilled = 0,
      approval = 0;
    const page = {
      url: () =>
        "https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=2",
      mainFrame: () => frame,
      context: () => ({
        route: async (_, h) => (handler = h),
        unroute: async () => {},
      }),
    };
    const gate = await attachMrsTransfer(page, {
      file,
      bytes,
      systemItem: 143,
      check: async () => {
        approval++;
        if (mode === "revoked") throw Error("revoked");
      },
    });
    const request = {
      url: () =>
        MRS_API +
        "/applicant/v1/attach-file/upload/resume?systemResumeItemSn=" +
        (mode === "wrong-slot" ? "9001" : "143"),
      method: () => "POST",
      redirectedFrom: () => null,
      isNavigationRequest: () => false,
      frame: () => frame,
      postDataBuffer: () => (mode === "changed" ? Buffer.from("other") : body),
      headers: () => ({ "content-type": type }),
    };
    const route = {
      request: () => request,
      fallback: async () => {},
      abort: async () => aborted++,
      fulfill: async () => fulfilled++,
      fetch: async (options) => {
        assert.equal(options.maxRedirects, 0);
        forward++;
        return {
          status: () => (mode === "redirect" ? 302 : 200),
          body: async () =>
            Buffer.from(
              JSON.stringify({ fileUid: "uid", originalFileName: file.name }),
            ),
        };
      },
    };
    await handler(route);
    if (mode === "ok") {
      assert.equal((await gate.verify()).sha256, file.sha256);
      assert.equal(fulfilled, 1);
      await handler(route);
      assert.equal(forward, 1);
      assert.equal(aborted, 1);
    } else if (mode === "wrong-slot") {
      assert.equal(forward, 0);
      assert.equal(approval, 0);
    } else {
      await assert.rejects(gate.verify());
      assert.equal(fulfilled, 0);
      assert.equal(aborted, 1);
      assert.equal(forward, mode === "redirect" ? 1 : 0);
    }
    await gate.close();
  }
});
