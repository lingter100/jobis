import { mkdir, readFile, rename, writeFile, unlink, readdir } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

/** 암호화 구현은 Electron main에서 주입한다. OS 보호 실패 시 평문 대체하지 않는다. */
export class ProtectedStore {
  constructor(directory, crypto) { this.directory = directory; this.crypto = crypto; this.queue = Promise.resolve(); }
  path(key) { if (!/^[a-z0-9-]{1,80}$/.test(key)) throw new Error("PC_STORAGE_KEY_INVALID"); return join(this.directory, key + ".enc"); }
  async read(key) {
    await this.queue; let encrypted;
    try { encrypted = await readFile(this.path(key)); } catch (e) { if (e.code === "ENOENT") return null; throw e; }
    return JSON.parse(await this.crypto.decrypt(encrypted));
  }
  write(key, value) {
    const operation = this.queue.then(async () => {
      const encrypted = await this.crypto.encrypt(JSON.stringify(value));
      if (!(encrypted instanceof Uint8Array)) throw new Error("PC_STORAGE_ENCRYPTION_FAILED");
      await mkdir(this.directory, { recursive: true });
      const path = this.path(key), temporary = path + ".next";
      await writeFile(temporary, encrypted, { mode: 0o600 });
      // Windows는 백신·색인 검사가 방금 쓴 파일을 잠깐 잡으면 rename이 EPERM/EBUSY로 실패한다. 같은 임시 파일로 짧게 다시 시도한다.
      for (let attempt = 0; ; attempt++) {
        try { await rename(temporary, path); break; }
        catch (e) {
          if (!["EPERM", "EBUSY", "EACCES"].includes(e.code) || attempt >= 6) throw e;
          await new Promise(resolve => setTimeout(resolve, 40 * (attempt + 1)));
        }
      }
    });this.queue = operation.catch(() => {});return operation;
  }
  async remove(key) { await this.queue;await unlink(this.path(key)).catch(e => { if (e.code !== "ENOENT") throw e; }); }
  async listKeys(prefix) {
    if (!/^[a-z0-9-]{1,60}$/.test(prefix)) throw new Error("PC_STORAGE_KEY_INVALID");
    await this.queue;
    const files = await readdir(this.directory).catch(e => { if(e.code === "ENOENT") return []; throw e; });
    return files.filter(file => /^[a-z0-9-]{1,80}\.enc$/.test(file) && file.startsWith(prefix))
      .map(file => file.slice(0,-4)).sort();
  }
  async clear() {
    await this.queue;const files=await readdir(this.directory).catch(e=>{if(e.code==="ENOENT")return [];throw e;});
    for(const file of files)if(/^[a-z0-9-]{1,80}\.enc(?:\.next)?$/.test(file))await unlink(join(this.directory,file));
  }
  /** 읽을 수 없는 기록은 재연결 때문에 삭제하지 않는다. 자동 복원하거나 평문으로 풀지 않는다. */
  preserveUnreadable() {
    const operation = this.queue.then(async () => {
      const destination = this.directory + ".unreadable-" + randomUUID();
      try { await rename(this.directory, destination); }
      catch (error) { if (error.code === "ENOENT") return null; throw error; }
      return destination;
    });
    this.queue = operation.catch(() => {});return operation;
  }
}
