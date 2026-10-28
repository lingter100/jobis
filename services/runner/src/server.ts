import http from "node:http";
import { configuredRunner } from "./browser.ts";
import { Failure, tokenEqual } from "./security.ts";

const token = process.env.RUNNER_TOKEN || "";
if (token.length < 32) throw new Error("RUNNER_NOT_CONFIGURED");
const runner = await configuredRunner();
const server = http.createServer(async (req, res) => {
  const send = (status: number, value: unknown) => { res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(value)); };
  if (req.url === "/health" && req.method === "GET") { send(200, { status: "ok" }); return; }
  if (req.headers.origin || !tokenEqual(req.headers.authorization || "", "Bearer " + token)) { send(401, { code: "RUNNER_AUTH_REQUIRED" }); return; }
  try {
    if (req.method !== "POST") throw new Failure("METHOD_NOT_ALLOWED", 405);
    let raw = Buffer.alloc(0);
    for await (const chunk of req) { raw = Buffer.concat([raw, chunk]); if (raw.length > 50000) throw new Failure("REQUEST_TOO_LARGE", 413); }
    const input = JSON.parse(raw.toString());
    if (typeof input.ownerId !== "string" || !/^[1-9][0-9]{0,18}$/.test(input.ownerId)) throw new Failure("OWNER_INVALID");
    let result;
    if (req.url === "/sessions/open") {
      if (!/^[a-f0-9-]{36}$/.test(input.applicationId) || typeof input.url !== "string") throw new Failure("TARGET_INVALID");
      result = await runner.open(input.ownerId, input.applicationId, input.url);
    } else if (req.url === "/sessions/forget") {
      if (typeof input.url !== "string") throw new Failure("TARGET_INVALID");
      result = await runner.forget(input.ownerId, input.url);
    } else {
      if (!/^[a-f0-9-]{36}$/.test(input.sessionId)) throw new Failure("SESSION_INVALID");
      if (req.url === "/sessions/screen") result = await runner.screenshot(input.ownerId, input.sessionId);
      else if (req.url === "/sessions/command") result = await runner.command(input.ownerId, input.sessionId, input.envelope);
      else if (req.url === "/sessions/capture") result = await runner.capture(input.ownerId, input.sessionId);
      else if (req.url === "/sessions/revoke") result = await runner.close(input.ownerId, input.sessionId);
      else throw new Failure("NOT_FOUND", 404);
    }
    send(200, result);
  } catch (error) { send(error instanceof Failure ? error.status : 502, { code: error instanceof Failure ? error.message : "RUNNER_OPERATION_FAILED" }); }
});
server.requestTimeout = 45000;
server.listen(Number(process.env.PORT || 24483), "0.0.0.0");
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => { server.close(); void runner.shutdown().finally(() => process.exit(0)); });
