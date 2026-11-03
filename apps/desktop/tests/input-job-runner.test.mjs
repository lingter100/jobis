import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { chromium } from "playwright";
import { runInputJob, approvedDraftTargets } from "../src/input-job-runner.mjs";
import { inputPageRequestAllowed } from "../src/input-page-policy.mjs";
import { InputJobClient } from "../src/input-job-client.mjs";

let browser;
const origin = "https://careers.example.test";
before(async () => {
  browser = await chromium.launch({
    headless: true,
    ...(process.env.JOBIS_TEST_BROWSER
      ? { executablePath: process.env.JOBIS_TEST_BROWSER }
      : {}),
  });
});
after(async () => {
  await browser?.close();
});
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2ioAAAAASUVORK5CYII=",
  "base64",
);
const digest = (value) => createHash("sha256").update(value).digest("hex");

test('조건부 재관찰이 앞선 실행의 검색 선택 증거를 덮어쓰지 않는다',()=>{
 const selected={fairySelection:{value:'검증 전공',code:''}},later={};
 const first={snapshot:{targets:new Map([['major',selected],['gpa',{}]])},receipts:[{fieldRef:'major'}]};
 const second={snapshot:{targets:new Map([['major',{}],['gpa',later]])},receipts:[{fieldRef:'gpa'}]};
 const merged=approvedDraftTargets([first,second]);assert.equal(merged.get('major'),selected);assert.equal(merged.get('gpa'),later);
 assert.throws(()=>approvedDraftTargets([first,first]),/DUPLICATE/);
});

async function fixture(options = {}) {
  const context = await browser.newContext();
  await context.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html; charset=utf-8",
      body:
        options.html ||
        '<meta charset="utf-8"><label>질문<textarea></textarea></label><label>증명사진<input type="file" accept="image/png"></label><button>최종 제출</button>',
    }),
  );
  const page = await context.newPage();
  await page.goto(origin + "/apply");
  // DOM input 이벤트는 한 번의 fill에서도 여러 번 발생한다. 실제 Playwright 명령을 계수한다.
  let entered = 0;
  const handle = await page.locator("textarea").first().elementHandle();
  const prototype = Object.getPrototypeOf(handle),
    originalFill = prototype.fill;
  prototype.fill = async function (...args) {
    entered++;
    return originalFill.apply(this, args);
  };
  await handle.dispose();
  let job = {
    id: randomUUID(),
    deviceId: randomUUID(),
    ownerId: "1",
    postingId: "p",
    positionId: "j",
    applicationUrl: page.url(),
    state: "observing",
    leaseToken: "a".repeat(64),
    expiresAt: new Date(Date.now() + 120000).toISOString(),
  };
  const device = {
    deviceId: job.deviceId,
    ownerId: "1",
    credential: "not-a-real-credential",
  };
  const memory = new Map();
  let observation,
    grant,
    finishCalls = 0,
    beginCalls = 0,
    reobserveCalls = 0,
    closed = 0;
  const text = "  저장된 답변\n줄바꿈 😀  ",
    file = {
      name: "photo.png",
      mimeType: "image/png",
      sizeBytes: png.length,
      sha256: digest(png),
    };
  const values = {
    answer: {
      kind: "answer",
      materialRef: "answer:sample:item",
      text,
      sha256: digest(text),
    },
    photo: { kind: "file", materialRef: "file:sample", purpose: "PHOTO", file },
  };
  const store = {
    read: async (key) => memory.get(key) || null,
    write: async (key, v) => {
      memory.set(key, structuredClone(v));
    },
    remove: async (key) => {
      memory.delete(key);
    },
  };
  const materials = {
    observe: async (_d, input) => {
      observation = {
        id: input.id,
        deviceId: device.deviceId,
        observationHash: "b".repeat(64),
        observation: input,
      };
      grant = {
        id: randomUUID(),
        deviceId: device.deviceId,
        approval: {
          observationId: input.id,
          bindings: input.fields.map((f) => ({
            fieldRef: f.ref,
            materialRef:
              f.kind === "FILE"
                ? values.photo.materialRef
                : values.answer.materialRef,
          })),
        },
      };
      return observation;
    },
    resolve: async (_d, id, r) => {
      const field = observation.observation.fields.find(
        (f) => f.ref === r.fieldRef,
      );
      return {
        approvalId: id,
        fieldRef: r.fieldRef,
        observationHash: observation.observationHash,
        material: field.kind === "FILE" ? values.photo : values.answer,
      };
    },
    file: async () => Buffer.from(png),
  };
  const jobs = {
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
        assert.equal(input.observationId, observation.id);
        assert.equal(input.approvalId, grant.id);
        beginCalls++;
        job = { ...job, state: "applying" };
        if (options.loseBegin) throw new Error("PC_NETWORK_UNAVAILABLE");
        return { job, approval: grant, observation };
      }
      if (operation === "reobserve") {
        reobserveCalls++;
        assert.equal(input.receipts.length, 1);
        job = {
          ...job,
          state: "awaiting_approval",
          observationId: input.observationId,
          approvalId: null,
        };
        if (options.loseReobserve && reobserveCalls === 1)
          throw new Error("PC_NETWORK_UNAVAILABLE");
      }
      if (operation === "result") {
        finishCalls++;
        job = { ...job, state: "input_verified" };
        if (options.loseResult && finishCalls === 1)
          throw new Error("PC_NETWORK_UNAVAILABLE");
      }
      if (operation === "failed") job = { ...job, state: "needs_review" };
      return job;
    },
  };
  const params = {
    job,
    device,
    jobs,
    materials,
    store,
    pollMs: 1,
    assertOwner: async () => {},
    openPage: async () => ({
      page,
      close: async () => {
        closed++;
      },
    }),
  };
  return {
    page,
    params,
    memory,
    job,
    values,
    read: () => ({
      entered,
      finishCalls,
      beginCalls,
      closed,
      state: job.state,
    }),
    reobservations: () => reobserveCalls,
    close: async () => {
      prototype.fill = originalFill;
      await context.close();
    },
  };
}
test("작업 요청에서 실제 원문·파일 입력과 영수증까지 실행하고 저장 완료와 구분", async () => {
  const f = await fixture();
  try {
    const result = await runInputJob(f.params);
    assert.equal(result.state, "input_verified");
    assert.equal(result.persisted, false);
    assert.equal(result.receipts.length, 2);
    assert.equal(
      await f.page.locator("textarea").inputValue(),
      f.values.answer.text,
    );
    assert.equal(
      await f.page
        .locator('input[type="file"]')
        .evaluate((e) => e.files[0].size),
      png.length,
    );
    assert.deepEqual(f.read(), {
      entered: 1,
      finishCalls: 1,
      beginCalls: 1,
      closed: 1,
      state: "input_verified",
    });
    assert.equal(f.memory.size, 0);
  } finally {
    await f.close();
  }
});

