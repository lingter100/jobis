import { createHash } from "node:crypto";
import { AgentError } from "./agent-client.mjs";
import { canonicalDraftManifest } from "./draft-save-runner.mjs";
import { lgNotice } from "../../../services/runner/src/lg-questions.ts";
import { formMetadataResult } from "../../../services/runner/src/lg-form-metadata.ts";

const hash = (value) => createHash("sha256").update(value).digest("hex");
const require = (ok, code = "PC_DRAFT_FORM_UNSUPPORTED") => {
  if (!ok) throw new AgentError(code);
};
const id = "lg-introduces.v1";

/** LG 자기소개서 탭 전용. 이력·사진·증빙 저장을 지원한다고 확대하지 않는다. */
export function createLgDraftAdapter({
  applicationUrl,
  sectorId,
  answers,
  openSession,
  checkApproval,
}) {
  return lgDraftAdapter(
    { applicationUrl, sectorId, answers, openSession, checkApproval },
    false,
  );
}

/** 원문 없이 현재 선택 직무·문항·저장본 해시만 준비한다. 쓰기 기능은 반환하지 않는다. */
export async function inspectLgDraft({
  applicationUrl,
  sectorId,
  openSession,
  signal,
}) {
  const adapter = lgDraftAdapter(
    {
      applicationUrl,
      sectorId,
      answers: [],
      openSession,
      checkApproval: async () => {},
    },
    true,
  );
  return adapter.inspectOnly({ signal });
}

