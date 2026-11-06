// 격리된 로컬 API/웹에서 실제 세션 쿠키·CSRF·저장·재조회를 검증한다.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { AgentClient } from "../../../desktop/src/agent-client.mjs";
import { ApprovedInputClient } from "../../../desktop/src/approved-input-client.mjs";
import { InputJobClient } from "../../../desktop/src/input-job-client.mjs";
import { runInputJob } from "../../../desktop/src/input-job-runner.mjs";
import { verifyDraftHttp } from "./draft-save-http.mjs";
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
if (process.env.JOBIS_TEST_CSRF_DIAGNOSTICS === "1") {
  context.on("response", async (response) => {
    if (!response.url().startsWith(api + "/api/v1/")) return;
    const headers = await response.allHeaders();
    if ((headers["set-cookie"] || "").includes("XSRF-TOKEN=")) {
      const request = await response.request().allHeaders();
      console.error(
        JSON.stringify({
          csrfSet: "browser",
          path: new URL(response.url()).pathname,
          requestHadCsrf: (request.cookie || "").includes("XSRF-TOKEN="),
        }),
      );
    }
  });
  const originalGet = context.request.get.bind(context.request);
  context.request.get = async (...args) => {
    const response = await originalGet(...args);
    if ((response.headers()["set-cookie"] || "").includes("XSRF-TOKEN="))
      console.error(JSON.stringify({ csrfSet: "test-http", path: new URL(args[0]).pathname }));
    return response;
  };
}
const checks = [];
const conditional = process.env.JOBIS_TEST_CONDITIONAL === "1";
const nextStep = process.env.JOBIS_TEST_NEXT_STEP === "1";
const repeatRow = process.env.JOBIS_TEST_REPEAT_ROW === "1";
const draftSave = process.env.JOBIS_TEST_DRAFT_SAVE === "1";
const oneNewField = nextStep || repeatRow;
const modelSuggestion = process.env.JOBIS_TEST_MODEL_SUGGESTION === "1";
const modelRequests = [];
assert.ok(
  [conditional, nextStep, repeatRow].filter(Boolean).length <= 1,
  "조건부·단계 이동·행 추가는 독립 시험으로 실행합니다.",
);
const authWait = process.env.JOBIS_TEST_AUTH_WAIT === "1";
const password = "Test-" + randomUUID() + "!";
let signupComplete = false;
let catalogServer;
const runnerAbort = new AbortController();
// 승인 실패 때문에 PC의 전체 20분 임대를 기다리지 않도록 시험 자체도 제한한다.
const watchdog = setTimeout(() => runnerAbort.abort(new Error("BROWSER_TEST_DEADLINE")), 180000);
let activeExecution;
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
  page.on("response", async (response) => {
    if (response.status() !== 403 || !response.url().startsWith(api + "/api/v1/")) return;
    const headers = await response.request().allHeaders();
    const cookie = (headers.cookie || "")
      .split(";")
      .map((v) => v.trim())
      .find((v) => v.startsWith("XSRF-TOKEN="));
    // 비밀 값 대신 존재/일치 여부만 남겨 권한 오류와 CSRF 오류를 구분한다.
    console.error(
      JSON.stringify({
        path: new URL(response.url()).pathname,
        status: 403,
        csrfCookie: !!cookie,
        csrfHeader: !!headers["x-xsrf-token"],
        csrfMatches: !!cookie && decodeURIComponent(cookie.slice(11)) === headers["x-xsrf-token"],
      }),
    );
  });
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
  await page.goto(web + "/career-profile");
  await page.getByRole("button", { name: "학력 추가", exact: true }).click();
  await page.getByRole("textbox", { name: "학력 1 학교명", exact: true }).fill("합성학교 1");
  await page.getByRole("textbox", { name: "학력 1 전공", exact: true }).fill("첫 전공");
  await page.getByRole("button", { name: "학력 추가", exact: true }).click();
  await page.getByRole("textbox", { name: "학력 2 학교명", exact: true }).fill("합성학교 2");
  const major = "  두 번째 전공 😀  ";
  await page.getByRole("textbox", { name: "학력 2 전공", exact: true }).fill(major);
  await page.getByRole("textbox", { name: "학력 2 졸업 상태", exact: true }).fill("졸업");
  await page.getByRole("textbox", { name: "학력 2 학위·학교 구분", exact: true }).fill("학사");
  const profileUrl = api + "/api/v1/application-profile";
  const profileSaved = page.waitForResponse(
    (r) => r.url() === profileUrl && r.request().method() === "PUT",
  );
  await page.getByRole("button", { name: "지원 이력 저장", exact: true }).click();
  assert.equal((await profileSaved).status(), 200);
  await page.reload();
  await page.getByRole("textbox", { name: "학력 2 전공", exact: true }).waitFor();
  assert.equal(
    await page.getByRole("textbox", { name: "학력 2 전공", exact: true }).inputValue(),
    major,
  );
  checks.push("actual_profile_repeated_rows_save_and_reload");
  const profileReadUrl = profileUrl + "?expectedOwnerId=" + member.id;
  const beforeReorder = await (await context.request.get(profileReadUrl)).json();
  await page.getByRole("button", { name: "이력 2 위로", exact: true }).click();
  const reorderedResponse = page.waitForResponse(
    (r) => r.url() === profileUrl && r.request().method() === "PUT",
  );
  await page.getByRole("button", { name: "지원 이력 저장", exact: true }).click();
  const reordered = await (await reorderedResponse).json();
  assert.equal(reordered.rows[0].id, beforeReorder.rows[1].id);
  assert.equal(reordered.rows[0].values.major, major);
  checks.push("actual_profile_reorder_keeps_row_identity");
  const profileCsrf = await (await context.request.get(api + "/api/v1/auth/csrf")).json();
  const externalProfile = await context.request.put(profileUrl, {
    headers: { [profileCsrf.headerName]: profileCsrf.token },
    data: {
      ...reordered,
      expectedOwnerId: String(member.id),
      rows: reordered.rows.map((row, index) =>
        index ? row : { ...row, values: { ...row.values, school: "다른 탭 학교" } },
      ),
    },
  });
  assert.equal(externalProfile.status(), 200);
  await page.getByRole("textbox", { name: "학력 2 학교명", exact: true }).fill("현재 창 학교");
  await page.getByRole("button", { name: "지원 이력 저장", exact: true }).click();
  await page.getByRole("alert").filter({ hasText: "다른 창에서 변경" }).waitFor();
  await page.getByRole("button", { name: "저장본 다시 확인", exact: true }).click();
  await page.getByText("작성 중인 이력은 그대로 두었습니다.", { exact: false }).waitFor();
  assert.equal(
    await page.getByRole("textbox", { name: "학력 2 학교명", exact: true }).inputValue(),
    "현재 창 학교",
  );
  await page
    .getByRole("button", { name: "작성 중인 변경 버리고 저장본 사용", exact: true })
    .click();
  assert.equal(
    await page.getByRole("textbox", { name: "학력 2 학교명", exact: true }).inputValue(),
    "다른 탭 학교",
  );
  const profileForInput = await (await context.request.get(profileReadUrl)).json();
  const profileMaterialRef = `profile:${profileForInput.rows[0].id}:major`;
  const statusMaterialRef = `profile:${profileForInput.rows[0].id}:graduationStatus`;
  const degreeMaterialRef = `profile:${profileForInput.rows[0].id}:degree`;
  const firstMajorRef = `profile:${profileForInput.rows[1].id}:major`;
  checks.push("actual_profile_conflict_preserves_both_until_review");
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    true,
    "작은 화면에서 이력 편집이 가로로 넘치지 않아야 합니다.",
  );
  if (process.env.JOBIS_TEST_SCREENSHOT)
    await page.screenshot({
      path: process.env.JOBIS_TEST_SCREENSHOT.replace(".png", "-profile.png"),
      fullPage: true,
    });
  await page.setViewportSize({ width: 1280, height: 900 });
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
      applyUrl: draftSave
        ? "https://careers.lg.com/apply/detail?id=123"
        : "https://careers.example.com/apply",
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
    catalogServer = createServer(async (request, response) => {
      response.setHeader("Content-Type", "application/json");
      if (request.url === "/internal/material-match/suggest" && modelSuggestion) {
        const chunks = [];
        for await (const chunk of request) chunks.push(chunk);
        const data = JSON.parse(Buffer.concat(chunks).toString());
        modelRequests.push(data);
        // 모델 정확도가 아니라 실제 웹→중앙→내부 경로의 계약을 검증하는 응답이다.
        response.end(
          JSON.stringify({
            contract_version: "material-match.v1",
            model_ref: "synthetic-http-contract-only",
            suggestions: data.items.map((item) => ({
              field_ref: item.field_ref,
              material_ref:
                item.field.kind === "textarea"
                  ? (item.candidates.find((c) => c.question === "기존 답변 원문을 보존합니까?")
                      ?.material_ref ?? null)
                  : null,
            })),
          }),
        );
        return;
      }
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
    await page.getByRole("checkbox", { name: "학력 · 학력 2 · 전공", exact: true }).check();
    if (repeatRow)
      await page.getByRole("checkbox", { name: "학력 · 학력 1 · 전공", exact: true }).check();
    await page.getByRole("checkbox", { name: "학력 · 학력 2 · 졸업 상태", exact: true }).check();
    await page
      .getByRole("checkbox", { name: "학력 · 학력 2 · 학위·학교 구분", exact: true })
      .check();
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
    // PC 전용 Bearer 경로는 회원 쿠키 없이 호출한다. 모든 네트워크는 로컬 시험 API다.
    const transport = new AgentClient("https://k15b103.p.ssafy.io:28443", (url, options) =>
      fetch(api + new URL(url).pathname, options),
    );
    const device = await transport.begin("합성 PC 파일 연결 검증");
    const approvalCsrf = await (await context.request.get(api + "/api/v1/auth/csrf")).json();
    const paired = await context.request.post(api + "/api/v1/pc-question-devices/approve", {
      headers: { [approvalCsrf.headerName]: approvalCsrf.token },
      data: { connectionCode: device.connectionCode },
    });
    assert.equal(paired.status(), 200, await paired.text());
    device.ownerId = String(member.id);
    const inputClient = new ApprovedInputClient(transport);
    const jobClient = new InputJobClient(transport);
    await context.route(fixture.applyUrl, (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        body:
          (nextStep ? '<section id="step1">' : "") +
          '<!doctype html><meta charset="utf-8"><label>기존 답변 원문을 보존합니까?<textarea maxlength="1000"></textarea></label><label>증명사진<input type="file" accept="image/png"></label><fieldset><legend>학력 2</legend><label>전공<input type="text" id="major"></label><label>졸업 상태<select id="graduation"' +
          (conditional ? " onchange=\"document.querySelector('#extra').hidden=false\"" : "") +
          '><option value="">선택</option><option value="CODE-1">재학</option><option value="CODE-2">졸업</option></select></label><fieldset><legend>학위</legend><label>학사<input type="radio" name="degree" value="B"></label><label>석사<input type="radio" name="degree" value="M"></label></fieldset></fieldset>' +
          (conditional
            ? '<label id="extra" hidden>추가 문항<textarea maxlength="1000"></textarea></label>'
            : "") +
          (repeatRow
            ? '<button type="button" onclick="window.addClicks=(window.addClicks||0)+1;document.querySelector(\'#repeat\').hidden=false;this.remove()">학력 추가</button><fieldset id="repeat" hidden><legend>학력 1</legend><label>전공<input id="firstMajor"></label></fieldset><button type="submit" onclick="window.submitClicks=(window.submitClicks||0)+1">최종 제출</button>'
            : "") +
          (nextStep
            ? '<button type="button" onclick="window.nextClicks=(window.nextClicks||0)+1;document.querySelector(\'#step1\').hidden=true;document.querySelector(\'#step2\').hidden=false">다음</button></section><section id="step2" hidden><label>다음 단계 문항<textarea required maxlength="1000"></textarea></label><button type="submit" onclick="window.submitClicks=(window.submitClicks||0)+1">최종 제출</button></section>'
            : ""),
      }),
    );
    const formPage = await context.newPage();
    await formPage.goto(fixture.applyUrl);
    await page
      .getByRole("combobox", { name: "작업할 PC", exact: true })
      .selectOption(device.deviceId);
    const queuedResponse = page.waitForResponse(
      (r) => r.url() === api + "/api/v1/automation-input/jobs" && r.request().method() === "POST",
    );
    await page.getByRole("button", { name: "PC에서 지원 양식 확인", exact: true }).click();
    const queued = await queuedResponse;
    assert.equal(queued.status(), 200, await queued.text());
    const queuedJob = await queued.json();
    const { job } = await jobClient.claim(device);
    assert.equal(job.id, queuedJob.id);
    const observedPromise = Promise.withResolvers();
    const nextObservedPromise = Promise.withResolvers();
    let observations = 0;
    const originalObserve = inputClient.observe.bind(inputClient);
    inputClient.observe = async (...args) => {
      const result = await originalObserve(...args);
      (observations++ === 0 ? observedPromise : nextObservedPromise).resolve(result);
      return result;
    };
    const memory = new Map();
    let runnerClosed = false;
    const execution = runInputJob({
      job,
      device,
      jobs: jobClient,
      materials: inputClient,
      pollMs: 300,
      signal: runnerAbort.signal,
      store: {
        read: async (key) => memory.get(key) || null,
        write: async (key, value) => {
          memory.set(key, structuredClone(value));
        },
        remove: async (key) => {
          memory.delete(key);
        },
      },
      openPage: async (_job, _signal, authChanged) => {
        if (authWait) {
          await authChanged(true);
          await page
            .getByText("PC 앱이 별도로 연 채용 사이트 창에서 로그인해 주세요.", { exact: false })
            .waitFor();
          assert.equal(observations, 0);
          assert.equal(await formPage.locator("textarea").first().inputValue(), "");
          const waiting = await (
            await context.request.get(api + "/api/v1/automation-input/jobs/" + job.id)
          ).json();
          assert.equal(waiting.state, "waiting_auth");
          assert.equal(waiting.expiresAt, job.expiresAt);
          await authChanged(false);
          checks.push("actual_http_auth_wait_ui_and_resume");
        }
        return {
          page: formPage,
          close: async () => {
            runnerClosed = true;
          },
        };
      },
      assertOwner: async () => {
        const current = await (await context.request.get(api + "/api/v1/auth/me")).json();
        assert.equal(current.id, member.id);
      },
    });
    activeExecution = execution;
    execution.catch((error) => observedPromise.reject(error));
    execution.catch((error) => nextObservedPromise.reject(error));
    nextObservedPromise.promise.catch(() => {});
    const observed = await observedPromise.promise;
    const { pageRevision, siteSessionId } = observed.observation;
    const answerField = observed.observation.fields.find((field) => field.kind === "TEXT").ref;
    const photoField = observed.observation.fields.find((field) => field.kind === "FILE").ref;
    checks.push("actual_web_job_request_pc_claim_and_observation");
    const uploaded = await upload.json();
    await page.getByRole("button", { name: "지원 양식 다시 확인", exact: true }).click();
    await page
      .getByRole("combobox", { name: "확인한 지원 페이지", exact: true })
      .selectOption(observed.id);
    if (modelSuggestion) {
      // 일치 문구 규칙의 기본 선택을 해제한 뒤 모델 제안과 별도 승인 경계를 확인한다.
      await page.getByRole("combobox", { name: "연결할 자료 1", exact: true }).selectOption("");
      const suggested = page.waitForResponse(
        (r) => r.url() === api + "/api/v1/automation-input/suggestions",
      );
      await page
        .getByRole("button", { name: "미연결 문항에 AI 자료 제안 받기", exact: true })
        .click();
      const result = await suggested;
      assert.equal(result.status(), 200, await result.text());
      const value = await result.json();
      assert.equal(value.inputAuthorized, false);
      assert.equal(value.submissionAuthorized, false);
      await page.getByRole("status").filter({ hasText: "AI가 제안했습니다" }).waitFor();
      await page
        .getByText("AI가 제안한 자료입니다. 원문을 확인해 주세요.", { exact: true })
        .waitFor();
      assert.equal(
        await page.getByRole("button", { name: "이 자료 연결 승인", exact: true }).isDisabled(),
        true,
      );
      assert.ok(modelRequests.length > 0);
      assert.equal(JSON.stringify(modelRequests).includes(answer), false);
      assert.equal(JSON.stringify(modelRequests).includes("materialId"), false);
      assert.equal(modelRequests[0].items[0].field.kind, "textarea");
      checks.push("actual_model_suggestion_http_with_stub_and_separate_approval");
    }
    assert.equal(
      await page.getByRole("combobox", { name: "연결할 자료 1", exact: true }).inputValue(),
      `answer:${latest.id}:${latest.items[0].id}`,
    );
    assert.equal(
      await page.getByRole("combobox", { name: "연결할 자료 2", exact: true }).inputValue(),
      `file:${uploaded.id}`,
    );
    const approvalResponse = page.waitForResponse(
      (response) =>
        response.url() === api + "/api/v1/automation-input/approvals" &&
        response.request().method() === "POST",
    );
    await page
      .getByRole("combobox", { name: "연결할 자료 3", exact: true })
      .selectOption(profileMaterialRef);
    await page
      .getByRole("combobox", { name: "연결할 자료 4", exact: true })
      .selectOption(statusMaterialRef);
    await page
      .getByRole("combobox", { name: "연결할 자료 5", exact: true })
      .selectOption(degreeMaterialRef);
    await page.getByRole("checkbox", { name: /선택한 5개 칸의 문항/ }).check();
    if (nextStep) {
      const navigation = page.getByRole("checkbox", { name: /입력 확인 후 ‘다음’/ });
      assert.equal(await navigation.isChecked(), false);
      await navigation.check();
      await page.getByRole("checkbox", { name: /선택한 5개 칸의 문항/ }).check();
    }
    if (repeatRow) {
      await page
        .getByRole("combobox", { name: /입력 후 추가할 이력 칸/ })
        .selectOption({ label: "학력 추가" });
      await page.getByRole("checkbox", { name: /선택한 5개 칸의 문항/ }).check();
    }
    await page.getByRole("button", { name: "이 자료 연결 승인", exact: true }).click();
    const approved = await approvalResponse;
    assert.equal(approved.status(), 200, await approved.text());
    const approvalId = (await approved.json()).id;
    await page.getByRole("button", { name: "승인 철회", exact: true }).waitFor();
    checks.push("actual_web_field_review_and_approval");
    if (process.env.JOBIS_TEST_SCREENSHOT) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: process.env.JOBIS_TEST_SCREENSHOT.replace(".png", "-fields.png"),
        fullPage: true,
      });
    }
    const resolution = {
      observationHash: observed.observationHash,
      pageRevision,
      siteSessionId,
      fieldRef: answerField,
    };
    assert.equal((await inputClient.resolve(device, approvalId, resolution)).material.text, answer);
    const photoRequest = { ...resolution, fieldRef: photoField };
    const authorizedFile = await inputClient.resolve(device, approvalId, photoRequest);
    const downloaded = await inputClient.file(
      device,
      approvalId,
      photoRequest,
      authorizedFile.material.file,
    );
    assert.deepEqual(downloaded, photo);
    downloaded.fill(0);
    checks.push("actual_pc_approved_original_and_encrypted_file_download");
    const startResponse = page.waitForResponse(
      (r) =>
        r.url().endsWith(`/automation-input/jobs/${job.id}/start`) &&
        r.request().method() === "POST",
    );
    await page.getByRole("button", { name: "승인한 5개 칸 입력 확인", exact: true }).click();
    const started = await startResponse;
    assert.equal(started.status(), 200, await started.text());
    let activeApprovalId = approvalId,
      activeResolution = resolution;
    if (conditional || nextStep || repeatRow) {
      const next = await nextObservedPromise.promise;
      assert.equal(next.observation.fields.length, oneNewField ? 1 : 2);
      await page
        .getByRole("combobox", { name: "연결할 자료 5", exact: true })
        .waitFor({ state: "detached" });
      assert.equal(
        await page.getByRole("combobox", { name: "확인한 지원 페이지", exact: true }).inputValue(),
        next.id,
      );
      assert.equal(await formPage.locator("textarea").first().inputValue(), answer);
      assert.equal(await formPage.locator("#major").inputValue(), major);
      await assert.rejects(
        () => inputClient.resolve(device, approvalId, resolution),
        /INPUT_APPROVAL_INACTIVE/,
      );
      if (conditional)
        await page
          .getByRole("combobox", { name: "연결할 자료 1", exact: true })
          .selectOption(degreeMaterialRef);
      await page
        .getByRole("combobox", { name: `연결할 자료 ${oneNewField ? 1 : 2}`, exact: true })
        .selectOption(repeatRow ? firstMajorRef : `answer:${latest.id}:${latest.items[0].id}`);
      await page
        .getByRole("checkbox", { name: new RegExp(`선택한 ${oneNewField ? 1 : 2}개 칸의 문항`) })
        .check();
      const response = page.waitForResponse(
        (r) =>
          r.url() === api + "/api/v1/automation-input/approvals" && r.request().method() === "POST",
      );
      await page.getByRole("button", { name: "이 자료 연결 승인", exact: true }).click();
      const approvalResponse = await response;
      assert.equal(approvalResponse.status(), 200, await approvalResponse.text());
      activeApprovalId = (await approvalResponse.json()).id;
      activeResolution = {
        observationHash: next.observationHash,
        pageRevision: next.observation.pageRevision,
        siteSessionId: next.observation.siteSessionId,
        fieldRef: next.observation.fields.find((f) => f.kind === "TEXT").ref,
      };
      const nextStart = page.waitForResponse(
        (r) =>
          r.url().endsWith(`/automation-input/jobs/${job.id}/start`) &&
          r.request().method() === "POST",
      );
      await page
        .getByRole("button", { name: `승인한 ${oneNewField ? 1 : 2}개 칸 입력 확인`, exact: true })
        .click();
      const continued = await nextStart;
      assert.equal(continued.status(), 200, await continued.text());
    }
    const executed = await execution;
    const allReceipts = executed.rounds.flatMap((r) => r.receipts);
    const textReceipt = allReceipts.find((row) => row.fieldRef === answerField);
    const fileReceipt = allReceipts.find((row) => row.fieldRef === photoField);
    assert.equal(await formPage.locator("textarea").first().inputValue(), answer);
    if (conditional) {
      assert.equal(executed.rounds.length, 2);
      assert.equal(await formPage.locator("#extra textarea").inputValue(), answer);
      checks.push("actual_conditional_new_approval_preserves_prior_inputs");
    }
    if (repeatRow) {
      assert.equal(executed.rounds.length, 2);
      assert.equal(
        await formPage.locator("#firstMajor").inputValue(),
        profileForInput.rows[1].values.major,
      );
      assert.equal(await formPage.evaluate(() => window.addClicks), 1);
      assert.equal(await formPage.evaluate(() => window.submitClicks || 0), 0);
      checks.push("actual_repeat_row_separate_material_and_preserved_prior_inputs");
    }
    if (nextStep) {
      assert.equal(executed.rounds.length, 2);
      assert.equal(await formPage.locator("#step2 textarea").inputValue(), answer);
      assert.equal(await formPage.evaluate(() => window.nextClicks), 1);
      assert.equal(await formPage.evaluate(() => window.submitClicks || 0), 0);
      checks.push("actual_next_step_new_approval_without_submission");
    }
    assert.equal(await formPage.locator("#major").inputValue(), major);
    assert.equal(await formPage.locator("#graduation").inputValue(), "CODE-2");
    assert.equal(
      await formPage.locator("#graduation").evaluate((e) => e.selectedOptions[0].label),
      "졸업",
    );
    assert.equal(
      allReceipts.find((row) => row.materialRef === statusMaterialRef).sha256,
      createHash("sha256").update("졸업").digest("hex"),
    );
    checks.push("actual_select_web_approval_pc_option_and_receipt");
    assert.equal(await formPage.locator('input[name="degree"][value="B"]').isChecked(), true);
    assert.equal(await formPage.locator('input[name="degree"][value="M"]').isChecked(), false);
    assert.equal(
      allReceipts.find((row) => row.materialRef === degreeMaterialRef).sha256,
      createHash("sha256").update("학사").digest("hex"),
    );
    checks.push("actual_radio_web_approval_pc_check_and_receipt");
    assert.equal(
      allReceipts.find((row) => row.materialRef === profileMaterialRef).sha256,
      createHash("sha256").update(major).digest("hex"),
    );
    checks.push("actual_profile_web_selection_approval_pc_exact_fill");
    assert.equal(fileReceipt.sha256, createHash("sha256").update(photo).digest("hex"));
    assert.equal(textReceipt.persisted, false);
    assert.equal(fileReceipt.persisted, false);
    assert.equal(runnerClosed, true);
    assert.equal(memory.size, 0);
    const storedJob = await context.request.get(api + "/api/v1/automation-input/jobs/" + job.id);
    assert.equal((await storedJob.json()).state, "input_verified");
    checks.push("actual_web_start_pc_execution_and_central_receipts");
    await formPage.close();
    checks.push("actual_dom_observation_approval_fill_and_upload");
    await page.reload();
    await page.getByRole("combobox", { name: "저장된 자기소개서", exact: true }).selectOption(id);
    await page.getByRole("checkbox", { name: /합성 사진/ }).check();
    await page.getByRole("checkbox", { name: "학력 · 학력 2 · 전공", exact: true }).check();
    if (repeatRow)
      await page.getByRole("checkbox", { name: "학력 · 학력 1 · 전공", exact: true }).check();
    await page.getByRole("checkbox", { name: "학력 · 학력 2 · 졸업 상태", exact: true }).check();
    await page
      .getByRole("checkbox", { name: "학력 · 학력 2 · 학위·학교 구분", exact: true })
      .check();
    await page.getByRole("button", { name: "최신 저장본 확인", exact: true }).click();
    await page.getByRole("button", { name: "승인 철회", exact: true }).waitFor();
    await page
      .getByText(`확인한 입력칸 ${oneNewField ? 1 : conditional ? 2 : 5}개 · 임시저장 미확인`, {
        exact: true,
      })
      .waitFor();
    if (conditional) await page.getByText(/이전 입력 4개는 당시 확인 기록/).waitFor();
    if (oneNewField) await page.getByText(/이전 입력 5개는 당시 확인 기록/).waitFor();
    checks.push("actual_web_approval_recovered_after_reload");
    if (draftSave)
      await verifyDraftHttp({
        browser,
        page,
        device,
        transport,
        api,
        answer,
        materialRef: `answer:${latest.id}:${latest.items[0].id}`,
        signal: runnerAbort.signal,
        checks,
      });
    const revokeResponse = page.waitForResponse(
      (response) =>
        response.url().includes(`/automation-input/approvals/${activeApprovalId}`) &&
        response.request().method() === "DELETE",
    );
    await page.getByRole("button", { name: "승인 철회", exact: true }).click();
    const revoked = await revokeResponse;
    assert.equal(revoked.status(), 200);
    await assert.rejects(
      () => inputClient.resolve(device, activeApprovalId, activeResolution),
      /INPUT_APPROVAL_INACTIVE/,
    );
    await assert.rejects(
      () => inputClient.file(device, approvalId, photoRequest, authorizedFile.material.file),
      /PC_APPROVED_FILE_UNAVAILABLE/,
    );
    checks.push("actual_revocation_blocks_pc_text_and_file");
    await page.evaluate(() => window.scrollTo(0, 0));
    if (process.env.JOBIS_TEST_SCREENSHOT)
      await page.screenshot({ path: process.env.JOBIS_TEST_SCREENSHOT, fullPage: true });
  }
} finally {
  clearTimeout(watchdog);
  runnerAbort.abort();
  await activeExecution?.catch(() => {});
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
  JSON.stringify({
    success: true,
    checks,
    database: process.env.JOBIS_TEST_DATABASE || "configured local API; inspect startup log",
    recruitmentSitesUsed: false,
  }),
);