test("입력 영수증을 보낸 뒤에만 같은 세션에서 별도 저장 승인 경로를 실행한다",async()=>{
  const f=await fixture();try {
    const open=f.params.openPage;
    f.params.openPage=async()=>({...await open(),prepareDraft:async()=>{}});
    f.params.afterInputVerified=async({session,receipts})=>{
      assert.equal(f.read().state,'input_verified');assert.equal(f.read().closed,0);
      assert.equal(session.page,f.page);assert.equal(receipts.length,2);
      return{status:'saved_reference_verified'};
    };
    const result=await runInputJob(f.params);assert.equal(result.draft.status,'saved_reference_verified');assert.equal(f.read().closed,1);
  }finally{await f.close();}
});
test("결과 응답만 잃으면 영수증을 재전송하고 실제 입력은 한 번", async () => {
  const f = await fixture({ loseResult: true });
  try {
    await runInputJob(f.params);
    assert.equal(f.read().finishCalls, 2);
    assert.equal(f.read().entered, 1);
    assert.equal(f.read().beginCalls, 1);
  } finally {
    await f.close();
  }
});

test("업로드 참조는 입력 완료 뒤에도 보호 기록으로 남고 저장 성공으로 바뀌지 않는다",async()=>{
  const f=await fixture();try {
    const open=f.params.openPage;
    f.params.openPage=async()=>({...await open(),prepareUpload:async({file,record})=>({
      verify:async()=>record({uid:'local-fixture-reference',name:file.name,sha256:file.sha256,size:file.sizeBytes}),close:async()=>{},
    })});
    await runInputJob(f.params);
    const upload=f.memory.get('input-upload-'+f.params.job.id);
    assert.equal(upload.phase,'transferred_not_saved');assert.equal(upload.transferredUploads.length,1);
    assert.equal(upload.transferredUploads[0].proof.sha256,f.values.photo.file.sha256);
    assert.equal(f.memory.has('input-job-'+f.params.job.id),false);
  }finally{await f.close()}
});
test("조건부 문항은 같은 창의 기존 입력을 보존하고 새 관찰과 승인으로 이어간다", async () => {
  for (const loseReobserve of [false, true]) {
    const f = await fixture({
      loseReobserve,
      html: '<meta charset="utf-8"><label>질문<textarea oninput="document.querySelector(\'#extra\').hidden=false"></textarea></label><label>증명사진<input type="file" accept="image/png"></label><label hidden id="extra">추가 문항<textarea></textarea></label><button>최종 제출</button>',
    });
    try {
      const result = await runInputJob(f.params);
      assert.equal(result.rounds.length, 2);
      assert.equal(result.rounds[0].receipts.length, 1);
      assert.equal(result.rounds[1].receipts.length, 2);
      assert.equal(f.read().entered, 2);
      assert.equal(f.read().beginCalls, 2);
      assert.equal(f.read().closed, 1);
      assert.equal(f.reobservations(), loseReobserve ? 2 : 1);
      assert.deepEqual(
        await f.page
          .locator("textarea")
          .evaluateAll((elements) => elements.map((e) => e.value)),
        [f.values.answer.text, f.values.answer.text],
      );
      assert.equal(f.memory.size, 0);
    } finally {
      await f.close();
    }
  }
});
test("뒤의 입력 이벤트가 앞서 넣은 답변을 바꾸면 성공 영수증을 보내지 않는다", async () => {
  const f = await fixture({
    html: '<meta charset="utf-8"><label>질문<textarea></textarea></label><label>증명사진<input type="file" accept="image/png" onchange="document.querySelector(\'textarea\').value=\'changed\'"></label>',
  });
  try {
    await assert.rejects(
      runInputJob(f.params),
      /PC_INPUT_PREVIOUS_VALUE_CHANGED/,
    );
    assert.equal(f.read().finishCalls, 0);
    assert.equal(f.read().state, "needs_review");
    const saved=f.memory.get('input-interrupted-'+f.job.id);
    assert.equal(saved.rounds[0].fields.length,2);
    assert.equal(saved.rounds[0].fields[0].lastVerifiedState.value,f.values.answer.text);
    assert.equal(saved.currentValuesVerified,false);
    assert.equal(saved.persisted,false);
    assert.equal(saved.automaticReplayAllowed,false);
    assert.equal(f.memory.get('input-job-'+f.job.id).receipts.length,2);
  } finally {
    await f.close();
  }
});