function lgDraftAdapter(
  { applicationUrl, sectorId, answers, openSession, checkApproval },
  inspectionOnly,
) {
  const noticeId = lgNotice(applicationUrl);
  require(
    (inspectionOnly && sectorId === undefined) ||
      (typeof sectorId === "string" && /^[1-9][0-9]{0,9}$/.test(sectorId)),
  );
  require(
    Array.isArray(answers) &&
      (inspectionOnly || answers.length > 0) &&
      answers.length <= 30,
  );
  const approved = answers
    .map((answer) => {
      require(
        Object.keys(answer).sort().join() === "sequence,value" &&
          Number.isInteger(answer.sequence) &&
          answer.sequence > 0 &&
          answer.sequence <= 1000 &&
          typeof answer.value === "string" &&
          answer.value.isWellFormed() &&
          answer.value.trim().length > 0 &&
          !answer.value.includes("\r") &&
          answer.value.length <= 100000,
      );
      return Object.freeze({ sequence: answer.sequence, value: answer.value });
    })
    .sort((a, b) => a.sequence - b.sequence);
  require(new Set(approved.map((a) => a.sequence)).size === approved.length);
  require(
    typeof openSession === "function" && typeof checkApproval === "function",
  );
  const contexts = new WeakSet();
  const open = async (signal) => {
    signal?.throwIfAborted();
    const session = await openSession({ applicationUrl, signal });
    try {
      const context = session.page.context();
      require(!contexts.has(context), "PC_DRAFT_READ_CONTEXT_REUSED");
      contexts.add(context);
      require(new URL(session.page.url()).origin ===
        "https://careers.lg.com", "PC_DRAFT_LOGIN_REQUIRED");
      return session;
    } catch (error) {
      await session.close();
      throw error;
    }
  };
  const inspect = async (page, signal) => {
    signal?.throwIfAborted();
    const value = await page
      .evaluate(
        async ({ noticeId, sectorId }) => {
          const digest = async (text) =>
            Array.from(
              new Uint8Array(
                await crypto.subtle.digest(
                  "SHA-256",
                  new TextEncoder().encode(text),
                ),
              ),
              (b) => b.toString(16).padStart(2, "0"),
            ).join("");
          const read = async (path, body) => {
            const response = await fetch("https://api.careers.lg.com" + path, {
              method: "POST",
              credentials: "include",
              redirect: "error",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
              signal: AbortSignal.timeout(15000),
            });
            if (!response.ok) throw new Error("PC_DRAFT_READBACK_UNAVAILABLE");
            const text = await response.text();
            if (text.length > 2000000)
              throw new Error("PC_DRAFT_RESPONSE_TOO_LARGE");
            return JSON.parse(text);
          };
          const auth = await read("/loginUserInfo", {}),
            principal = auth.data?.applicantId;
          if (
            auth.status !== "S" ||
            auth.msgCd !== "SUCCESS" ||
            principal == null ||
            !String(principal).trim() ||
            String(principal).length > 200
          )
            return { error: "PC_DRAFT_LOGIN_REQUIRED" };
          const basic = await read("/rmk/aplc/retrieveApplicantFormBasicInfo", {
              jobNoticeId: noticeId,
            }),
            info = basic.data?.rmkPersonalInfo;
          if (
            basic.status !== "S" ||
            String(info?.jobNoticeId) !== noticeId ||
            String(info?.applicantId) !== String(principal) ||
            info?.resumeStatus !== "TEMP_SAVE" ||
            info?.applyConfirmDate ||
            !Array.isArray(basic.data?.rmkDesireJob) ||
            (sectorId != null &&
              !basic.data.rmkDesireJob.some(
                (row) => String(row.recSectorId) === sectorId,
              ))
          )
            return { error: "PC_DRAFT_NOT_EDITABLE" };
          const sectors = [
            ...new Set(
              basic.data.rmkDesireJob.map((row) => String(row.recSectorId)),
            ),
          ];
          if (sectorId == null && sectors.length !== 1)
            return { error: "PC_DRAFT_SECTOR_SELECTION_REQUIRED" };
          const selectedSector = sectorId ?? sectors[0];
          const form = await read("/rmk/aplc/retrieveApplicantFormIntroduces", {
            jobNoticeId: noticeId,
          });
          if (
            form.status !== "S" ||
            !Array.isArray(form.data) ||
            form.data.length < 1 ||
            form.data.length > 30
          )
            return { error: "PC_DRAFT_FORM_UNSUPPORTED" };
          const keys = [
            "jobNoticeId",
            "recSectorId",
            "introduceSeq",
            "questionType",
            "questionText",
            "guideText",
            "minLength",
            "maxLength",
          ];
          const fields = [];
          for (const row of form.data) {
            if (
              row.value != null &&
              (typeof row.value !== "string" ||
                !row.value.isWellFormed() ||
                row.value.length > 100000)
            )
              return { error: "PC_DRAFT_FORM_UNSUPPORTED" };
            fields.push({
              key: "question-" + row.introduceSeq,
              kind: "TEXT",
              sha256: await digest(row.value ?? ""),
            });
          }
          // 계정 식별자와 개인 답변은 브라우저 밖으로 내보내지 않는다.
          return {
            sectorId: selectedSector,
            principalSha256: await digest("lg-applicant:" + String(principal)),
            fields,
            form: {
              status: form.status,
              data: form.data
                .map((row) =>
                  Object.fromEntries(
                    keys.map((key) => [key, row[key] ?? null]),
                  ),
                )
                .sort((a, b) => a.introduceSeq - b.introduceSeq),
            },
          };
        },
        { noticeId, sectorId },
      )
      .catch(() => {
        throw new AgentError("PC_DRAFT_READBACK_UNAVAILABLE");
      });
    signal?.throwIfAborted();
    if (value.error) throw new AgentError(value.error);
    require(
      typeof value.sectorId === "string" &&
        /^[1-9][0-9]{0,9}$/.test(value.sectorId),
    );
    if (sectorId === undefined) sectorId = value.sectorId;
    require(sectorId === value.sectorId);
    const metadata = await formMetadataResult(
      "authenticated",
      value.form,
      noticeId,
      [sectorId],
    );
    require(
      metadata.status === "observed" &&
        (inspectionOnly || metadata.questions.length === approved.length),
    );
    for (let i = 0; i < approved.length; i++) {
      const q = metadata.questions[i],
        answer = approved[i];
      require(q.sequence === answer.sequence &&
        (q.minLength == null || answer.value.length >= q.minLength) &&
        (q.maxLength == null ||
          answer.value.length <=
            q.maxLength), "PC_DRAFT_ANSWER_LENGTH_OR_SCOPE_CHANGED");
    }
    const manifest = canonicalDraftManifest({
      principalSha256: value.principalSha256,
      targetSha256: hash(JSON.stringify([id, noticeId, sectorId])),
      formSha256: metadata.sourceSha256,
      state: "draft",
      fields: value.fields,
    });
    return {
      manifest,
      questions: metadata.questions.map((q) => ({
        key: "question-" + q.sequence,
        label: q.text,
        minLength: q.minLength,
        maxLength: q.maxLength,
      })),
    };
  };
  const desired = (before) =>
    canonicalDraftManifest({
      ...before,
      fields: approved.map((a) => ({
        key: "question-" + a.sequence,
        kind: "TEXT",
        sha256: hash(a.value),
      })),
    });
  const same = (a, b) =>
    JSON.stringify(canonicalDraftManifest(a)) ===
    JSON.stringify(canonicalDraftManifest(b));
  return {
    id,
    async inspectOnly({ signal } = {}) {
      require(inspectionOnly);
      const session = await open(signal);
      try {
        const value = await inspect(session.page, signal);
        return {
          adapterId: id,
          sectorId,
          before: value.manifest,
          questions: value.questions,
        };
      } finally {
        await session.close();
      }
    },
    async prepare({ signal } = {}) {
      require(!inspectionOnly);
      const session = await open(signal);
      try {
        const { manifest: before } = await inspect(session.page, signal);
        return { before, after: desired(before) };
      } finally {
        await session.close();
      }
    },
    async openReadback({ signal } = {}) {
      const session = await open(signal);
      return {
        identity: session.page.context(),
        read: async () => (await inspect(session.page, signal)).manifest,
        close: () => session.close(),
      };
    },
    async writeOnce({ approval, signal }) {
      require(!inspectionOnly);
      require(approval.adapterId === id, "PC_DRAFT_ADAPTER_MISMATCH");
      const session = await open(signal);
      try {
        const { manifest: current } = await inspect(session.page, signal),
          after = desired(current);
        require(same(after, approval.after), "PC_DRAFT_APPROVAL_INVALID");
        if (same(current, after)) return;
        require(same(
          current,
          approval.before,
        ), "PC_DRAFT_PRECONDITION_CHANGED");
        signal?.throwIfAborted();
        await checkApproval(approval);
        signal?.throwIfAborted();
        const body = JSON.stringify({
          introduceList: approved.map((a) => ({
            jobNoticeId: Number(noticeId),
            recSectorId: Number(sectorId),
            introduceSeq: a.sequence,
            value: a.value,
          })),
        });
        require(Buffer.byteLength(body) <=
          2000000, "PC_DRAFT_REQUEST_TOO_LARGE");
        await session.executeDraftWrite(
          {
            adapterId: id,
            pageOrigin: "https://careers.lg.com",
            bodySha256: hash(body),
            maxBytes: Buffer.byteLength(body),
            expiresAt: Math.min(
              Date.now() + 20000,
              Date.parse(approval.expiresAt),
            ),
          },
          body,
          () => checkApproval(approval),
        );
      } finally {
        await session.close();
      }
    },
  };
}
