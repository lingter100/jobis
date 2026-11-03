import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import {
  captureInputPage,
  applyApprovedField,
  verifyAppliedFields,
} from "../src/approved-input-page.mjs";
import { mrsHash, MRS_API } from "../src/mrs-transfer.mjs";
const origin = "https://wins21.recruiter.co.kr";
async function mockReadOnlyConfig(page) {
  await page.addInitScript(()=>localStorage.setItem('nmrs-access-token','synthetic-test-only'));
  await page.route(MRS_API+'/**',r=>['GET','OPTIONS'].includes(r.request().method())
    ? r.fulfill({contentType:'application/json',headers:{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'authorization'},body:JSON.stringify({item:{},stepResumeItemAnswerDto:{}})}) : r.fallback());
}
const field = `<div><span aria-hidden="true" style="visibility:hidden">성적증명서 첨부</span><div><p>성적증명서 첨부</p></div><div><input type="file" hidden><button type="button" onclick="this.previousElementSibling.click()">첨부파일 추가</button></div></div>`;
test("MRS 숨김 첨부는 단일 제목·선택기만 받고 기존 첨부를 덮어쓰지 않는다", async () => {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.JOBIS_TEST_BROWSER
      ? { executablePath: process.env.JOBIS_TEST_BROWSER }
      : {}),
  });
  try {
    const page = await browser.newPage();
    await page.route("**/*", (r) =>
      r.fulfill({ contentType: "text/html; charset=utf-8", body: field }),
    );
    await mockReadOnlyConfig(page);
    await page.goto(origin + "/v1/applicant/resume-form/12?step=2");
    const context = {
      allowedOrigin: origin,
      expectedOwnerId: "1",
      postingId: "mock",
      positionId: "mock",
      siteSessionId: "test",
    };
    let s = await captureInputPage(page, context);
    assert.equal(s.input.fields[0].filePurpose, "TRANSCRIPT");
    await s.close();
    await page
      .locator("button")
      .evaluate((e) => (e.outerHTML = "<p>existing.pdf</p>"));
    s = await captureInputPage(page, context);
    let downloads = 0;
    const params = {
      page,
      snapshot: s,
      device: {},
      approvalId: "test",
      observationHash: "hash",
      action: {
        action: "upload",
        fieldRef: s.input.fields[0].ref,
        materialRef: "file:mock",
      },
      assertOwner: async () => {},
      client: {
        resolve: async () => ({
          approvalId: "test",
          observationHash: "hash",
          fieldRef: s.input.fields[0].ref,
          material: {
            kind: "file",
            purpose: "TRANSCRIPT",
            materialRef: "file:mock",
          },
        }),
        file: async () => downloads++,
      },
    };
    await assert.rejects(
      applyApprovedField(params),
      /PC_EXISTING_FILE_REQUIRES_REVIEW/,
    );
    assert.equal(downloads, 0);
    await s.close();
    await page.setContent(
      field.replace("<button", '<input type="file" hidden><button'),
    );
    await assert.rejects(
      captureInputPage(page, context),
      /PC_NO_SUPPORTED_FIELDS/,
    );
    await page.setContent(field.replace("<p>", "<p hidden>"));
    await assert.rejects(
      captureInputPage(page, context),
      /PC_NO_SUPPORTED_FIELDS/,
    );
  } finally {
    await browser.close();
  }
});

test("MRS 업로드 후 input 제거는 두 파일의 전송·원문·완료 표시로 검증하고 다시 올리지 않는다", async () => {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.JOBIS_TEST_BROWSER
      ? { executablePath: process.env.JOBIS_TEST_BROWSER }
      : {}),
  });
  try {
    const page = await browser.newPage();
    let transfers = 0,
      onTransferred;
    const recorded = [];
    const markup =
      field + field.replaceAll("성적증명서 첨부", "졸업증명서 첨부");
    await page.route("**/*", async (r) => {
      if (r.request().method() === "POST") {
        transfers++;
        const f = (
          await new Response(r.request().postDataBuffer(), {
            headers: { "Content-Type": r.request().headers()["content-type"] },
          }).formData()
        ).get("file");
        await onTransferred({ uid: "fixture-" + transfers, name: f.name });
        return r.fulfill({
          contentType: "application/json",
          headers: { "Access-Control-Allow-Origin": origin },
          body: JSON.stringify({
            fileUid: "fixture-" + transfers,
            originalFileName: f.name,
          }),
        });
      }
      return r.fulfill({
        contentType: "text/html; charset=utf-8",
        body: markup,
      });
    });
    await mockReadOnlyConfig(page);
    await page.goto(origin + "/v1/applicant/resume-form/12?step=2");
    await page.locator("input").evaluateAll(
      (elements, api) =>
        elements.forEach(
          (e, i) =>
            (e.onchange = async () => {
              const f = e.files[0],
                data = new FormData();
              data.append("file", f);
              await fetch(
                api +
                  "/applicant/v1/attach-file/upload/resume?systemResumeItemSn=" +
                  (i === 0 ? 143 : 9001),
                { method: "POST", body: data },
              );
              const p = document.createElement("p");
              p.textContent = f.name;
              e.parentElement.replaceChildren(p);
            }),
        ),
      MRS_API,
    );
    const context = {
      allowedOrigin: origin,
      expectedOwnerId: "1",
      postingId: "mock",
      positionId: "mock",
      siteSessionId: "test",
    };
    const snapshot = await captureInputPage(page, context),
      receipts = [];
    for (const [i, field] of snapshot.input.fields.entries()) {
      const bytes = Buffer.from("mock-only-" + i),
        file = {
          name: "mock-" + i + ".pdf",
          mimeType: "application/pdf",
          sizeBytes: bytes.length,
          sha256: mrsHash(bytes),
        };
      const material = {
        kind: "file",
        materialRef: "file:" + i,
        purpose: field.filePurpose,
        file,
      };
      receipts.push(
        await applyApprovedField({
          page,
          snapshot,
          device: {},
          approvalId: "a",
          observationHash: "h",
          assertOwner: async () => {},
          action: {
            action: "upload",
            fieldRef: field.ref,
            materialRef: material.materialRef,
          },
          client: {
            resolve: async () => ({
              approvalId: "a",
              observationHash: "h",
              fieldRef: field.ref,
              material,
            }),
            file: async () => Buffer.from(bytes),
          },
          onUploadTransferred: async (proof) => recorded.push(proof),
          prepareUpload: async ({ check, record }) => {
            onTransferred = record;
            await check();
            return {
              verify: async () => {
                const until = Date.now() + 3000;
                while (transfers <= i && Date.now() < until)
                  await new Promise((r) => setTimeout(r, 20));
                assert.equal(transfers, i + 1);
              },
              close: async () => {},
            };
          },
        }),
      );
      const after = await captureInputPage(page, context);
      assert.equal(after.input.pageRevision, snapshot.input.pageRevision);
      await after.close();
    }
    assert.equal(transfers, 2);
    assert.equal(recorded.length, 2);
    assert.equal(await page.locator("input").count(), 0);
    await verifyAppliedFields(page, snapshot, receipts);
    await page
      .getByText("mock-0.pdf", { exact: true })
      .evaluate((e) => (e.textContent = "wrong.pdf"));
    await assert.rejects(
      verifyAppliedFields(page, snapshot, receipts),
      /PC_INPUT_PREVIOUS_FIELD_CHANGED/,
    );
    await snapshot.close();
  } finally {
    await browser.close();
  }
});
