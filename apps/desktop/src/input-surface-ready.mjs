import { setTimeout as wait } from "node:timers/promises";
import {inputAuthenticationRequired} from './input-authentication.mjs';

function frameOrigin(frame) {
  while (
    ["about:blank", "about:srcdoc"].includes(frame.url()) &&
    frame.parentFrame()
  )
    frame = frame.parentFrame();
  try { return new URL(frame.url()).origin; } catch { return null; }
}

/** 관찰기와 같은 출처·open shadow 범위에서 준비만 확인한다. 값·쿠키는 읽지 않는다. */
export async function waitForInputSurface(page, signal, timeout = 15000) {
  signal.throwIfAborted();
  const deadline = Date.now() + timeout;
  do {
    signal.throwIfAborted();
    if (page.isClosed()) break;
    const origin = new URL(page.url()).origin;
    if (await inputAuthenticationRequired(page, origin)) return;
    for (const frame of page.frames()) {
      try {
        if (frameOrigin(frame) !== origin) continue;
        let visible = true;
        for (
          let parent = frame;
          parent.parentFrame();
          parent = parent.parentFrame()
        ) {
          const element = await parent.frameElement();
          try {
            visible = visible && (await element.isVisible());
          } finally {
            await element.dispose();
          }
          if (!visible) break;
        }
        if (!visible) continue;
        // Playwright locator는 open shadow root도 탐색한다. document.querySelectorAll은 빠뜨린다.
        const ready = await frame
          .locator('input,textarea,select,[contenteditable="true"]')
          .evaluateAll((elements) =>
            elements.some(
              (element) =>
                !element.disabled &&
                !element.readOnly &&
                element.type !== "hidden" &&
                (element.type === "file" ||
                  element.getClientRects().length > 0),
            ),
          );
        signal.throwIfAborted();
        if (ready) return;
      } catch {
        // 탐색 중 바뀌거나 제거된 프레임은 다음 관찰에서 다시 확인한다.
        signal.throwIfAborted();
      }
    }
    if (Date.now() < deadline)
      await wait(Math.min(200, deadline - Date.now()), undefined, { signal });
  } while (Date.now() < deadline);
  throw new Error("PC_INPUT_FORM_NOT_READY");
}
