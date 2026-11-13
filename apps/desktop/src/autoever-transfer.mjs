const ORIGIN = "https://career.hyundai-autoever.com";
const UPLOAD_HOST = "greeting-docs.s3.ap-northeast-2.amazonaws.com";
const actionNames = [
  "getApplicantFileUploadUrl",
  "upsertTemporaryResumeAction",
  "submitApplicationAction",
];

/** Flight의 JSON 행과 길이가 명시된 UTF8 문자열만 읽는다. 코드/모듈을 실행하지 않는다. */
export function decodeAutoeverUploadResponse(input) {
  const bytes = Buffer.from(input);
  if (bytes.length > 64000) throw new Error("PC_AUTOEVER_RESPONSE_LIMIT");
  const records = new Map();
  let offset = 0;
  while (offset < bytes.length) {
    if (bytes[offset] === 10) {
      offset++;
      continue;
    }
    const colon = bytes.indexOf(58, offset);
    const id = bytes.subarray(offset, colon).toString();
    if (colon < offset || !/^[0-9a-f]{1,6}$/.test(id) || records.has(id))
      throw new Error("PC_AUTOEVER_RESPONSE_INVALID");
    offset = colon + 1;
    let value;
    if (bytes[offset] === 84) {
      const comma = bytes.indexOf(44, offset);
      const lengthText = bytes.subarray(offset + 1, comma).toString();
      if (comma < offset || !/^[0-9a-f]{1,6}$/.test(lengthText))
        throw new Error("PC_AUTOEVER_RESPONSE_INVALID");
      const size = parseInt(lengthText, 16),
        start = comma + 1;
      if (start + size > bytes.length)
        throw new Error("PC_AUTOEVER_RESPONSE_INVALID");
      value = bytes.subarray(start, start + size).toString("utf8");
      offset = start + size;
    } else {
      const newline = bytes.indexOf(10, offset),
        end = newline < 0 ? bytes.length : newline;
      try {
        value = JSON.parse(bytes.subarray(offset, end).toString("utf8"));
      } catch {
        throw new Error("PC_AUTOEVER_RESPONSE_INVALID");
      }
      offset = end;
    }
    records.set(id, value);
  }
  const resolve = (value) => {
    const seen = new Set();
    while (typeof value === "string" && /^\$[0-9a-f]+$/.test(value)) {
      if (seen.has(value) || seen.size > 10)
        throw new Error("PC_AUTOEVER_RESPONSE_INVALID");
      seen.add(value);
      value = records.get(value.slice(1));
    }
    if (typeof value !== "string" || !value)
      throw new Error("PC_AUTOEVER_RESPONSE_INVALID");
    return value;
  };
  const candidates = [...records.values()].filter(
    (v) =>
      v &&
      typeof v === "object" &&
      !Array.isArray(v) &&
      Object.keys(v).sort().join() === "token,url",
  );
  if (candidates.length !== 1) throw new Error("PC_AUTOEVER_RESPONSE_INVALID");
  return {
    url: resolve(candidates[0].url),
    token: resolve(candidates[0].token),
  };
}

/** 현재 화면이 로드한 공개 코드에서만 action 식별자를 확인한다. 인증값은 읽지 않는다. */
export async function inspectAutoeverActions(page) {
  const target = new URL(page.url());
  if (
    target.origin !== ORIGIN ||
    !/^\/ko\/o\/[1-9][0-9]*\/apply$/.test(target.pathname)
  )
    throw new Error("PC_AUTOEVER_TARGET_INVALID");
  const urls = await page
    .locator("script[src]")
    .evaluateAll((elements) => [...new Set(elements.map((e) => e.src))]);
  if (urls.length > 100) throw new Error("PC_AUTOEVER_SCRIPT_LIMIT");
  const found = Object.fromEntries(
    actionNames.map((name) => [name, new Set()]),
  );
  for (const value of urls) {
    const url = new URL(value);
    if (
      url.origin !== ORIGIN ||
      !url.pathname.startsWith("/_next/static/chunks/") ||
      !url.pathname.endsWith(".js")
    )
      continue;
    const response = await page.request.get(url.href, {
      timeout: 10000,
      maxRedirects: 0,
    });
    if (!response.ok()) throw new Error("PC_AUTOEVER_SCRIPT_UNAVAILABLE");
    const text = await response.text();
    if (text.length > 3_000_000) throw new Error("PC_AUTOEVER_SCRIPT_LIMIT");
    for (const match of text.matchAll(
      /createServerReference\)\("([a-f0-9]{42})"[^;]{0,130}?"(getApplicantFileUploadUrl|upsertTemporaryResumeAction|submitApplicationAction)"/g,
    ))
      found[match[2]].add(match[1]);
  }
  if (Object.values(found).some((ids) => ids.size !== 1))
    throw new Error("PC_AUTOEVER_ACTION_UNCONFIRMED");
  const actions = Object.fromEntries(
    Object.entries(found).map(([name, ids]) => [name, [...ids][0]]),
  );
  if (new Set(Object.values(actions)).size !== 3)
    throw new Error("PC_AUTOEVER_ACTION_AMBIGUOUS");
  return Object.freeze({
    pageUrl: page.url(),
    openingId: target.pathname.split("/")[3],
    actions: Object.freeze(actions),
  });
}

