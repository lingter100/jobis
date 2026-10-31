import { createHash } from "node:crypto";
import { AgentError } from "./agent-client.mjs";

const MAX_FILE = 10 * 1024 * 1024;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
function approvalPath(client, device, id, suffix) {
  if (!UUID.test(id)) throw new AgentError("PC_APPROVAL_INVALID");
  return client.devicePath(device, `/input/approvals/${id}/${suffix}`);
}

/** 원문은 승인한 필드로만 요청한다. 로컬 경로·임의 다운로드 URL을 받지 않는다. */
export class ApprovedInputClient {
  constructor(client) {
    this.client = client;
  }
  observe(device, observation) {
    return this.client.call(
      this.client.devicePath(device, "/input/observations"),
      observation,
      device.credential,
    );
  }
  resolve(device, approvalId, field) {
    return this.client.call(
      approvalPath(this.client, device, approvalId, "resolve"),
      field,
      device.credential,
    );
  }
  async file(device, approvalId, field, expected, signal) {
    if (
      !Number.isSafeInteger(expected?.sizeBytes) ||
      expected.sizeBytes < 1 ||
      expected.sizeBytes > MAX_FILE ||
      !/^[a-f0-9]{64}$/.test(expected.sha256) ||
      !["image/png", "image/jpeg", "application/pdf"].includes(
        expected.mimeType,
      )
    )
      throw new AgentError("PC_FILE_METADATA_INVALID");
    const path = approvalPath(this.client, device, approvalId, "file");
    const timeout = AbortSignal.timeout(15000);
    let response;
    try {
      response = await this.client.fetcher(this.client.origin + path, {
        method: "POST",
        redirect: "error",
        credentials: "omit",
        headers: {
          Authorization: `Bearer ${device.credential}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(field),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
    } catch {
      throw new AgentError("PC_NETWORK_UNAVAILABLE");
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new AgentError("PC_APPROVED_FILE_UNAVAILABLE", response.status);
    }
    if (
      response.headers.get("content-type")?.split(";")[0] !==
        expected.mimeType ||
      response.headers.get("content-length") !== String(expected.sizeBytes) ||
      !response.body
    ) {
      await response.body?.cancel();
      throw new AgentError("PC_FILE_METADATA_CHANGED");
    }
    const reader = response.body.getReader();
    const bytes = Buffer.alloc(expected.sizeBytes);
    let offset = 0;
    try {
      for (;;) {
        if (signal?.aborted || timeout.aborted)
          throw new AgentError("PC_INPUT_CANCELLED");
        const { value, done } = await reader.read();
        if (done) break;
        if (offset + value.byteLength > bytes.length)
          throw new AgentError("PC_FILE_TOO_LARGE");
        bytes.set(value, offset);
        offset += value.byteLength;
      }
      if (
        offset !== bytes.length ||
        createHash("sha256").update(bytes).digest("hex") !== expected.sha256
      )
        throw new AgentError("PC_FILE_CONTENT_CHANGED");
      return bytes;
    } catch (error) {
      bytes.fill(0);
      throw error instanceof AgentError
        ? error
        : new AgentError("PC_APPROVED_FILE_UNAVAILABLE");
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  }
}
