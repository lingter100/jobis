// unreachable-web.mjs가 찾은 파일을 지우기 전에 확인한다. 읽기만 한다.
// 1) 그 파일들만 가져다 쓰는 스타일·자료 파일, 2) 소스 밖(테스트, 문서, 설정)에서 파일 이름을 글자로 언급하는 곳.
// usage: node scripts/audit/unreachable-web.mjs --json | node scripts/audit/dead-file-references.mjs
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const web = path.resolve(import.meta.dirname, '../../apps/web');
const repo = path.resolve(import.meta.dirname, '../..');
const report = JSON.parse(readFileSync(0, 'utf8'));
const dead = report.unreachable.map(row => row.file);
const posix = file => file.split(path.sep).join('/');

const assets = new Set();
for (const file of dead) {
  const text = readFileSync(path.join(web, file), 'utf8');
  for (const match of text.matchAll(/['"]([^'"]+\.(?:css|json|svg|png|jpg|webp))['"]/g)) {
    const spec = match[1];
    if (!spec.startsWith('@/') && !spec.startsWith('.')) continue;
    const full = spec.startsWith('@/') ? path.join(web, 'src', spec.slice(2)) : path.resolve(path.dirname(path.join(web, file)), spec);
    if (existsSync(full)) assets.add(posix(path.relative(web, full)));
  }
}
const grep = args => { try { return execFileSync('git', ['grep', '-l', ...args], { cwd: repo, encoding: 'utf8' }).trim().split('\n').filter(Boolean); } catch { return []; } };
console.log('삭제 후보가 가져다 쓰는 자료 파일:');
for (const asset of assets) {
  const base = path.basename(asset);
  const users = grep(['-F', base, '--', 'apps/web/src']).filter(user => !dead.includes(posix(path.relative('apps/web', user))));
  console.log(`  ${asset}  ← 다른 사용처 ${users.length}곳${users.length ? ': ' + users.slice(0, 3).join(', ') : ' (함께 지울 후보)'}`);
}
console.log('소스 밖에서 이름으로 언급하는 곳:');
for (const file of dead) {
  const name = path.basename(file).replace(/\.(tsx|ts)$/, '');
  if (name.length < 6 || ['constants', 'account'].includes(name)) continue; // 흔한 낱말은 건너뛴다
  const hits = grep(['-w', name, '--', '.', ':!apps/web/src', ':!docs/audit']);
  if (hits.length) console.log(`  ${name}: ${hits.slice(0, 5).join(', ')}${hits.length > 5 ? ` 외 ${hits.length - 5}` : ''}`);
}
