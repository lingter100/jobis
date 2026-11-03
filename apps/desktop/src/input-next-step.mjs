import { setTimeout as wait } from "node:timers/promises";
import { AgentError } from "./agent-client.mjs";

function require(ok, code) {
  if (!ok) throw new AgentError(code);
}

/** 페이지 안에서 실행하는 읽기 함수. 명시적 native 다음 버튼만 후보로 삼는다. */
export function describeNextControl(element) {
  return {
    ...(element.ownerDocument.location.origin==='https://kimm.fairy.im'&&
      /^\/application\/application-forms\/[1-9][0-9]*$/.test(element.ownerDocument.location.pathname)&&
      /이전|다음/.test(element.innerText.trim())?{requiresDraftSave:true}:{}),
    ...(element.ownerDocument.location.origin==='https://wins21.recruiter.co.kr'&&
      /^\/v1\/applicant\/resume-form\/[1-9][0-9]*$/.test(element.ownerDocument.location.pathname)&&
      ['다음','이전','기본정보','학력 및 연구/경력','어학/자격/기타','자기소개서/역량기술서'].includes(element.innerText.trim())
      ? {requiresDraftSave:true}:{}),
    type: element.getAttribute("type"),
    label: element.innerText.trim(),
    disabled:
      element.matches(":disabled") ||
      element.getAttribute("aria-disabled") === "true",
    formAction: element.getAttribute("formaction"),
    formMethod: element.getAttribute("formmethod"),
  };
}

export function isNextControl(meta) {
  return (
    meta.type === "button" &&
    !meta.requiresDraftSave &&
    !meta.disabled &&
    meta.formAction === null &&
    meta.formMethod === null &&
    ["다음", "다음 단계", "Next"].includes(meta.label)
  );
}

/** 한 번만 누른다. 재관찰 실패·통신 유실은 재클릭의 근거가 아니다. */
export async function advanceInputPage({
  page,
  snapshot,
  navigationRef,
  capture,
  check,
  verifyCurrent,
  signal,
  timeoutMs = 5000,
}) {
  require(!snapshot.busy &&
    !snapshot.blocked, "PC_INPUT_SESSION_BUSY_OR_BLOCKED");
  const nextControls=snapshot.input.controls.filter(c=>c.action==="NEXT");
  require(nextControls.length === 1 &&
    nextControls[0].ref ===
      navigationRef, "PC_INPUT_NAVIGATION_REQUIRES_REVIEW");
  const target = snapshot.controlTargets.get(navigationRef);
  require(target, "PC_INPUT_CONTROL_UNKNOWN");
  require(!snapshot.unreadReasons.includes(
    "CROSS_ORIGIN_FRAME",
  ), "PC_INPUT_NAVIGATION_REQUIRES_REVIEW");
  snapshot.busy = true;
  let started = false;
  try {
    signal?.throwIfAborted();
    await check();
    await verifyCurrent();
    require(page.url() === snapshot.input.pageUrl &&
      target.frame.url() === target.url, "PC_INPUT_PAGE_CHANGED");
    require((await target.handle.evaluate((e) => e.isConnected)) &&
      (await target.handle.isVisible()), "PC_INPUT_ELEMENT_CHANGED");
    require(JSON.stringify(
      await target.handle.evaluate(describeNextControl),
    ) === JSON.stringify(target.meta), "PC_INPUT_CONTROL_CHANGED");
    const latest = await capture(page, snapshot.context);
    try {
      require(latest.input.pageRevision ===
        snapshot.input.pageRevision, "PC_INPUT_PAGE_CHANGED");
    } finally {
      await latest.close();
    }
    // checkValidity는 이벤트를 발생시킨다. 값/파일 원문을 전송하지 않고 현재 상태만 읽는다.
    for (const frame of page.frames()) {
      const invalid = await frame
        .locator(
          'input,textarea,select,[aria-required="true"],[aria-invalid="true"]',
        )
        .elementHandles();
      try {
        for (const handle of invalid)
          if (await handle.isVisible()) {
            require(!(await handle.evaluate(
              (e) =>
                !e.matches(":disabled") &&
                (e.matches(":invalid") ||
                  e.getAttribute("aria-invalid") === "true" ||
                  (e.getAttribute("aria-required") === "true" &&
                    !(e.value ?? e.innerText ?? "").trim())),
            )), "PC_INPUT_REQUIRED_FIELDS_INCOMPLETE");
          }
      } finally {
        await Promise.all(invalid.map((h) => h.dispose()));
      }
    }
    signal?.throwIfAborted();
    // 통신 대기 중 교체된 버튼도 같은 핸들을 다시 검사한다.
    require((await target.handle.evaluate((e) => e.isConnected)) &&
      JSON.stringify(await target.handle.evaluate(describeNextControl)) ===
        JSON.stringify(target.meta), "PC_INPUT_CONTROL_CHANGED");
    started = true;
    await target.handle.click({ timeout: 5000 });
    const deadline = Date.now() + timeoutMs;
    do {
      signal?.throwIfAborted();
      await check();
      let next;
      try {
        next = await capture(page, snapshot.context);
      } catch (error) {
        if (
          error.message !== "PC_NO_SUPPORTED_FIELDS" &&
          !/Execution context was destroyed/.test(error.message)
        )
          throw error;
      }
      if (next) {
        if (
          next.fieldRevision !== snapshot.fieldRevision ||
          next.input.pageUrl !== snapshot.input.pageUrl
        )
          return next;
        await next.close();
      }
      await wait(100, undefined, { signal });
    } while (Date.now() < deadline);
    throw new AgentError("PC_INPUT_NEXT_STEP_UNCONFIRMED");
  } finally {
    snapshot.busy = false;
    if (started) snapshot.blocked = true;
  }
}
