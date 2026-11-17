import { createHash, randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { AgentError } from "./agent-client.mjs";
import { inputSessionPolicy, captureInputState } from "./input-site-session.mjs";
import { continueAuthenticatedMrsEntry, continueMrsLoginSuccess } from './mrs-auth-continuation.mjs';
import { hanwhaProbeUrl } from './hanwha-entry.mjs';

/** 인증 화면에서는 이메일 등 일반 자료처럼 보이는 칸도 관찰하지 않는다. 값을 읽지 않는다. */
export async function inputAuthenticationRequired(page, allowedOrigin) {
  const url = new URL(page.url());
  if (url.origin !== allowedOrigin)
    throw new AgentError("PC_INPUT_ORIGIN_CHANGED");
  const authPath =
    /(?:^|\/)(?:login|log-in|signin|sign-in|sign_in|auth|authentication|verify|verification)(?:[/._-]|$)/i;
  if (authPath.test(decodeURIComponent(url.pathname))) return true;
  // MRS는 URL을 바꾸지 않고 만료 화면을 표시한다. 빈 지원 양식으로 오해하지 않는다.
  if (url.origin === 'https://wins21.recruiter.co.kr' &&
      /^\/v1\/applicant\/resume-form\/[1-9][0-9]*$/.test(url.pathname) &&
      await page.getByText('세션이 만료되었어요.', {exact:true}).isVisible() &&
      await page.getByRole('button', {name:'다시 로그인',exact:true}).isVisible()) return true;
  // 만료 화면은 사이트의 조회 실패 뒤에 늦게 뜬다. 공식 클라이언트가 남긴 만료 시각이 지났으면
  // 화면을 기다리지 않고 로그인 필요로 본다. 시각이 없거나 형식이 다르면 추정하지 않는다.
  if (url.origin === 'https://wins21.recruiter.co.kr' &&
      /^\/v1\/applicant\/resume-form\/[1-9][0-9]*$/.test(url.pathname) &&
      await page.evaluate(() => {
        const value = localStorage.getItem('session-expires');
        if (!value || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
        return Date.parse(value) <= Date.now();
      })) return true;
  for (const frame of page.frames()) {
    // 아직 주소가 정해지지 않은 프레임(빈 주소)은 출처를 알 수 없으므로 건너뛴다.
    if (!URL.canParse(frame.url()) || new URL(frame.url()).origin !== allowedOrigin) continue;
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
  openExistingReadback = /** @type {any} */ (undefined),
  capture,
  check,
  signal,
  authChanged,
  existingSession = undefined,
  beforeReady = async (_session) => {},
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
    session = existingSession ?? await openPage(job.applicationUrl, signal, saved);
    await checkNow();
    // 공고의 지원하기가 등록 화면을 열어도 유효한 기존 지원서가 있으면 재등록하지 않는다.
    // 쓰기 세션 갱신 실패는 이 읽기 확인으로 무시하지 않는다.
    if (!session.authenticationRequired && openExistingReadback) {
      const continued = await continueAuthenticatedMrsEntry(session.page, policy.origin, checkNow,
        async url => openExistingReadback(url, signal, await captureInputState(session.page, policy)));
      if (continued) {
        try { await session.close(); } catch (error) { await continued.close(); throw error; }
        session = continued;
      }
    }
    if (!session.authenticationRequired && !(await inputAuthenticationRequired(session.page, policy.origin))) {
      // 저장 세션 확인 중 서버가 갱신한 쿠키까지 보관한다. 이전 로그인 창의 상태로 덮지 않는다.
      await sessions.save(device, job.applicationUrl,
        await captureInputState(session.page, policy));
      await checkNow();
      await beforeReady(session);
      await checkNow();
      transferred = true;
      return session;
    }
    // 만료된 MRS 지원서 주소를 로그인 창에 그대로 열면 사이트가 다른 곳으로 보낸다.
    // 같은 공고의 공식 수정 로그인 주소를 연다.
    const mrsForm = policy.origin === 'https://wins21.recruiter.co.kr'
      ? /^\/v1\/applicant\/resume-form\/([1-9][0-9]{0,9})$/.exec(new URL(session.page.url()).pathname) : null;
    const loginUrl = session.loginUrl ?? (mrsForm
      ? policy.origin + '/v1/applicant/modify-resume/login?jobnoticeSn=' + mrsForm[1] + '&systemKindCode=MRS2'
      : session.page.url());
    if(new URL(loginUrl).origin!==policy.origin)throw new AgentError('PC_INPUT_ORIGIN_CHANGED');
    const initialState = await captureInputState(session.page, policy);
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
      await checkNow();
      const authenticationPage = login.authenticationPage ? login.authenticationPage() : login.page;
      if (!authenticationPage) continue;
      if (new URL(authenticationPage.url()).origin !== policy.origin)
        throw new AgentError("PC_INPUT_ORIGIN_CHANGED");
      // 공개 공고는 비로그인 상태에서도 읽힌다. 추적 쿠키가 바뀌었다는 이유만으로
      // 원래 공개 주소를 다시 읽고 로그인 창을 닫지 않는다.
      try {
        if (await inputAuthenticationRequired(authenticationPage, policy.origin)) continue;
      } catch (error) {
        // 사람이 SNS 버튼을 누르는 순간과 poll이 겹쳐도 정상 인증 이동이면 창을 보존한다.
        if ((error.code ?? error.message) === 'PC_INPUT_ORIGIN_CHANGED' &&
          login.authenticationPage && !login.authenticationPage()) continue;
        throw error;
      }
      const state = await captureInputState(authenticationPage, policy);
      if (login.authenticationPage && login.authenticationPage() !== authenticationPage) continue;
      const digest = createHash("sha256")
        .update(JSON.stringify(policy.origin==='https://www.hanwhain.com'?{state,url:authenticationPage.url()}:state))
        .digest("hex");
      if (digest === lastTried) continue;
      lastTried = digest;
      await checkNow();
      // 관찰한 MRS 공고의 기존 작성본은 신원을 새 연결에서 대조한 뒤 이어간다.
      // 다른 사이트는 인증 창을 직접 입력하지 않고 원래 승인 주소를 다시 연다.
      try{
        session = await continueMrsLoginSuccess(authenticationPage,loginUrl,policy.origin,checkNow,
          openExistingReadback?url=>openExistingReadback(url,signal,state):undefined)
          ?? await openPage(hanwhaProbeUrl(job.applicationUrl,authenticationPage.url()), signal, state);
      }catch(error){
        // 로그인만 끝나고 지원서 작성 화면을 아직 열지 못했으면 사용자 창을 보존한다.
        if(policy.origin==='https://www.hanwhain.com'&&error.message==='PC_INPUT_FORM_NOT_READY')continue;
        throw error;
      }
      let snapshot;
      try {
        await checkNow();
        if (session.authenticationRequired || await inputAuthenticationRequired(session.page, policy.origin))
          continue;
        try {
          // 로그인 직후의 읽기 전용 연결은 양식이 그려지기 전에 넘어올 수 있다.
          // 빈 관찰은 짧게 다시 확인하고, 끝까지 비어 있으면 원래 오류를 그대로 낸다.
          for (let attempt = 0; ; attempt++) {
            try {
              snapshot = await capture(session.page, {
                allowedOrigin: policy.origin,
                expectedOwnerId: device.ownerId,
                postingId: job.postingId,
                positionId: job.positionId,
                siteSessionId: randomUUID(),
              });
              break;
            } catch (error) {
              if ((error.code ?? error.message) !== "PC_GENERIC_OBSERVATION_EMPTY" || attempt >= 14) throw error;
              await wait(1000, undefined, { signal });
              await checkNow();
            }
          }
        } catch (error) {
          if (error.message === "PC_NO_SUPPORTED_FIELDS") continue;
          throw error;
        }
        await checkNow();
        await sessions.save(device, job.applicationUrl,
          await captureInputState(session.page, policy));
        await checkNow();
        await beforeReady(session);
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
