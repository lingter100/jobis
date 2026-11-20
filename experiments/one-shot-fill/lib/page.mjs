// 지원서 화면을 열고 읽는다. 값은 넣지 않는다.
import {
  browserExecutable,
  captureGenericActionPage,
  chromium,
} from "./desktop.mjs";
import { installGuard } from "./guard.mjs";
import { fieldKeys, isAddButton, isField, norm, toLogicalFields } from "./fields.mjs";

/**
 * 지원서를 연다. 저장·제출 요청은 처음부터 막혀 있다.
 * @returns {Promise<{page, guard, capture: () => Promise<object>, close: () => Promise<void>}>}
 */
export async function openApplication(url, { headed = false } = {}) {
  const browser = await chromium.launch({ headless: !headed, executablePath: browserExecutable() });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "ko-KR" });
  const guard = await installGuard(context, new URL(url).origin);
  const page = await context.newPage();
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(2500);

  const identity = {
    allowedOrigin: new URL(page.url()).origin,
    ownerId: "experiment",
    jobId: "experiment",
    siteSessionId: "experiment",
    assertCurrent: async () => {},
  };

  // 값을 넣은 직후에는 목록·달력이 떠 있거나 화면이 다시 그려지는 중이라 읽기가 실패할 수 있다.
  // 떠 있는 것을 닫고 조금씩 더 기다렸다가 다시 읽는다.
  async function capture() {
    let lastError;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        return await captureGenericActionPage(page, identity);
      } catch (error) {
        lastError = error;
        await page.keyboard.press("Escape").catch(() => {});
        await page.waitForTimeout(600 + attempt * 600);
      }
    }
    throw lastError;
  }

  /** 그림에서 읽은 칸 이름. 화면에서 읽은 키 → { label, section } */
  const labelOverrides = new Map();
  // 사람이 창을 닫을 때까지 기다린다. 창(페이지)만 닫아도, 브라우저를 통째로 닫아도 끝난다.
  const waitUntilClosed = () =>
    new Promise((resolve) => {
      page.once("close", resolve);
      browser.once("disconnected", resolve);
    }).then(() => browser.close().catch(() => {}));
  return { page, guard, capture, labelOverrides, waitUntilClosed, close: () => browser.close() };
}

/**
 * 화면을 읽어 논리 칸과 '추가' 단추를 돌려준다. 다 쓰면 snapshot.close()를 불러야 한다.
 */
export async function readForm(app) {
  const snapshot = await app.capture();
  const scrollY = await app.page.evaluate(() => window.scrollY);
  const entries = [];
  const addButtons = [];
  for (const element of snapshot.observation.elements) {
    const target = snapshot.targets.get(element.ref);
    if (isAddButton(element)) {
      const rect = await target.handle.boundingBox().catch(() => null);
      addButtons.push({
        name: norm(element.name),
        context: norm(element.context),
        target,
        y: rect ? Math.round(rect.y + scrollY) : 0,
      });
      continue;
    }
    if (!isField(element)) continue;
    const rect = await target.handle.boundingBox().catch(() => null);
    const box = rect && {
      x: Math.round(rect.x),
      y: Math.round(rect.y + scrollY),
      w: Math.round(rect.width),
      h: Math.round(rect.height),
    };
    entries.push({ element, target, y: box?.y ?? 0, box });
  }
  const fields = toLogicalFields(entries);
  // 그림에서 읽어 둔 이름이 있으면 붙인다(lib/vision.mjs). rawKey는 화면에서 읽은 그대로의 이름으로 만든 키다.
  fieldKeys(fields).forEach((rawKey, at) => {
    const field = fields[at];
    field.rawKey = rawKey;
    const read = app.labelOverrides.get(rawKey);
    if (!read) return;
    // 그림에서 읽은 이름이 틀릴 수 있으므로 원래 글자(칸 안의 안내 글자)를 버리지 않고 함께 보여 준다.
    if (read.label && read.label !== field.label) {
      field.label = field.label ? `${read.label} (칸 안의 안내 글자: ${field.label})` : read.label;
    }
    if (read.section && !field.context) field.context = read.section;
  });
  return { snapshot, fields, addButtons };
}

/** 열려 있는 목록에서 선택지 글자를 읽는다. 브라우저 안에서 실행된다. */
function visibleOptionTexts(control) {
  const text = (value) =>
    String(value ?? "")
      .replace(/\s+/g, " ")
      .trim();
  const ids = ["aria-controls", "aria-owns"]
    .flatMap((key) => (control.getAttribute(key) ?? "").split(/\s+/))
    .filter(Boolean);
  const lists = ids.map((id) => document.getElementById(id)).filter(Boolean);
  const nodes = lists.length
    ? lists.flatMap((list) => [...list.querySelectorAll('[role="option"]')])
    : [...document.querySelectorAll('[role="option"]')];
  return nodes
    .filter((node) => node.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }))
    .map((node) => text(node.innerText))
    .filter(Boolean);
}

const MAX_OPTIONS = 80;

/**
 * 선택지를 아직 모르는 고르는 칸을 한 번씩 열어 선택지를 읽어 채운다.
 * 검색해서 고르는 칸은 글자를 쳐야 목록이 나오므로 열지 않는다.
 */
export async function readMissingOptions(app, fields) {
  for (const field of fields) {
    if (field.kind !== "select" || field.options.length || field.element.disabled) continue;
    const handle = field.target.handle;
    try {
      await handle.click({ timeout: 4000 });
      let options = [];
      for (const until = Date.now() + 2000; Date.now() < until; ) {
        options = await handle.evaluate(visibleOptionTexts).catch(() => []);
        if (options.length) break;
        await app.page.waitForTimeout(150);
      }
      field.options = [...new Set(options)].slice(0, MAX_OPTIONS);
    } catch {
      // 열지 못한 칸은 선택지 없이 둔다. 모델은 이력 항목으로 답하게 된다.
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      const closed = await handle.evaluate((el) => el.getAttribute("aria-expanded") !== "true").catch(() => true);
      if (closed) break;
      await app.page.keyboard.press("Escape").catch(() => {});
      await app.page.waitForTimeout(150);
    }
  }
}

/**
 * 이름과 구역이 같은 '추가' 단추 가운데 몇 번째 것을 누른다. 누를 때마다 화면이 바뀌므로 매번 다시 읽는다.
 * @returns 눌렀으면 true
 */
export async function pressAddButton(app, button, occurrence = 0) {
  const { snapshot, addButtons } = await readForm(app);
  try {
    const same = addButtons.filter((other) => other.name === button.name && other.context === button.context);
    const found = same[occurrence] ?? same.at(-1);
    if (!found) return false;
    await found.target.handle.click({ timeout: 4000 });
    await app.page.waitForTimeout(500);
    return true;
  } catch {
    return false;
  } finally {
    await snapshot.close();
  }
}
