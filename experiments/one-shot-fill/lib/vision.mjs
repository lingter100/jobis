// 칸 이름이 글자로 읽히지 않는 지원서를 위한 단계: 화면 그림에서 칸 이름을 읽는다.
// 그림은 "이 칸의 이름이 무엇인가"를 읽는 데만 쓴다. 무엇을 넣을지는 읽은 이름을 가지고 글자만으로 정한다.
// (1차 시험에서 칸 채우기에 그림을 함께 주면 8B의 정확도가 오히려 떨어졌다.)
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { clean } from "./fields.mjs";
import { askFieldLabel, askWhichAreHints } from "./model.mjs";

/** 칸 위로 이만큼(px)을 함께 잘라 보여 준다. 칸 이름과 구역 제목이 보통 이 안에 있다. */
const CROP_ABOVE = 260;
const CROP_BELOW = 50;
const PARALLEL = 4;

/**
 * 이름을 믿을 수 없는 칸인가: 이름이 비었거나, 이름이 칸 안의 안내 글자(placeholder)와 같다.
 * 체크·하나 고르기·파일 칸은 다루지 않는다. 이름을 그림으로 읽은 체크 칸을 누르면 동의 칸을 누를 수 있다.
 */
async function isUnreadable(field) {
  if (["checkbox", "radio", "file"].includes(field.kind)) return false;
  const label = clean(field.label);
  if (!label) return true;
  const placeholder = await field.target.handle.evaluate((el) => el.getAttribute("placeholder") ?? "").catch(() => "");
  return clean(placeholder) === label;
}

/** 칸에 빨간 테두리를 잠깐 그리고 그 주변을 잘라 찍는다. */
async function cropAround(page, field) {
  const { handle } = field.target;
  const previous = await handle.evaluate((el) => {
    const before = el.style.outline;
    el.style.outline = "4px solid red";
    return before;
  });
  try {
    // 칸을 화면 가운데로 옮겨 놓고 보이는 화면에서 자른다. 안쪽 상자만 스크롤되는 지원서는 전체 화면 그림에 아래쪽 칸이 없다.
    await handle.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(150);
    const rect = await handle.boundingBox();
    const viewport = page.viewportSize();
    if (!rect) return null;
    const top = Math.max(0, rect.y - CROP_ABOVE);
    const bottom = Math.min(viewport.height, rect.y + rect.height + CROP_BELOW);
    if (bottom <= top) return null;
    return await page.screenshot({
      type: "jpeg",
      quality: 80,
      clip: { x: 0, y: top, width: viewport.width, height: bottom - top },
    });
  } catch {
    return null; // 찍지 못한 칸은 이름을 읽지 않고 둔다
  } finally {
    await handle.evaluate((el, before) => (el.style.outline = before), previous).catch(() => {});
  }
}

/**
 * 이름을 믿을 수 없는 칸의 이름을 그림에서 읽어 app.labelOverrides에 적는다.
 * 그 뒤로 readForm()은 읽은 이름을 붙여서 돌려준다.
 * @param cropDir 주면 잘라 낸 그림을 여기에 남긴다(사람이 확인하는 용도)
 * @returns 이번에 새로 읽은 칸의 기록
 */
export async function readLabelsFromImage(app, fields, cropDir) {
  const todo = [];
  for (const field of fields) {
    if (!field.box || app.labelOverrides.has(field.rawKey)) continue;
    if (await isUnreadable(field)) todo.push(field);
  }
  // 칸 안의 안내 글자가 이름 노릇을 하는 칸(예: "회사명")은 그 이름을 그대로 쓴다. 그림에서 다시 읽으면 옆 칸의 이름으로 잘못 읽는 일이 있었다.
  // 그런 칸은 그림에서 구역 제목만 가져온다. 이름인지 안내·예시인지는 모델이 가린다.
  const named = [...new Set(todo.map((field) => clean(field.label)).filter(Boolean))];
  const hintFlags = await askWhichAreHints(named).catch(() => named.map(() => true));
  const isHint = (field) => !clean(field.label) || hintFlags[named.indexOf(clean(field.label))];
  // 그림은 차례로 찍고(테두리가 겹치지 않게), 모델에는 몇 개씩 함께 묻는다.
  const crops = [];
  for (const field of todo) {
    const image = await cropAround(app.page, field);
    if (image) crops.push({ field, image });
  }
  if (cropDir && crops.length) mkdirSync(cropDir, { recursive: true });

  const read = [];
  for (let at = 0; at < crops.length; at += PARALLEL) {
    await Promise.all(
      crops.slice(at, at + PARALLEL).map(async ({ field, image }, offset) => {
        const record = { rawKey: field.rawKey, y: field.box.y };
        try {
          const answer = await askFieldLabel(image.toString("base64"));
          record.label = clean(answer.label);
          record.section = clean(answer.section);
        } catch (error) {
          record.error = String(error?.message ?? error).slice(0, 160);
        }
        // 읽지 못했어도 적어 둔다. 같은 칸을 다시 묻지 않는다.
        record.labelUsed = isHint(field);
        app.labelOverrides.set(field.rawKey, { label: record.labelUsed ? (record.label ?? "") : "", section: record.section ?? "" });
        if (cropDir) writeFileSync(path.join(cropDir, `${String(at + offset).padStart(2, "0")}-y${field.box.y}.jpg`), image);
        read.push(record);
      }),
    );
  }
  return read;
}
