// 지원서 하나를 처음부터 끝까지 채워 본다: 훑기 → 묶음 수 정하기 → 칸 채우기 표 → 넣기 → 새로 생긴 칸 → 다시 읽어 채점.
// 저장·제출 요청은 막혀 있어 지원서는 접수되지 않는다.
//
// usage: node cli/fill.mjs --url <지원서 주소> --site <이름, 예: greeting-daou> --applicant <id> --out <결과.json>
//        [--planner model|truth] [--applicants <applicants.json>] [--headed] [--keep-open]
//   --keep-open: 다 채운 뒤 창을 닫지 않는다. 사람이 화면을 직접 확인하고 창을 닫으면 끝난다(--headed와 함께 쓴다).
//   --planner truth: 모델 대신 정답 표를 넣는다. 넣는 코드만 재려는 용도이고 묶음은 늘리지 않는다.
//   모델 주소는 환경 변수 MODEL_ENDPOINT, 모델 이름은 MODEL_NAME으로 준다.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { applyPlan, shownValue } from "../lib/apply.mjs";
import { blockIndexes, clean, fieldKeys, isOffLimits, plainField } from "../lib/fields.mjs";
import { gradeAnswer, gradeScreen, tally } from "../lib/grade.mjs";
import { answerToText, askBlockCounts, askFillPlan } from "../lib/model.mjs";
import { openApplication, pressAddButton, readForm, readMissingOptions } from "../lib/page.mjs";
import { readResume } from "../lib/resume.mjs";
import { readLabelsFromImage } from "../lib/vision.mjs";
import { truthFor } from "../labels/index.mjs";

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : fallback;
};
const url = flag("--url");
const site = flag("--site");
const outFile = flag("--out");
const planner = flag("--planner", "model");
const applicantsFile = flag("--applicants", path.resolve(import.meta.dirname, "../data/applicants.json"));
if (!url || !site || !outFile || !flag("--applicant")) {
  console.error("usage: node cli/fill.mjs --url <주소> --site <이름> --applicant <id> --out <결과.json>");
  process.exit(2);
}

const applicant = JSON.parse(readFileSync(applicantsFile, "utf8")).find((row) => row.id === flag("--applicant"));
const resume = readResume(applicant);
/** 묶음 수를 물을 때 모델에 보여 줄, '추가' 단추 바로 위 칸 이름의 수. */
const LABELS_NEAR_BUTTON = 6;
const timing = {};
const clock = async (name, work) => {
  const started = Date.now();
  const result = await work();
  timing[name] = Math.round((Date.now() - started) / 100) / 10;
  return result;
};

const app = await openApplication(url, { headed: args.includes("--headed") });
/** 한 번 읽은 선택지는 칸 이름으로 기억해 두고, 화면을 다시 읽을 때 붙여 준다. 같은 칸을 두 번 열지 않는다. */
const knownOptions = new Map();
/** 선택지를 읽으려고 이미 한 번 열어 본 칸. 목록이 안 나온 칸을 화면을 다시 읽을 때마다 또 열지 않는다. */
const optionsTriedKeys = new Set();

/** 그림에서 읽은 칸 이름의 기록. */
const labelsRead = [];
const useImage = planner === "model" && !args.includes("--no-image");

async function readFormWithOptions() {
  let form = await readForm(app);
  if (useImage) {
    const read = await readLabelsFromImage(app, form.fields, outFile.replace(/\.json$/, ".crops"));
    if (read.length) {
      labelsRead.push(...read);
      await form.snapshot.close();
      form = await readForm(app); // 읽은 이름을 붙여 다시 읽는다
    }
  }
  const keys = fieldKeys(form.fields);
  form.fields.forEach((field, at) => {
    if (!field.options.length && knownOptions.has(keys[at])) {
      const known = knownOptions.get(keys[at]);
      field.options = known.options;
      field.optionsMayBePartial = known.partial;
    }
    field.optionsTried = optionsTriedKeys.has(keys[at]);
  });
  await readMissingOptions(app, form.fields);
  form.fields.forEach((field, at) => {
    if (field.options.length) knownOptions.set(keys[at], { options: field.options, partial: !!field.optionsMayBePartial });
    optionsTriedKeys.add(keys[at]);
  });
  return { ...form, keys };
}

// ---- 1. 훑기 + 2. 묶음 수 정하기 ----
const blockPlan = [];
if (planner === "model") {
  // 묶음 수를 묻기 전에 칸 이름부터 읽어 둔다. 이름을 모르면 구역에 무슨 칸이 있는지 모델에 보여 줄 수 없다.
  if (useImage) await clock("readLabels", async () => (await readFormWithOptions()).snapshot.close());
  await clock("countBlocks", async () => {
    const form = await readForm(app);
    const sections = uniqueSections(form.addButtons).map((button) => ({
      ...button,
      ...sectionState(form.fields, button),
    }));
    await form.snapshot.close();
    if (!sections.length) return;
    const { counts, rows: pickedRows } = await askBlockCounts(resume, sections);
    for (const [at, section] of sections.entries()) {
      const presses = Math.max(0, counts[at] - section.existing);
      let pressed = 0;
      for (let i = 0; i < presses; i++) if (await pressAddButton(app, section, section.occurrence)) pressed++;
      blockPlan.push({ section: section.context, button: section.name, existing: section.existing, needed: counts[at], rows: pickedRows[at], pressed });
    }
  });
}

