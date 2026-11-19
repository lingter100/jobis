// 두 번째 시험(넣기): 모델이 정한 표를 실제 지원서 화면에 넣고, 넣은 뒤 화면을 다시 읽어 비교한다.
// 사이트로 나가는 GET 이외의 요청은 모두 막는다. 저장·제출은 일어나지 않는다. 판단은 하지 않고 "이 칸에 이 값"만 수행한다.
// usage: node apply.mjs --tasks tasks.json --result results/8b-text.json --task <site>__<applicant> --survey survey-<site>.json --out out.json
//        [--desktop <apps/desktop>] [--add 1] [--headed] [--truth]   (--truth: 모델 답 대신 정답 표를 넣는다. 넣는 코드만 재려는 용도)
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const flag = (name, fallback) => { const at = args.indexOf(name); return at >= 0 ? args[at + 1] : fallback; };
const desktop = path.resolve(flag('--desktop', path.resolve(import.meta.dirname, '../../../apps/desktop')));
const require = createRequire(pathToFileURL(path.join(desktop, 'package.json')));
const { chromium } = require('playwright');
const load = name => import(pathToFileURL(path.join(desktop, 'src', name)).href);
const { captureGenericActionPage } = await load('generic-action-observer.mjs');
const { selectGenericCombobox } = await load('generic-combobox.mjs');
const { fillDateSegments, normalizeDateText } = await load('generic-date-segments.mjs');
const { pickCalendarTriggerDate } = await load('generic-calendar-trigger.mjs');
const { pickAddressFromSearch } = await load('generic-address-search.mjs');
const { genericCorporateNameEquals } = await load('generic-option-alias.mjs');

const task = JSON.parse(readFileSync(flag('--tasks'), 'utf8')).find(row => row.id === flag('--task'));
const survey = JSON.parse(readFileSync(flag('--survey'), 'utf8'));
const values = Object.fromEntries(task.items.map(item => [item.id, item.value]));
const norm = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const clean = value => norm(value).replace(/\*/g, '').trim();

// 넣을 표: 칸 번호 → 글자. 이력 id는 그 값으로 바꾼다.
const plan = new Map();
if (args.includes('--truth')) {
  for (const [n, truth] of Object.entries(task.truth)) {
    if (truth.type === 'item') plan.set(Number(n), values[truth.accept[0]]);
    else if (truth.type === 'option' && truth.value !== '비움') plan.set(Number(n), truth.value);
  }
} else {
  const result = JSON.parse(readFileSync(flag('--result'), 'utf8')).results.find(row => row.id === task.id);
  for (const row of result.rows) {
    const answer = row.answer === null || row.answer === undefined ? '' : norm(row.answer);
    if (!answer || ['null', '없음', '비움'].includes(answer)) continue;
    plan.set(row.n, values[answer] ?? answer);
  }
}

const isField = e => e.type === 'file' || ['input', 'textarea', 'select'].includes(e.tag) || ['combobox', 'textbox', 'checkbox', 'radio', 'switch'].includes(e.role);
const isAdd = e => ['button', 'a'].includes(e.tag) && /추가/.test(norm(e.name)) && !/파일|첨부|사진|이미지/.test(norm(e.name));

