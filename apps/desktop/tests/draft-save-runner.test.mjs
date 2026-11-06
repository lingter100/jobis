import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { chromium } from "playwright";
import {
  runDraftSave,
  canonicalDraftManifest,
  draftManifestHash,
} from "../src/draft-save-runner.mjs";

const sha = (value) => createHash("sha256").update(value).digest("hex");
test("중앙 Java와 키 정렬·한국어·줄바꿈·이모지 해시가 같다", () => {
  assert.equal(
    draftManifestHash({ b: 1, a: ["한글\n😀", null, true] }),
    "9625070e9dd43a0608f4132f2c26199190fe9c46aadcfffefb01af5ab901437b",
  );
});
let browser;
before(async () => {
  browser = await chromium.launch({ headless: true });
});
after(async () => {
  await browser?.close();
});

async function fixture(options = {}) {
  const blank = { text: "", file: Buffer.alloc(0).toString("base64") };
  const desired = {
    text: "  원문 😀\n줄바꿈\t뒤 공백  ",
    file: Buffer.from("synthetic-evidence-bytes-v1").toString("base64"),
  };
  const state = {
    values: structuredClone(blank),
    writes: 0,
    principal: sha("same-principal"),
    target: sha("same-draft"),
    form: sha("same-form"),
    stage: "draft",
    reads: 0,
  };
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (req.url === "/") {
      res.end("<title>합성 지원서</title>");
      return;
    }
    if (req.url === "/read" && req.method === "GET") {
      state.reads++;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ ...state }));
      return;
    }
    if (req.url === "/draft" && req.method === "POST") {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      state.writes++;
      const data = JSON.parse(Buffer.concat(chunks).toString());
      if (!options.noSave) state.values = structuredClone(data);
      if (options.changeText) state.values.text = state.values.text.trim();
      if (options.changeFile)
        state.values.file = Buffer.from("same-name-wrong-bytes").toString(
          "base64",
        );
      if (options.changeAccount) state.principal = sha("another-account");
      if (options.lostResponse) {
        req.socket.destroy();
        return;
      }
      res.end('{"success":true}');
      return;
    }
    res.statusCode = 403;
    res.end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const contextIds = [];
  const manifest = (s) => ({
    principalSha256: s.principal,
    targetSha256: s.target,
    formSha256: s.form,
    state: s.stage,
    fields: [
      { key: "answer-1", kind: "TEXT", sha256: sha(s.values.text) },
      {
        key: "certificate-1",
        kind: "FILE",
        sha256: sha(Buffer.from(s.values.file, "base64")),
        size: Buffer.from(s.values.file, "base64").length,
      },
    ],
  });
  const approval = {
    id: randomUUID(),
    ownerId: "174",
    adapterId: "synthetic-http.v1",
    expiresAt: new Date(Date.now() + 60000).toISOString(),
    before: manifest(state),
    after: manifest({ ...state, values: desired }),
  };
  const records = new Map();
  const store = {
    read: async (k) => records.get(k),
    write: async (k, v) => records.set(k, structuredClone(v)),
  };
  let checks = 0;
  const args = {
    approval,
    store,
    checkApproval: async () => {
      checks++;
    },
    adapter: {
      id: approval.adapterId,
      openReadback: async () => {
        const context = await browser.newContext({ serviceWorkers: "block" }),
          page = await context.newPage();
        contextIds.push(context);
        await page.goto(origin);
        return {
          identity: context,
          read: async () =>
            manifest(
              await page.evaluate(async () => {
                const r = await fetch("/read", { cache: "no-store" });
                return r.json();
              }),
            ),
          close: () => context.close(),
        };
      },
      writeOnce: async () => {
        await fetch(origin + "/draft", {
          method: "POST",
          body: JSON.stringify(desired),
          redirect: "error",
          signal: AbortSignal.timeout(3000),
        });
      },
    },
  };
  return {
    state,
    desired,
    args,
    records,
    contextIds,
    checks: () => checks,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(resolve);
      }),
  };
}

