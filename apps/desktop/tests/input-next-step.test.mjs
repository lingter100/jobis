import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { chromium } from "playwright";
import { runInputJob } from "../src/input-job-runner.mjs";

let browser;
const origin = "https://careers.example.test";
before(async () => {
  browser = await chromium.launch({ headless: true });
});
after(async () => {
  await browser?.close();
});

async function fixture(options = {}) {
  const context = await browser.newContext();
  await context.route("**/*", (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      body:
        '<section id="first"><label>첫 문항<textarea required></textarea></label>' +
        (options.required ? "<label>필수 항목<input required></label>" : "") +
        "<button " +
        (options.buttonType === null
          ? ""
          : `type="${options.buttonType ?? "button"}"`) +
        ' onclick="window.clicks=(window.clicks||0)+1;' +
        (options.noop
          ? ""
          : "document.querySelector('#first').hidden=true;document.querySelector('#second').hidden=false;") +
        '">' +
        (options.label ?? "다음") +
        "</button>" +
        (options.ambiguous ? '<button type="button">Next</button>' : "") +
        "</section>" +
        '<section id="second" hidden><label>둘째 문항<textarea required></textarea></label><button type="submit" onclick="window.submits=(window.submits||0)+1">최종 제출</button></section>',
    }),
  );
  const page = await context.newPage();
  await page.goto(origin + "/apply");
  let job = {
    id: randomUUID(),
    ownerId: "174",
    deviceId: randomUUID(),
    postingId: "p",
    positionId: "j",
    state: "observing",
    applicationUrl: page.url(),
    leaseToken: "a".repeat(64),
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  };
  const device = { ownerId: job.ownerId, deviceId: job.deviceId };
  let observation,
    grant,
    transitions = 0;
  const stored = new Map(),
    text = "  보존한 답변\n한글 😀  ";
  const params = {
    job,
    device,
    pollMs: 1,
    assertOwner: async () => {},
    store: {
      read: async (k) => stored.get(k),
      write: async (k, v) => stored.set(k, structuredClone(v)),
      remove: async (k) => stored.delete(k),
    },
    openPage: async () => ({ page, close: async () => {} }),
    materials: {
      observe: async (_d, input) => {
        observation = {
          id: input.id,
          observation: input,
          deviceId: device.deviceId,
          observationHash: "b".repeat(64),
        };
        grant = {
          id: randomUUID(),
          deviceId: device.deviceId,
          approval: {
            observationId: input.id,
            bindings: input.fields
              .filter((f) => !options.required || f.label !== "필수 항목")
              .map((f) => ({
                fieldRef: f.ref,
                materialRef: "answer:synthetic:1",
              })),
            navigationRef:
              options.approveNext === false
                ? null
                : (input.controls?.[0]?.ref ?? null),
          },
        };
        return observation;
      },
      resolve: async (_d, id, input) => ({
        approvalId: id,
        fieldRef: input.fieldRef,
        observationHash: observation.observationHash,
        material: {
          kind: "answer",
          materialRef: "answer:synthetic:1",
          text,
          sha256: createHash("sha256").update(text).digest("hex"),
        },
      }),
    },
    jobs: {
      event: async (_d, _j, operation, input = {}) => {
        if (operation === "observed")
          job = {
            ...job,
            state: "awaiting_approval",
            observationId: input.observationId,
          };
        if (operation === "heartbeat" && job.state === "awaiting_approval")
          job = { ...job, state: "input_queued", approvalId: grant.id };
        if (operation === "begin") {
          job = { ...job, state: "applying" };
          return { job, approval: grant, observation };
        }
        if (operation === "reobserve") {
          transitions++;
          assert.equal(input.transitionKind, "NEXT");
          if (options.lostTransition) throw new Error("response lost");
          job = {
            ...job,
            state: "awaiting_approval",
            observationId: input.observationId,
            approvalId: null,
          };
        }
        if (operation === "result") job = { ...job, state: "input_verified" };
        if (operation === "failed") job = { ...job, state: "needs_review" };
        return job;
      },
    },
  };
  return {
    page,
    params,
    text,
    transitions: () => transitions,
    close: () => context.close(),
  };
}

