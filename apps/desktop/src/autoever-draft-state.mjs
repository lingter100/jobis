import { createHash } from "node:crypto";
import { draftManifestHash } from "./draft-save-runner.mjs";
import { executeAutoeverDraftWrite } from "./autoever-transfer.mjs";

const adapterId = "autoever-application.v1";
const sha = (value) => createHash("sha256").update(value).digest("hex");
const require = (ok, code = "PC_DRAFT_FORM_UNSUPPORTED") => {
  if (!ok) throw new Error(code);
};
const jsonEqual = (a, b) => draftManifestHash(a) === draftManifestHash(b);

/** 현재 페이지가 내려준 JSON만 읽는다. inline JavaScript를 실행하지 않는다. */
export function parseAutoeverDefaults(scripts, openingId) {
  require(
    Array.isArray(scripts) &&
      scripts.length <= 300 &&
      scripts.every((s) => typeof s === "string") &&
      scripts.reduce((n, s) => n + s.length, 0) <= 4_000_000,
  );
  const found = [],
    bindings = [],
    parts = [];
  let visited = 0;
  const walk = (value, depth = 0) => {
    require(++visited < 100000 && depth < 50);
    if (!value || typeof value !== "object") return;
    if (value.options?.defaultValues?.basicInformation)
      found.push(value.options.defaultValues);
    if (
      typeof value.latestSnapshotKey === "string" &&
      Number.isSafeInteger(value.openingId) &&
      Number.isSafeInteger(value.workspaceId)
    )
      bindings.push(value);
    for (const child of Object.values(value)) walk(child, depth + 1);
  };
  for (const script of scripts) {
    const match = /^self\.__next_f\.push\((\[[\s\S]*\])\);?$/.exec(
      script.trim(),
    );
    if (!match) continue;
    let part;
    try {
      part = JSON.parse(match[1]);
    } catch {
      throw new Error("PC_DRAFT_FORM_UNSUPPORTED");
    }
    if (part[0] !== 1 || typeof part[1] !== "string") continue;
    parts.push(part[1]);
  }
  for (const line of parts.join("").split("\n")) {
    const row = /^[a-f0-9]+:([\[{][\s\S]*)$/.exec(line);
    if (!row) continue;
    let value;
    try {
      value = JSON.parse(row[1]);
    } catch {
      continue;
    }
    walk(value);
  }
  require(found.length === 1);
  const result = structuredClone(found[0]);
  if (result.version === undefined && result.temporaryResumeId === null) {
    require(
      openingId &&
        bindings.length === 1 &&
        String(bindings[0].openingId) === openingId,
    );
    result.applicationFormSnapshotKey = bindings[0].latestSnapshotKey;
  } else require(result.version === "V4");
  require(typeof result.applicationFormSnapshotKey === "string");
  return result;
}

export async function readAutoeverDefaults(page) {
  require(
    /^https:\/\/career\.hyundai-autoever\.com\/ko\/o\/[1-9][0-9]*\/apply$/.test(
      page.url(),
    ),
  );
  return parseAutoeverDefaults(
    await page.locator("script:not([src])").allTextContents(),
    new URL(page.url()).pathname.split("/")[3],
  );
}

/** 서버의 저장용 배열과 초기화용 객체를 같은 표현으로 맞춘다. 원문 문자열은 바꾸지 않는다. */
export function normalizeAutoeverData(source) {
  const copy = structuredClone(source);
  for (const key of [
    "id",
    "version",
    "temporaryResumeId",
    "applicationFormSnapshotKey",
    "termAgreements",
  ])
    delete copy[key];
  const walk = (value) => {
    if (!value || typeof value !== "object") return;
    if (Object.hasOwn(value, "customAttributeAnswers")) {
      const attributes = value.customAttributeAnswers,
        result = {};
      for (const [key, item] of Object.entries(attributes || {})) {
        require(item && typeof item === "object" && !Array.isArray(item));
        const id = String(item.applicationFormAttributeId);
        require(
          /^[1-9][0-9]{0,12}$/.test(id) &&
            !Object.hasOwn(result, id) &&
            (Array.isArray(attributes) || key === id),
        );
        const next = { ...item };
        delete next.id;
        result[id] = next;
      }
      value.customAttributeAnswers = result;
    }
    for (const child of Object.values(value)) walk(child);
  };
  walk(copy);
  return copy;
}

function fieldValue(data, field) {
  if (field.kind === "TEXT") {
    const item =
      data.additionalQuestion?.customAttributeAnswers?.[field.sequence];
    require(item == null || item.type === "CUSTOM_LONG_ANSWER");
    const text = item?.text ?? "";
    require(typeof text === "string");
    return text;
  }
  const file = data.applicationDocument?.[field.slot]?.file ?? null;
  if (file !== null)
    require(
      Object.keys(file).sort().join() ===
        "fileSize,fileToken,originalFileName" &&
        typeof file.fileToken === "string" &&
        file.fileToken.length > 0 &&
        file.fileToken.length < 5000 &&
        typeof file.originalFileName === "string" &&
        file.originalFileName.length < 500 &&
        Number.isSafeInteger(file.fileSize) &&
        file.fileSize > 0 &&
        file.fileSize <= 10485760,
    );
  return file;
}

function fixedData(data, fields) {
  const value = structuredClone(data);
  for (const field of fields) {
    if (field.kind === "TEXT") {
      value.additionalQuestion ??= {};
      value.additionalQuestion.customAttributeAnswers ??= {};
      delete value.additionalQuestion.customAttributeAnswers[field.sequence];
    } else {
      value.applicationDocument ??= {};
      delete value.applicationDocument[field.slot];
    }
  }
  // 새 지원서는 비어 있는 학교/활동 행을 기본값으로 내려주고 저장 때 제거한다.
  // 실제 값은 하나라도 있으면 보존한다. 빈 전공 행의 서버 기본 enum만 좁게 처리한다.
  for (const key of ["universities", "graduateSchools"]) {
    const rows = value.educationalBackground?.[key];
    if (Array.isArray(rows))
      value.educationalBackground[key] = rows.map((row) => {
        const next = structuredClone(row),
          majors = next?.majors;
        if (Array.isArray(majors))
          next.majors = majors.map((major) => {
            const other = { ...major };
            delete other.majorClassification;
            return major.majorClassification === "MAJOR" &&
              emptyData(other) === undefined
              ? {}
              : major;
          });
        return next;
      });
  }
  return emptyData(value) ?? {};
}

function emptyData(value) {
  if (value === null || value === undefined || value === "") return undefined;
  if (Array.isArray(value)) {
    const items = value.map(emptyData).filter((v) => v !== undefined);
    return items.length ? items : undefined;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value)
      .map(([k, v]) => [k, emptyData(v)])
      .filter(([, v]) => v !== undefined);
    return entries.length ? Object.fromEntries(entries) : undefined;
  }
  return value;
}

function manifest(defaults, protocol, fields) {
  const data = normalizeAutoeverData(defaults);
  return {
    principalSha256: draftManifestHash(emptyData(data.basicInformation)),
    targetSha256: draftManifestHash([
      adapterId,
      protocol.openingId,
      protocol.openingId,
    ]),
    formSha256: draftManifestHash([
      defaults.applicationFormSnapshotKey,
      fixedData(data, fields),
    ]),
    state: "draft",
    fields: fields
      .map((field) => {
        const value = fieldValue(data, field);
        return field.kind === "TEXT"
          ? { key: field.key, kind: "TEXT", sha256: sha(value) }
          : {
              key: field.key,
              kind: "FILE_REFERENCE",
              sha256: draftManifestHash(value),
              size: value?.fileSize ?? 0,
            };
      })
      .sort((a, b) => a.key.localeCompare(b.key)),
  };
}

/** 실제 DOM 이름과 승인 영수증을 실제 저장 요청에 연결한다. 임의 필드/동의 변경은 거절한다. */
export async function buildAutoeverDraftPlan({
  page,
  protocol,
  before,
  body,
  snapshot,
  receipts,
  uploadedReference,
}) {
  require(
    page.url() === protocol.pageUrl &&
      Buffer.isBuffer(body) &&
      body.length <= 2_000_000,
  );
  let request;
  try {
    request = JSON.parse(body.toString());
  } catch {
    throw new Error("PC_DRAFT_REQUEST_INVALID");
  }
  require(Array.isArray(request) && request.length === 2);
  const [bound, form] = request;
  require(
    bound &&
      Object.keys(bound).sort().join() ===
        "latestSnapshotKey,openingId,temporaryResumeId,workspaceId" &&
      String(bound.openingId) === protocol.openingId &&
      bound.latestSnapshotKey === before.applicationFormSnapshotKey &&
      bound.temporaryResumeId === (before.temporaryResumeId ?? null) &&
      Number.isSafeInteger(bound.workspaceId) &&
      bound.workspaceId > 0,
  );
  require(form && typeof form === "object" && !Array.isArray(form));
  const terms = form.termAgreements;
  require(
    terms &&
      Object.keys(terms).sort().join() === "customTerms,personalRequiredTerm" &&
      Array.isArray(terms.customTerms),
  );
  require(
    [...terms.customTerms, terms.personalRequiredTerm].every(
      (t) =>
        t &&
        Object.keys(t).sort().join() === "id,isAgree" &&
        t.isAgree === false &&
        Number.isSafeInteger(t.id),
    ),
  );
  require(before.termAgreements == null ||
    jsonEqual(before.termAgreements, terms), "PC_DRAFT_UNAPPROVED_CHANGE");
  require(receipts.length > 0 && receipts.length <= 30);
  const fields = [],
    questions = [],
    normalized = normalizeAutoeverData(form);
  for (const receipt of receipts) {
    require(
      receipt.inputVerified === true &&
        receipt.persisted === false &&
        receipt.submissionAuthorized === false &&
        /^[a-f0-9]{64}$/.test(receipt.sha256),
    );
    const target = snapshot.targets.get(receipt.fieldRef);
    require(target);
    const meta = target.field;
    if (meta.kind === "TEXT") {
      const name = await target.handle.getAttribute("name"),
        match =
          /^additionalQuestion\.customAttributeAnswers\.([1-9][0-9]{0,12})$/.exec(
            name || "",
          );
      require(match && target.meta.tag === "textarea");
      const field = {
        key: "question-" + match[1],
        sequence: match[1],
        kind: "TEXT",
      };
      const value = fieldValue(normalized, field);
      require(sha(value) === receipt.sha256 &&
        value === target.state.value, "PC_DRAFT_INPUT_NOT_READY");
      require(
        !value.includes("\r") &&
          (meta.maxLength == null || value.length <= meta.maxLength),
      );
      fields.push(field);
      questions.push({
        key: field.key,
        label: meta.label,
        minLength: null,
        maxLength: meta.maxLength,
      });
    } else {
      require(
        meta.kind === "FILE" &&
          ["RESUME", "COVER_LETTER"].includes(meta.filePurpose),
      );
      const slot = meta.filePurpose === "RESUME" ? "resume" : "portfolio";
      const field = {
        key: "file-" + (slot === "resume" ? "resume" : "cover-letter"),
        kind: "FILE_REFERENCE",
        slot,
      };
      const proof = uploadedReference(receipt.sha256),
        value = fieldValue(normalized, field);
      require(proof &&
        value &&
        value.fileToken === proof.token &&
        value.originalFileName === proof.name &&
        value.fileSize === proof.size, "PC_DRAFT_UPLOAD_REFERENCE_MISMATCH");
      fields.push(field);
      questions.push({
        key: field.key,
        label: meta.label,
        minLength: null,
        maxLength: null,
        kind: "FILE_REFERENCE",
        purpose: meta.filePurpose,
        sourceSha256: receipt.sha256,
        referenceSha256: draftManifestHash(value),
        size: value.fileSize,
      });
    }
  }
  require(new Set(fields.map((f) => f.key)).size === fields.length);
  const previous = normalizeAutoeverData(before);
  require(jsonEqual(
    fixedData(previous, fields),
    fixedData(normalized, fields),
  ), "PC_DRAFT_UNAPPROVED_CHANGE");
  const afterDefaults = {
    ...form,
    applicationFormSnapshotKey: before.applicationFormSnapshotKey,
  };
  return {
    adapterId,
    sectorId: protocol.openingId,
    before: manifest(before, protocol, fields),
    after: manifest(afterDefaults, protocol, fields),
    questions,
    // 아래 정보는 앱 main 메모리에서만 유지하며 중앙 API에 보내지 않는다.
    private: { page, protocol, fields, body: Buffer.from(body) },
  };
}

export function createAutoeverDraftAdapter({
  plan,
  openSession,
  checkApproval,
}) {
  let attempted = false;
  return {
    id: adapterId,
    async openReadback({ signal }) {
      const session = await openSession({
        applicationUrl: plan.private.protocol.pageUrl,
        signal,
      });
      return {
        identity: session.page.context(),
        close: () => session.close(),
        read: async () =>
          manifest(
            await readAutoeverDefaults(session.page),
            plan.private.protocol,
            plan.private.fields,
          ),
      };
    },
    async writeOnce({ approval }) {
      require(!attempted &&
        jsonEqual(approval.before, plan.before) &&
        jsonEqual(approval.after, plan.after), "PC_DRAFT_APPROVAL_CHANGED");
      attempted = true;
      await checkApproval();
      return executeAutoeverDraftWrite(
        plan.private.page,
        plan.private.protocol,
        plan.private.body,
        checkApproval,
      );
    },
  };
}
