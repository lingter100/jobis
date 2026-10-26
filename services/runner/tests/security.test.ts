import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { envelope } from "./command-fixture.ts";
import { CommandCipher, Vault, publicAddress, publicUrl, tokenEqual } from "../src/security.ts";

test("내부 주소·비 HTTPS·사이트 위장 차단", async () => {
  for (const ip of ["127.0.0.1", "10.0.0.1", "172.16.2.3", "192.168.0.3", "169.254.169.254", "100.64.0.1", "::1", "::ffff:127.0.0.1"])
    assert.equal(publicAddress(ip), false);
  assert.equal(publicAddress("8.8.8.8"), true);
  for (const url of ["http://example.com", "https://127.0.0.1", "https://careers.lg.com.evil.test", "https://a:b@careers.lg.com"])
    await assert.rejects(publicUrl(url, new Set(["careers.lg.com"])));
  assert.equal(tokenEqual("short", "short"), false);
  assert.equal(tokenEqual("a".repeat(32), "a".repeat(32)), true);
});

test("세션은 암호문으로 보존하고 다른 소유자·키·손상은 허용하지 않는다", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "runner-vault-"));
  try {
    const vault = new Vault(root, "ab".repeat(32));
    const state = { cookies: [{ value: "synthetic-cookie-not-a-real-secret" }] };
    await vault.save("1", "example.test", state);
    const file = path.join(root, (await readdir(root))[0]);
    assert.equal((await readFile(file, "utf8")).includes("synthetic-cookie"), false);
    assert.deepEqual(await vault.load("1", "example.test"), state);
    assert.equal(await vault.load("2", "example.test"), undefined);
    await assert.rejects(new Vault(root, "cd".repeat(32)).load("1", "example.test"));
    await writeFile(file, "{}");await assert.rejects(vault.load("1", "example.test"));
    await vault.remove("1", "example.test");assert.equal(await vault.load("1", "example.test"), undefined);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("입력 명령은 회원·세션에 묶인 암호문으로 전달한다", () => {
  const cipher = new CommandCipher(), command = { type: "text", text: "synthetic-password" };
  const e = envelope(cipher, "1", "session-a", command);
  assert.equal(JSON.stringify(e).includes(command.text), false);
  assert.deepEqual(cipher.decrypt(e, "1", "session-a"), command);
  assert.throws(() => cipher.decrypt(e, "2", "session-a"));
  assert.throws(() => cipher.decrypt(e, "1", "session-b"));
  assert.throws(() => cipher.decrypt({ ...e, data: e.data.slice(4) }, "1", "session-a"));
});
