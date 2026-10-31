// 격리된 로컬 API/웹에서 실제 세션 쿠키·CSRF·저장·재조회를 검증한다.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
const { chromium } = createRequire(new URL("../../../desktop/package.json", import.meta.url))(
  "playwright",
);
const web = process.env.JOBIS_TEST_WEB || "http://127.0.0.1:31435";
const api = process.env.JOBIS_TEST_API || "http://127.0.0.1:18085";
for (const url of [web, api])
  assert.equal(new URL(url).hostname, "127.0.0.1", "합성 계정 시험은 로컬 서버만 사용합니다.");
const browser = await chromium.launch({
  headless: true,
  ...(process.env.JOBIS_TEST_BROWSER ? { executablePath: process.env.JOBIS_TEST_BROWSER } : {}),
});
const context = await browser.newContext();
const checks = [];
const password = "Test-" + randomUUID() + "!";
let signupComplete = false;
let catalogServer;
try {
  const csrf = await (await context.request.get(api + "/api/v1/auth/csrf")).json();
  const suffix = randomUUID().slice(0, 8);
  const signup = await context.request.post(api + "/api/v1/auth/signup", {
    headers: { [csrf.headerName]: csrf.token },
    data: {
      email: "cover-" + suffix + "@example.test",
      password,
      nickname: "검증" + suffix,
      termsAgreed: true,
      privacyAgreed: true,
    },
  });
  assert.equal(signup.status(), 200);
  signupComplete = true;
  const member = await signup.json();
  const page = await context.newPage();
  await page.goto(web + "/cover-letters/write");
  // 과거 계정 미지정 로컬 자료는 현재 회원에게 자동 표시되면 안 된다.
  await page.evaluate(() =>
    localStorage.setItem(
      "b103.coverLetterDraft.new:",
      JSON.stringify({
        title: "다른 계정 초안",
        items: [
          {
            id: "legacy",
            question: "보이면 안 되는 문항",
            answer: "이전 계정 원문",
            maxLength: 1000,
          },
        ],
      }),
    ),
  );
  await page.reload();
  await page
    .getByRole("textbox", { name: "자기소개서 제목", exact: true })
    .fill("중앙 저장 브라우저 검증");
  await page
    .getByRole("textbox", { name: "질문", exact: true })
    .fill("기존 답변 원문을 보존합니까?");
  const answer = "  앞 공백\n한글 😀 s가 남아야 합니다.\n뒤 공백  ";
  await page.getByRole("textbox", { name: "답변", exact: true }).fill(answer);
  await page.getByRole("button", { name: "저장하기", exact: true }).click();
  await page.waitForURL((url) => url.searchParams.has("letterId"));
  const documentUrl = page.url();
  const id = new URL(documentUrl).searchParams.get("letterId");
  await page.reload();
  await page.getByRole("textbox", { name: "답변", exact: true }).waitFor();
  assert.equal(await page.getByRole("textbox", { name: "답변", exact: true }).inputValue(), answer);
  const saved = await (await context.request.get(api + "/api/v1/cover-letters/" + id)).json();
  assert.equal(saved.items[0].answer, answer);
  assert.equal(saved.ownerId, String(member.id));
  checks.push("actual_http_save_reload_exact_text", "legacy_unowned_draft_not_imported");
  await page.goto(web + "/cover-letters");
  await page.getByRole("link", { name: /중앙 저장 브라우저 검증/ }).click();
  await page.waitForURL((url) => url.searchParams.get("letterId") === id);
  assert.equal(new URL(page.url()).searchParams.get("letterId"), id);
  await page.getByRole("textbox", { name: "답변", exact: true }).waitFor();
  assert.equal(await page.getByRole("textbox", { name: "답변", exact: true }).inputValue(), answer);
  checks.push("actual_list_reopen");

  // 다른 탭에서 먼저 저장한 경우 화면 원문은 보존하고 충돌을 표시해야 한다.
  const token = await (await context.request.get(api + "/api/v1/auth/csrf")).json();
  const external = await context.request.patch(api + "/api/v1/cover-letters/" + id, {
    headers: { [token.headerName]: token.token },
    data: { ...saved, expectedOwnerId: String(member.id), title: "다른 탭이 먼저 저장" },
  });
  assert.equal(external.status(), 200);
  await page.getByRole("textbox", { name: "답변", exact: true }).fill("현재 창에 남길 내용");
  await page.getByRole("button", { name: "저장하기", exact: true }).click();
  await page.getByRole("alert").filter({ hasText: "다른 창에서 변경" }).waitFor();
  assert.equal(
    await page.getByRole("textbox", { name: "답변", exact: true }).inputValue(),
    "현재 창에 남길 내용",
  );
  const latest = await (await context.request.get(api + "/api/v1/cover-letters/" + id)).json();
  assert.equal(latest.items[0].answer, answer);
  assert.equal(latest.title, "다른 탭이 먼저 저장");
  checks.push("concurrent_tab_conflict_preserves_both");
  if (process.env.JOBIS_TEST_MATERIALS === "1") {
    const fixture = {
      id: "synthetic-135",
      companyName: "합성 기업",
      title: "자료 연결 시험",
      companyType: "기타기업",
      employmentTypes: [],
      startAt: "2026-10-01",
      endAt: "2099-12-31",
      writerCount: 0,
      viewCount: 0,
      bookmarkCount: 0,
      homepageVisitCount: 0,
      applyUrl: "https://careers.example.com/apply",
      positions: [
        {
          id: "synthetic-job",
          name: "합성 직무",
          category: "개발",
          employmentType: "",
          questions: [],
        },
      ],
    };
    catalogServer = createServer((request, response) => {
      response.setHeader("Content-Type", "application/json");
      response.end(
        JSON.stringify(
          request.url === "/api/v1/job-postings/synthetic-135"
            ? fixture
            : { items: [fixture], total: 1 },
        ),
      );
    });
    await new Promise((resolve, reject) => {
      catalogServer.once("error", reject);
      catalogServer.listen(18086, "127.0.0.1", resolve);
    });
    await context.route("http://localhost:8000/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      await route.fulfill({
        json: path.endsWith("/synthetic-135")
          ? fixture
          : path.endsWith("/metadata")
            ? { items: [], pending: false }
            : { items: [fixture], total: 1 },
      });
    });
    const csrfFile = await (await context.request.get(api + "/api/v1/auth/csrf")).json();
    const photo = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2ioAAAAASUVORK5CYII=",
      "base64",
    );
    const metadata = {
      id: randomUUID(),
      category: "PHOTO",
      title: "합성 사진",
      revision: 0,
      isPrimary: false,
    };
    const upload = await context.request.post(api + "/api/v1/career-materials", {
      headers: { [csrfFile.headerName]: csrfFile.token },
      multipart: {
        metadata: {
          name: "metadata.json",
          mimeType: "application/json",
          buffer: Buffer.from(JSON.stringify(metadata)),
        },
        file: { name: "synthetic.png", mimeType: "image/png", buffer: photo },
      },
    });
    assert.equal(upload.status(), 201, await upload.text());
    page.on("dialog", (dialog) => dialog.accept());
    await page.goto(web + "/auto-apply?jobId=synthetic-135&positionId=synthetic-job");
    await page.getByRole("combobox", { name: "저장된 자기소개서", exact: true }).selectOption(id);
    await page.getByRole("checkbox", { name: /합성 사진/ }).check();
    const previewResponse = page.waitForResponse(
      (response) => response.url() === api + "/api/v1/automation-material-previews",
    );
    await page.getByRole("button", { name: "최신 저장본 확인", exact: true }).click();
    const preview = await (await previewResponse).json();
    assert.equal(preview.inputAuthorized, false);
    assert.equal(preview.submissionAuthorized, false);
    assert.equal(
      preview.materials.find((item) => item.kind === "file").file.sha256,
      createHash("sha256").update(photo).digest("hex"),
    );
    assert.equal(preview.materials.find((item) => item.kind === "answer").text, answer);
    await page.getByRole("status").filter({ hasText: "소유자와 저장 버전을 확인" }).waitFor();
    assert.equal(await page.getByText(answer, { exact: true }).count(), 1);
    checks.push("actual_photo_upload_and_material_preview");
    if (process.env.JOBIS_TEST_SCREENSHOT)
      await page.screenshot({ path: process.env.JOBIS_TEST_SCREENSHOT, fullPage: true });
  }
} finally {
  try {
    if (signupComplete) {
      const csrf = await (await context.request.get(api + "/api/v1/auth/csrf")).json();
      const withdrawal = await context.request.post(api + "/api/v1/account/withdrawal", {
        headers: { [csrf.headerName]: csrf.token },
        data: { password, confirmation: "회원 탈퇴" },
      });
      assert.equal(withdrawal.status(), 204, "합성 회원 자료 정리 실패");
      checks.push("synthetic_account_withdrawal");
    }
  } finally {
    if (catalogServer) await new Promise((resolve) => catalogServer.close(resolve));
    await context.close();
    await browser.close();
  }
}
console.log(
  JSON.stringify({ success: true, checks, database: "isolated H2", recruitmentSitesUsed: false }),
);
