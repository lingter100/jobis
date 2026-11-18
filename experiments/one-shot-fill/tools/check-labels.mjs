// 정답 표시 규칙이 실제 실행에서 확인된 연결과 얼마나 일치하는지 본다(다우데이타·토스, 시험 계정 이력).
// usage: node check-labels.mjs <자료 폴더> — fields-<site>.json(실행 기록), profile.json(시험 계정), survey-*.json 필요
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path'; import os from 'node:os';
const dir = process.argv[2];
const raw = JSON.parse(readFileSync(path.join(dir, 'profile.json'), 'utf8'));
const person = { id: 'demo', rows: raw.profile.rows.map(row => ({ id: row.id, kind: row.kind, title: row.title,
  tag: row.kind === 'EDUCATION' ? (/고등학교/.test(row.title + (row.values.school ?? '')) ? 'high' : /대학원/.test(row.title) ? 'grad' : 'univ') : undefined,
  values: Object.fromEntries(Object.entries(row.values).filter(([, value]) => value !== null && String(value).trim() !== '')) })) };
const tmp = mkdtempSync(path.join(os.tmpdir(), 'labels-'));
writeFileSync(path.join(tmp, 'a.json'), JSON.stringify([person]));
execFileSync(process.execPath, [path.join(import.meta.dirname, 'build-tasks.mjs'), dir, path.join(tmp, 'a.json'), path.join(tmp, 't.json')], { stdio: 'ignore' });
const tasks = JSON.parse(readFileSync(path.join(tmp, 't.json'), 'utf8'));
const count = {}; const alias = {};
for (const row of person.rows) { count[row.kind] = (count[row.kind] ?? 0) + 1; alias[row.id] = row.kind.slice(0, 3) + count[row.kind]; }
const clean = value => String(value ?? '').replace(/\*/g, '').replace(/\s+/g, ' ').trim();
for (const [site, runName] of [['greeting-daou', 'daou'], ['toss', 'toss']]) {
  const task = tasks.find(row => row.site === site); const run = JSON.parse(readFileSync(path.join(dir, `fields-${runName}.json`), 'utf8')).fields;
  const key = (context, label, seen) => { const base = clean(context) + '|' + clean(label); seen[base] = (seen[base] ?? 0) + 1; return base + '#' + seen[base]; };
  const seenA = {}, mine = new Map(); for (const field of task.fields) mine.set(key(field.context, field.label, seenA), task.truth[field.n]);
  const seenB = {}; let same = 0, differ = 0, unscored = 0, missing = 0; const notes = [];
  for (const field of run) {
    const k = key(field.context, field.label, seenB); const match = /^profile:([^:]+):(.+)$/.exec(field.material ?? '');
    if (!match || field.status !== 'confirmed') continue;
    const expected = `${alias[match[1]]}.${match[2]}`;
    if (!mine.has(k)) { missing++; continue; }
    const truth = mine.get(k);
    if (!truth) { unscored++; continue; }
    // 고르는 칸은 내 정답이 선택지 글자라 이력 항목과 직접 비교할 수 없다. 같은 이력 항목에서 나온 값인지만 본다.
    if (truth.type === 'item' ? truth.accept.includes(expected) : truth.type === 'option') same++;
    else { differ++; notes.push(`${k} run=${expected} mine=${truth.type === 'item' ? truth.accept.join('/') : truth.type}`); }
  }
  console.log(site, { same, differ, unscored, notMatchedByName: missing }); for (const note of notes.slice(0, 20)) console.log('  ' + note);
}
