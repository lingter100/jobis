import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

function load(source, additions = {}) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(new URL(source, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, {
    exports,
    process: { env: {} },
    Error,
    TypeError,
    AbortSignal,
    AbortController,
    setTimeout,
    clearTimeout,
    FormData,
    Blob,
    URL,
    ...additions,
  });
  return exports;
}

const apiSource = "../../src/features/career-profile/api.ts";
const validationSource = "../../src/features/career-profile/validation.ts";
const queueSource = "../../src/features/career-profile/thumbnail-queue.ts";
const input = {
  id: "material-1",
  category: "CERTIFICATE",
  title: "정보처리기사",
  issuer: "발급기관",
  occurredOn: "2026-01-01",
  expiresOn: null,
  credentialNumber: null,
  description: null,
  linkUrl: null,
  isPrimary: false,
  revision: 0,
};
const csrf = { ok: true, status: 200, json: async () => ({ token: "csrf", headerName: "X-CSRF" }) };

test("첨부 등록은 실제 multipart 파일·JSON 정보와 세션·CSRF를 함께 전송한다", async () => {
  const calls = [];
  const { materialApi } = load(apiSource, {
    fetch: async (url, options) => {
      calls.push({ url, options });
      return calls.length === 1 ? csrf : { ok: true, status: 201, json: async () => input };
    },
  });
  const file = new File(["%PDF-1.7\n"], "자격증.pdf", { type: "application/pdf" });
  await materialApi.create(input, file, new AbortController().signal);
  assert.match(calls[0].url, /auth\/csrf$/);
  assert.match(calls[1].url, /career-materials$/);
  assert.equal(calls[1].options.credentials, "include");
  assert.equal(calls[1].options.headers["X-CSRF"], "csrf");
  assert.equal(calls[1].options.headers["Content-Type"], undefined);
  assert.equal(calls[1].options.body.get("file").name, "자격증.pdf");
  assert.deepEqual(JSON.parse(await calls[1].options.body.get("metadata").text()), input);
  assert.equal(calls[1].options.cache, "no-store");
});

test("계정 수명이 끝나면 늦은 CSRF 응답 뒤 첨부 쓰기를 보내지 않는다", async () => {
  let resolve;
  let calls = 0;
  const pending = new Promise((done) => {
    resolve = done;
  });
  const { materialApi } = load(apiSource, {
    fetch: async () => {
      calls++;
      return pending;
    },
  });
  const controller = new AbortController();
  const request = materialApi.update(input, controller.signal);
  controller.abort();
  resolve(csrf);
  await assert.rejects(request);
  assert.equal(calls, 1);
});

test("바이너리 다운로드는 본문을 Blob으로 읽고 계정별 파일 경로를 인코딩한다", async () => {
  let called;
  const binary = new Blob(["원본"], { type: "image/png" });
  const { materialApi } = load(apiSource, {
    fetch: async (url, options) => {
      called = { url, options };
      return {
        ok: true,
        status: 200,
        blob: async () => binary,
        json: () => {
          throw new Error("not JSON");
        },
      };
    },
  });
  const result = await materialApi.file("id /x", "file /y", new AbortController().signal, true);
  assert.equal(await result.text(), "원본");
  assert.match(called.url, /id%20%2Fx\/files\/file%20%2Fy\?inline=true$/);
  assert.equal(called.options.credentials, "include");
  assert.equal(called.options.cache, "no-store");
});

test("파일 본문이 늦게 도착해도 취소된 계정의 Blob을 반환하지 않는다", async () => {
  let resolve;
  const pending = new Promise((done) => {
    resolve = done;
  });
  const controller = new AbortController();
  const { materialApi } = load(apiSource, {
    fetch: async () => ({ ok: true, status: 200, blob: () => pending }),
  });
  const result = materialApi.file("item", "file", controller.signal);
  await new Promise((done) => setImmediate(done));
  controller.abort();
  resolve(new Blob(["private"]));
  await assert.rejects(result);
});

test("파일 교체는 불변 버전 ID와 현재 revision을 보내고 정보를 덮어쓰지 않는다", async () => {
  const calls = [];
  const { materialApi } = load(apiSource, {
    fetch: async (url, options) => {
      calls.push({ url, options });
      return calls.length === 1 ? csrf : { ok: true, status: 200, json: async () => input };
    },
  });
  await materialApi.replace(
    "item",
    "new-version",
    7,
    new File(["png"], "사진.png"),
    new AbortController().signal,
  );
  assert.deepEqual(JSON.parse(await calls[1].options.body.get("metadata").text()), {
    id: "new-version",
    revision: 7,
  });
  assert.match(calls[1].url, /career-materials\/item\/files$/);
});

