// 지원서 화면을 훑는다: 칸 목록, 고르는 칸의 선택지, 칸 위치, 전체 화면 그림을 모은다. 값은 넣지 않는다.
// 훑는 동안 사이트로 나가는 GET 이외의 요청은 모두 막는다. 그래서 단추를 눌러도 저장·제출되지 않는다.
// usage: node survey.mjs <지원서 주소> <출력 폴더> <이름> [--desktop <apps/desktop 경로>] [--add <추가 단추를 누를 횟수, 기본 1>] [--headed]
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const flag = (name, fallback) => { const at = args.indexOf(name); return at >= 0 ? args[at + 1] : fallback; };
const [url, outDir, name] = args;
const desktop = path.resolve(flag('--desktop', path.resolve(import.meta.dirname, '../../../apps/desktop')));
const addTimes = Number(flag('--add', '1'));
const require = createRequire(pathToFileURL(path.join(desktop, 'package.json')));
const { chromium } = require('playwright');
const { captureGenericActionPage } = await import(pathToFileURL(path.join(desktop, 'src/generic-action-observer.mjs')).href);

const norm = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const isField = e => e.type === 'file' || ['input', 'textarea', 'select'].includes(e.tag) || ['combobox', 'textbox', 'checkbox', 'radio', 'switch'].includes(e.role);
const isAdd = e => ['button', 'a'].includes(e.tag) && /추가/.test(norm(e.name)) && !/파일|첨부|사진|이미지/.test(norm(e.name));

mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ headless: !args.includes('--headed'), executablePath: flag('--browser', path.join(desktop, 'browser/chromium-1248/chrome-win64/chrome.exe')) });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ko-KR' });
const blocked = [];
await context.route('**/*', route => {
  const request = route.request();
  if (request.method() === 'GET') return route.continue();
  blocked.push([request.method(), new URL(request.url()).origin + new URL(request.url()).pathname.slice(0, 60)]);
  return route.abort('blockedbyclient');
});
const page = await context.newPage();
const started = Date.now();
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(2500);

const origin = new URL(page.url()).origin;
const ctx = { allowedOrigin: origin, ownerId: 'survey', jobId: 'survey', siteSessionId: 'survey', assertCurrent: async () => {} };
const capture = () => captureGenericActionPage(page, ctx);
const log = [];

// 1) 항목 추가: 보이는 '추가' 단추를 정해진 횟수만큼 누른다. 누를 때마다 화면을 다시 읽는다.
for (let round = 0; round < addTimes; round++) {
  let snapshot = await capture();
  const adds = snapshot.observation.elements.filter(isAdd).map(e => [norm(e.name), norm(e.context)]);
  await snapshot.close();
  for (const [label, section] of adds) {
    snapshot = await capture();
    const element = snapshot.observation.elements.find(e => isAdd(e) && norm(e.name) === label && norm(e.context) === section);
    const target = element && snapshot.targets.get(element.ref);
    let ok = false;
    if (target) { try { await target.handle.click({ timeout: 4000 }); ok = true; await page.waitForTimeout(500); } catch { /* 누르지 못한 단추는 건너뛴다 */ } }
    log.push({ step: 'add', label, section, ok });
    await snapshot.close();
  }
}

// 2) 칸 목록과 선택지
let snapshot = await capture();
const fields = [];
for (const element of snapshot.observation.elements.filter(isField)) {
  const target = snapshot.targets.get(element.ref);
  const box = await target.handle.boundingBox().catch(() => null);
  const scrollY = await page.evaluate(() => window.scrollY);
  let options = (element.options ?? []).map(option => norm(typeof option === 'string' ? option : option.label ?? option.text)).filter(Boolean);
  let opened = false;
  const searchInput = element.role === 'combobox' && element.tag === 'input';
  if (!options.length && element.role === 'combobox' && !element.disabled) {
    opened = true;
    try {
      await target.handle.click({ timeout: 4000 });
      const read = () => target.handle.evaluate(control => {
        const text = value => String(value ?? '').replace(/\s+/g, ' ').trim();
        const ids = ['aria-controls', 'aria-owns'].flatMap(key => (control.getAttribute(key) ?? '').split(/\s+/)).filter(Boolean);
        const lists = ids.map(id => document.getElementById(id)).filter(Boolean);
        const nodes = lists.length ? lists.flatMap(list => [...list.querySelectorAll('[role="option"]')]) : [...document.querySelectorAll('[role="option"]')];
        return nodes.filter(node => node.checkVisibility?.({ visibilityProperty: true, opacityProperty: true })).map(node => text(node.innerText)).filter(Boolean);
      }).catch(() => []);
      for (const until = Date.now() + 2000; !(options = await read()).length && Date.now() < until;) await page.waitForTimeout(150);
    } catch { /* 열지 못한 칸은 선택지 없이 둔다 */ }
    for (let attempt = 0; attempt < 2; attempt++) {
      if (await target.handle.evaluate(control => control.getAttribute('aria-expanded') !== 'true').catch(() => true)) break;
      await page.keyboard.press('Escape').catch(() => {}); await page.waitForTimeout(150);
    }
  }
  fields.push({
    index: fields.length, label: norm(element.name), context: norm(element.context), tag: element.tag, role: element.role ?? '', type: element.type ?? '',
    required: !!element.required, valuePresent: element.valuePresent ?? null, searchInput,
    options: [...new Set(options)].slice(0, 80), opened, limits: element.limits ?? [],
    box: box ? { x: Math.round(box.x), y: Math.round(box.y + scrollY), w: Math.round(box.width), h: Math.round(box.height) } : null,
  });
}
await snapshot.close();

// 3) 전체 화면 그림
await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(400);
const shot = path.join(outDir, `screen-${name}.png`);
await page.screenshot({ path: shot, fullPage: true });
const size = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight }));
writeFileSync(path.join(outDir, `survey-${name}.json`), JSON.stringify({ name, url: page.url(), surveyedAt: new Date().toISOString(), seconds: Math.round((Date.now() - started) / 1000), page: size, fields, log, blocked }, null, 1));
console.log(JSON.stringify({ name, url: page.url(), seconds: Math.round((Date.now() - started) / 1000), fields: fields.length, withOptions: fields.filter(f => f.options.length).length,
  opened: fields.filter(f => f.opened).length, adds: log.filter(row => row.step === 'add').length, addOk: log.filter(row => row.ok).length, blocked: blocked.length, page: size }));
await browser.close();
