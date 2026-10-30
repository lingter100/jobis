import assert from "node:assert/strict";
import { test } from "node:test";
import {
  compareVersions,
  parseDesktopRelease,
  DESKTOP_ORIGIN,
} from "../../web/src/lib/desktop-release.ts";
import { isReleasePath } from "./release-path.mjs";

test("숫자·시험 버전·정식 버전의 순서와 build metadata를 처리한다", () => {
  const order = [
    "1.0.0-alpha",
    "1.0.0-alpha.1",
    "1.0.0-alpha.beta",
    "1.0.0-beta",
    "1.0.0-beta.2",
    "1.0.0-beta.11",
    "1.0.0-rc.1",
    "1.0.0",
    "1.0.1",
    "1.9.0",
    "1.10.0",
    "2.0.0",
  ];
  for (let i = 1; i < order.length; i++) {
    assert.equal(compareVersions(order[i - 1], order[i]), -1);
    assert.equal(compareVersions(order[i], order[i - 1]), 1);
  }
  assert.equal(compareVersions("0.1.0-preview.9", "0.1.0-preview.10"), -1);
  assert.equal(compareVersions("1.0.0+build.1", "1.0.0+build.2"), 0);
  assert.equal(
    compareVersions("9007199254740992.0.0", "9007199254740993.0.0"),
    -1,
  );
});

test("비정상 버전을 최신 버전으로 해석하지 않는다", () => {
  for (const value of [
    "",
    "1",
    "v1.0.0",
    "01.0.0",
    "1.0.0-preview.01",
    "1.0.0-",
    "1.0.0-a..b",
    "1.0.0 ",
    "x".repeat(129),
  ])
    assert.throws(() => compareVersions(value, "1.0.0"), /INVALID_VERSION/);
});

test("배포 JSON의 채널·해시·버전 고정 다운로드 주소를 검증한다", () => {
  const release = {
    schemaVersion: 1,
    channel: "preview",
    platform: "win32",
    arch: "x64",
    version: "0.1.0-preview.221",
    downloadUrl:
      DESKTOP_ORIGIN +
      "/downloads/web-preview/Jobis-Web-Preview-0.1.0-preview.221-12345678-x64.exe",
    bytes: 123,
    sha256: "a".repeat(64),
  };
  assert.deepEqual(parseDesktopRelease(release), release);
  for (const patch of [
    { schemaVersion: 2 },
    { channel: "stable" },
    { arch: "arm64" },
    { bytes: 0 },
    { bytes: 1.5 },
    { sha256: "bad" },
    { version: "bad" },
    { downloadUrl: "https://example.com/app.exe" },
    {
      downloadUrl: release.downloadUrl.replace(
        "https://",
        "https://user:pass@",
      ),
    },
    { downloadUrl: release.downloadUrl + "?x=1" },
    { downloadUrl: release.downloadUrl.replace("221-", "220-") },
  ])
    assert.throws(() => parseDesktopRelease({ ...release, ...patch }));
  assert.throws(() => parseDesktopRelease(null));
});

test("배포 파일 경로만 정적 패키지를 통과해 서버로 요청한다", () => {
  assert.equal(isReleasePath("/downloads/web-preview/latest.json"), true);
  assert.equal(
    isReleasePath(
      "/downloads/web-preview/Jobis-Web-Preview-0.1.0-preview.221-12345678-x64.exe",
    ),
    true,
  );
  for (const path of [
    "/downloads/web-preview/",
    "/downloads/web-preview/private.json",
    "/downloads/web-preview/../secret.exe",
    "/downloads/web-preview/latest.json/extra",
  ])
    assert.equal(isReleasePath(path), false);
});