/** 이름과 구역이 같은 단추는 하나로 본다. 여러 개면 맨 아래 것을 누른다. */
function uniqueSections(addButtons) {
  const seen = new Map();
  for (const button of addButtons) {
    const id = `${button.name}|${button.context}`;
    const entry = seen.get(id) ?? { name: button.name, context: button.context, occurrence: -1, y: 0 };
    entry.occurrence++;
    entry.y = Math.max(entry.y, button.y);
    seen.set(id, entry);
  }
  return [...seen.values()];
}

/** 구역에 지금 묶음이 몇 개 있는지와, 모델에 보여 줄 칸 이름 몇 개. 묶음 수는 같은 칸이 되풀이된 횟수 가운데 가장 흔한 값이다. */
function sectionState(fields, button) {
  const context = clean(button.context);
  // 구역 이름이 없는 지원서는 모든 칸의 구역이 빈 글자라서, 이름으로는 단추가 어느 칸들을 늘리는지 알 수 없다.
  // 그래서 모델에는 단추 가까이에 있는 칸들의 이름을 보여 준다. 단추가 묶음 아래에 있는 지원서(그리팅)도,
  // 묶음 위 머리줄에 있는 지원서(토스)도 있어서 위쪽과 아래쪽을 따로 보여 준다.
  const inSection = fields.filter((field) => (context ? clean(field.context).startsWith(context) : !clean(field.context)));
  const repeats = blockIndexes(inSection).map((info) => info.blocks);
  const frequency = {};
  for (const value of repeats) frequency[value] = (frequency[value] ?? 0) + 1;
  const existing = Number(Object.entries(frequency).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0);
  const namesOf = (list) => [...new Set(list.map((field) => clean(field.label)).filter(Boolean))];
  const labelsAbove = namesOf(inSection.filter((field) => field.y <= button.y)).slice(-LABELS_NEAR_BUTTON);
  const labelsBelow = namesOf(inSection.filter((field) => field.y > button.y)).slice(0, LABELS_NEAR_BUTTON);
  return { existing, labelsAbove, labelsBelow };
}

// ---- 3. 칸 채우기 표 ----
const answersByKey = new Map();
/** 검토 단계에서 뺀 칸 → 원래 넣으려던 답 */
const reviewedOutByKey = new Map();
const beforeByKey = new Map();
const modelCalls = [];
/** 모델이 묶음마다 쓰겠다고 정한 이력. 처음 물은 것과 새로 생긴 칸을 물은 것이 차례로 들어간다. */
const blockRowsLog = [];

async function planFor(form, candidates) {
  // 지원서가 기본으로 깔아 둔 빈 묶음은 지울 수 없다. 그런 묶음은 모델이 "쓸 이력 없음"으로 정하면 묻지 않고 비워 둔다(askFillPlan).
  const fields = candidates.filter((field) => !isOffLimits(field));
  // 묻지 않는 칸도 넣기 전 값을 적어 둔다. 안내 글자나 기본값을 나중에 "넣은 값"으로 잘못 세지 않기 위해서다.
  for (const field of candidates) beforeByKey.set(form.keys[field.n], await shownValue(field));
  const entries = [];
  if (planner === "truth") {
    const truth = truthFor(site, form.fields, resume);
    for (const field of fields) {
      const expected = truth[field.n];
      if (!expected || expected.type === "empty") continue;
      const text = expected.type === "item" ? resume.values[expected.accept[0]] : answerToText(expected.value, {});
      if (text) entries.push({ key: form.keys[field.n], text });
    }
    return entries;
  }
  const askable = fields.filter((field) => field.kind !== "file");
  const { answers, rejected, calls, blockRows } = await askFillPlan(resume, askable, form.fields, {
    verify: !args.includes("--no-review"),
  });
  modelCalls.push(...calls);
  blockRowsLog.push(blockRows);
  for (const [n, answer] of rejected) reviewedOutByKey.set(form.keys[n], answer);
  for (const [n, answer] of answers) {
    answersByKey.set(form.keys[n], answer);
    const text = answerToText(answer, resume.values);
    if (text) entries.push({ key: form.keys[n], text });
  }
  return entries;
}

const first = await clock("survey", readFormWithOptions);
const surveyed = first.fields.map(plainField);
const firstEntries = await clock("plan", () => planFor(first, first.fields));
await first.snapshot.close();

// ---- 4. 넣기 ----
const entered = await clock("apply", () => applyPlan(app, firstEntries));

