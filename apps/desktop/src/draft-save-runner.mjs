import { createHash } from "node:crypto";
import { AgentError } from "./agent-client.mjs";

const active = new WeakMap();
const canonical = (value) =>
  Array.isArray(value)
    ? "[" + value.map(canonical).join(",") + "]"
    : value !== null && typeof value === "object"
      ? "{" +
        Object.keys(value)
          .sort()
          .map((key) => JSON.stringify(key) + ":" + canonical(value[key]))
          .join(",") +
        "}"
      : JSON.stringify(value);
export const draftManifestHash = (value) =>
  createHash("sha256").update(canonical(value)).digest("hex");
const hash = draftManifestHash;
const digest = (value) =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const require = (ok, code = "PC_DRAFT_APPROVAL_INVALID") => {
  if (!ok) throw new AgentError(code);
};
function exactKeys(value, keys) {
  require(value && typeof value === "object" && !Array.isArray(value));
  require(Object.keys(value).sort().join("|") === [...keys].sort().join("|"));
}

/** FILE은 재조회 바이트, FILE_REFERENCE는 서버 파일 식별자·이름·크기의 해시다. */
export function canonicalDraftManifest(value) {
  exactKeys(value, [
    "principalSha256",
    "targetSha256",
    "formSha256",
    "state",
    "fields",
  ]);
  require(
    digest(value.principalSha256) &&
      digest(value.targetSha256) &&
      digest(value.formSha256),
  );
  require(value.state === "draft", "PC_DRAFT_NOT_EDITABLE");
  require(
    Array.isArray(value.fields) &&
      value.fields.length > 0 &&
      value.fields.length <= 400,
  );
  const fields = value.fields
    .map((field) => {
      exactKeys(
        field,
        ["FILE", "FILE_REFERENCE"].includes(field.kind)
          ? ["key", "kind", "sha256", "size"]
          : ["key", "kind", "sha256",...(Object.hasOwn(field,'siteSelectionSha256')?['siteSelectionSha256']:[])],
      );
      require(
        typeof field.key === "string" &&
          /^[a-zA-Z0-9_-]{1,100}$/.test(field.key),
      );
      require(["TEXT", "FILE", "FILE_REFERENCE"].includes(field.kind) && digest(field.sha256));
      if(Object.hasOwn(field,'siteSelectionSha256'))require(field.kind==='TEXT'&&digest(field.siteSelectionSha256));
      if (["FILE", "FILE_REFERENCE"].includes(field.kind))
        require(
          Number.isSafeInteger(field.size) &&
            field.size >= 0 &&
            field.size <= 100_000_000,
        );
      return {
        key: field.key,
        kind: field.kind,
        sha256: field.sha256,
        ...(Object.hasOwn(field,'siteSelectionSha256')?{siteSelectionSha256:field.siteSelectionSha256}:{}),
        ...(["FILE", "FILE_REFERENCE"].includes(field.kind) ? { size: field.size } : {}),
      };
    })
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  require(new Set(fields.map((field) => field.key)).size === fields.length);
  return {
    principalSha256: value.principalSha256,
    targetSha256: value.targetSha256,
    formSha256: value.formSha256,
    state: value.state,
    fields,
  };
}

function canonicalApproval(value) {
  exactKeys(value, [
    "id",
    "ownerId",
    "adapterId",
    "expiresAt",
    "before",
    "after",
  ]);
  require(typeof value.id === "string" && /^[a-f0-9-]{36}$/.test(value.id));
  require(
    typeof value.ownerId === "string" && /^\d{1,19}$/.test(value.ownerId),
  );
  require(
    typeof value.adapterId === "string" &&
      /^[a-z0-9.-]{1,80}$/.test(value.adapterId),
  );
  require(
    typeof value.expiresAt === "string" &&
      Number.isFinite(Date.parse(value.expiresAt)),
  );
  const before = canonicalDraftManifest(value.before),
    after = canonicalDraftManifest(value.after);
  require(
    ["principalSha256", "targetSha256", "formSha256"].every(
      (key) => before[key] === after[key],
    ),
  );
  require(
    JSON.stringify(before.fields.map((f) => [f.key, f.kind])) ===
      JSON.stringify(after.fields.map((f) => [f.key, f.kind])),
  );
  const approval = {
    id: value.id,
    ownerId: value.ownerId,
    adapterId: value.adapterId,
    expiresAt: value.expiresAt,
    before,
    after,
  };
  const freeze = (value) => {
    if (value && typeof value === "object") {
      Object.values(value).forEach(freeze);
      Object.freeze(value);
    }
    return value;
  };
  return freeze(approval);
}

