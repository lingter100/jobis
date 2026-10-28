import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { isApiPath, isExternalWebUrl, staticFile } from "./static-files.mjs";
import { normalizeExport } from "./normalize-export.mjs";

test("정적 export 경로·RSC와 파일 경계를 구분한다", async () => {
  const root = await mkdtemp(join(tmpdir(), "jobis-web-static-"));
  try {
    await mkdir(join(root, "auto-apply"));
    await writeFile(join(root, "index.html"), "home");
    await writeFile(join(root, "auto-apply/index.html"), "apply");
    await writeFile(join(root, "auto-apply/index.txt"), "rsc");
    assert.equal((await staticFile(root, "/")).path, join(root, "index.html"));
    assert.equal(
      (await staticFile(root, "/auto-apply/")).path,
      join(root, "auto-apply/index.html"),
    );
    assert.equal(
      (await staticFile(root, "/auto-apply/index.txt")).contentType,
      "text/x-component; charset=utf-8",
    );
    for (const path of [
      "/../secret",
      "/%2e%2e/secret",
      "/%5c..%5csecret",
      "/C:/secret",
      "/index.html:secret",
      "/%00",
      "/%xx",
      "/missing",
      "relative",
    ]) {
      assert.equal(await staticFile(root, path), null, path);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Windows RSC 중첩 경로를 원문 손실 없이 브라우저 이름으로 연결한다", async () => {
  const root = await mkdtemp(join(tmpdir(), "jobis-web-static-"));
  try {
    const source = join(root, "jobs/__next.!KHNpdGUp/jobs");
    await mkdir(source, { recursive: true });
    await writeFile(join(source, "__PAGE__.txt"), "실제 세그먼트");
    assert.equal(await normalizeExport(root), 1);
    assert.equal(
      await readFile(
        join(root, "jobs/__next.!KHNpdGUp.jobs.__PAGE__.txt"),
        "utf8",
      ),
      "실제 세그먼트",
    );
    assert.equal(await normalizeExport(root), 0);
    await writeFile(
      join(root, "jobs/__next.!KHNpdGUp.jobs.__PAGE__.txt"),
      "충돌",
    );
    await assert.rejects(normalizeExport(root), /RSC_ALIAS_CONFLICT/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("API 경계와 외부 링크 허용 범위를 검사한다", () => {
  assert.equal(isApiPath("/api/v1/auth/me"), true);
  assert.equal(isApiPath("/api"), true);
  assert.equal(isApiPath("/apiary"), false);
  for (const url of [
    "file:///C:/secret",
    "javascript:alert(1)",
    "jobis://run",
    "https://user:pass@example.com",
    "bad",
  ])
    assert.equal(isExternalWebUrl(url), false);
  assert.equal(isExternalWebUrl("https://example.com/path"), true);
});
