import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { runDraftCycle } from "../src/draft-job-runner.mjs";
import { draftManifestHash } from "../src/draft-save-runner.mjs";
import { DraftJobClient } from "../src/draft-job-client.mjs";

function fixture() {
  const device = {
    deviceId: randomUUID(),
    ownerId: "1",
    credential: "synthetic",
    expiresAt: new Date(Date.now() + 600000).toISOString(),
  };
  const id = randomUUID(),
    approval = {
      id,
      ownerId: "1",
      adapterId: "lg-introduces.v1",
      expiresAt: device.expiresAt,
      before: {},
      after: {},
    };
  const row = {
    id,
    ownerId: "1",
    deviceId: device.deviceId,
    state: "approved",
    approval,
    approvalHash: draftManifestHash(approval),
    expiresAt: device.expiresAt,
    preparation: { adapterId: "lg-introduces.v1", sectorId: "7" },
    applicationUrl: "https://careers.lg.com/apply/detail?id=123",
    submissionAuthorized: false,
  };
  const records = new Map(),
    state = {
      consumes: 0,
      saves: 0,
      results: 0,
      checks: 0,
      prepares: 0,
      original: "  합성 원문\n😀  ",
      queue: { drafts: [row], candidates: [] },
    };
  const store = {
    read: async (key) => structuredClone(records.get(key) ?? null),
    write: async (key, value) => records.set(key, structuredClone(value)),
    remove: async (key) => records.delete(key),
  };
  const result = {
    status: "saved_verified",
    reason: null,
    writeAttempted: true,
    fieldsVerified: 1,
    approvalSha256: row.approvalHash,
    manifestSha256: "b".repeat(64),
    submissionAuthorized: false,
  };
  const client = {
    poll: async () => state.queue,
    prepare: async () => {
      state.prepares++;
    },
    event: async (_device, _id, operation, body) => {
      assert.equal(_device, device);
      assert.equal(_id, id);
      if (operation === "consume") {
        state.consumes++;
        row.state = "consumed";
        if (state.loseConsume) throw new Error("lost");
        return {
          preparation: row,
          consumeToken: "a".repeat(64),
          materials: [
            {
              key: "question-1",
              material: { kind: "answer", text: state.original },
            },
          ],
        };
      }
      if (operation === "check") {
        state.checks++;
        assert.equal(body.consumeToken, "a".repeat(64));
        return row;
      }
      if (operation === "result") {
        state.results++;
        assert.equal(body.consumeToken, "a".repeat(64));
        if (state.loseResult) throw new Error("lost");
        state.queue.drafts = [];
        return {};
      }
    },
  };
  const args = {
    device,
    client,
    store,
    assertOwner: async () => {},
    openSession: async () => {},
    makeAdapter: (input) => {
      assert.deepEqual(input.answers, [{ sequence: 1, value: state.original }]);
      return {};
    },
    save: async ({ checkApproval }) => {
      await checkApproval();
      state.saves++;
      return result;
    },
  };
  return { args, device, state, records, row, result };
}
test("별도 승인 소비 후 원문 그대로 실행하고 완료 후 원문·토큰을 제거", async () => {
  const f = fixture();
  assert.equal(await runDraftCycle(f.args), true);
  assert.equal(f.state.consumes, 1);
  assert.equal(f.state.saves, 1);
  assert.equal(f.state.results, 1);
  assert.equal(f.records.size, 0);
});
test("소비 응답 유실 뒤에는 재소비와 저장을 하지 않음", async () => {
  const f = fixture();
  f.state.loseConsume = true;
  await assert.rejects(runDraftCycle(f.args));
  await runDraftCycle(f.args);
  assert.equal(f.state.consumes, 1);
  assert.equal(f.state.saves, 0);
  assert.equal(
    JSON.stringify([...f.records.values()]).includes(f.state.original),
    false,
  );
});
test("영수증 응답 유실 복구에서는 저장하지 않고 같은 결과만 전송", async () => {
  const f = fixture();
  f.state.loseResult = true;
  await assert.rejects(runDraftCycle(f.args));
  assert.equal(f.state.saves, 1);
  const saved = f.records.get("draft-current-task");
  assert.equal(saved.phase, "receipt_pending");
  assert.equal(JSON.stringify(saved).includes(f.state.original), false);
  f.state.loseResult = false;
  await runDraftCycle(f.args);
  assert.equal(f.state.saves, 1);
  assert.equal(f.state.consumes, 1);
  assert.equal(f.state.results, 2);
  assert.equal(f.records.size, 0);
});
test("다른 계정의 보호 기록이나 승인 해시는 실행하지 않음", async () => {
  for (const kind of ["owner", "digest"]) {
    const f = fixture();
    if (kind === "owner")
      f.records.set("draft-current-task", {
        ownerId: "2",
        deviceId: f.device.deviceId,
      });
    else f.row.approvalHash = "f".repeat(64);
    await assert.rejects(runDraftCycle(f.args));
    assert.equal(f.state.consumes, 0);
    assert.equal(f.state.saves, 0);
  }
});
test("저장 실패는 미확인 결과로 남기며 다시 쓰지 않음", async () => {
  const f = fixture();
  f.args.save = async () => {
    f.state.saves++;
    throw new Error("private raw failure");
  };
  const event = f.args.client.event;
  let receipt;
  f.args.client.event = async (d, id, op, body) => {
    if (op === "result") receipt = body;
    return event(d, id, op, body);
  };
  await runDraftCycle(f.args);
  assert.equal(receipt.status, "needs_review");
  assert.equal(receipt.fieldsVerified, 0);
  assert.equal(receipt.reason, "PC_DRAFT_EXECUTION_STOPPED");
  assert.equal(JSON.stringify(receipt).includes("private"), false);
});
test("기록 보호에 실패하면 승인 소비 전에 중지", async () => {
  const f = fixture();
  f.args.store.write = async () => {
    throw new Error("disk");
  };
  await assert.rejects(runDraftCycle(f.args));
  assert.equal(f.state.consumes, 0);
  assert.equal(f.state.saves, 0);
});
test("조회만으로 저장 승인을 만들지 않고 준비를 전달", async () => {
  const f = fixture(),
    job = randomUUID();
  f.state.queue = {
    drafts: [],
    candidates: [
      {
        inputJobId: job,
        expiresAt: f.device.expiresAt,
        applicationUrl: f.row.applicationUrl,
      },
    ],
  };
  f.args.inspect = async () => ({
    adapterId: "lg-introduces.v1",
    sectorId: "7",
    before: {},
    questions: [],
  });
  await runDraftCycle(f.args);
  assert.equal(f.state.prepares, 1);
  assert.equal(f.state.saves, 0);
  assert.equal(f.state.consumes, 0);
  assert.equal(f.records.get("draft-prepare-" + job).expectedOwnerId, "1");
});
test("로그인·직무 확인 실패는 자동 반복 조회하지 않고 새 양식 확인을 기다림", async () => {
  const f = fixture();
  f.state.queue = {
    drafts: [],
    candidates: [
      {
        inputJobId: randomUUID(),
        expiresAt: f.device.expiresAt,
        applicationUrl: f.row.applicationUrl,
      },
    ],
  };
  let reads = 0;
  f.args.inspect = async () => {
    reads++;
    throw new Error("login");
  };
  await runDraftCycle(f.args);
  await runDraftCycle(f.args);
  assert.equal(reads, 1);
  assert.equal(f.state.prepares, 0);
});
test("전용 클라이언트는 승인된 작업 경로만 생성", async () => {
  const calls = [],
    raw = {
      call: (...args) => calls.push(args),
      devicePath: (_d, suffix) =>
        "/api/v1/pc-question-agent/devices/x" + suffix,
    },
    client = new DraftJobClient(raw),
    d = { credential: "synthetic" };
  client.poll(d);
  assert.equal(calls[0][1], undefined);
  client.event(d, randomUUID(), "check", {});
  assert.throws(() => client.event(d, "../../x", "result", {}));
  assert.throws(() => client.event(d, randomUUID(), "submit", {}));
});