/** 실행기 내부 전용. 승인된 파일 바이트에만 1회 업로드를 열고 저장/제출은 계속 차단한다. */
export async function attachAutoeverTransfer(
  page,
  protocol,
  files,
  checkApproval,
) {
  if (
    protocol.pageUrl !== page.url() ||
    new URL(page.url()).origin !== ORIGIN ||
    typeof checkApproval !== "function"
  )
    throw new Error("PC_AUTOEVER_TRANSFER_INVALID");
  protocol = structuredClone(protocol);
  const allowed = new Map(
    files.map((file) => [
      file.name,
      { ...file, buffer: Buffer.from(file.buffer), consumed: false },
    ]),
  );
  if (
    allowed.size !== files.length ||
    !files.length ||
    files.length > 10 ||
    files.some(
      (f) =>
        !f.name ||
        !Buffer.isBuffer(f.buffer) ||
        f.buffer.length < 1 ||
        f.buffer.length > 10 * 1024 * 1024,
    )
  )
    throw new Error("PC_AUTOEVER_FILE_INVALID");
  let closed = false;
  const signed = new Map(),
    receipts = [],
    blocked = [];
  const handler = async (route) => {
    const req = route.request();
    let phase = "request",
      status = null;
    try {
      if (closed) return await route.abort();
      const url = new URL(req.url());
      // 기존 공개망/읽기 정책을 우회하지 않는다. 이 허가는 파일 전송에만 적용한다.
      if (["GET", "HEAD", "OPTIONS"].includes(req.method()))
        return await route.fallback();
      if (
        req.redirectedFrom() ||
        req.isNavigationRequest() ||
        page.url() !== protocol.pageUrl
      )
        return await route.abort();
      const action = req.headers()["next-action"];
      if (
        req.url() === protocol.pageUrl &&
        req.method() === "POST" &&
        action === protocol.actions.getApplicantFileUploadUrl
      ) {
        phase = "sign_payload";
        const data = req.postDataJSON();
        if (
          !Array.isArray(data) ||
          data.length !== 1 ||
          !data[0] ||
          Object.keys(data[0]).sort().join() !== "fileSize,filename,usage"
        )
          throw new Error();
        const file = allowed.get(data[0].filename);
        if (
          !file ||
          file.consumed ||
          file.buffer.length !== data[0].fileSize ||
          data[0].usage !== "DOCUMENT"
        )
          throw new Error();
        file.consumed = true;
        await checkApproval();
        phase = "sign_response";
        const response = await route.fetch({ maxRedirects: 0, timeout: 15000 });
        status = response.status();
        if (response.status() !== 200) throw new Error();
        const body = await response.body();
        phase = "sign_decode";
        const value = decodeAutoeverUploadResponse(body);
        const destination = new URL(value.url);
        phase = "destination";
        if (
          destination.protocol !== "https:" ||
          destination.username ||
          destination.password ||
          destination.port ||
          destination.hostname !== UPLOAD_HOST ||
          !destination.searchParams.has("X-Amz-Signature")
        )
          throw new Error();
        signed.set(destination.href, {
          file,
          token: value.token,
          used: false,
          expiresAt: Date.now() + 30000,
        });
        receipts.push({
          phase: "signed",
          name: file.name,
          host: destination.hostname,
        });
        return await route.fulfill({ response, body });
      }
      const grant = signed.get(req.url());
      if (
        req.method() === "PUT" &&
        grant &&
        !grant.used &&
        Date.now() < grant.expiresAt &&
        req.postDataBuffer()?.equals(grant.file.buffer)
      ) {
        grant.used = true;
        await checkApproval();
        const response = await route.fetch({ maxRedirects: 0, timeout: 15000 });
        grant.status = response.status();
        receipts.push({
          phase: "uploaded",
          name: grant.file.name,
          status: response.status(),
          size: grant.file.buffer.length,
        });
        return await route.fulfill({ response });
      }
      blocked.push({
        method: req.method(),
        action:
          action === protocol.actions.submitApplicationAction
            ? "submit"
            : action === protocol.actions.upsertTemporaryResumeAction
              ? "save"
              : "other",
      });
      return await route.abort();
    } catch {
      blocked.push({ method: req.method(), action: "rejected", phase, status });
      await route.abort().catch(() => {});
    }
  };
  await page.route("**/*", handler);
  return {
    report: () => ({
      receipts: structuredClone(receipts),
      blocked: structuredClone(blocked),
    }),
    // 토큰은 저장 본문과 새 서버 관찰의 대조에만 쓴다. 로그/중앙 관찰로 보내지 않는다.
    proof(name) {
      const matches = [...signed.values()].filter(
        (g) => g.file.name === name && g.used && g.status === 200,
      );
      if (closed || matches.length !== 1)
        throw new Error("PC_AUTOEVER_UPLOAD_UNCONFIRMED");
      return {
        name,
        size: matches[0].file.buffer.length,
        token: matches[0].token,
      };
    },
    async close() {
      closed = true;
      await page.unroute("**/*", handler);
      for (const file of allowed.values()) file.buffer.fill(0);
      signed.clear();
    },
  };
}

