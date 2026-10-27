import type { BrowserContext, Page } from "playwright";
import { collectLgQuestions, lgNotice } from "./lg-questions.ts";
import { lgAuthentication } from "./lg-form-metadata.ts";
import { Failure } from "./security.ts";

/** 전용 Jobis 주 프레임에만 노출한다. 임의 코드·경로·쿠키·브라우저 명령을 받지 않는다. */
export function trustedBridgeSource(source: { page: Page; frame: any }, web: Page, origin: string) {
  return source.page === web && source.frame === web.mainFrame() && new URL(source.frame.url()).origin === origin;
}
export async function attachQuestionBridge(web: Page, siteContext: BrowserContext, origin: string) {
  let active = false;
  let lg: Page | undefined;
  let owner: string | undefined;
  let invalidated = false;
  await web.exposeBinding("jobisQuestionCollector", async (source, request: any) => {
    if (!trustedBridgeSource(source, web, origin)) throw new Failure("LOCAL_ORIGIN_REJECTED", 403);
    if (invalidated) throw new Failure("LOCAL_ACCOUNT_CHANGED_RESTART", 403);
    if (active) throw new Failure("LOCAL_COLLECTOR_BUSY", 409);
    if (!request || !["applicationUrl,requestId", "applicationUrl,includeAuthenticated,requestId"].includes(Object.keys(request).sort().join())
        || ("includeAuthenticated" in request && typeof request.includeAuthenticated !== "boolean")
        || typeof request.requestId !== "string" || !/^[a-f0-9-]{36}$/.test(request.requestId))
      throw new Failure("LOCAL_REQUEST_INVALID");
    lgNotice(request.applicationUrl);
    active = true;
    try {
      const currentOwner = await web.evaluate(async () => {
        const r = await fetch("/api/v1/auth/me", { credentials: "include", cache: "no-store" });
        if (!r.ok) return null;
        const member = await r.json();
        return member.id == null ? null : String(member.id);
      });
      if (!currentOwner) throw new Failure("JOBIS_LOGIN_REQUIRED", 401);
      if (owner && owner !== currentOwner) {
        invalidated = true;
        if (lg && !lg.isClosed()) await lg.close();
        throw new Failure("LOCAL_ACCOUNT_CHANGED_RESTART", 403);
      }
      owner = currentOwner;
      if (!lg || lg.isClosed()) {
        lg = await siteContext.newPage();
        await lg.goto("https://careers.lg.com/", { waitUntil: "domcontentloaded", timeout: 30_000 });
      }
      let result = await collectLgQuestions(lg, request.applicationUrl, request.requestId);
      const blockedSector = result.sectors.find(s => s.status === "needs_auth");
      if (blockedSector || (request.includeAuthenticated === true && result.formMetadata.status === "needs_auth")) {
        await lg.goto("https://careers.lg.com/login", { waitUntil: "domcontentloaded", timeout: 30_000 });
        await lg.bringToFront();
        // 로그인만 사용자가 한다. 완료 여부를 읽기 요청으로 확인한 뒤 분야 수집을 자동 재개한다.
        for (let attempt = 0; attempt < 30 && !lg.isClosed() && !web.isClosed(); attempt++) {
          await new Promise(resolve => setTimeout(resolve, 10_000));
          // 공개 문항 조회 성공은 로그인 증거가 아니다. 회원 값 없이 인증 여부만 확인한다.
          if (await lgAuthentication(lg) === "authenticated") {
            result = await collectLgQuestions(lg, request.applicationUrl, request.requestId); break;
          }
        }
      }
      const sameOwner = await web.evaluate(async () => {
        const r = await fetch("/api/v1/auth/me", { credentials: "include", cache: "no-store" });
        return r.ok ? String((await r.json()).id) : null;
      });
      if (sameOwner !== owner) {
        invalidated = true;
        if (lg && !lg.isClosed()) await lg.close();
        throw new Failure("LOCAL_ACCOUNT_CHANGED_RESTART", 403);
      }
      if (!web.isClosed()) await web.bringToFront();
      return result;
    } catch (error) {
      // Playwright 오류의 페이지 본문·네트워크 상세를 웹으로 전달하지 않는다.
      if (error instanceof Failure) throw error;
      throw new Failure("LOCAL_COLLECTION_FAILED", 502);
    } finally { active = false; }
  });
}
