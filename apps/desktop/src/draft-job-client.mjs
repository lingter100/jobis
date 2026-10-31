import { AgentError } from "./agent-client.mjs";
export class DraftJobClient {
  constructor(client) {
    this.client = client;
  }
  call(device, id, operation, body) {
    if (id != null && !/^[a-f0-9-]{36}$/.test(id))
      throw new AgentError("PC_DRAFT_JOB_INVALID");
    if (
      operation != null &&
      !["consume", "check", "result"].includes(operation)
    )
      throw new AgentError("PC_DRAFT_JOB_INVALID");
    return this.client.call(
      this.client.devicePath(
        device,
        "/input/drafts" + (id ? "/" + id + "/" + operation : ""),
      ),
      body,
      device.credential,
    );
  }
  poll(device) {
    return this.call(device, null, null, undefined);
  }
  prepare(device, body) {
    return this.call(device, null, null, body);
  }
  event(device, id, operation, body) {
    return this.call(device, id, operation, body);
  }
}