test('중간 파일 실패는 앞선 입력 증거만 보존하고 재시작해도 재입력·기록 덮어쓰기를 하지 않는다',async()=>{
  const f=await fixture();try{
    f.params.materials.file=async()=>{throw Error('PC_NETWORK_UNAVAILABLE');};
    await assert.rejects(runInputJob(f.params),/PC_NETWORK_UNAVAILABLE/);
    const key='input-interrupted-'+f.job.id,first=structuredClone(f.memory.get(key));
    assert.equal(first.rounds.length,1);assert.equal(first.rounds[0].fields.length,1);
    assert.equal(first.rounds[0].fields[0].receipt.materialRef,f.values.answer.materialRef);
    assert.equal(first.rounds[0].fields[0].lastVerifiedState.value,f.values.answer.text);
    assert.equal(first.deviceId,f.job.deviceId);assert.equal(first.ownerId,'1');
    assert.equal(first.submissionAuthorized,false);assert.equal(f.read().entered,1);
    assert.equal(f.memory.has('input-unsaved-'+f.job.id),false);
    await assert.rejects(runInputJob(f.params),/PC_INPUT_RESTART_REQUIRES_REVIEW/);
    assert.deepEqual(f.memory.get(key),first);assert.equal(f.read().entered,1);
  }finally{await f.close();}
});

