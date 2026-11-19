// 테스트 파일을 하나씩 따로 돌려 파일별 결과를 남긴다. 한 파일이 끝나지 않아도 전체가 멈추지 않게 파일마다 제한 시간을 둔다.
// usage: node scripts/audit/run-tests-per-file.mjs <패키지 폴더> <테스트 폴더> <결과.json> [--timeout 120] [--jobs 3] [--match <정규식>] [--known <이미 깨진 파일 목록.json>]
import { spawn, execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const flag = (name, fallback) => { const at = args.indexOf(name); return at >= 0 ? args[at + 1] : fallback; };
const [packageDir, testDir, outFile] = args;
const timeoutMs = Number(flag('--timeout', '120')) * 1000;
const jobs = Number(flag('--jobs', '3'));
const match = new RegExp(flag('--match', '\\.test\\.mjs$'));

const walk = dir => readdirSync(dir).flatMap(name => {
  const full = path.join(dir, name);
  return statSync(full).isDirectory() ? walk(full) : [full];
});
const root = path.resolve(packageDir);
const files = walk(path.join(root, testDir)).filter(file => match.test(file)).sort();

// 제한 시간을 넘긴 테스트는 브라우저 같은 자식 프로세스를 남길 수 있다. 프로세스 나무째 끝낸다.
const killTree = pid => {
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(-pid, 'SIGKILL');
  } catch { /* 이미 끝난 프로세스 */ }
};

function runOne(file) {
  return new Promise(resolve => {
    const started = Date.now();
    const child = spawn(process.execPath, ['--test', file], { cwd: root, env: process.env, detached: process.platform !== 'win32' });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk; });
    child.stderr.on('data', chunk => { output += chunk; });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; killTree(child.pid); }, timeoutMs);
    child.on('close', code => {
      clearTimeout(timer);
      const count = name => Number((output.match(new RegExp(`^ℹ ${name} (\\d+)`, 'm')) ?? [])[1] ?? 0);
      const failed = [...output.matchAll(/^✖ (.+?) \(\d/gm)].map(row => row[1]);
      resolve({ file: path.relative(root, file).split(path.sep).join('/'), status: timedOut ? 'timeout' : code === 0 ? 'pass' : 'fail',
        tests: count('tests'), pass: count('pass'), fail: count('fail'), seconds: Math.round((Date.now() - started) / 1000), failed: [...new Set(failed)].slice(0, 20) });
    });
  });
}

const results = [];
let next = 0;
await Promise.all(Array.from({ length: jobs }, async () => {
  while (next < files.length) {
    const file = files[next++];
    const result = await runOne(file);
    results.push(result);
    console.log(`${result.status.padEnd(7)} ${String(result.seconds).padStart(4)}s  ${result.pass}/${result.tests}  ${result.file}`);
  }
}));
results.sort((a, b) => a.file.localeCompare(b.file));
const total = name => results.filter(row => row.status === name).length;
const summary = { files: results.length, pass: total('pass'), fail: total('fail'), timeout: total('timeout'),
  tests: results.reduce((sum, row) => sum + row.tests, 0), testsPassed: results.reduce((sum, row) => sum + row.pass, 0) };
// 이미 깨져 있다고 기록해 둔 파일은 실패로 치지 않는다. 그 목록에 없는 파일이 깨졌을 때만 실패로 끝낸다.
// 목록에 있는데 통과한 파일은 알려 준다. 고쳐졌으면 목록에서 빼야 한다.
const knownFile = flag('--known');
const known = knownFile ? Object.keys(JSON.parse(readFileSync(path.resolve(root, knownFile), 'utf8'))) : [];
// 여러 파일을 함께 돌릴 때만 가끔 실패하는 테스트가 있다. 목록에 없는 실패는 혼자 한 번 더 돌려 보고, 그때 통과하면 흔들리는 테스트로 따로 적는다.
const flaky = [];
for (const row of results.filter(row => row.status !== 'pass' && !known.includes(row.file))) {
  const again = await runOne(path.join(root, row.file));
  console.log(`retry   ${again.status.padEnd(7)} ${again.pass}/${again.tests}  ${again.file}`);
  if (again.status === 'pass') { flaky.push(row.file); Object.assign(row, again, { flaky: true }); }
}
const regressions = results.filter(row => row.status !== 'pass' && !known.includes(row.file)).map(row => `${row.status} ${row.file}`);
const recovered = results.filter(row => row.status === 'pass' && known.includes(row.file)).map(row => row.file);
Object.assign(summary, { knownFailures: known.length, regressions, recovered, flaky });
writeFileSync(outFile, JSON.stringify({ summary, results }, null, 1));
console.log(JSON.stringify(summary));
if (regressions.length) process.exitCode = 1;
