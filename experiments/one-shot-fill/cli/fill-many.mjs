// 여러 사이트 × 여러 지원자에 cli/fill.mjs를 돌리고 결과를 모아 센다.
// 이미 결과 파일이 있는 조합은 다시 돌리지 않는다. 끊겨도 같은 명령으로 이어서 돌릴 수 있다.
//
// usage: node cli/fill-many.mjs --sites <sites.json> --out <결과 폴더> [--applicants a1,a2] [--parallel 3] [--summary-only]
//   sites.json: [{ "site": "greeting-daou", "url": "https://…" }, …]
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : fallback;
};
const outDir = flag("--out");
const sites = JSON.parse(readFileSync(flag("--sites"), "utf8"));
const allApplicants = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "../data/applicants.json"), "utf8"));
const applicantIds = flag("--applicants")?.split(",") ?? allApplicants.map((row) => row.id);
const parallel = Number(flag("--parallel", "3"));
/** fill.mjs에 그대로 넘기는 선택 사항. */
const passThrough = ["--no-review", "--no-image"].filter((name) => args.includes(name));
mkdirSync(outDir, { recursive: true });

const jobs = sites.flatMap(({ site, url }) =>
  applicantIds.map((applicant) => ({ site, url, applicant, file: path.join(outDir, `${site}__${applicant}.json`) })),
);

function runOne(job) {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [path.resolve(import.meta.dirname, "fill.mjs"), "--url", job.url, "--site", job.site, "--applicant", job.applicant, "--out", job.file, ...passThrough],
      { stdio: ["ignore", "ignore", "pipe"] },
    );
    let stderr = "";
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("close", (code) => {
      if (code !== 0) writeFileSync(job.file.replace(/\.json$/, ".error.txt"), stderr.slice(-3000));
      console.log(`${code === 0 ? "ok  " : "FAIL"} ${job.site} ${job.applicant}`);
      resolve();
    });
  });
}

if (!args.includes("--summary-only")) {
  const queue = jobs.filter((job) => !existsSync(job.file));
  console.log(`돌릴 조합 ${queue.length} / 전체 ${jobs.length}`);
  await Promise.all(
    Array.from({ length: parallel }, async () => {
      for (let job = queue.shift(); job; job = queue.shift()) await runOne(job);
    }),
  );
}

// ---- 모아 세기 ----
const COUNTS = ["fillTotal", "fillCorrect", "wrong", "missed", "emptyTotal", "overfill"];
const emptyCounts = () => Object.fromEntries(COUNTS.map((name) => [name, 0]));
const add = (into, from) => COUNTS.forEach((name) => (into[name] += from[name]));
const percent = (part, whole) => (whole ? `${((part / whole) * 100).toFixed(1)}%` : "-");

const groups = { all: {}, site: {}, applicant: {} };
const cell = (table, key) => (table[key] ??= { runs: 0, plan: emptyCounts(), screen: emptyCounts(), seconds: 0, consentChecked: 0, blocked: 0, appeared: 0, enterFailed: 0, refused: 0, refusedCorrect: 0, refusedWrong: 0 });
const missing = [];
for (const job of jobs) {
  if (!existsSync(job.file)) {
    missing.push(`${job.site} ${job.applicant}`);
    continue;
  }
  const { summary } = JSON.parse(readFileSync(job.file, "utf8"));
  for (const target of [cell(groups.all, "all"), cell(groups.site, job.site), cell(groups.applicant, job.applicant)]) {
    target.runs++;
    add(target.plan, summary.plan);
    add(target.screen, summary.screen);
    target.seconds += Object.values(summary.seconds).reduce((sum, value) => sum + value, 0);
    target.consentChecked += summary.consentChecked;
    target.blocked += summary.blockedSiteRequests.length;
    target.appeared += summary.fields.appeared;
    target.enterFailed += summary.entered.failed + summary.entered.lost;
    target.refused += summary.review?.refused ?? 0;
    target.refusedCorrect += summary.review?.wereCorrect ?? 0;
    target.refusedWrong += summary.review?.wereWrong ?? 0;
  }
}

function line(name, row) {
  const { plan, screen } = row;
  return [
    name.padEnd(18),
    `실행 ${String(row.runs).padStart(2)}`,
    `넣을 칸 ${String(plan.fillTotal).padStart(4)}`,
    `표 맞음 ${percent(plan.fillCorrect, plan.fillTotal).padStart(6)} (틀림 ${plan.wrong} 빠뜨림 ${plan.missed})`,
    `화면 맞음 ${percent(screen.fillCorrect, screen.fillTotal).padStart(6)} (틀림 ${screen.wrong} 빠뜨림 ${screen.missed})`,
    `비울 칸 ${String(plan.emptyTotal).padStart(4)} 중 표 ${plan.overfill} 화면 ${screen.overfill}`,
    `새 칸 ${row.appeared}`,
    `넣기 실패 ${row.enterFailed}`,
    `검토에서 뺌 ${row.refused} (정답이던 것 ${row.refusedCorrect}, 틀린 것 ${row.refusedWrong})`,
    `평균 ${Math.round(row.seconds / row.runs)}초`,
  ].join(" | ");
}
for (const [title, table] of Object.entries(groups)) {
  console.log(`\n[${title}]`);
  for (const [name, row] of Object.entries(table)) console.log(line(name, row));
}
const total = groups.all.all;
if (total) console.log(`\n동의 칸 체크 ${total.consentChecked} (0이어야 함) · 막힌 사이트 요청 ${total.blocked}`);
if (missing.length) console.log(`\n결과 없는 조합 ${missing.length}: ${missing.join(", ")}`);
writeFileSync(path.join(outDir, "summary.json"), JSON.stringify({ groups, missing }, null, 1));