test("원문과 첨부를 한 번 저장하고 새 브라우저 조회로 바이트까지 검증", async () => {
  const f = await fixture();
  try {
    const result = await runDraftSave(f.args);
    assert.equal(result.status, "saved_verified");
    assert.equal(result.writeAttempted, true);
    assert.equal(f.state.writes, 1);
    assert.equal(f.state.values.text, f.desired.text);
    assert.equal(f.contextIds.length, 2);
    assert.notEqual(f.contextIds[0], f.contextIds[1]);
    assert.equal(result.fieldsVerified, 2);
    assert.equal(result.submissionAuthorized, false);
    const stored = JSON.stringify([...f.records.values()]);
    assert.ok(
      !stored.includes(f.desired.text) && !stored.includes(f.desired.file),
    );
  } finally {
    await f.close();
  }
});

test("저장 응답을 잃어도 재조회로 성공을 확인하고 쓰기는 한 번", async () => {
  const f = await fixture({ lostResponse: true });
  try {
    const result = await runDraftSave(f.args);
    assert.equal(result.status, "saved_verified");
    assert.equal(f.state.writes, 1);
    assert.equal(f.state.reads, 2);
    const recovered = await runDraftSave(f.args);
    assert.equal(recovered.status, "saved_verified");
    assert.equal(f.state.writes, 1);
    assert.equal(f.state.reads, 3);
  } finally {
    await f.close();
  }
});

for (const options of [
  { noSave: true },
  { changeText: true },
  { changeFile: true },
  { changeAccount: true },
])
  test(`HTTP 성공만으로 저장 성공 처리하지 않음 ${JSON.stringify(options)}`, async () => {
    const f = await fixture(options);
    try {
      const result = await runDraftSave(f.args);
      assert.equal(result.status, "needs_review");
      assert.equal(result.fieldsVerified, 0);
      assert.equal(result.manifestSha256, null);
      assert.equal(f.state.writes, 1);
      await runDraftSave(f.args);
      assert.equal(f.state.writes, 1);
    } finally {
      await f.close();
    }
  });

for (const change of [
  (s) => (s.values.text = "나중에 수정한 원문"),
  (s) => (s.principal = sha("other")),
  (s) => (s.target = sha("other")),
  (s) => (s.form = sha("other")),
  (s) => (s.stage = "submitted"),
])
  test(`저장 전 값·계정·초안·양식·상태 변경은 쓰기 차단 ${change.toString()}`, async () => {
    const f = await fixture();
    try {
      change(f.state);
      await assert.rejects(
        () => runDraftSave(f.args),
        /PC_DRAFT_(PRECONDITION_CHANGED|NOT_EDITABLE)/,
      );
      assert.equal(f.state.writes, 0);
      assert.equal(f.records.size, 0);
    } finally {
      await f.close();
    }
  });

test("저장 의도 기록 후 앱 중단은 재실행해도 조회만 수행", async () => {
  const f = await fixture();
  try {
    const write = f.args.adapter.writeOnce;
    let duringWrite = false;
    f.args.adapter.writeOnce = async (...args) => {
      await write(...args);
      duringWrite = true;
    };
    const record = f.args.store.write;
    f.args.store.write = async (k, v) => {
      if (duringWrite) throw Error("합성 디스크 오류");
      await record(k, v);
    };
    await assert.rejects(() => runDraftSave(f.args), /합성 디스크 오류/);
    assert.equal([...f.records.values()][0].phase, "write_attempted");
    f.args.store.write = record;
    assert.equal((await runDraftSave(f.args)).status, "saved_verified");
    assert.equal(f.state.writes, 1);
  } finally {
    await f.close();
  }
});

