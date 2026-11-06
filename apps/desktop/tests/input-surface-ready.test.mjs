import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { waitForInputSurface } from "../src/input-surface-ready.mjs";

test("지연 렌더링 양식을 기다리고 읽기 전용 이름칸만 있는 화면은 완료로 보지 않는다", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent('<input disabled value="기존 이름">');
    await page.evaluate(() =>
      setTimeout(
        () =>
          document.body.insertAdjacentHTML(
            "beforeend",
            '<textarea aria-label="추가 문항"></textarea>',
          ),
        400,
      ),
    );
    await waitForInputSurface(page, new AbortController().signal, 2000);
    assert.equal(await page.locator("textarea").count(), 1);
    await page.setContent("<input disabled><input readonly>");
    await assert.rejects(
      waitForInputSurface(page, new AbortController().signal, 250),
      /PC_INPUT_FORM_NOT_READY/,
    );
    await page.setContent('<input type="password">');
    await waitForInputSurface(page, new AbortController().signal, 500);
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(
      waitForInputSurface(page, controller.signal),
      (e) => e.name === "AbortError",
    );
  } finally {
    await browser.close();
  }
});

test("같은 출처 iframe과 open shadow 입력을 기다리고 숨긴 프레임은 건너뛴다", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(
      '<iframe srcdoc="&lt;textarea&gt;&lt;/textarea&gt;"></iframe>',
    );
    await waitForInputSurface(page, new AbortController().signal, 2000);
    await page.locator("iframe").evaluate((e) => (e.style.display = "none"));
    await assert.rejects(
      waitForInputSurface(page, new AbortController().signal, 250),
      /PC_INPUT_FORM_NOT_READY/,
    );
    await page.setContent('<section id="host"></section>');
    await page
      .locator("#host")
      .evaluate(
        (e) =>
          (e.attachShadow({ mode: "open" }).innerHTML =
            '<input aria-label="파일 이름">'),
      );
    await waitForInputSurface(page, new AbortController().signal, 1000);
  } finally {
    await browser.close();
  }
});

test("다른 출처 프레임만 있으면 완료하지 않고 대기 중 취소를 따른다", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.route("https://form.example.test/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: '<iframe src="https://other.example.test/form"></iframe>',
      }),
    );
    await page.route("https://other.example.test/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<textarea></textarea>",
      }),
    );
    await page.goto("https://form.example.test/");
    await assert.rejects(
      waitForInputSurface(page, new AbortController().signal, 250),
      /PC_INPUT_FORM_NOT_READY/,
    );
    const controller = new AbortController();
    const pending = waitForInputSurface(page, controller.signal, 5000);
    setTimeout(() => controller.abort(), 100);
    await assert.rejects(pending, (e) => e.name === "AbortError");
  } finally {
    await browser.close();
  }
});
