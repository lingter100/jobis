import type { Page } from "playwright";
import { Failure } from "./security.ts";
import { readLgFormMetadata } from "./lg-form-metadata.ts";

async function previewHash(text: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))),
    b => b.toString(16).padStart(2, "0")).join("");
}

export const LG_DETAIL = "/rmk/job/retrieveJobNoticesDetail";
export const LG_PREVIEW = "/rmk/aplc/retrieveIntroducesPreview";
export function lgNotice(url: string): string {
  const u = new URL(url);
  if (u.origin !== "https://careers.lg.com" || u.username || u.password || u.hash
      || u.pathname !== "/apply/detail" || [...u.searchParams.keys()].join() !== "id"
      || !/^[1-9][0-9]{0,9}$/.test(u.searchParams.get("id") || "")) throw new Failure("LG_TARGET_INVALID");
  return u.searchParams.get("id")!;
}
export type Question = { order: number; text: string; start: number; end: number };
/** 번호가 1부터 연속인 공식 미리보기만 분리한다. 근거 위치는 Unicode code point다. */
export function splitPreview(text: string): Question[] {
  const matches = [...text.matchAll(/(?:^|\n)[ \t]*([1-9][0-9]*)[.)][ \t]+/g)];
  if (!matches.length || text.slice(0, matches[0].index).trim()
      || matches.some((m, i) => Number(m[1]) !== i + 1)) return [];
  const questions = matches.map((m, i) => {
    const begin = m.index! + m[0].length, limit = matches[i + 1]?.index ?? text.length;
    const body = text.slice(begin, limit), value = body.trim();
    const start = begin + body.indexOf(value);
    return { order: i + 1, text: value, start: [...text.slice(0, start)].length,
      end: [...text.slice(0, start + value.length)].length };
  });
  return questions.some(q => !q.text) ? [] : questions;
}
export type Sector = { id: string; organization: string; job: string; location: string };
export function officialSectors(response: any, notice: string): Sector[] {
  const detail = response?.data?.jobNoticesDetail;
  if (response?.status !== "S" || String(detail?.jobNoticesDetail?.jobNoticeId) !== notice
      || !Array.isArray(detail?.recList) || !detail.recList.length || detail.recList.length > 100)
    throw new Failure("LG_SECTORS_UNAVAILABLE", 422);
  const seen = new Set<string>();
  return detail.recList.map((row: any) => {
    const id = String(row.recSectorId);
    if (String(row.jobNoticeId) !== notice || !/^[1-9][0-9]{0,9}$/.test(id) || seen.has(id))
      throw new Failure("LG_SECTORS_INVALID", 422);
    seen.add(id);
    const value = (v: unknown) => { if (v == null) return "";
      if (typeof v !== "string" || v.length > 2000) throw new Failure("LG_SECTORS_INVALID", 422); return v; };
    return { id, organization: value(row.orgName), job: value(row.jobGroupName), location: value(row.locationName) };
  });
}
export type SectorResult = Sector & { status: "observed" | "unparsed" | "unavailable" | "needs_auth" | "failed";
  reason: string | null; previewText: string; previewSha256: string; questions: Question[] };
export async function previewResult(sector: Sector, response: any, notice: string): Promise<SectorResult> {
  const empty = { ...sector, previewText: "", previewSha256: await previewHash(""), questions: [] };
  if (response?.status !== "S") {
    if (response?.msgCd === "NO_SESSION_DATA") return { ...empty, status: "needs_auth", reason: "LOGIN_REQUIRED" };
    if (response?.msgCd === "INF_NODATA") return { ...empty, status: "unavailable", reason: "PREVIEW_NOT_AVAILABLE" };
    return { ...empty, status: "failed", reason: "PREVIEW_REQUEST_FAILED" };
  }
  const data = response.data;
  if (String(data?.jobNoticeId) !== notice || String(data?.recSectorId) !== sector.id
      || typeof data?.introducePreviewText !== "string" || data.introducePreviewText.length > 100_000)
    return { ...empty, status: "failed", reason: "PREVIEW_TARGET_MISMATCH" };
  const text = data.introducePreviewText;
  if (!text.trim()) return { ...empty, status: "unavailable", reason: "EMPTY_PREVIEW_NOT_PROOF_OF_ABSENCE" };
  const questions = splitPreview(text);
  return { ...sector, status: questions.length ? "observed" : "unparsed",
    reason: questions.length ? null : "PREVIEW_FORMAT_UNRECOGNIZED", previewText: text,
    previewSha256: await previewHash(text), questions };
}
export async function lgRead(page: Page, endpoint: string, body: Record<string, string>) {
  if (![LG_DETAIL, LG_PREVIEW].includes(endpoint) || new URL(page.url()).origin !== "https://careers.lg.com")
    throw new Failure("LG_READ_NOT_ALLOWED");
  return page.evaluate(async ({ endpoint, body }) => {
    const r = await fetch("https://api.careers.lg.com" + endpoint, { method: "POST", credentials: "include",
      redirect: "error", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw new Error("LG_READ_FAILED");
    const text = await r.text(); if (text.length > 2_000_000) throw new Error("LG_RESPONSE_TOO_LARGE");
    return JSON.parse(text);
  }, { endpoint, body });
}
export async function collectLgQuestions(page: Page, applicationUrl: string, requestId: string) {
  const noticeId = lgNotice(applicationUrl), started = Date.now();
  const sectors = officialSectors(await lgRead(page, LG_DETAIL, { jobNoticeId: noticeId }), noticeId);
  const results: SectorResult[] = [];
  for (const sector of sectors) {
    if (Date.now() - started > 180_000) throw new Failure("LG_COLLECTION_TIMEOUT", 504);
    if (results.some(r => r.status === "needs_auth")) {
      results.push(await previewResult(sector, { msgCd: "NO_SESSION_DATA" }, noticeId)); continue;
    }
    const r = await lgRead(page, LG_PREVIEW, { jobNoticeId: noticeId, recSectorId: sector.id })
      .catch(() => ({ status: "E" }));
    results.push(await previewResult(sector, r, noticeId));
    if (JSON.stringify(results).length > 900_000) throw new Failure("LG_COLLECTION_TOO_LARGE", 413);
    // 사이트 요청은 순차 처리한다. 실패 재시도 폭주나 동시 분야 조회를 하지 않는다.
    if (sectors.length > 1) await new Promise(resolve => setTimeout(resolve, 250));
  }
  // 수집 도중 공식 분야가 바뀌었으면 한 묶음으로 저장하지 않는다.
  const after = officialSectors(await lgRead(page, LG_DETAIL, { jobNoticeId: noticeId }), noticeId);
  if (JSON.stringify(sectors) !== JSON.stringify(after)) throw new Failure("LG_SECTORS_CHANGED", 409);
  const formMetadata = await readLgFormMetadata(page, noticeId, sectors.map(s => s.id));
  const collection = { contractVersion: "lg-question-collection.v2", requestId, noticeId, applicationUrl,
    observedAt: new Date().toISOString(), durationMs: Date.now() - started,
    coverage: "sector_previews_and_available_form_metadata", sectors: results, formMetadata };
  if (JSON.stringify(collection).length > 900_000) throw new Failure("LG_COLLECTION_TOO_LARGE", 413);
  return collection;
}
