import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { chromium } from "playwright";
import { runInputJob } from "../src/input-job-runner.mjs";
import { captureInputPage } from "../src/approved-input-page.mjs";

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
  const second = `<fieldset><legend>${options.wrongScope ? "경력" : "학력"} 2</legend><label>학교명<input required></label></fieldset>`;
  const script =
    `window.adds=(window.adds||0)+1;${options.mutate ? "document.querySelector('input').value='변경됨';" : ""}` +
    (options.noop
      ? ""
      : `document.querySelector('#rows').insertAdjacentHTML('beforeend',${JSON.stringify(second)});this.remove();`);
  await context.route("**/*", (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      body:
        `<div id="rows"><fieldset><legend>학력 1</legend><label>학교명<input required></label></fieldset></div>` +
        (options.unselected ? '<label>미선택 문항<input id="unselected"></label>' : '') +
        `<button type="${options.submitType ? "submit" : "button"}" id="add">${options.label ?? "학력 추가"}</button>` +
        '<button type="button">다음</button><button type="submit" onclick="window.submits=(window.submits||0)+1">최종 제출</button>' +
        `<script>document.querySelector('#add').onclick=function(){${script}};</script>`,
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
  const device = { ownerId: job.ownerId, deviceId: job.deviceId },
    stored = new Map();
  let observation,
    grant,
    transitions = 0;
  const values = {
    "학력 1\n학교명": "  첫 학교 😀  ",
    "학력 2\n학교명": "둘째 학교",
  };
  const texts = new Map();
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
            bindings: input.fields.filter(f=>f.label!=='미선택 문항'&&!(options.addOnly&&input.controls.some(c=>c.action==='ADD_ROW'))).map((f) => {
              const ref = "profile:" + randomUUID();
              texts.set(ref, values[f.label] ?? "합성 값");
              return { fieldRef: f.ref, materialRef: ref };
            }),
            navigationRef:
              options.approve === false
                ? null
                : (input.controls.find((c) => c.action === "ADD_ROW")?.ref ??
                  null),
          },
        };
        return observation;
      },
      resolve: async (_d, id, input) => {
        if(!grant.approval.bindings.length)return {approvalId:id,navigationRef:input.fieldRef,observationHash:observation.observationHash,action:options.invalidAddGrant?'NEXT':'ADD_ROW',submissionAuthorized:false};
        const binding = grant.approval.bindings.find(
            (b) => b.fieldRef === input.fieldRef,
          ),
          text = texts.get(binding.materialRef);
        return {
          approvalId: id,
          fieldRef: input.fieldRef,
          observationHash: observation.observationHash,
          material: {
            kind: "profile",
            materialRef: binding.materialRef,
            text,
            sha256: createHash("sha256").update(text).digest("hex"),
          },
        };
      },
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
          assert.equal(input.transitionKind, "ADD_ROW");
          assert.ok(input.navigationRef);
          if (options.lostTransition) throw Error("response lost");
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
    values,
    transitions: () => transitions,
    close: () => context.close(),
  };
}

test("반복 이력을 추가하고 기존 값 보존 후 새 칸만 별도 승인해 입력", async () => {
  const f = await fixture();
  try {
    const result = await runInputJob(f.params);
    assert.equal(result.rounds.length, 2);
    assert.deepEqual(
      await f.page.locator("input").evaluateAll((xs) => xs.map((x) => x.value)),
      Object.values(f.values),
    );
    assert.equal(result.rounds[1].receipts.length, 1);
    assert.equal(await f.page.evaluate(() => window.adds), 1);
    assert.equal(await f.page.evaluate(() => window.submits || 0), 0);
    assert.equal(result.persisted, false);
  } finally {
    await f.close();
  }
});

test("추가 승인이 없으면 첫 학력만 입력", async () => {
  const f = await fixture({ approve: false });
  try {
    const result = await runInputJob(f.params);
    assert.equal(result.rounds.length, 1);
    assert.equal(await f.page.evaluate(() => window.adds || 0), 0);
  } finally {
    await f.close();
  }
});
test('기존 칸 재입력 없이 행만 추가하고 새 칸은 다시 승인한다',async()=>{
 const f=await fixture({addOnly:true});try{
  const result=await runInputJob(f.params);assert.equal(result.rounds[0].receipts.length,0);assert.equal(result.rounds[1].receipts.length,1);
  assert.deepEqual(await f.page.locator('input').evaluateAll(xs=>xs.map(x=>x.value)),['','둘째 학교']);assert.equal(await f.page.evaluate(()=>window.adds),1);
 }finally{await f.close();}
});
test('행 추가만 승인해도 직전 중앙 승인 확인이 다르면 클릭하지 않는다',async()=>{
 const f=await fixture({addOnly:true,invalidAddGrant:true});try{await assert.rejects(()=>runInputJob(f.params),/NAVIGATION/);assert.equal(await f.page.evaluate(()=>window.adds||0),0);}finally{await f.close();}
});

