import { setTimeout as wait } from "node:timers/promises";
import { AgentError } from "./agent-client.mjs";
import { describeNextControl } from "./input-next-step.mjs";
import {verifyMrsRepeat} from './mrs-complex-fields.mjs';
import {verifyFairyRepeat} from './fairy-fields.mjs';

const labels = /^(학력(?: (?:고등학교|대학교|대학원))?|경력|자격증|어학|활동|수상|교육|프로젝트) 추가$/;
const require = (ok, code) => {
  if (!ok) throw new AgentError(code);
};
export function repeatRowScope(meta) {
  return meta.type === "button" &&
    !meta.disabled &&
    meta.formAction === null &&
    meta.formMethod === null
    ? (labels.exec(meta.label)?.[1] ?? null)
    : null;
}

/** 기존 입력을 유지한 채 승인한 영역의 새 칸만 연다. 확인 실패도 재클릭하지 않는다. */
export async function expandInputRow({
  page,
  snapshot,
  navigationRef,
  capture,
  check,
  verifyCurrent,
  verifyExisting,
  signal,
  timeoutMs = 5000,
}) {
  require(!snapshot.busy &&
    !snapshot.blocked, "PC_INPUT_SESSION_BUSY_OR_BLOCKED");
  const control = snapshot.input.controls.find(
    (c) => c.ref === navigationRef && c.action === "ADD_ROW",
  );
  const target = snapshot.controlTargets.get(navigationRef),
    scope = target && repeatRowScope(target.meta);
  require(control && target && scope, "PC_INPUT_CONTROL_UNKNOWN");
  require(!snapshot.unreadReasons.includes(
    "CROSS_ORIGIN_FRAME",
  ), "PC_INPUT_NAVIGATION_REQUIRES_REVIEW");
  snapshot.busy = true;
  let started = false;
  try {
    signal?.throwIfAborted();
    await check();
    await verifyCurrent();
    await verifyExisting();
    require(page.url() === snapshot.input.pageUrl &&
      target.frame.url() === target.url, "PC_INPUT_PAGE_CHANGED");
    require((await target.handle.evaluate((e) => e.isConnected)) &&
      (await target.handle.isVisible()), "PC_INPUT_ELEMENT_CHANGED");
    if(target.fairyRepeat)await verifyFairyRepeat(target);
    else if(target.mrsRepeat) await verifyMrsRepeat(target);
    else require(JSON.stringify(
      await target.handle.evaluate(describeNextControl),
    ) === JSON.stringify(target.meta), "PC_INPUT_CONTROL_CHANGED");
    const latest = await capture(page, snapshot.context);
    try {
      require(latest.input.pageRevision ===
        snapshot.input.pageRevision, "PC_INPUT_PAGE_CHANGED");
    } finally {
      await latest.close();
    }
    signal?.throwIfAborted();
    if(target.fairyRepeat)await verifyFairyRepeat(target);
    else if(target.mrsRepeat) await verifyMrsRepeat(target);
    else require((await target.handle.evaluate((e) => e.isConnected)) &&
      JSON.stringify(await target.handle.evaluate(describeNextControl)) ===
        JSON.stringify(target.meta), "PC_INPUT_CONTROL_CHANGED");
    started = true;
    await target.handle.click({ timeout: 5000 });
    const deadline = Date.now() + timeoutMs;
    do {
      signal?.throwIfAborted();
      await check();
      await verifyCurrent();
      await verifyExisting();
      require(page.url() === snapshot.input.pageUrl, "PC_INPUT_PAGE_CHANGED");
      const next = await capture(page, snapshot.context);
      let accepted = false;
      try {
        const added = [];
        for (const field of next.input.fields) {
          const current = next.targets.get(field.ref);
          const old = [...snapshot.targets.values()]
            .filter((t) => t.frame === current.frame)
            .map((t) => t.handle);
          if (
            !(await current.handle.evaluate(
              (e, prior) => prior.some((p) => e === p),
              old,
            ))
          )
            added.push(field);
        }
        if (added.length) {
          require(added.every(
            (f) =>
              f.label === scope ||
              f.label.startsWith(scope + " ") ||
              f.label.startsWith(scope + "\n"),
          ), "PC_INPUT_ROW_SCOPE_CHANGED");
          // 기존 미선택 칸(예: 첨부)은 새 행의 승인을 받는 목록에 섞지 않는다.
          // targets에는 남겨 두어 저장 전 기존 값 보존을 계속 검사한다.
          next.input.fields = added;
          accepted = true;
          return next;
        }
      } finally {
        if (!accepted) await next.close();
      }
      await wait(100, undefined, { signal });
    } while (Date.now() < deadline);
    throw new AgentError("PC_INPUT_ROW_ADDITION_UNCONFIRMED");
  } finally {
    snapshot.busy = false;
    if (started) snapshot.blocked = true;
  }
}
