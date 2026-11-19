// apps/web/src에서 화면(src/app)이나 테스트 어디에서도 닿지 않는 파일을 찾는다. 읽기만 한다.
// 정적 import, export ... from, 동적 import("...")를 따라간다. 문자열로 조립한 경로는 따라가지 못한다.
// usage: node scripts/audit/unreachable-web.mjs [--json]
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';

const web = path.resolve(import.meta.dirname, '../../apps/web');
const src = path.join(web, 'src');
const CODE = /\.(ts|tsx|mjs|js|jsx)$/;

function walk(dir) {
  return readdirSync(dir).flatMap(name => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === 'node_modules' || name === '.next' || name === 'out' ? [] : walk(full);
    return [full];
  });
}

function resolve(from, spec) {
  let base;
  if (spec.startsWith('@/')) base = path.join(src, spec.slice(2));
  else if (spec.startsWith('.')) base = path.resolve(path.dirname(from), spec);
  else return null; // 패키지
  const tries = [base, ...['.ts', '.tsx', '.mjs', '.js', '.jsx', '.json', '.css'].map(ext => base + ext),
    ...['index.ts', 'index.tsx', 'index.js'].map(name => path.join(base, name))];
  return tries.find(file => existsSync(file) && statSync(file).isFile()) ?? null;
}

const IMPORT = /(?:import|export)\s+(?:[^'"`;]*?\sfrom\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|require\(\s*['"]([^'"]+)['"]\s*\)/g;
// 테스트는 소스 파일을 경로 문자열로 읽기도 한다(readFileSync, 번들 진입점). 그런 문자열도 참조로 본다.
const PATHLIKE = /['"`]((?:\.\.?\/)+[\w./@-]+\.(?:ts|tsx|mjs|js|json|css))['"`]/g;

function edges(file, alsoPaths) {
  const text = readFileSync(file, 'utf8');
  const out = new Set();
  for (const match of text.matchAll(IMPORT)) { const hit = resolve(file, match[1] ?? match[2] ?? match[3]); if (hit) out.add(hit); }
  if (alsoPaths) for (const match of text.matchAll(PATHLIKE)) { const hit = resolve(file, match[1]); if (hit) out.add(hit); }
  return out;
}

function reach(roots, alsoPaths) {
  const seen = new Set(roots), queue = [...roots];
  while (queue.length) {
    const file = queue.pop();
    if (!CODE.test(file)) continue;
    for (const next of edges(file, alsoPaths && !file.startsWith(src))) if (!seen.has(next)) { seen.add(next); queue.push(next); }
  }
  return seen;
}

const all = walk(src).filter(file => CODE.test(file));
const appRoots = walk(path.join(src, 'app')).filter(file => CODE.test(file));
const testRoots = existsSync(path.join(web, 'tests')) ? walk(path.join(web, 'tests')).filter(file => CODE.test(file)) : [];
const fromApp = reach(appRoots, false);
const fromTests = reach(testRoots, true);
const rel = file => path.relative(web, file).replaceAll('\\', '/');
const lines = file => readFileSync(file, 'utf8').split('\n').length;
const dead = all.filter(file => !fromApp.has(file) && !fromTests.has(file));
const testOnly = all.filter(file => !fromApp.has(file) && fromTests.has(file));
const report = { files: all.length, reachableFromApp: all.filter(file => fromApp.has(file)).length,
  unreachable: dead.map(file => ({ file: rel(file), lines: lines(file) })), testOnly: testOnly.map(file => ({ file: rel(file), lines: lines(file) })) };
if (process.argv.includes('--json')) console.log(JSON.stringify(report, null, 1));
else {
  console.log(`소스 ${report.files}개, 화면에서 닿는 파일 ${report.reachableFromApp}개`);
  console.log(`어디서도 닿지 않음 ${dead.length}개 / ${report.unreachable.reduce((sum, row) => sum + row.lines, 0)}줄`);
  for (const row of report.unreachable) console.log(`  ${String(row.lines).padStart(5)}  ${row.file}`);
  console.log(`테스트에서만 닿음 ${testOnly.length}개 / ${report.testOnly.reduce((sum, row) => sum + row.lines, 0)}줄`);
  for (const row of report.testOnly) console.log(`  ${String(row.lines).padStart(5)}  ${row.file}`);
}
