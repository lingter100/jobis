import test from "node:test";
import assert from "node:assert/strict";
import {
  attachAutoeverTransfer,
  decodeAutoeverUploadResponse,
  createAutoeverSaveGate,
  inspectAutoeverActions,
} from "../src/autoever-transfer.mjs";

const pageUrl = "https://career.hyundai-autoever.com/ko/o/123/apply";
const protocol = {
  pageUrl,
  openingId: "123",
  actions: {
    getApplicantFileUploadUrl: "upload",
    upsertTemporaryResumeAction: "save",
    submitApplicationAction: "submit",
  },
};
const source = {
  name: "JOBIS_TEST.pdf",
  buffer: Buffer.from("synthetic original bytes"),
  mimeType: "application/pdf",
};
const destination =
  "https://greeting-docs.s3.ap-northeast-2.amazonaws.com/synthetic-file?X-Amz-Signature=test";
async function fixture(run, uploadUrl = destination, uploadStatus = 200) {
  let handler,
    checks = 0;
  const page = {
    url: () => pageUrl,
    route: async (_pattern, h) => (handler = h),
    unroute: async () => (handler = null),
  };
  const gate = await attachAutoeverTransfer(
    page,
    protocol,
    [source],
    async () => {
      checks++;
    },
  );
  const request = async (method, url, body, action, extra = {}) => {
    const out = {
      continued: 0,
      aborted: 0,
      fetched: 0,
      fulfilled: 0,
      fallback: 0,
    };
    const req = {
      method: () => method,
      url: () => url,
      headers: () => ({ "next-action": action }),
      postDataJSON: () => body,
      postDataBuffer: () =>
        Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body)),
      isNavigationRequest: () => false,
      redirectedFrom: () => null,
      ...extra,
    };
    await handler({
      request: () => req,
      continue: async () => out.continued++,
      fallback: async () => out.fallback++,
      abort: async () => out.aborted++,
      fulfill: async () => out.fulfilled++,
      fetch: async (options) => {
        assert.equal(options.maxRedirects, 0);
        out.fetched++;
        return {
          status: () => (method === "PUT" ? uploadStatus : 200),
          body: async () =>
            Buffer.from(
              "0:{}\n1:" +
                JSON.stringify({ url: uploadUrl, token: "synthetic-token" }),
            ),
        };
      },
    });
    return out;
  };
  try {
    await run({ gate, request, checks: () => checks });
  } finally {
    await gate.close();
  }
}
const sign = [
  { filename: source.name, fileSize: source.buffer.length, usage: "DOCUMENT" },
];
test("분리된 Flight 문자열을 바이트 길이로 읽고 손상·순환 참조는 거절한다", () => {
  const token = "synthetic 한글";
  const encoded = Buffer.from(
    '0:{"a":"$@1"}\n2:T' +
      Buffer.byteLength(destination).toString(16) +
      "," +
      destination +
      "3:T" +
      Buffer.byteLength(token).toString(16) +
      "," +
      token +
      '1:{"url":"$2","token":"$3"}\n',
  );
  assert.deepEqual(decodeAutoeverUploadResponse(encoded), {
    url: destination,
    token,
  });
  for (const bad of [
    encoded.subarray(0, 25),
    Buffer.from('1:{"url":"$2","token":"token"}\n2:"$2"'),
    Buffer.from('1:{"url":"$9","token":"token"}'),
    Buffer.from('1:E{"error":"failure"}'),
    Buffer.alloc(64001),
  ])
    assert.throws(() => decodeAutoeverUploadResponse(bad));
});
test("승인된 파일만 서명하고 정확한 바이트를 한 번 전송한다", () =>
  fixture(async ({ request, gate, checks }) => {
    assert.equal((await request("POST", pageUrl, sign, "upload")).fulfilled, 1);
    assert.equal(
      (await request("PUT", destination, source.buffer)).fulfilled,
      1,
    );
    assert.equal((await request("PUT", destination, source.buffer)).aborted, 1);
    assert.equal((await request("POST", pageUrl, sign, "upload")).aborted, 1);
    assert.equal(checks(), 2);
    assert.equal(
      gate.report().receipts.filter((r) => r.phase === "uploaded").length,
      1,
    );
    assert.deepEqual(gate.proof(source.name), {
      name: source.name,
      size: source.buffer.length,
      token: "synthetic-token",
    });
  }));
test("같은 AWS라도 관찰하지 않은 업로드 호스트는 거절한다", () =>
  fixture(async ({ request }) => {
    assert.equal((await request("POST", pageUrl, sign, "upload")).aborted, 1);
  }, "https://another.s3.ap-northeast-2.amazonaws.com/file?X-Amz-Signature=test"));
test("읽기 요청은 기존 네트워크 정책에 맡기며 실패한 전송은 증거가 아니다", () =>
  fixture(
    async ({ request, gate }) => {
      assert.equal((await request("GET", pageUrl)).fallback, 1);
      assert.equal(
        (await request("POST", pageUrl, sign, "upload")).fulfilled,
        1,
      );
      assert.equal(
        (await request("PUT", destination, source.buffer)).fulfilled,
        1,
      );
      assert.throws(() => gate.proof(source.name), /UPLOAD_UNCONFIRMED/);
    },
    destination,
    500,
  ));