test('조건부 재관찰 전달이 실패해도 이전 라운드 영수증을 보존한다',async()=>{
  const f=await fixture({html:'<meta charset="utf-8"><label>질문<textarea oninput="document.querySelector(\'#extra\').hidden=false"></textarea></label><label hidden id="extra">추가 문항<textarea></textarea></label>'});
  try{
    const observe=f.params.materials.observe;let count=0;
    f.params.materials.observe=async(...args)=>{if(++count>1)throw Error('PC_NETWORK_UNAVAILABLE');return observe(...args);};
    await assert.rejects(runInputJob(f.params),/PC_NETWORK_UNAVAILABLE/);
    const saved=f.memory.get('input-interrupted-'+f.job.id);
    assert.equal(saved.rounds.length,1);assert.equal(saved.rounds[0].fields.length,1);
    assert.equal(f.read().entered,1);assert.equal(saved.automaticReplayAllowed,false);
  }finally{await f.close();}
});
test("파일 이름·크기가 같아도 뒤의 동작이 바이트를 바꾸면 결과를 거절한다", async () => {
  const f=await fixture({html:`<meta charset="utf-8"><label>증명사진<input type="file" accept="image/png"></label><label>질문<textarea oninput="const input=document.querySelector('input');const data=new DataTransfer();data.items.add(new File([new Uint8Array(${png.length}).fill(7)],'photo.png',{type:'image/png'}));input.files=data.files;"></textarea></label>`});
  try {
    await assert.rejects(runInputJob(f.params),/PC_UPLOAD_CONTENT_MISMATCH/);
    assert.equal(f.read().finishCalls,0);assert.equal(f.read().state,"needs_review");
  } finally {await f.close();}
});
test("시작 응답을 잃으면 입력을 시도하지 않고 중단 기록 보존", async () => {
  const f = await fixture({ loseBegin: true });
  try {
    await assert.rejects(runInputJob(f.params), /PC_NETWORK_UNAVAILABLE/);
    assert.equal(f.read().entered, 0);
    assert.equal(f.read().beginCalls, 1);
    assert.equal(f.memory.get("input-job-" + f.job.id).phase, "starting_input");
    assert.equal(f.read().state, "needs_review");
  } finally {
    await f.close();
  }
});
test("중단한 작업을 같은 PC에서 다시 호출해도 브라우저 입력을 반복하지 않음", async () => {
  const f = await fixture();
  try {
    f.memory.set("input-job-" + f.job.id, { ownerId: "1", phase: "applying" });
    await assert.rejects(
      runInputJob(f.params),
      /PC_INPUT_RESTART_REQUIRES_REVIEW/,
    );
    assert.equal(f.read().beginCalls, 0);
    assert.equal(f.read().entered, 0);
    assert.equal(f.memory.get("input-job-" + f.job.id).phase, "applying");
  } finally {
    await f.close();
  }
});
test("중앙 취소 또는 계정 변경을 입력 전에 다시 확인", async () => {
  const f = await fixture();
  try {
    const prior = f.params.jobs.event;
    f.params.jobs.event = async (...args) => {
      const r = await prior(...args);
      return args[2] === "heartbeat" && r.state === "applying"
        ? { ...r, state: "cancelled" }
        : r;
    };
    await assert.rejects(runInputJob(f.params), /PC_INPUT_JOB_STOPPED/);
    assert.equal(f.read().entered, 0);
  } finally {
    await f.close();
  }
  const g = await fixture();
  try {
    g.params.assertOwner = async () => {
      throw new Error("PC_APP_ACCOUNT_CHANGED");
    };
    await assert.rejects(runInputJob(g.params), /PC_APP_ACCOUNT_CHANGED/);
    assert.equal(g.read().beginCalls, 0);
  } finally {
    await g.close();
  }
});
test("조회 단계의 페이지 정책은 쓰기 요청·외부 이동·비HTTPS 차단", () => {
  const request = (url, method = "GET", navigation = false) => ({
    url: () => url,
    method: () => method,
    isNavigationRequest: () => navigation,
  });
  assert.equal(
    inputPageRequestAllowed(request(origin + "/apply", "GET", true), origin),
    true,
  );
  for (const req of [
    request(origin + "/submit", "POST"),
    request("http://127.0.0.1/"),
    request("https://other.test/apply", "GET", true),
    request("https://user:pass@careers.example.test/apply"),
    request(origin + ":444/apply"),
  ])
    assert.equal(inputPageRequestAllowed(req, origin), false);
});
test("작업 클라이언트가 임의 경로나 실행 동작을 보내지 않음", () => {
  const client = new InputJobClient({
    devicePath: () => "unused",
    call: () => {
      throw new Error("unexpected");
    },
  });
  assert.throws(
    () =>
      client.event({}, { id: "../../x", leaseToken: "a".repeat(64) }, "begin"),
    /PC_INPUT_JOB_INVALID/,
  );
  assert.throws(
    () =>
      client.event(
        {},
        { id: randomUUID(), leaseToken: "a".repeat(64) },
        "submit",
      ),
    /PC_INPUT_JOB_INVALID/,
  );
});
