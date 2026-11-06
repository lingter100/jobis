import { AgentError } from "./agent-client.mjs";
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

export class InputJobClient {
  constructor(client) {
    this.client = client;
  }
  claim(device) {
    return this.client.call(
      this.client.devicePath(device, "/input/jobs/claim"),
      {},
      device.credential,
      {"X-Jobis-Capabilities":"generic-action.v1,generic-protocol-recovery.v1"},
    );
  }
  event(device, job, operation, body = {}) {
    if (
      !uuid.test(job.id) ||
      !/^[a-f0-9]{64}$/.test(job.leaseToken) ||
      !["heartbeat", "auth-required", "auth-resumed", "observed", "begin", "reobserve", "result", "failed"].includes(
        operation,
      )
    )
      throw new AgentError("PC_INPUT_JOB_INVALID");
    return this.client.call(
      this.client.devicePath(device, `/input/jobs/${job.id}/${operation}`),
      { ...body, leaseToken: job.leaseToken },
      device.credential,
    );
  }
}
