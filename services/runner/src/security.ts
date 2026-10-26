import { createCipheriv, createDecipheriv, createHash, generateKeyPairSync, privateDecrypt, randomBytes, timingSafeEqual, constants } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { isIP } from "node:net";
import { lookup } from "node:dns/promises";

export class Failure extends Error {
  status: number;
  constructor(code: string, status = 400) { super(code); this.status = status; }
}
export function tokenEqual(actual: string, expected: string) {
  const a = Buffer.from(actual), b = Buffer.from(expected);
  return b.length >= 32 && a.length === b.length && timingSafeEqual(a, b);
}
export const digest = (v: string) => createHash("sha256").update(v).digest("hex");
export function publicAddress(ip: string) {
  if (isIP(ip) !== 4) return false; // 브라우저 IPv6 경로를 사용하지 않는 첫 구현
  const [a, b] = ip.split(".").map(Number);
  return !(a === 0 || a === 10 || a === 127 || a >= 224 || a === 169 && b === 254
    || a === 172 && b >= 16 && b <= 31 || a === 192 && b === 168 || a === 100 && b >= 64 && b <= 127
    || a === 198 && (b === 18 || b === 19));
}
export async function publicUrl(value: string, allowedHosts?: Set<string>) {
  let u: URL;
  try { u = new URL(value); } catch { throw new Failure("URL_INVALID"); }
  if (u.protocol !== "https:" || u.username || u.password || u.port && u.port !== "443"
      || allowedHosts && !allowedHosts.has(u.hostname)) throw new Failure("SITE_NOT_ALLOWED", 422);
  const addresses = await lookup(u.hostname, { all: true, family: 4 }).catch(() => []);
  if (!addresses.length || addresses.some(a => !publicAddress(a.address))) throw new Failure("SITE_ADDRESS_BLOCKED", 422);
  return u;
}
export class Vault {
  root: string; key: Buffer;
  constructor(root: string, key: string) {
    this.root = path.resolve(root); this.key = Buffer.from(key, "hex");
    if (this.key.length !== 32 || !/^[a-f0-9]{64}$/.test(key)) throw new Failure("VAULT_NOT_CONFIGURED", 503);
  }
  identity(owner: string, site: string) { return digest(owner + "\n" + site); }
  async save(owner: string, site: string, state: unknown) {
    const id = this.identity(owner, site), iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv); cipher.setAAD(Buffer.from(id));
    const encrypted = Buffer.concat([cipher.update(JSON.stringify({ usedAt: Date.now(), state })), cipher.final()]);
    await fs.mkdir(this.root, { recursive: true, mode: 0o700 });
    const body = JSON.stringify({ iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: encrypted.toString("base64") });
    const temp = path.join(this.root, id + ".next");
    await fs.writeFile(temp, body, { mode: 0o600 }); await fs.rename(temp, path.join(this.root, id + ".json"));
  }
  async load(owner: string, site: string): Promise<any | undefined> {
    const id = this.identity(owner, site);
    try {
      const v = JSON.parse(await fs.readFile(path.join(this.root, id + ".json"), "utf8"));
      const decipher = createDecipheriv("aes-256-gcm", this.key, Buffer.from(v.iv, "base64"));
      decipher.setAAD(Buffer.from(id)); decipher.setAuthTag(Buffer.from(v.tag, "base64"));
      const data = JSON.parse(Buffer.concat([decipher.update(Buffer.from(v.data, "base64")), decipher.final()]).toString());
      if (Date.now() - data.usedAt > 30 * 86400_000) { await this.remove(owner, site); return undefined; }
      return data.state;
    } catch (error: any) {
      if (error.code === "ENOENT") return undefined;
      throw new Failure("SITE_SESSION_UNREADABLE", 409);
    }
  }
  async remove(owner: string, site: string) { await fs.rm(path.join(this.root, this.identity(owner, site) + ".json"), { force: true }); }
  async purge() {
    await fs.mkdir(this.root, { recursive: true, mode: 0o700 });
    for (const f of await fs.readdir(this.root)) {
      if (!/^[a-f0-9]{64}\.json$/.test(f)) continue;
      const p = path.join(this.root, f), stat = await fs.stat(p);
      if (Date.now() - stat.mtimeMs > 30 * 86400_000) await fs.rm(p);
    }
  }
}
export class CommandCipher {
  privateKey; publicKey: string;
  constructor() {
    const pair = generateKeyPairSync("rsa", { modulusLength: 2048 }); this.privateKey = pair.privateKey;
    this.publicKey = pair.publicKey.export({ type: "spki", format: "der" }).toString("base64");
  }
  decrypt(envelope: any, owner: string, session: string) {
    try {
      const key = privateDecrypt({ key: this.privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, Buffer.from(envelope.key, "base64"));
      const iv = Buffer.from(envelope.iv, "base64"), raw = Buffer.from(envelope.data, "base64");
      if (key.length !== 32 || iv.length !== 12 || raw.length < 16 || raw.length > 20000) throw new Error();
      const d = createDecipheriv("aes-256-gcm", key, iv); d.setAAD(Buffer.from(owner + ":" + session));
      d.setAuthTag(raw.subarray(-16));
      return JSON.parse(Buffer.concat([d.update(raw.subarray(0, -16)), d.final()]).toString());
    } catch { throw new Failure("COMMAND_INVALID", 400); }
  }
}
