// 정해진 표대로 화면에 값을 넣는다. 무엇을 넣을지는 여기서 판단하지 않는다.
// 칸의 모양(고르기, 검색, 날짜 조각, 달력, 주소 찾기)에 맞는 넣는 방법은 PC 앱의 것을 그대로 쓴다.
import {
  fillDateSegments,
  genericCorporateNameEquals,
  normalizeDateText,
  pickAddressFromSearch,
  pickCalendarTriggerDate,
  selectGenericCombobox,
} from "./desktop.mjs";
import { clean, fieldKeys, isOffLimits, norm } from "./fields.mjs";
import { readForm } from "./page.mjs";

const isChecked = (handle) =>
  handle.evaluate((el) => el.checked === true || el.getAttribute("aria-checked") === "true").catch(() => false);

const click = (handle) => handle.click({ timeout: 5000 }).catch(() => handle.evaluate((el) => el.click()));

const isEmailField = (field) => field.element.type === "email" || /e-?mail|이메일/i.test(field.label);

/** 칸에 지금 보이는 값. */
export async function shownValue(field) {
  if (field.kind === "radio") {
    for (const member of field.members) if (await isChecked(member.target.handle)) return member.label;
    return "";
  }
  if (field.kind === "checkbox") return (await isChecked(field.target.handle)) ? "체크" : "";
  const { meta, handle } = field.target;
  // 날짜 조각과 달력 단추는 화면 읽기 코드가 계산해 둔 값(조각을 합친 날짜, 단추에 보이는 날짜)을 쓴다.
  if ((meta.dateSegments || meta.calendarDate) && typeof meta.state === "string" && meta.state) return norm(meta.state);
  if (field.element.tag === "select") {
    return norm(await handle.evaluate((el) => el.selectedOptions?.[0]?.label ?? "").catch(() => ""));
  }
  return norm(
    await handle
      .evaluate((el) => ("value" in el && el.tagName !== "BUTTON" ? el.value : el.innerText || el.textContent || ""))
      .catch(() => ""),
  );
}

/** 칸의 모양에 맞는 방법으로 값을 넣는다. 실패하면 던진다. @returns 쓴 방법의 이름 */
async function enter(page, field, text) {
  const { meta, handle } = field.target;
  if (field.kind === "radio") {
    const member = field.members.find((candidate) => clean(candidate.label) === clean(text));
    if (!member) throw new Error("NO_SUCH_OPTION");
    await click(member.target.handle);
    return "radio";
  }
  if (field.kind === "checkbox") {
    if (clean(text) === "체크" && !(await isChecked(handle))) await click(handle);
    return "checkbox";
  }
  if (meta.dateSegments) {
    await fillDateSegments(page, handle, normalizeDateText(text) ?? text);
    return "dateSegments";
  }
  if (meta.calendarDate) {
    await pickCalendarTriggerDate(page, handle, normalizeDateText(text) ?? text, meta.calendarPart);
    return "calendar";
  }
  if (meta.addressSearch) {
    await pickAddressFromSearch(page, handle, text);
    return "addressSearch";
  }
  if (field.element.tag === "select") {
    await handle.selectOption({ label: text }, { timeout: 5000 });
    return "nativeSelect";
  }
  // 이메일 칸은 도메인 자동 완성 때문에 고르는 칸처럼 보이지만 글자를 그대로 넣는 칸이다.
  if (meta.role === "combobox" && !isEmailField(field)) {
    await selectGenericCombobox({ target: field.target, text, check: async () => {} });
    return field.kind === "search" ? "searchSelect" : "customSelect";
  }
  await handle.fill(text, { timeout: 5000 });
  if (meta.role === "combobox") await page.keyboard.press("Escape").catch(() => {});
  return "fill";
}

const digits = (value) => String(value).replace(/\D/g, "");

/** 넣으려던 글자와 화면에 보이는 글자가 같은 내용인가. 날짜 표기, 전화번호 구분 기호, 법인 표기 차이는 같은 것으로 본다. */
export function sameValue(wanted, shown) {
  const a = clean(wanted);
  const b = clean(shown);
  if (!b) return false;
  if (a === b || b.includes(a)) return true;
  const da = digits(a);
  const db = digits(b);
  if (/^\d{4}-\d{2}(-\d{2})?$/.test(a) && db) {
    // 연-월만 받는 칸, 일까지 보여 주는 칸이 섞여 있다. 연·월이 같으면 같은 날짜로 본다.
    if (da === db) return true;
    if (da.length >= 6 && db.startsWith(da)) return true;
    if (db.length === 6 && da.startsWith(db)) return true;
  }
  if (da.length >= 9 && da === db) return true;
  return genericCorporateNameEquals(a, b);
}