/**
 * 앱 main의 단일 실행기에서, 검토한 사이트 어댑터만 전달한다. 모델/IPC가 어댑터 코드를 제공하지 않는다.
 * 일반 입력 작업과 별도 승인 계약이다. 중앙 승인/사이트 연결 전에는 일반 입력에서 호출하지 않는다.
 */
export async function runDraftSave({
  approval: input,
  adapter,
  store,
  checkApproval,
  signal,
  now = Date.now,
}) {
  const approval = canonicalApproval(input),
    approvalSha256 = hash(approval);
  require(adapter?.id === approval.adapterId &&
    typeof adapter.openReadback === "function" &&
    typeof adapter.writeOnce === "function", "PC_DRAFT_ADAPTER_MISMATCH");
  let running = active.get(store);
  if (!running) {
    running = new Set();
    active.set(store, running);
  }
  require(!running.has(approval.id), "PC_DRAFT_ALREADY_RUNNING");
  running.add(approval.id);
  const key = "draft-save-" + approval.id,
    contexts = new Set();
  const check = async () => {
    signal?.throwIfAborted();
    require(now() <
      Date.parse(approval.expiresAt), "PC_DRAFT_APPROVAL_EXPIRED");
    await checkApproval(approval);
    signal?.throwIfAborted();
  };
  const readFresh = async () => {
    await check();
    const session = await adapter.openReadback({ signal });
    try {
      require(session &&
        session.identity &&
        !contexts.has(session.identity), "PC_DRAFT_READ_CONTEXT_REUSED");
      contexts.add(session.identity);
      const manifest = canonicalDraftManifest(await session.read({ signal }));
      await check();
      return manifest;
    } finally {
      await session?.close();
    }
  };
  const result = (status, reason, attempted) => ({
    status: status === "saved_verified" && approval.after.fields.some(f=>f.kind==="FILE_REFERENCE") ? "saved_reference_verified" : status,
    reason,
    writeAttempted: attempted,
    fieldsVerified:
      status === "saved_verified" ? approval.after.fields.length : 0,
    approvalSha256,
    manifestSha256: status === "saved_verified" ? hash(approval.after) : null,
    submissionAuthorized: false,
  });
  let attempted = false;
  const record = async (value) =>
    store.write(key, {
      schema: "draft-save-journal.v1",
      approvalSha256,
      ...value,
      at: now(),
    });
  const verify = async () => {
    try {
      const actual = await readFresh();
      return hash(actual) === hash(approval.after)
        ? result("saved_verified", null, attempted)
        : result("needs_review", "PC_DRAFT_SAVED_VALUE_DIFFERS", attempted);
    } catch {
      // 서버 오류나 개인 내용이 예외에 포함돼도 로그/중앙 결과로 전파하지 않는다.
      return result("needs_review", "PC_DRAFT_READBACK_UNAVAILABLE", attempted);
    }
  };
  try {
    await check();
    const prior = await store.read(key);
    if (prior) {
      require(prior.schema === "draft-save-journal.v1" &&
        prior.approvalSha256 === approvalSha256 &&
        ["write_attempted", "finished"].includes(prior.phase) &&
        typeof prior.writeAttempted === "boolean", "PC_DRAFT_JOURNAL_MISMATCH");
      attempted = prior.writeAttempted;
      const value = await verify();
      await record({
        phase: "finished",
        writeAttempted: attempted,
        result: value,
      });
      return value;
    }
    const before = await readFresh();
    if (hash(before) === hash(approval.after)) {
      const value = result("saved_verified", null, false);
      await record({ phase: "finished", writeAttempted: false, result: value });
      return value;
    }
    require(hash(before) ===
      hash(approval.before), "PC_DRAFT_PRECONDITION_CHANGED");
    await check();
    // 기록이 끝나기 전에는 쓰지 않는다. 이후 중단되면 실제 요청 전이어도 재시도하지 않는다.
    await record({ phase: "write_attempted", writeAttempted: true });
    attempted = true;
    await check();
    try {
      await adapter.writeOnce({ approval, signal });
    } catch {
      /* 재실행하지 않고 읽기로 확인한다. */
    }
    const value = await verify();
    await record({
      phase: "finished",
      writeAttempted: attempted,
      result: value,
    });
    return value;
  } finally {
    running.delete(approval.id);
  }
}