const browser = await chromium.launch({ headless: !args.includes('--headed'), executablePath: path.join(desktop, 'browser/chromium-1248/chrome-win64/chrome.exe') });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ko-KR' });
const blocked = [], allowedSearch = [];
let typing = null; // 지금 넣고 있는 칸의 글자. 검색 요청인지 가리는 데 쓴다.
const forms = text => [text, JSON.stringify(text).slice(1, -1), encodeURIComponent(text)];
await context.route('**/*', route => {
  const request = route.request();
  if (request.method() === 'GET') return route.continue();
  // 검색해서 고르는 칸은 검색어를 POST로 보내는 사이트가 있다(그리팅 학교명·회사명). 지금 넣는 검색어 하나만 담긴 짧은 요청만 통과시킨다.
  // 다른 칸의 값이 함께 들어 있거나 길면 저장 요청일 수 있으므로 막는다.
  const body = request.postData() ?? '';
  if (typing && request.method() === 'POST' && body.length <= 1500 && forms(typing).some(form => body.includes(form)) &&
    ![...plan.values()].some(other => other !== typing && !typing.includes(String(other)) && String(other).length >= 4 && forms(String(other)).some(form => body.includes(form)))) {
    allowedSearch.push(new URL(request.url()).pathname.slice(0, 60));
    return route.continue();
  }
  // 목록을 불러오는 짧은 조회(예: 그리팅 학교 목록 `["","HIGH_SCHOOL"]`)도 막으면 화면이 깨진다. 지원서 사이트로 가는 아주 짧은 요청이고
  // 넣으려는 값이 하나도 들어 있지 않으면 조회로 보고 통과시킨다. 저장 요청은 값이 들어 있어 여기에 걸리지 않는다.
  if (request.method() === 'POST' && new URL(request.url()).origin === new URL(survey.url).origin && body.length <= 300 &&
    ![...plan.values()].some(other => String(other).length >= 2 && forms(String(other)).some(form => body.includes(form)))) {
    allowedSearch.push('lookup:' + new URL(request.url()).pathname.slice(0, 50));
    return route.continue();
  }
  blocked.push([request.method(), new URL(request.url()).origin + new URL(request.url()).pathname.slice(0, 70),
    ...(new URL(request.url()).origin === new URL(survey.url).origin ? [`typing=${typing ?? '-'}`, `len=${body.length}`, body.slice(0, 160)] : [])]);
  return route.abort('blockedbyclient');
});
const page = await context.newPage();
const started = Date.now();
await page.goto(survey.url, { waitUntil: 'domcontentloaded', timeout: 45000 });
await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(2500);
const ctx = { allowedOrigin: new URL(page.url()).origin, ownerId: 'apply', jobId: 'apply', siteSessionId: 'apply', assertCurrent: async () => {} };
// 넣은 직후에는 목록·달력이 떠 있거나 화면이 다시 그려지는 중이라 읽기가 실패할 수 있다. 닫고 잠깐 기다렸다가 다시 읽는다.
const capture = async () => {
  let last;
  for (let attempt = 0; attempt < 4; attempt++) {
    try { return await captureGenericActionPage(page, ctx); }
    catch (error) { last = error; await page.keyboard.press('Escape').catch(() => {}); await page.waitForTimeout(600 + attempt * 600); }
  }
  throw last;
};

// 훑을 때와 같은 방식으로 항목 추가를 눌러 같은 칸 구성을 만든다.
for (let round = 0; round < Number(flag('--add', '1')); round++) {
  let snapshot = await capture();
  const adds = snapshot.observation.elements.filter(isAdd).map(e => [norm(e.name), norm(e.context)]);
  await snapshot.close();
  for (const [label, section] of adds) {
    snapshot = await capture();
    const element = snapshot.observation.elements.find(e => isAdd(e) && norm(e.name) === label && norm(e.context) === section);
    const target = element && snapshot.targets.get(element.ref);
    if (target) await target.handle.click({ timeout: 4000 }).then(() => page.waitForTimeout(500)).catch(() => {});
    await snapshot.close();
  }
}

// 화면을 읽어 논리 칸(같은 묶음의 라디오는 하나)으로 만든다. build-tasks.mjs와 같은 방식이어야 번호가 맞는다.
async function logical(snapshot) {
  const scrollY = await page.evaluate(() => window.scrollY);
  const out = [];
  for (const element of snapshot.observation.elements.filter(isField)) {
    if (norm(element.name) === 'select' && element.tag === 'select') continue;
    const target = snapshot.targets.get(element.ref);
    const box = await target.handle.boundingBox().catch(() => null);
    const y = box ? Math.round(box.y + scrollY) : 0;
    const radio = element.role === 'radio' || element.type === 'radio';
    const last = out.at(-1);
    if (radio && last?.kind === 'radio' && last.context === norm(element.context) && Math.abs(y - last.lastY) < 400) { last.members.push({ label: norm(element.name), target }); last.lastY = y; continue; }
    const searchInput = element.role === 'combobox' && element.tag === 'input';
    const kind = radio ? 'radio' : element.type === 'file' ? 'file' : (element.role === 'checkbox' || element.type === 'checkbox') ? 'checkbox'
      : searchInput ? 'search' : (element.role === 'combobox' || element.tag === 'select') ? 'select' : element.tag === 'textarea' ? 'textarea' : 'text';
    out.push({ context: norm(element.context), label: radio ? '' : norm(element.name), kind, lastY: y, target, element, members: radio ? [{ label: norm(element.name), target }] : [] });
  }
  return out;
}
const shown = async field => {
  if (field.kind === 'radio') {
    for (const member of field.members) if (await member.target.handle.evaluate(e => e.checked === true || e.getAttribute('aria-checked') === 'true').catch(() => false)) return member.label;
    return '';
  }
  if (field.kind === 'checkbox') return await field.target.handle.evaluate(e => e.checked === true || e.getAttribute('aria-checked') === 'true').catch(() => false) ? '체크' : '';
  // 날짜 조각·달력 단추·맞춤 선택 칸은 화면 읽기 코드가 계산한 현재 값을 쓴다(조각을 합친 날짜, 단추에 보이는 선택 값).
  if (typeof field.target.meta.state === 'string' && field.target.meta.state && (field.target.meta.dateSegments || field.target.meta.calendarDate)) return norm(field.target.meta.state);
  if (field.element.tag === 'select') return norm(await field.target.handle.evaluate(e => e.selectedOptions?.[0]?.label ?? '').catch(() => ''));
  return norm(await field.target.handle.evaluate(e => ('value' in e && e.tagName !== 'BUTTON' ? e.value : e.innerText || e.textContent || '')).catch(() => ''));
};
const digits = value => String(value).replace(/\D/g, '');
const same = (wanted, got) => {
  const a = clean(wanted), b = clean(got);
  if (!b) return false;
  if (a === b || b.includes(a)) return true;
  if (/^\d{4}-\d{2}(-\d{2})?$/.test(a) && digits(b) && (digits(b) === digits(a) || digits(b).startsWith(digits(a)) && digits(a).length >= 6 || digits(a).startsWith(digits(b)) && digits(b).length === 6)) return true;
  if (digits(a).length >= 9 && digits(a) === digits(b)) return true; // 전화번호
  return genericCorporateNameEquals(a, b);
};

