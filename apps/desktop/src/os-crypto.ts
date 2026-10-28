import type { SafeStorage } from "electron";

/** Electron 45의 비동기 복호화는 문자열이 아닌 결과 객체를 반환한다. */
export function osCrypto(storage: Pick<SafeStorage, "encryptStringAsync" | "decryptStringAsync">) {
  return {
    encrypt: (text: string) => storage.encryptStringAsync(text),
    decrypt: async (bytes: Buffer) => {
      const decrypted = await storage.decryptStringAsync(bytes);
      if (typeof decrypted.result !== "string") throw new Error("PC_DECRYPTION_INVALID");
      // 기기는 매 polling, 사이트 상태는 수집/heartbeat/종료 시 현재 키로 다시 암호화한다.
      return decrypted.result;
    },
  };
}
