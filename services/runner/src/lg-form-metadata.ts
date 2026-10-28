import type { Page } from "playwright";
import { Failure } from "./security.ts";

export const LG_AUTH = "/loginUserInfo";
export const LG_FORM = "/rmk/aplc/retrieveApplicantFormIntroduces";
export type LgAuthentication = "authenticated" | "anonymous" | "unavailable";
export type FormQuestion = { noticeId: string; sectorId: string; sequence: number;
  title: string; text: string; guide: string; minLength: number | null; maxLength: number | null; required: null };
export type FormMetadata = { authentication: LgAuthentication;
  status: "observed" | "needs_auth" | "unavailable" | "failed"; reason: string | null;
  lengthPolicy: "lg-textarea-utf16-lf.v1"; sourceText: string; sourceSha256: string; questions: FormQuestion[] };

/** 답변 value·회원 정보는 브라우저 밖으로 반환하지 않는다. 허용한 조회 두 개만 사용한다. */
async function metadataRead(page: Page, endpoint: string, noticeId?: string) {
  if (![LG_AUTH, LG_FORM].includes(endpoint) || new URL(page.url()).origin !== "https://careers.lg.com")
    throw new Failure("LG_READ_NOT_ALLOWED");
  return page.evaluate(async ({ endpoint, noticeId, authPath }) => {
    const r = await fetch("https://api.careers.lg.com" + endpoint, { method: "POST", credentials: "include",
      redirect: "error", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(noticeId ? { jobNoticeId: noticeId } : {}), signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw new Error("LG_METADATA_READ_FAILED");
    const text = await r.text(); if (text.length > 2_000_000) throw new Error("LG_RESPONSE_TOO_LARGE");
    const value = JSON.parse(text);
    if (endpoint === authPath) return { authenticated: value.status === "S" && value.msgCd === "SUCCESS" && value.data != null,
      anonymous: value.status === "S" && value.msgCd === "FAIL" && value.data == null };
    const fields = ["jobNoticeId", "recSectorId", "introduceSeq", "questionType", "questionText", "guideText", "minLength", "maxLength"];
    return { status: value.status, msgCd: value.msgCd,
      data: Array.isArray(value.data) && value.data.length <= 1000
        ? value.data.map((row: any) => Object.fromEntries(fields.map(key => [key, row?.[key] ?? null]))) : null };
  }, { endpoint, noticeId, authPath: LG_AUTH });
}
export async function lgAuthentication(page: Page): Promise<LgAuthentication> {
  try { const r = await metadataRead(page, LG_AUTH);
    return r.authenticated ? "authenticated" : r.anonymous ? "anonymous" : "unavailable";
  } catch { return "unavailable"; }
}
async function hash(value: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))),
    b => b.toString(16).padStart(2, "0")).join("");
}
export async function formMetadataResult(authentication: LgAuthentication, response: any,
    notice: string, sectorIds: string[]): Promise<FormMetadata> {
  const empty = { authentication, lengthPolicy: "lg-textarea-utf16-lf.v1" as const,
    sourceText: "[]", sourceSha256: await hash("[]"), questions: [] };
  if (authentication === "anonymous" || response?.msgCd === "NO_SESSION_DATA")
    return { ...empty, authentication: "anonymous", status: "needs_auth", reason: "LOGIN_REQUIRED" };
  if (authentication === "unavailable") return { ...empty, status: "failed", reason: "LOGIN_STATE_UNAVAILABLE" };
  if (response?.msgCd === "INF_NODATA" || (response?.status === "S" && Array.isArray(response.data) && !response.data.length))
    return { ...empty, status: "unavailable", reason: "EMPTY_FORM_NOT_PROOF_OF_ABSENCE" };
  if (response?.status !== "S" || !Array.isArray(response.data) || response.data.length > 1000)
    return { ...empty, status: "failed", reason: "FORM_REQUEST_FAILED" };
  try {
    const seen = new Set<string>();
    const text = (v: unknown, required: boolean, max: number) => {
      if (v == null && !required) return "";
      if (typeof v !== "string" || (required && !v.trim()) || v.length > max) throw new Error(); return v;
    };
    const bound = (v: unknown) => { if (v == null) return null;
      if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 100_000) throw new Error(); return v; };
    const questions: FormQuestion[] = response.data.map((row: any) => {
      const noticeId = String(row.jobNoticeId), sectorId = String(row.recSectorId), sequence = row.introduceSeq;
      const key = sectorId + ":" + sequence;
      if (noticeId !== notice || !sectorIds.includes(sectorId) || !Number.isInteger(sequence)
          || sequence < 1 || sequence > 1000 || seen.has(key)) throw new Error();
      seen.add(key);
      const minLength = bound(row.minLength), maxLength = bound(row.maxLength);
      if (minLength != null && maxLength != null && minLength > maxLength) throw new Error();
      return { noticeId, sectorId, sequence, title: text(row.questionType, false, 2000),
        text: text(row.questionText, true, 100_000), guide: text(row.guideText, false, 10_000), minLength, maxLength, required: null };
    });
    // 이는 허용 필드만 투영한 JSON의 해시다. 개인 답변을 포함한 원본 응답 해시라고 주장하지 않는다.
    const sourceText = JSON.stringify(questions);
    if (sourceText.length > 500_000) throw new Error();
    return { ...empty, status: "observed", reason: null, questions, sourceText, sourceSha256: await hash(sourceText) };
  } catch { return { ...empty, status: "failed", reason: "FORM_TARGET_OR_SCHEMA_MISMATCH" }; }
}
export async function readLgFormMetadata(page: Page, notice: string, sectorIds: string[]) {
  const authentication = await lgAuthentication(page);
  const response = authentication === "authenticated"
    ? await metadataRead(page, LG_FORM, notice).catch(() => ({ status: "E" })) : null;
  return formMetadataResult(authentication, response, notice, sectorIds);
}