const errorText = (error) =>
  String(error?.code ?? error?.message ?? error)
    .split("\n")[0]
    .slice(0, 120);

const ENTER_ATTEMPTS = 2;

/**
 * 표를 화면 위에서 아래 순서로 넣는다. 값을 넣을 때마다 화면을 다시 읽는다(값에 따라 칸이 새로 생기거나 다시 그려진다).
 * @param app openApplication()의 결과
 * @param {Array<{key: string, text: string}>} entries 칸 이름(fieldKeys)과 넣을 글자
 * @returns {Promise<Array<object>>} 넣은 기록. status: entered | unverified(넣었지만 확인 못 함) | failed | lost(칸을 못 찾음) | skipped(파일) | refused(동의·이름 없는 체크)
 */
export async function applyPlan(app, entries) {
  const { page, guard } = app;
  guard.setPlannedValues(entries.map((entry) => entry.text));
  const rows = [];
  let form = await readForm(app);
  try {
    const order = new Map(fieldKeys(form.fields).map((key, at) => [key, at]));
    const sorted = [...entries].sort((a, b) => (order.get(a.key) ?? 1e9) - (order.get(b.key) ?? 1e9));

    for (const entry of sorted) {
      const row = { key: entry.key, intended: entry.text };
      rows.push(row);
      let field = form.fields[fieldKeys(form.fields).indexOf(entry.key)];
      if (!field) {
        row.status = "lost";
        continue;
      }
      if (field.kind === "file") {
        row.status = "skipped";
        continue;
      }
      if (isOffLimits(field)) {
        row.status = "refused"; // 표에 들어 있더라도 동의 칸과 이름 없는 체크 칸은 누르지 않는다
        continue;
      }

      const searches = ["search", "select"].includes(field.kind) || field.target.meta.addressSearch;
      guard.setTyping(searches ? entry.text : null);
      const started = Date.now();
      for (let attempt = 1; attempt <= ENTER_ATTEMPTS && field; attempt++) {
        try {
          row.method = await enter(page, field, entry.text);
          row.status = "entered";
          delete row.error;
          break;
        } catch (error) {
          row.status = "failed";
          row.error = errorText(error);
          await page.keyboard.press("Escape").catch(() => {});
          if (!/ELEMENT_CHANGED/.test(row.error) || attempt === ENTER_ATTEMPTS) break;
          // 바로 앞 칸(특히 검색해서 고르는 칸)을 넣은 여파로 화면이 늦게 다시 그려져, 읽어 둔 칸이 낡은 것이다.
          // 조금 기다렸다가 화면을 다시 읽고 같은 칸에 한 번 더 넣는다.
          row.retried = true;
          await page.waitForTimeout(800);
          await form.snapshot.close();
          form = await readForm(app);
          field = form.fields[fieldKeys(form.fields).indexOf(entry.key)];
        }
      }
      await page.waitForTimeout(250);
      guard.setTyping(null);
      row.ms = Date.now() - started;

      const fieldCount = form.fields.length;
      await form.snapshot.close();
      form = await readForm(app);
      if (form.fields.length !== fieldCount) row.layoutChanged = `${fieldCount}→${form.fields.length}`;
      // 고른 뒤 입력 칸이 사라지고 고른 글자만 남는 고르는 칸이 있다(그린하우스 표준 게시판).
      // 넣는 코드는 "고른 값을 확인하지 못했다"고 실패로 알리지만 화면에는 값이 들어가 있다.
      // 다시 읽은 화면에서 그 칸이 없어졌으면 실패가 아니라 "넣었지만 확인하지 못함"으로 적는다.
      const vanished = !fieldKeys(form.fields).includes(entry.key);
      if (row.status === "failed" && /SELECTION_MISMATCH/.test(row.error) && vanished) row.status = "unverified";
    }
  } finally {
    await form.snapshot.close();
  }
  return rows;
}