let snapshot = await capture();
let fields = await logical(snapshot);
const expected = task.fields;
const aligned = fields.length === expected.length && fields.every((field, n) => field.kind === expected[n].kind && clean(field.label) === clean(expected[n].label));
const before = await Promise.all(fields.map(shown));
// 값을 넣으면 칸이 새로 생기는 지원서가 있다(병역을 '군필'로 고르면 복무 기간 칸이 나타남). 번호 대신 "묶음|이름|종류#몇 번째"로 칸을 찾는다.
const keysOf = list => { const seen = {}; return list.map(field => { const base = `${clean(field.context)}|${clean(field.label) || (field.options ?? field.members.map(m => m.label)).join('/')}|${field.kind}`; seen[base] = (seen[base] ?? 0) + 1; return `${base}#${seen[base]}`; }); };
const expectedKeys = keysOf(expected);
const locate = n => keysOf(fields).indexOf(expectedKeys[n]);
const rows = [];
if (aligned) {
  for (const [n, text] of [...plan].sort((a, b) => a[0] - b[0])) {
    const at = locate(n);
    if (at < 0) { rows.push({ n, context: expected[n].context, label: expected[n].label, kind: expected[n].kind, intended: text, status: 'lost', error: 'FIELD_NOT_FOUND_AFTER_CHANGE' }); continue; }
    let field = fields[at]; const row = { n, context: field.context, label: field.label || field.members.map(m => m.label).join('/'), kind: field.kind, intended: text };
    const meta = field.target.meta; const t0 = Date.now();
    typing = ['search', 'select'].includes(field.kind) || meta.addressSearch ? String(text) : null;
    try {
      if (field.kind === 'file') { row.status = 'skipped'; rows.push(row); continue; }
      if (field.kind === 'radio') {
        const member = field.members.find(m => clean(m.label) === clean(text));
        if (!member) throw new Error('NO_SUCH_OPTION');
        row.method = 'radio';
        await member.target.handle.click({ timeout: 5000 }).catch(() => member.target.handle.evaluate(e => e.click()));
      } else if (field.kind === 'checkbox') {
        row.method = 'checkbox';
        if (clean(text) === '체크' && !await shown(field)) await field.target.handle.click({ timeout: 5000 }).catch(() => field.target.handle.evaluate(e => e.click()));
      } else if (meta.dateSegments) { row.method = 'dateSegments'; await fillDateSegments(page, field.target.handle, normalizeDateText(text) ?? text); }
      else if (meta.calendarDate) { row.method = 'calendar'; await pickCalendarTriggerDate(page, field.target.handle, normalizeDateText(text) ?? text, meta.calendarPart); }
      else if (meta.addressSearch) { row.method = 'addressSearch'; await pickAddressFromSearch(page, field.target.handle, text); }
      else if (field.element.tag === 'select') { row.method = 'nativeSelect'; await field.target.handle.selectOption({ label: text }, { timeout: 5000 }); }
      else if (meta.role === 'combobox' && (field.element.type === 'email' || /e-?mail|이메일/i.test(field.label))) { row.method = 'fill'; await field.target.handle.fill(text, { timeout: 5000 }); await page.keyboard.press('Escape').catch(() => {}); }
      else if (meta.role === 'combobox') { row.method = field.kind === 'search' ? 'searchSelect' : 'customSelect'; await selectGenericCombobox({ target: field.target, text, check: async () => {} }); }
      else { row.method = 'fill'; await field.target.handle.fill(text, { timeout: 5000 }); }
    } catch (error) { row.error = String(error?.code ?? error?.message ?? error).split('\n')[0].slice(0, 120); await page.keyboard.press('Escape').catch(() => {}); }
    row.ms = Date.now() - t0;
    await page.waitForTimeout(100); typing = null;
    rows.push(row);
    // 넣은 뒤 화면이 다시 그려질 수 있다. 칸 수가 그대로면 다시 읽은 것으로 이어가고, 달라지면(값에 따라 칸이 생김) 이후 번호를 믿을 수 없어 멈춘다.
    await page.waitForTimeout(150);
    await snapshot.close();
    try { snapshot = await capture(); }
    catch (error) { row.captureFailed = String(error?.code ?? error?.message).slice(0, 80); row.pageUrl = page.url(); snapshot = { close: async () => {} }; fields = []; break; }
    const next = await logical(snapshot);
    if (next.length !== fields.length) row.layoutChanged = `${fields.length}→${next.length}`;
    fields = next;
    const now = locate(n);
    row.shownNow = now >= 0 ? await shown(fields[now]) : null; // 넣은 직후의 값. 나중에 화면이 깨져도 이 값은 남는다.
  }
}
// 다시 읽어 비교
const after = await Promise.all(fields.map(shown));
const stillAligned = fields.length === expected.length;
const finalKeys = keysOf(fields);
for (const row of rows) {
  if (row.status === 'skipped' || row.status === 'lost') continue;
  const at = finalKeys.indexOf(expectedKeys[row.n]);
  row.shown = fields.length && at >= 0 ? after[at] : row.shownNow ?? null;
  row.readAt = fields.length && at >= 0 ? 'end' : 'right_after';
  row.status = row.shown === null ? 'unknown' : same(row.intended, row.shown) ? 'ok' : row.shown ? 'mismatch' : 'empty';
  // 검색해서 고르는 칸에 글자는 들어갔지만 목록에서 고르지 못했으면 들어간 것으로 치지 않는다. 사이트가 고르지 않은 글자를 버릴 수 있다.
  if (row.status === 'ok' && row.error && ['searchSelect', 'customSelect'].includes(row.method)) row.status = 'typed_only';
  const truth = task.truth[String(row.n)];
  if (truth) row.planCorrect = truth.type === 'item' ? truth.accept.some(id => norm(values[id]) === norm(row.intended)) : truth.type === 'option' ? norm(truth.value) === norm(row.intended) : false;
}
// 넣으려던 칸이 아닌데 값이 생긴 칸
const planned = new Set(rows.map(row => row.n));
const sideEffects = stillAligned ? fields.map((field, n) => ({ n, field })).filter(({ n }) => !planned.has(n) && !before[n] && after[n])
  .map(({ n, field }) => ({ n, context: field.context, label: field.label, kind: field.kind, shown: after[n].slice(0, 40) })) : [];
