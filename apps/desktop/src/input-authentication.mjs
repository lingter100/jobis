import { createHash, randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { AgentError } from "./agent-client.mjs";
import { inputSessionPolicy, scopedInputState } from "./input-site-session.mjs";

/** 인증 화면에서는 이메일 등 일반 자료처럼 보이는 칸도 관찰하지 않는다. 값을 읽지 않는다. */
export async function inputAuthenticationRequired(page, allowedOrigin) {
  const url = new URL(page.url());
  if (url.origin !== allowedOrigin)
    throw new AgentError("PC_INPUT_ORIGIN_CHANGED");
  const authPath =
    /(?:^|\/)(?:login|log-in|signin|sign-in|sign_in|auth|authentication|verify|verification)(?:[/._-]|$)/i;
  if (authPath.test(decodeURIComponent(url.pathname))) return true;
  for (const frame of page.frames()) {
    if (new URL(frame.url()).origin !== allowedOrigin) continue;
    if (
      await frame
        .locator(
          'input[type="password"]:visible,input[autocomplete="one-time-code"]:visible',
        )
        .count()
    )
      return true;
  }
  return false;
}

/** 실제 창 생성은 별도 주입한다. 인증 창에는 지원 자료를 전달하지 않는다. */
export async function openAuthenticatedInput({
  job,
  device,
  sessions,
  openPage,
  openLogin,
  capture,
  check,
  signal,
  authChanged,
  pollMs = 2000,
}) {
  const policy = inputSessionPolicy(job.applicationUrl);
  const checkNow = async () => {
    signal.throwIfAborted();
    await check();
  };
  let session,
    login,
    transferred = false;
  try {
    await checkNow();
    const saved = await sessions.load(device, job.applicationUrl);
    session = await openPage(job.applicationUrl, signal, saved);
    await checkNow();
    if (!(await inputAuthenticationRequired(session.page, policy.origin))) {
      transferred = true;
      return session;
    }
    const loginUrl = session.page.url();
    const initialState = scopedInputState(
      await session.page.context().storageState({ indexedDB: true }),
      policy,
    );
    await session.close();
    session = undefined;
    await authChanged(true);
    await checkNow();
    login = await openLogin(loginUrl, signal, initialState);
    let lastTried = createHash("sha256")
      .update(JSON.stringify(initialState))
      .digest("hex");
    while (true) {
      await checkNow();
      if (login.page.isClosed()) throw new AgentError("PC_LOGIN_WINDOW_CLOSED");
      await wait(pollMs, undefined, { signal });
      if (new URL(login.page.url()).origin !== policy.origin)
        throw new AgentError("PC_INPUT_ORIGIN_CHANGED");
      const state = scopedInputState(
        await login.page.context().storageState({ indexedDB: true }),
        policy,
      );
      const digest = createHash("sha256")
        .update(JSON.stringify(state))
        .digest("hex");
      if (digest === lastTried) continue;
      lastTried = digest;
      await checkNow();
      // 인증 창의 URL/화면을 이어서 입력하지 않고 중앙이 지정한 원래 지원 주소를 다시 연다.
      session = await openPage(job.applicationUrl, signal, state);
      let snapshot;
      try {
        await checkNow();
        if (await inputAuthenticationRequired(session.page, policy.origin))
          continue;
        try {
          snapshot = await capture(session.page, {
            allowedOrigin: policy.origin,
            expectedOwnerId: device.ownerId,
            postingId: job.postingId,
            positionId: job.positionId,
            siteSessionId: randomUUID(),
          });
        } catch (error) {
          if (error.message === "PC_NO_SUPPORTED_FIELDS") continue;
          throw error;
        }
        await checkNow();
        await sessions.save(device, job.applicationUrl, state);
        await checkNow();
        await authChanged(false);
        await checkNow();
        await login.close();
        login = undefined;
        transferred = true;
        return session;
      } finally {
        await snapshot?.close();
        if (!transferred) {
          await session?.close();
          session = undefined;
        }
      }
    }
  } finally {
    await login?.close().catch(() => {});
    if (!transferred) await session?.close().catch(() => {});
  }
}
