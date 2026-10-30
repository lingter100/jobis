import assert from "node:assert/strict";
import { test } from "node:test";
import { buildIdentity } from "./build-options.mjs";

test("앱 표시 버전과 Windows 파일 버전을 같은 번호로 고정한다", () => {
  assert.deepEqual(buildIdentity("0.1.0-preview.222", "a".repeat(40)), {
    version: "0.1.0-preview.222",
    revision: "a".repeat(40),
    windowsVersion: "0.1.0.222",
  });
});

test("잘못된 CI 버전과 소스 SHA를 빌드 전에 거부한다", () => {
  for (const version of [
    "",
    "1.0.0",
    "0.1.0-preview.01",
    "0.1.0-preview.65536",
    "0.1.0-preview.222\n",
  ])
    assert.throws(() => buildIdentity(version, "a".repeat(40)));
  for (const revision of [
    "",
    "a".repeat(8),
    "g".repeat(40),
    "a".repeat(40) + "\n",
  ])
    assert.throws(() => buildIdentity("0.1.0-preview.222", revision));
});
