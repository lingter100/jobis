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
/** 글자를 쳐서 고르는 칸에서, 누르자마자 나온 목록을 "전체 선택지"로 믿는 최대 개수. */
const MAX_SEARCH_OPTIONS = 12;
const SEARCH_OPTIONS_WAIT_MS = 600;

/**
 * 선택지를 아직 모르는 고르는 칸을 한 번씩 열어 선택지를 읽어 채운다.
 * 글자를 쳐서 고르는 칸도 열어 본다. 누르기만 해도 목록이 다 나오는 칸이 있다(그린하우스 표준 게시판의 예/아니오 질문).
 * 그런 칸은 선택지가 몇 개 안 될 때만 선택지로 삼는다. 목록이 길면(학교·나라 이름) 일부만 보인 것일 수 있어 버린다.
 */
export async function readMissingOptions(app, fields) {
  for (const field of fields) {
    if (!["select", "search"].includes(field.kind) || field.options.length || field.element.disabled) continue;
    // 글자를 쳐서 고르는 칸은 눌러도 목록이 안 나오는 것이 보통이라, 한 번 눌러 본 칸을 화면을 다시 읽을 때마다 또 누르지 않는다.
    // 고르는 칸(select)은 그러면 안 된다. 처음 읽을 때 목록을 놓쳤으면 다음에 다시 읽어야 한다.
    // 한 번만 읽게 했더니 그리팅의 성별·병역사항 칸이 선택지 없이 남아 전에 되던 선택이 실패했다.
    if (field.kind === "search" && field.optionsTried) continue;
    const handle = field.target.handle;
    try {
      await handle.click({ timeout: 4000 });
      let options = [];
      // 글자를 쳐서 고르는 칸은 대부분 눌러도 목록이 안 나온다(학교명·회사명). 그런 칸마다 오래 기다리면
      // 지원서 한 건이 20초 넘게 느려져서, 이 모양의 칸은 짧게만 기다린다.
      const waitMs = field.kind === "search" ? SEARCH_OPTIONS_WAIT_MS : 2000;
      for (const until = Date.now() + waitMs; Date.now() < until; ) {
        options = await handle.evaluate(visibleOptionTexts).catch(() => []);
        if (options.length) break;
        await app.page.waitForTimeout(150);
      }
      const unique = [...new Set(options)];
      if (field.kind === "select") field.options = unique.slice(0, MAX_OPTIONS);
      else if (unique.length && unique.length <= MAX_SEARCH_OPTIONS) {
        field.options = unique;
        // 눌러서 본 목록이라 전부가 아닐 수 있다. 화면이 처음부터 알려 준 선택지와 구분해 둔다.
        field.optionsMayBePartial = true;
      }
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