test("기존 미선택 칸은 보존하고 반복 추가 관찰에는 새 행만 보낸다",async()=>{
  const f=await fixture({unselected:true});
  const observations=[];const observe=f.params.materials.observe;
  f.params.materials.observe=async(...args)=>{observations.push(args[1]);return observe(...args);};
  try{
    const result=await runInputJob(f.params);
    assert.equal(result.rounds.length,2);
    assert.deepEqual(observations[1].fields.map(f=>f.label),['학력 2\n학교명']);
    assert.equal(await f.page.locator('#unselected').inputValue(),'');
    assert.equal(await f.page.evaluate(()=>window.adds),1);
  }finally{await f.close();}
});

test("반복 입력 뒤 저장 준비는 마지막 행뿐 아니라 현재 단계의 모든 영수증을 받는다",async()=>{
  const f=await fixture();
  try {
    const open=f.params.openPage;
    f.params.openPage=async()=>({...await open(),prepareDraft:async()=>{}});
    let saved;
    f.params.afterInputVerified=async value=>{saved=value;return {prepared:true};};
    await runInputJob(f.params);
    assert.equal(saved.receipts.length,2);
    assert.equal(new Set(saved.receipts.map(r=>r.fieldRef)).size,2);
    assert.deepEqual(saved.receipts.map(r=>saved.snapshot.targets.get(r.fieldRef).state.value),Object.values(f.values));
  }finally{await f.close();}
});

for (const options of [
  { submitType: true },
  { label: "추가" },
  { label: "지원서 제출 추가" },
])
  test(`추가 후보 제외 ${JSON.stringify(options)}`, async () => {
    const f = await fixture(options);
    try {
      const snapshot = await captureInputPage(f.page, {
        allowedOrigin: origin,
      });
      assert.equal(
        snapshot.input.controls.filter((c) => c.action === "ADD_ROW").length,
        0,
      );
      await snapshot.close();
    } finally {
      await f.close();
    }
  });

for (const [options, error] of [
  [{ mutate: true }, /PC_INPUT_PREVIOUS_VALUE_CHANGED/],
  [{ wrongScope: true }, /PC_INPUT_ROW_SCOPE_CHANGED/],
])
  test(`추가 뒤 보존과 범위 검증 ${JSON.stringify(options)}`, async () => {
    const f = await fixture(options);
    try {
      await assert.rejects(() => runInputJob(f.params), error);
      assert.equal(await f.page.evaluate(() => window.adds), 1);
    } finally {
      await f.close();
    }
  });

test("재관찰 응답 유실은 추가 재클릭 없이 결과 전송만 재시도", async () => {
  const f = await fixture({ lostTransition: true });
  try {
    await assert.rejects(() => runInputJob(f.params), /response lost/);
    assert.equal(await f.page.evaluate(() => window.adds), 1);
    assert.equal(f.transitions(), 3);
  } finally {
    await f.close();
  }
});

test("추가 결과가 없으면 한 번만 클릭하고 재시작하지 않음", async () => {
  const f = await fixture({ noop: true });
  try {
    await assert.rejects(
      () => runInputJob(f.params),
      /PC_INPUT_ROW_ADDITION_UNCONFIRMED/,
    );
    assert.equal(await f.page.evaluate(() => window.adds), 1);
    assert.equal(f.transitions(), 0);
    await assert.rejects(
      () => runInputJob(f.params),
      /PC_INPUT_RESTART_REQUIRES_REVIEW/,
    );
  } finally {
    await f.close();
  }
});

test("승인 후 교체된 추가 버튼은 클릭하지 않음", async () => {
  const f = await fixture();
  try {
    const resolve = f.params.materials.resolve;
    let calls = 0;
    f.params.materials.resolve = async (...args) => {
      if (++calls === 2)
        await f.page
          .locator("#add")
          .evaluate((e) => e.replaceWith(e.cloneNode(true)));
      return resolve(...args);
    };
    await assert.rejects(
      () => runInputJob(f.params),
      /PC_INPUT_ELEMENT_CHANGED/,
    );
    assert.equal(await f.page.evaluate(() => window.adds || 0), 0);
  } finally {
    await f.close();
  }
});
