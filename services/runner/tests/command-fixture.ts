import { createCipheriv, createPublicKey, publicEncrypt, randomBytes, constants } from "node:crypto";
import type { CommandCipher } from "../src/security.ts";
export function envelope(cipher: CommandCipher, owner: string, session: string, command: unknown) {
  const key = randomBytes(32), iv = randomBytes(12), c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(Buffer.from(owner + ":" + session));
  const encrypted = Buffer.concat([c.update(JSON.stringify(command)), c.final(), c.getAuthTag()]);
  const wrapped = publicEncrypt({ key: createPublicKey({ key: Buffer.from(cipher.publicKey, "base64"), type: "spki", format: "der" }),
    padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, key);
  return { key: wrapped.toString("base64"), iv: iv.toString("base64"), data: encrypted.toString("base64") };
}