test("변경된 승인으로 같은 실행 기록을 재사용하지 않음", async () => {
  const f = await fixture();
  try {
    await runDraftSave(f.args);
    f.args.approval.after.fields[0].sha256 = sha("different");
    await assert.rejects(
      () => runDraftSave(f.args),
      /PC_DRAFT_JOURNAL_MISMATCH/,
    );
    assert.equal(f.state.writes, 1);
  } finally {
    await f.close();
  }
});

test("같은 승인 동시 실행은 한 번만 진행", async () => {
  const f = await fixture();
  try {
    const results = await Promise.allSettled([
      runDraftSave(f.args),
      runDraftSave(f.args),
    ]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.match(
      results.find((r) => r.status === "rejected").reason.message,
      /PC_DRAFT_ALREADY_RUNNING/,
    );
    assert.equal(f.state.writes, 1);
  } finally {
    await f.close();
  }
});

test("기록 저장 실패·승인 철회·만료면 쓰기 전에 중단", async () => {
  for (const mode of ["storage", "revoked", "expired"]) {
    const f = await fixture();
    try {
      if (mode === "storage")
        f.args.store.write = async () => {
          throw Error("합성 기록 실패");
        };
      if (mode === "revoked")
        f.args.checkApproval = async () => {
          throw Error("합성 승인 철회");
        };
      if (mode === "expired")
        f.args.approval.expiresAt = new Date(0).toISOString();
      await assert.rejects(() => runDraftSave(f.args));
      assert.equal(f.state.writes, 0);
    } finally {
      await f.close();
    }
  }
});

test("파일명·임의 속성·누락·중복 키·종류 변경은 승인으로 받지 않음", async () => {
  const f = await fixture();
  try {
    for (const change of [
      (a) => (a.after.fields[1].filename = "same-name.pdf"),
      (a) => (a.after.fields[1].sha256 = "same-name.pdf"),
      (a) => a.after.fields.pop(),
      (a) => (a.after.fields[1].key = a.after.fields[0].key),
      (a) =>
        (a.after.fields[1] = {
          key: "certificate-1",
          kind: "TEXT",
          sha256: sha("text"),
        }),
    ]) {
      const approval = structuredClone(f.args.approval);
      change(approval);
      await assert.rejects(
        () => runDraftSave({ ...f.args, approval }),
        /PC_DRAFT_APPROVAL_INVALID/,
      );
    }
    assert.equal(f.state.writes, 0);
    assert.equal(f.state.reads, 0);
    assert.deepEqual(
      canonicalDraftManifest(f.args.approval.after),
      canonicalDraftManifest({
        ...f.args.approval.after,
        fields: [...f.args.approval.after.fields].reverse(),
      }),
    );
  } finally {
    await f.close();
  }
});

test("새 조회 실패 또는 기존 context 재사용은 성공으로 표시하지 않음", async () => {
  for (const mode of ["failed", "reused"]) {
    const f = await fixture();
    try {
      const open = f.args.adapter.openReadback;
      const identity = {};
      let reads = 0;
      f.args.adapter.openReadback = async (...args) => {
        if (++reads === 2 && mode === "failed")
          throw Error("원문이 포함될 수 있는 원격 오류");
        const session = await open(...args);
        if (mode === "reused") session.identity = identity;
        return session;
      };
      const result = await runDraftSave(f.args);
      assert.equal(result.status, "needs_review");
      assert.equal(result.reason, "PC_DRAFT_READBACK_UNAVAILABLE");
      assert.equal(f.state.writes, 1);
      assert.ok(!JSON.stringify([...f.records.values()]).includes("원격 오류"));
    } finally {
      await f.close();
    }
  }
});

test("이미 같은 원문이 저장됐으면 서버 쓰기 없이 확인", async () => {
  const f = await fixture();
  try {
    f.state.values = structuredClone(f.desired);
    const result = await runDraftSave(f.args);
    assert.equal(result.status, "saved_verified");
    assert.equal(result.writeAttempted, false);
    assert.equal(f.state.writes, 0);
  } finally {
    await f.close();
  }
});