test("현재 페이지 공개 스크립트의 42자리 action을 확인하고 중복을 거절한다", async () => {
  const names = [
    "getApplicantFileUploadUrl",
    "upsertTemporaryResumeAction",
    "submitApplicationAction",
  ];
  let text = names
    .map(
      (n, i) =>
        'createServerReference)("' +
        String(i + 1).repeat(42) +
        '",x,"' +
        n +
        '")',
    )
    .join(";");
  const page = {
    url: () => pageUrl,
    locator: () => ({
      evaluateAll: async () => [
        "https://career.hyundai-autoever.com/_next/static/chunks/test.js",
        "https://foreign.example.test/test.js",
      ],
    }),
    request: {
      get: async (url, options) => {
        assert.equal(new URL(url).hostname, "career.hyundai-autoever.com");
        assert.equal(options.maxRedirects, 0);
        return { ok: () => true, text: async () => text };
      },
    },
  };
  const found = await inspectAutoeverActions(page);
  assert.equal(found.actions.getApplicantFileUploadUrl, "1".repeat(42));
  assert.ok(Object.isFrozen(found.actions));
  text +=
    ';createServerReference)("' +
    "9".repeat(42) +
    '",x,"upsertTemporaryResumeAction")';
  await assert.rejects(inspectAutoeverActions(page), /ACTION_UNCONFIRMED/);
});
test("같은 주소의 저장과 제출은 업로드 허가로 전송하지 않는다", () =>
  fixture(async ({ request }) => {
    for (const action of ["save", "submit", undefined])
      assert.equal((await request("POST", pageUrl, sign, action)).aborted, 1);
  }));
test("다른 파일 이름·용량·목적·본문은 서명하거나 전송하지 않는다", () =>
  fixture(async ({ request }) => {
    for (const data of [
      { ...sign[0], filename: "other.pdf" },
      { ...sign[0], fileSize: 1 },
      { ...sign[0], usage: "PROFILE" },
      { ...sign[0], usage: "GENERAL" },
      { ...sign[0], extra: "value" },
    ])
      assert.equal(
        (await request("POST", pageUrl, [data], "upload")).aborted,
        1,
      );
    assert.equal((await request("POST", pageUrl, sign, "upload")).fulfilled, 1);
    assert.equal(
      (await request("PUT", destination, Buffer.from("wrong bytes"))).aborted,
      1,
    );
    assert.equal(
      (await request("PUT", destination, source.buffer)).fulfilled,
      1,
    );
  }));
test("쓰기 리다이렉트와 다른 주소에는 승인 파일을 전송하지 않는다", () =>
  fixture(async ({ request }) => {
    assert.equal(
      (
        await request("POST", pageUrl, sign, "upload", {
          redirectedFrom: () => ({}),
        })
      ).aborted,
      1,
    );
    assert.equal(
      (await request("POST", pageUrl + "?other=1", sign, "upload")).aborted,
      1,
    );
    assert.equal(
      (
        await request(
          "PUT",
          "https://elsewhere.example.test/file",
          source.buffer,
        )
      ).aborted,
      1,
    );
  }));
test("임시저장은 정확한 본문과 action에 한 번만 허용하며 제출·다른 본문은 거절한다", async () => {
  let checks = 0,
    time = 0;
  const p = {
    ...protocol,
    actions: {
      ...protocol.actions,
      upsertTemporaryResumeAction: "a".repeat(42),
      submitApplicationAction: "b".repeat(42),
    },
  };
  const body = Buffer.from('[{"synthetic":"approved"}]');
  const gate = createAutoeverSaveGate(
    p,
    body,
    async () => {
      checks++;
    },
    () => time,
  );
  const req = (action, bytes = body) => ({
    url: () => pageUrl,
    method: () => "POST",
    isNavigationRequest: () => false,
    redirectedFrom: () => null,
    headers: () => ({ "next-action": action }),
    postDataBuffer: () => bytes,
  });
  assert.equal(
    await gate.allows(req(p.actions.submitApplicationAction)),
    false,
  );
  assert.equal(
    await gate.allows(
      req(p.actions.upsertTemporaryResumeAction, Buffer.from("other")),
    ),
    false,
  );
  assert.equal(
    await gate.allows(req(p.actions.upsertTemporaryResumeAction)),
    true,
  );
  assert.equal(
    await gate.allows(req(p.actions.upsertTemporaryResumeAction)),
    false,
  );
  assert.equal(checks, 1);
  gate.close();
  const expired = createAutoeverSaveGate(
    p,
    body,
    async () => {},
    () => time,
  );
  time = 30000;
  assert.equal(
    await expired.allows(req(p.actions.upsertTemporaryResumeAction)),
    false,
  );
  expired.close();
});