const count = name => rows.filter(row => row.status === name).length;
const byMethod = {};
for (const row of rows) { if (!row.method) continue; const cell = byMethod[row.method] ??= { total: 0, ok: 0 }; cell.total++; if (row.status === 'ok') cell.ok++; }
const summary = { task: task.id, source: args.includes('--truth') ? 'truth' : path.basename(flag('--result')), aligned, fieldsNow: fields.length, fieldsExpected: expected.length,
  planned: plan.size, attempted: rows.filter(row => row.status !== 'skipped').length, ok: count('ok'), typedOnly: count('typed_only'), mismatch: count('mismatch'), empty: count('empty'), unknown: count('unknown'),
  lost: count('lost'), newFieldsAppeared: Math.max(0, fields.length - expected.length), layoutChanges: rows.filter(row => row.layoutChanged).map(row => `${row.label}: ${row.layoutChanged}`),
  errors: rows.filter(row => row.error).length, sideEffects: sideEffects.length, byMethod, seconds: Math.round((Date.now() - started) / 1000),
  allowedSearchRequests: allowedSearch.length,
  blockedNonAnalytics: blocked.filter(([, url]) => !/sentry|google|doubleclick|ingest\.|analytics|facebook|clarity|hotjar|amplitude|mixpanel|datadog/.test(url)).length };
await page.evaluate(() => window.scrollTo(0, 0));
await page.screenshot({ path: flag('--out').replace(/\.json$/, '.png'), fullPage: true }).catch(() => {});
writeFileSync(flag('--out'), JSON.stringify({ summary, rows, sideEffects, blocked: [...new Set(blocked.map(row => row.join(' ')))].slice(0, 40) }, null, 1));
console.log(JSON.stringify(summary));
await snapshot.close(); await browser.close();
