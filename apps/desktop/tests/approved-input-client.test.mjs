import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { AgentClient } from "../src/agent-client.mjs";
import { ApprovedInputClient } from "../src/approved-input-client.mjs";

const origin = "https://k15b103.p.ssafy.io:28443";
const device = { deviceId: randomUUID(), credential: "test-device-only" };
const grant = randomUUID();
const field = {
  fieldRef: "photo_1",
  observationHash: "a".repeat(64),
  pageRevision: "b".repeat(64),
  siteSessionId: randomUUID(),
};
const content = Buffer.from("synthetic bytes");
const expected = {
  sizeBytes: content.length,
  sha256: createHash("sha256").update(content).digest("hex"),
  mimeType: "image/png",
};
function response(body = content, headers = {}) {
  return new Response(body, {
    headers: {
      "Content-Type": "image/png",
      "Content-Length": String(content.length),
      ...headers,
    },
  });
}
test("승인 필드만 중앙에 요청하고 받은 원본의 크기와 해시를 검증한다", async () => {
  const client = new ApprovedInputClient(
    new AgentClient(origin, async (url, options) => {
      assert.equal(
        url,
        `${origin}/api/v1/pc-question-agent/devices/${device.deviceId}/input/approvals/${grant}/file`,
      );
      assert.equal(options.redirect, "error");
      assert.equal(options.credentials, "omit");
      assert.equal(options.headers.Authorization, "Bearer test-device-only");
      assert.deepEqual(JSON.parse(options.body), field);
      return response();
    }),
  );
  const bytes = await client.file(device, grant, field, expected);
  assert.deepEqual(bytes, content);
  bytes.fill(0);
});
test("거짓 크기·다른 MIME·바뀐 본문·잘린 본문·큰 본문을 거절한다", async () => {
  for (const result of [
    response(content, { "Content-Length": "999" }),
    response(content, { "Content-Type": "text/html" }),
    response(Buffer.alloc(content.length)),
    response(content.subarray(1)),
    response(Buffer.concat([content, content])),
  ]) {
    const client = new ApprovedInputClient(
      new AgentClient(origin, async () => result),
    );
    await assert.rejects(
      () => client.file(device, grant, field, expected),
      /PC_FILE_/,
    );
  }
});
test("철회·만료와 중단은 파일 전달을 중지하고 오류 본문을 노출하지 않는다", async () => {
  const denied = new ApprovedInputClient(
    new AgentClient(
      origin,
      async () => new Response("private detail", { status: 409 }),
    ),
  );
  await assert.rejects(
    () => denied.file(device, grant, field, expected),
    (e) => e.code === "PC_APPROVED_FILE_UNAVAILABLE" && e.status === 409,
  );
  const cancelled = new AbortController();
  cancelled.abort();
  const client = new ApprovedInputClient(
    new AgentClient(origin, async () => response()),
  );
  await assert.rejects(
    () => client.file(device, grant, field, expected, cancelled.signal),
    /PC_INPUT_CANCELLED/,
  );
});
test("임의 경로와 무제한 크기를 받지 않는다", async () => {
  const client = new ApprovedInputClient(
    new AgentClient(origin, () => assert.fail("요청되면 안 됨")),
  );
  await assert.rejects(
    () => client.file(device, "../files/private", field, expected),
    /PC_APPROVAL_INVALID/,
  );
  await assert.rejects(
    () =>
      client.file(device, grant, field, {
        ...expected,
        sizeBytes: 11 * 1024 * 1024,
      }),
    /PC_FILE_METADATA_INVALID/,
  );
});
