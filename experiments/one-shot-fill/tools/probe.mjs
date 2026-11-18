// 공고 주소를 한 번씩 열어 로그인 없이 지원서 입력 화면까지 가는지 본다. GET 이외의 요청은 막는다. 값은 넣지 않는다.
// usage: node probe.mjs <주소 목록.json: [{id,company,url}]> <출력.json> [--desktop <apps/desktop 경로>]
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const flag = (name, fallback) => { const at = args.indexOf(name); return at >= 0 ? args[at + 1] : fallback; };
const desktop = path.resolve(flag('--desktop', path.resolve(import.meta.dirname, '../../../apps/desktop')));
const require = createRequire(pathToFileURL(path.join(desktop, 'package.json')));
const { chromium } = require('playwright');
const list = JSON.parse(readFileSync(args[0], 'utf8'));

const browser = await chromium.launch({ headless: true, executablePath: path.join(desktop, 'browser/chromium-1248/chrome-win64/chrome.exe') });
const summary = () => document.readyState && (() => {
  const visible = element => element.checkVisibility?.({ visibilityProperty: true, opacityProperty: true });
  const controls = [...document.querySelectorAll('input,textarea,select,[role="combobox"],[role="textbox"]')].filter(visible)
    .filter(element => !['hidden', 'submit', 'button', 'search'].includes(element.type));
  return {
    fields: controls.length, password: controls.some(element => element.type === 'password'), files: controls.filter(element => element.type === 'file').length,
    text: document.body.innerText.replace(/\s+/g, ' ').slice(0, 160),
  };
})();
const results = [];
for (const item of list) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ko-KR' });
  let blocked = 0;
  await context.route('**/*', route => route.request().method() === 'GET' ? route.continue() : (blocked++, route.abort('blockedbyclient')));
  const page = await context.newPage();
  const row = { ...item, steps: [] };
  try {
    await page.goto(item.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {});
    await page.waitForTimeout(1500);
    let state = await page.evaluate(summary);
    row.steps.push(['open', state.fields]);
    for (let hop = 0; hop < 2 && state.fields < 5 && !state.password; hop++) {
      const control = page.locator('a:visible,button:visible,[role="button"]:visible').filter({ hasText: /^(?:\s*)(?:지원하기|지원서 작성|입사지원|지원서 작성하기|바로 지원|Apply|Apply now|Apply for this job)(?:\s*)$/i }).first();
      if (!await control.count()) break;
      const pages = context.pages().length;
      await control.click({ timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(3500);
      const target = context.pages().length > pages ? context.pages().at(-1) : page;
      await target.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
      state = await target.evaluate(summary);
      row.finalUrl = target.url();
      row.steps.push(['click', state.fields]);
    }
    row.finalUrl ??= page.url();
    Object.assign(row, { fields: state.fields, password: state.password, files: state.files, text: state.text, blocked });
    row.open = state.fields >= 5 && !state.password;
  } catch (error) { row.error = String(error.message).split('\n')[0].slice(0, 120); }
  results.push(row);
  console.log([row.open ? 'OPEN ' : 'no   ', row.company, row.fields ?? '-', row.password ? 'pw' : '', new URL(row.finalUrl ?? item.url).host, row.error ?? ''].join(' | '));
  await context.close();
  await new Promise(resolve => setTimeout(resolve, 1500));
}
writeFileSync(args[1], JSON.stringify(results, null, 1));
await browser.close();
