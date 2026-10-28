import type { Page } from "playwright";
import { collectLgQuestions, lgNotice } from "./lg-questions.ts";
import { lgAuthentication, type LgAuthentication } from "./lg-form-metadata.ts";
import { Failure } from "./security.ts";

export type QuestionTask = { requestId: string; applicationUrl: string; includeAuthenticated: boolean };
export interface QuestionAdapter {
  id: string;
  startUrl: string;
  loginUrl: string;
  target(url: string): string;
  authentication(page: Page): Promise<LgAuthentication>;
  collect(page: Page, url: string, request: string): Promise<unknown>;
  needsLogin(result: unknown, includeAuthenticated: boolean): boolean;
}
/** 등록한 사이트의 고정 읽기 구현만 실행한다. 모델 출력/중앙 입력을 코드로 실행하지 않는다. */
export const lgQuestionAdapter: QuestionAdapter = {
  id: "lg-careers.v1", startUrl: "https://careers.lg.com/", loginUrl: "https://careers.lg.com/login",
  target: lgNotice, authentication: lgAuthentication, collect: collectLgQuestions,
  needsLogin(value, includeAuthenticated) {
    const result = value as Awaited<ReturnType<typeof collectLgQuestions>>;
    return result.sectors.some(s => s.status === "needs_auth")
      || (includeAuthenticated && result.formMetadata.status === "needs_auth");
  },
};
export function questionAdapter(id: string, url: string, adapters: readonly QuestionAdapter[] = [lgQuestionAdapter]) {
  const adapter = adapters.find(a => a.id === id);
  if (!adapter) throw new Failure("PC_SITE_UNSUPPORTED");
  adapter.target(url);return adapter;
}
export async function runQuestionTask(page: Page, adapter: QuestionAdapter, task: QuestionTask,
    state: (value: "running" | "waiting_auth") => Promise<void>, signal: AbortSignal,
    openLogin?: () => Promise<{page: Page; resume: () => Promise<Page>}>) {
  const check = () => { if (signal.aborted) throw new Failure("PC_JOB_CANCELLED"); };
  check();adapter.target(task.applicationUrl);
  let result = await adapter.collect(page, task.applicationUrl, task.requestId);check();
  if (!adapter.needsLogin(result, task.includeAuthenticated)) return result;
  await state("waiting_auth");
  const login = openLogin ? await openLogin() : {page, resume: async () => page};
  await login.page.goto(adapter.loginUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });
  await login.page.bringToFront();
  for (let i = 0; i < 60; i++) {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => { signal.removeEventListener("abort", stop);resolve(); }, 5000);
      const stop = () => { clearTimeout(timer);signal.removeEventListener("abort", stop);reject(new Failure("PC_JOB_CANCELLED")); };
      signal.addEventListener("abort", stop, { once: true });if (signal.aborted) stop();
    });check();
    if (login.page.isClosed()) throw new Failure("PC_LOGIN_EXPIRED");
    if (await adapter.authentication(login.page) === "authenticated") {
      const resumed = await login.resume();check();
      await state("running");result = await adapter.collect(resumed, task.applicationUrl, task.requestId);check();return result;
    }
  }
  throw new Failure("PC_LOGIN_EXPIRED");
}