test("인증 만료·수정 충돌·용량 초과 오류 상태를 성공으로 바꾸지 않는다", async () => {
  for (const [status, code] of [
    [401, "UNAUTHORIZED"],
    [409, "MATERIAL_REVISION_CONFLICT"],
    [413, "FILE_TOO_LARGE"],
  ]) {
    const { materialApi } = load(apiSource, {
      fetch: async () => ({
        ok: false,
        status,
        json: async () => ({ code, message: "검증 오류" }),
      }),
    });
    await assert.rejects(
      materialApi.list(new AbortController().signal),
      (error) => error.status === status && error.code === code,
    );
  }
});

test("휴지통 조회·삭제·복원은 별도 경로와 revision을 사용한다", async () => {
  const calls = [];
  const { materialApi } = load(apiSource, {
    fetch: async (url, options) => {
      calls.push({ url, options });
      if (url.endsWith("/auth/csrf")) return csrf;
      return { ok: true, status: options.method === "DELETE" ? 204 : 200, json: async () => [] };
    },
  });
  const signal = new AbortController().signal;
  await materialApi.list(signal, true);
  await materialApi.remove("item", 2, signal);
  await materialApi.restore("item", 3, signal);
  assert.match(calls[0].url, /deleted=true$/);
  assert.ok(
    calls.some((call) => call.url.endsWith("/item?revision=2") && call.options.method === "DELETE"),
  );
  assert.ok(
    calls.some(
      (call) => call.url.endsWith("/item/restore?revision=3") && call.options.method === "POST",
    ),
  );
});

test("첨부 입력은 사진 종류·10MiB 경계·빈 파일·기간·위험 링크를 검증한다", () => {
  const { materialFileError, materialInputError, safeMaterialLink } = load(validationSource);
  const file = { name: "증빙.PDF", size: 10 * 1024 * 1024, type: "application/pdf" };
  assert.equal(materialFileError(file, "CERTIFICATE"), null);
  assert.ok(materialFileError(file, "PHOTO"));
  assert.ok(materialFileError({ ...file, size: file.size + 1 }, "PORTFOLIO"));
  assert.ok(materialFileError({ ...file, size: 0 }, "AWARD"));
  assert.ok(materialFileError({ ...file, name: "file.pdf.html" }, "AWARD"));
  assert.equal(materialInputError(input), null);
  assert.ok(materialInputError({ ...input, title: "  " }));
  assert.ok(materialInputError({ ...input, expiresOn: "2025-12-31" }));
  assert.equal(safeMaterialLink("javascript:alert(1)"), null);
  assert.equal(safeMaterialLink("https://name:secret@example.com"), null);
  assert.equal(safeMaterialLink("https://example.com/portfolio"), "https://example.com/portfolio");
});

test("종류 변경 후 숨겨진 링크·기간 오류가 사진 저장을 막지 않고 원래 초안을 보존한다", () => {
  const { normalizeMaterialInput, materialInputError } = load(validationSource);
  const draft = Object.freeze({
    ...input,
    title: "  지원용 사진  ",
    category: "PHOTO",
    expiresOn: "2025-12-31",
    credentialNumber: "자격번호 초안",
    linkUrl: "github.com/test",
    description: "입력 중인 메모",
    isPrimary: true,
  });
  const photo = normalizeMaterialInput(draft);
  assert.equal(materialInputError(photo), null);
  assert.equal(photo.title, "지원용 사진");
  assert.equal(photo.description, draft.description);
  assert.equal(photo.isPrimary, true);
  for (const field of ["issuer", "occurredOn", "expiresOn", "credentialNumber", "linkUrl"])
    assert.equal(photo[field], null);
  assert.equal(draft.title, "  지원용 사진  ");
  assert.equal(draft.linkUrl, "github.com/test");
  assert.equal(draft.expiresOn, "2025-12-31");

  const certificate = normalizeMaterialInput({ ...draft, category: "CERTIFICATE" });
  assert.equal(certificate.credentialNumber, "자격번호 초안");
  assert.equal(certificate.linkUrl, null);
  assert.equal(certificate.isPrimary, false);
  assert.match(materialInputError(certificate), /만료일/);
  const portfolio = normalizeMaterialInput({ ...draft, category: "PORTFOLIO" });
  assert.equal(portfolio.linkUrl, "github.com/test");
  assert.equal(portfolio.expiresOn, null);
  assert.equal(portfolio.isPrimary, false);
  assert.match(materialInputError(portfolio), /링크/);
});