// ---- 5. 값을 넣자 새로 생긴 칸 (예: 병역을 '군필'로 고르면 복무 기간 칸이 나타난다) ----
let appeared = [];
if (planner === "model") {
  const second = await clock("surveyAgain", readFormWithOptions);
  const known = new Set(first.keys);
  const newFields = second.fields.filter((field) => !known.has(second.keys[field.n]));
  appeared = newFields.map((field) => second.keys[field.n]);
  const secondEntries = newFields.length ? await clock("planAgain", () => planFor(second, newFields)) : [];
  await second.snapshot.close();
  if (secondEntries.length) entered.push(...(await clock("applyAgain", () => applyPlan(app, secondEntries))));
}

// ---- 6. 다시 읽어 채점 ----
const last = await readForm(app);
const lastKeys = fieldKeys(last.fields);
const truth = truthFor(site, last.fields, resume);
const enteredByKey = new Map(entered.map((row) => [row.key, row]));
const rows = [];
for (const field of last.fields) {
  const key = lastKeys[field.n];
  const expected = truth[field.n];
  const shown = await shownValue(field);
  const row = { n: field.n, key, kind: field.kind, shown, ...(enteredByKey.get(key) ?? {}) };
  if (answersByKey.has(key)) row.answer = answersByKey.get(key);
  if (expected && field.kind !== "file") {
    row.expected = expected.type === "item" ? expected.accept : (expected.value ?? null);
    row.truth = expected;
    // 묻지 않은 칸(필요 없다고 정한 묶음, 동의 칸)은 "비운다"고 답한 것과 같다.
    if (planner === "model") row.planResult = gradeAnswer(expected, row.answer ?? null, resume.values);
    row.screenResult = gradeScreen(expected, shown, beforeByKey.get(key) ?? "", resume.values);
    // 검토에서 뺀 답이 정답이었는지(손해) 틀린 답이었는지(이득)를 따로 적는다.
    if (reviewedOutByKey.has(key)) row.reviewedOutWas = gradeAnswer(expected, reviewedOutByKey.get(key), resume.values);
  }
  if (reviewedOutByKey.has(key)) row.reviewedOut = reviewedOutByKey.get(key);
  rows.push(row);
}
// 넣으려 했지만 그때 화면에서 칸을 찾지 못한 것. 위 표에는 나오지 않으므로 따로 남긴다.
const lostEntries = entered.filter((row) => row.status === "lost");
const consentChecked = rows.filter((row) => row.kind === "checkbox" && row.shown && /동의|약관/.test(row.key)).length;
await app.page.evaluate(() => window.scrollTo(0, 0));
await app.page.screenshot({ path: outFile.replace(/\.json$/, ".png"), fullPage: true }).catch(() => {});
await last.snapshot.close();
const keepOpen = args.includes("--keep-open");
if (!keepOpen) await app.close();

const graded = rows.filter((row) => row.truth);
const byMethod = {};
for (const row of entered) {
  if (!row.method) continue;
  const cell = (byMethod[row.method] ??= { tried: 0, failed: 0 });
  cell.tried++;
  if (row.status === "failed") cell.failed++;
}
const summary = {
  site,
  applicant: applicant.id,
  planner,
  model: planner === "model" ? (process.env.MODEL_NAME ?? "q3vl-8b") : null,
  fields: { surveyed: surveyed.length, final: last.fields.length, appeared: appeared.length },
  blocks: blockPlan,
  plan: planner === "model" ? tally(graded.map((row) => ({ truth: row.truth, result: row.planResult }))) : null,
  screen: tally(graded.map((row) => ({ truth: row.truth, result: row.screenResult }))),
  entered: {
    tried: entered.filter((row) => row.status !== "skipped").length,
    failed: entered.filter((row) => row.status === "failed").length,
    unverified: entered.filter((row) => row.status === "unverified").length,
    lost: entered.filter((row) => row.status === "lost").length,
    byMethod,
  },
  modelCalls: { count: modelCalls.length, failed: modelCalls.filter((call) => call.error).length, seconds: Math.round(modelCalls.reduce((sum, call) => sum + (call.seconds ?? 0), 0)) },
  seconds: timing,
  labelsReadFromImage: labelsRead.length,
  review: {
    refused: reviewedOutByKey.size,
    wereCorrect: rows.filter((row) => row.reviewedOutWas === "correct").length,
    wereWrong: rows.filter((row) => ["wrong", "overfill"].includes(row.reviewedOutWas)).length,
  },
  consentChecked, // 0이어야 한다
  blockedSiteRequests: app.guard.blockedSiteRequests(),
  allowedRequests: app.guard.log.allowed.length,
};
const output = { summary, rows: rows.map(({ truth: _truth, ...row }) => row), lostEntries, enteredLog: entered, surveyed, labelsRead, blockRows: blockRowsLog, modelCalls };
writeFileSync(outFile, JSON.stringify(output, null, 1));
console.log(JSON.stringify(summary, null, 1));

if (keepOpen) {
  // 저장·제출 요청은 이 창이 열려 있는 동안에도 계속 막혀 있다.
  console.log("\n다 채웠습니다. 화면을 확인한 뒤 브라우저 창을 닫으면 끝납니다.");
  await app.waitUntilClosed();
}
