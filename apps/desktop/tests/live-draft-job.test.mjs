import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { runLiveDraftJob } from "../src/live-draft-job.mjs";
import { draftManifestHash } from "../src/draft-save-runner.mjs";

function fixture(options = {}) {
  const device = { deviceId: randomUUID(), ownerId: "1" },
    job = {
      id: randomUUID(),
      expiresAt: new Date(Date.now() + 60000).toISOString(),
    };
  const before = {
    principalSha256: "a".repeat(64),
    targetSha256: "b".repeat(64),
    formSha256: "c".repeat(64),
    state: "draft",
    fields: [
      {
        key: "file-resume",
        kind: "FILE_REFERENCE",
        sha256: "d".repeat(64),
        size: 0,
      },
    ],
  };
  const after = {
    ...before,
    fields: [
      {
        key: "file-resume",
        kind: "FILE_REFERENCE",
        sha256: "e".repeat(64),
        size: 3,
      },
    ],
  };
  const plan = {
    adapterId: "autoever-application.v1",
    sectorId: "123",
    before,
    after,
    questions: [],
    private: { body: Buffer.from("private request body") },
  };
  const memory = new Map(),
    events = [];
  let row,
    saveCalls = 0,
    resultCalls = 0;
  const args = {
    device,
    job,
    session: { prepareDraft: async () => plan },
    snapshot: {},
    receipts: [],
    pollMs: 1,
    assertOwner: async () => {},
    openSession: async () => {},
    verify: async () => {},
    store: {
      read: async (k) => memory.get(k),
      write: async (k, v) => memory.set(k, structuredClone(v)),
    },
    client: {
      prepare: async (_d, input) => {
        assert.equal(input.private, undefined);
        row = {
          id: input.id,
          ownerId: "1",
          deviceId: device.deviceId,
          state: "awaiting_approval",
          expiresAt: job.expiresAt,
        };
        return row;
      },
      poll: async () => {
        const approval = {
          id: row.id,
          ownerId: "1",
          adapterId: plan.adapterId,
          expiresAt: job.expiresAt,
          before,
          after: options.changePlan
            ? { ...after, formSha256: "f".repeat(64) }
            : after,
        };
        row = {
          ...row,
          state: "approved",
          approval,
          approvalHash: draftManifestHash(approval),
          submissionAuthorized: false,
        };
        return { drafts: [row] };
      },
      event: async (_d, id, action, body) => {
        events.push(action);
        assert.equal(id, row.id);
        if (action === "consume") {
          if (options.loseConsume) throw new Error("response lost");
          return { preparation: row, consumeToken: "1".repeat(64) };
        }
        if (action === "check") return { ...row, state: "consumed" };
        if (action === "result") {
          resultCalls++;
          if (options.loseResult && resultCalls === 1)
            throw new Error("response lost");
          const {consumeToken:_token,...result}=body;
          return {id,ownerId:device.ownerId,deviceId:device.deviceId,state:body.status,result};
        }
      },
    },
    makeAdapter: () => ({ id: plan.adapterId }),
    save: async ({ checkApproval, approval }) => {
      saveCalls++;
      await checkApproval();
      return {
        status: "saved_reference_verified",
        reason: null,
        writeAttempted: true,
        fieldsVerified: 1,
        approvalSha256: draftManifestHash(approval),
        manifestSha256: draftManifestHash(after),
        submissionAuthorized: false,
      };
    },
  };
  return {
    args,
    events,
    plan,
    memory,
    counts: () => ({ saveCalls, resultCalls }),
  };
}
test("입력 세션에서 별도 중앙 저장 승인·소비·검증 결과까지 연결한다", async () => {
  const f = fixture();
  const result = await runLiveDraftJob(f.args);
  assert.equal(result.status, "saved_reference_verified");
  assert.deepEqual(f.events, ["consume", "check", "result"]);
  assert.equal(
    f.plan.private.body.every((b) => b === 0),
    true,
  );
  assert.equal(
    JSON.stringify([...f.memory.values()]).includes("private request body"),
    false,
  );
});

test('저장 준비 실패는 미전송 입력을 보호 저장소에 남기고 저장 승인을 만들지 않는다',async()=>{
  const f=fixture();
  const checkpoint={schema:'mrs-unsaved-preparation.v1',bodyBase64:Buffer.from('synthetic unsaved body').toString('base64'),writeAttempted:false,submissionAuthorized:false};
  f.args.session.prepareDraft=async(_snapshot,_receipts,preserve)=>{
    await preserve(checkpoint);throw Error('PC_DRAFT_INPUT_NOT_READY');
  };
  await assert.rejects(runLiveDraftJob(f.args),/PC_DRAFT_INPUT_NOT_READY/);
  const row=f.memory.get('input-unsaved-'+f.args.job.id);
  assert.equal(row.ownerId,f.args.device.ownerId);
  assert.equal(row.deviceId,f.args.device.deviceId);
  assert.deepEqual(row.checkpoint,checkpoint);
  assert.deepEqual(f.events,[]);assert.equal(f.counts().saveCalls,0);
});
test("저장 결과 응답만 유실되면 쓰기를 반복하지 않고 결과만 재전송한다", async () => {
  const f = fixture({ loseResult: true });
  await runLiveDraftJob(f.args);
  assert.deepEqual(f.counts(), { saveCalls: 1, resultCalls: 2 });
});
test("소비 응답 유실·변경된 저장 승인·기존 실행 기록은 쓰기 전에 멈춘다", async () => {
  for (const option of [{ loseConsume: true }, { changePlan: true }]) {
    const f = fixture(option);
    await assert.rejects(runLiveDraftJob(f.args));
    assert.equal(f.counts().saveCalls, 0);
  }
  const f = fixture();
  await runLiveDraftJob(f.args);
  await assert.rejects(runLiveDraftJob(f.args), /RESTART_REQUIRES_REVIEW/);
  assert.equal(f.counts().saveCalls, 1);
});