test("자료 등록·수정은 선택한 종류의 메타데이터만 전송하고 공통 정보와 revision을 유지한다", async () => {
  const { normalizeMaterialInput, materialInputError } = load(validationSource);
  const calls = [];
  const { materialApi } = load(apiSource, {
    fetch: async (url, options) => {
      if (url.endsWith("/auth/csrf")) return csrf;
      calls.push(options);
      return { ok: true, status: 200, json: async () => input };
    },
  });
  const award = normalizeMaterialInput({
    ...input,
    category: "AWARD",
    expiresOn: "2025-12-31",
    credentialNumber: "숨겨진 자격번호",
    linkUrl: "javascript:alert(1)",
    description: "수상 설명",
    isPrimary: true,
    revision: 4,
  });
  assert.equal(materialInputError(award), null);
  const signal = new AbortController().signal;
  await materialApi.create({ ...award, revision: 0 }, new File(["png"], "상장.png"), signal);
  await materialApi.update(award, signal);
  const expected = {
    ...input,
    category: "AWARD",
    description: "수상 설명",
    revision: 4,
  };
  assert.deepEqual(JSON.parse(await calls[0].body.get("metadata").text()), {
    ...expected,
    revision: 0,
  });
  assert.deepEqual(JSON.parse(calls[1].body), expected);
});

test("여러 카드가 동시에 보여도 썸네일은 한 번에 하나씩 읽는다", async () => {
  const { createThumbnailQueue } = load(queueSource);
  const enqueue = createThumbnailQueue();
  let active = 0;
  let maximum = 0;
  const order = [];
  const signal = new AbortController().signal;
  await Promise.all(
    [1, 2, 3, 4].map((id) =>
      enqueue(signal, async () => {
        active++;
        maximum = Math.max(maximum, active);
        order.push(id);
        await new Promise((resolve) => setImmediate(resolve));
        active--;
        return id;
      }),
    ),
  );
  assert.equal(maximum, 1);
  assert.deepEqual(order, [1, 2, 3, 4]);
});

test("증명서와 지원 문서는 기관·날짜를 유지하고 자격번호·만료일 등 숨겨진 값은 보내지 않는다", () => {
  const { normalizeMaterialInput, materialInputError } = load(validationSource);
  for (const category of [
    "TRANSCRIPT",
    "GRADUATION",
    "MILITARY",
    "EDUCATION",
    "OTHER",
    "RESUME",
    "CAREER_STATEMENT",
    "COVER_LETTER",
  ]) {
    const normalized = normalizeMaterialInput({
      ...input,
      category,
      expiresOn: "2020-01-01",
      credentialNumber: "초안",
      linkUrl: "javascript:alert(1)",
      isPrimary: true,
    });
    assert.equal(materialInputError(normalized), null);
    assert.equal(normalized.issuer, input.issuer);
    assert.equal(normalized.occurredOn, input.occurredOn);
    for (const field of ["expiresOn", "credentialNumber", "linkUrl"])
      assert.equal(normalized[field], null);
    assert.equal(normalized.isPrimary, false);
  }
});

test("영구 삭제는 자료 ID·revision·세션·CSRF를 보내며 실패를 숨기지 않는다", async () => {
  const calls = [];
  const { materialApi } = load(apiSource, {
    fetch: async (url, options) => {
      calls.push({ url, options });
      return url.endsWith("/auth/csrf") ? csrf : { ok: true, status: 204 };
    },
  });
  await materialApi.purge("id /x", 7, new AbortController().signal);
  assert.match(calls[1].url, /id%20%2Fx\/permanent\?revision=7$/);
  assert.equal(calls[1].options.method, "DELETE");
  assert.equal(calls[1].options.credentials, "include");
  assert.equal(calls[1].options.headers["X-CSRF"], "csrf");
  const failing = load(apiSource, {
    fetch: async (url) =>
      url.endsWith("/auth/csrf")
        ? csrf
        : {
            ok: false,
            status: 409,
            json: async () => ({ code: "MATERIAL_IN_USE", message: "참조 중" }),
          },
  });
  await assert.rejects(
    failing.materialApi.purge("item", 1, new AbortController().signal),
    (error) => error.code === "MATERIAL_IN_USE",
  );
});

test("계정 전환 시 대기 썸네일을 제거하고 늦게 완료한 이전 파일도 버린다", async () => {
  const { createThumbnailQueue } = load(queueSource);
  const enqueue = createThumbnailQueue();
  const previous = new AbortController();
  const next = new AbortController();
  let release;
  let skippedCalled = false;
  const first = enqueue(
    previous.signal,
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  const skipped = enqueue(previous.signal, async () => {
    skippedCalled = true;
    return "old";
  });
  const oldRejected = assert.rejects(first);
  const queuedRejected = assert.rejects(skipped);
  previous.abort();
  const current = enqueue(next.signal, async () => "new");
  release("late private blob");
  await Promise.all([oldRejected, queuedRejected]);
  assert.equal(await current, "new");
  assert.equal(skippedCalled, false);
});

test("썸네일 제한 재시도 대기도 계정 전환 시 즉시 취소된다", async () => {
  const { waitForThumbnailRetry } = load(queueSource);
  const account = new AbortController();
  const wait = waitForThumbnailRetry(account.signal, 10000);
  account.abort();
  await assert.rejects(wait);
});
