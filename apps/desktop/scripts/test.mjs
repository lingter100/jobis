// 단위 시험 실행기. 기존 시험은 "허가 없는 쓰기는 모두 막힌다"를 전제로 쓰였으므로 엄격 모드에서 돌린다(ADR-0166).
// 기본 동작(제출만 막기)은 tests/generic-submit-only-guard.test.mjs가 환경 값을 직접 바꿔 가며 확인한다.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

const files = process.argv.slice(2).length ? process.argv.slice(2)
  : readdirSync(new URL('../tests/', import.meta.url)).filter(name => name.endsWith('.test.mjs')).sort().map(name => 'tests/' + name);
const result = spawnSync(process.execPath, ['--test', '--test-concurrency=4', ...files], {
  cwd: new URL('..', import.meta.url), stdio: 'inherit',
  env: { ...process.env, JOBIS_REQUEST_GUARD: process.env.JOBIS_REQUEST_GUARD ?? 'strict' },
});
process.exit(result.status ?? 1);