test("다음 단계도 새 관찰·승인을 받아 두 문항 원문을 입력하며 제출하지 않음", async () => {
  const f = await fixture();
  try {
    const result = await runInputJob(f.params);
    assert.equal(result.rounds.length, 2);
    assert.deepEqual(
      await f.page
        .locator("textarea")
        .evaluateAll((rows) => rows.map((e) => e.value)),
      [f.text, f.text],
    );
    assert.equal(await f.page.evaluate(() => window.clicks), 1);
    assert.equal(await f.page.evaluate(() => window.submits || 0), 0);
    assert.equal(f.transitions(), 1);
    assert.equal(result.persisted, false);
  } finally {
    await f.close();
  }
});

test("이동 승인이 없으면 현재 칸만 입력하고 다음을 누르지 않음", async () => {
  const f = await fixture({ approveNext: false });
  try {
    const result = await runInputJob(f.params);
    assert.equal(result.rounds.length, 1);
    assert.equal(await f.page.evaluate(() => window.clicks || 0), 0);
    assert.equal(await f.page.locator("#second textarea").inputValue(), "");
  } finally {
    await f.close();
  }
});

for (const options of [
  { buttonType: "submit" },
  { buttonType: null },
  { label: "다음 및 최종 제출" },
]) {
  test(`제출 또는 모호한 버튼은 관찰 대상에서 제외 ${JSON.stringify(options)}`, async () => {
    const f = await fixture(options);
    try {
      const result = await runInputJob(f.params);
      assert.equal(result.rounds.length, 1);
      assert.equal(await f.page.evaluate(() => window.clicks || 0), 0);
    } finally {
      await f.close();
    }
  });
}

for (const [options, code] of [
  [{ required: true }, "PC_INPUT_REQUIRED_FIELDS_INCOMPLETE"],
  [{ ambiguous: true }, "PC_INPUT_NAVIGATION_REQUIRES_REVIEW"],
  [{ noop: true }, "PC_INPUT_NEXT_STEP_UNCONFIRMED"],
]) {
  test(`진행 조건을 확인할 수 없으면 중단 ${code}`, async () => {
    const f = await fixture(options);
    try {
      await assert.rejects(runInputJob(f.params), { message: code });
      assert.equal(
        await f.page.evaluate(() => window.clicks || 0),
        options.noop ? 1 : 0,
      );
      assert.equal(await f.page.evaluate(() => window.submits || 0), 0);
      assert.equal(f.transitions(), 0);
      await assert.rejects(
        runInputJob(f.params),
        /PC_INPUT_RESTART_REQUIRES_REVIEW/,
      );
    } finally {
      await f.close();
    }
  });
}

test("승인 후 같은 모양으로 교체된 버튼을 클릭하지 않음", async () => {
  const f = await fixture();
  try {
    const resolve = f.params.materials.resolve;
    let calls = 0;
    f.params.materials.resolve = async (...args) => {
      if (++calls === 2)
        await f.page
          .locator("#first button")
          .evaluate((e) => e.replaceWith(e.cloneNode(true)));
      return resolve(...args);
    };
    await assert.rejects(runInputJob(f.params), /PC_INPUT_ELEMENT_CHANGED/);
    assert.equal(await f.page.evaluate(() => window.clicks || 0), 0);
  } finally {
    await f.close();
  }
});

test("다음 화면 기록 응답을 잃어도 클릭은 한 번이고 미확인으로 남음", async () => {
  const f = await fixture({ lostTransition: true });
  try {
    await assert.rejects(runInputJob(f.params), /response lost/);
    assert.equal(f.transitions(), 3);
    assert.equal(await f.page.evaluate(() => window.clicks), 1);
    assert.equal(await f.page.locator("#second textarea").inputValue(), "");
  } finally {
    await f.close();
  }
});