/** 중앙 승인에서 확정한 한 본문만 허용한다. 임시저장과 같은 주소의 제출 action은 거절한다. */
export function createAutoeverSaveGate(
  protocol,
  input,
  checkApproval,
  now = Date.now,
) {
  const url = new URL(protocol.pageUrl),
    body = Buffer.from(input);
  if (
    url.origin !== ORIGIN ||
    !/^\/ko\/o\/[1-9][0-9]*\/apply$/.test(url.pathname) ||
    body.length < 1 ||
    body.length > 2_000_000 ||
    typeof checkApproval !== "function" ||
    !/^[a-f0-9]{42}$/.test(protocol.actions.upsertTemporaryResumeAction) ||
    protocol.actions.upsertTemporaryResumeAction ===
      protocol.actions.submitApplicationAction
  )
    throw new Error("PC_AUTOEVER_SAVE_PLAN_INVALID");
  let consumed = false,
    closed = false;
  const expires = now() + 30000;
  return {
    close() {
      closed = true;
      body.fill(0);
    },
    async allows(request) {
      if (closed || consumed || now() >= expires) return false;
      if (
        request.url() !== protocol.pageUrl ||
        request.method() !== "POST" ||
        request.isNavigationRequest() ||
        request.redirectedFrom() ||
        request.headers()["next-action"] !==
          protocol.actions.upsertTemporaryResumeAction ||
        !request.postDataBuffer()?.equals(body)
      )
        return false;
      consumed = true;
      await checkApproval();
      return !closed && now() < expires;
    },
  };
}

/** 기존 읽기/업로드 차단 정책 위에 잠깐 설치하며 브라우저가 redirect를 따라가지 않게 한다. */
export async function executeAutoeverDraftWrite(
  page,
  protocol,
  input,
  checkApproval,
) {
  if (page.url() !== protocol.pageUrl)
    throw new Error("PC_AUTOEVER_TARGET_CHANGED");
  const body = Buffer.from(input),
    gate = createAutoeverSaveGate(protocol, body, checkApproval);
  const handler = async (route) => {
    try {
      if (await gate.allows(route.request())) return await route.continue();
      return await route.fallback();
    } catch {
      return await route.abort();
    }
  };
  await page.route("**/*", handler);
  try {
    await checkApproval();
    return await page.evaluate(
      async (args) => {
        const response = await fetch(args.url, {
          method: "POST",
          credentials: "include",
          redirect: "error",
          headers: {
            "Content-Type": "text/plain;charset=UTF-8",
            Accept: "text/x-component",
            "Next-Action": args.action,
          },
          body: args.body,
          signal: AbortSignal.timeout(15000),
        });
        return { httpStatus: response.status, body: await response.text() };
      },
      {
        url: protocol.pageUrl,
        action: protocol.actions.upsertTemporaryResumeAction,
        body: body.toString("utf8"),
      },
    );
  } finally {
    gate.close();
    body.fill(0);
    await page.unroute("**/*", handler);
  }
}
