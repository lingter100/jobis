import { draftManifestHash } from "./draft-save-runner.mjs";

const active = new WeakSet();
const uuid = value => typeof value === "string" && /^[a-f0-9-]{36}$/.test(value);
const digest = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const retentionMs = 7 * 86400_000;
const require = (ok, code = "PC_DRAFT_RECOVERY_INVALID") => { if (!ok) throw new Error(code); };

/** 본문/파일/로그인 정보를 받지 않고 기존 영수증 계약만 확인한다. */
export function validatedLiveReceipt(result, approvalSha256) {
  require(result && Object.keys(result).sort().join() ===
    "approvalSha256,fieldsVerified,manifestSha256,reason,status,submissionAuthorized,writeAttempted");
  require(digest(approvalSha256) && result.approvalSha256 === approvalSha256 &&
    result.submissionAuthorized === false && typeof result.writeAttempted === "boolean" &&
    Number.isSafeInteger(result.fieldsVerified) && result.fieldsVerified >= 0 && result.fieldsVerified <= 30);
  if (["saved_verified", "saved_reference_verified"].includes(result.status))
    require(result.reason === null && result.fieldsVerified > 0 && digest(result.manifestSha256));
  else require(result.status === "needs_review" && result.fieldsVerified === 0 && result.manifestSha256 === null &&
    typeof result.reason === "string" && /^PC_DRAFT_[A-Z_]{1,50}$/.test(result.reason));
  return structuredClone(result);
}

export async function deliverLiveReceipt(client, device, row) {
  const result = validatedLiveReceipt(row.result, row.approvalSha256);
  const ack = await client.event(device, row.id, "result", {...result, consumeToken:row.consumeToken});
  require(ack?.id === row.id && ack.ownerId === device.ownerId && ack.deviceId === device.deviceId &&
    ack.state === result.status && ack.result && draftManifestHash(ack.result) === draftManifestHash(result),
    "PC_DRAFT_RECEIPT_ACK_MISMATCH");
  return result;
}

function terminal(row, phase, now, reason) {
  const {consumeToken: _token, nextRetryAt: _retry, ...safe} = row;
  return {...safe, phase, at:now, ...(reason ? {recoveryReason:reason} : {})};
}

/** 재시작에서는 결과 전송만 한다. 브라우저/소비/사이트 쓰기 함수를 아예 받지 않는다. */
export async function recoverLiveDraftReceipts({device, client, store, assertOwner, signal,
  notify = (_state, _message) => {}, now = Date.now}) {
  if (typeof store.listKeys !== "function") return false;
  require(!active.has(store), "PC_DRAFT_RECOVERY_RUNNING"); active.add(store);
  const check = async () => {
    signal?.throwIfAborted(); await assertOwner(); signal?.throwIfAborted();
    require(now() < Date.parse(device.expiresAt), "PC_DRAFT_DEVICE_EXPIRED");
  };
  try {
    await check();
    for (const key of await store.listKeys("live-draft-")) {
      const row = await store.read(key);
      if (!row || ["finished","recovery_stopped"].includes(row.phase)) continue;
      // 이전 버전 기록에는 기기 식별자가 없다. 소유권을 추측해 토큰을 보내지 않는다.
      if (row.schema !== "live-draft-job.v1" || row.ownerId !== device.ownerId || row.deviceId !== device.deviceId) continue;
      require(uuid(row.id) && uuid(row.inputJobId) && key === "live-draft-"+row.inputJobId &&
        Number.isFinite(Date.parse(row.expiresAt)) && Number.isFinite(row.at));
      if (row.nextRetryAt && now() < row.nextRetryAt) continue;
      await check();
      const stop = async (reason, current = row) => {
        await store.write(key, terminal(current,"recovery_stopped",now(),reason));
        notify("needs_review","저장 결과를 자동 복구하지 못했어요. 다시 저장하지 않았으니 지원 사이트를 확인해 주세요.");
      };
      if (now() > Date.parse(row.expiresAt) + retentionMs) { await stop("PC_DRAFT_RECOVERY_EXPIRED"); return true; }
      if (["preparing","consuming"].includes(row.phase)) { await stop("PC_DRAFT_EXECUTION_STOPPED"); return true; }
      require(["consumed","receipt_pending"].includes(row.phase) && digest(row.consumeToken) && digest(row.approvalSha256));
      let pending = row;
      if (row.phase === "consumed") {
        const execution = await store.read("draft-save-"+row.id);
        if (execution) require(execution.schema === "draft-save-journal.v1" && execution.approvalSha256 === row.approvalSha256);
        const result = execution?.phase === "finished" ? validatedLiveReceipt(execution.result,row.approvalSha256) : {
          status:"needs_review",reason:"PC_DRAFT_EXECUTION_STOPPED",writeAttempted:execution?.writeAttempted === true,
          fieldsVerified:0,approvalSha256:row.approvalSha256,manifestSha256:null,submissionAuthorized:false,
        };
        pending = {...row, phase:"receipt_pending", result, at:now()};
        await store.write(key,pending);
      }
      try {
        await check();
        const result = await deliverLiveReceipt(client,device,pending);
        await check();
        await store.write(key,terminal({...pending,result},"finished",now()));
        notify(result.status,result.status === "needs_review"
          ? "중단된 저장을 반복하지 않고 확인 필요 상태로 전달했어요."
          : "앞서 확인한 저장 결과를 복구했어요. 지원서를 다시 저장하지 않았습니다.");
        return true;
      } catch (error) {
        signal?.throwIfAborted();
        if (error.status === 401 || error.status === 403 || error.message?.startsWith("PC_APP_")) throw error;
        if ([409,422].includes(error.status) || ["PC_DRAFT_RECEIPT_ACK_MISMATCH","PC_DRAFT_RECOVERY_INVALID"].includes(error.message)) {
          await stop("PC_DRAFT_RECOVERY_REJECTED",pending); return true;
        }
        await store.write(key,{...pending,nextRetryAt:now()+30000});
        notify("receipt_pending","저장 결과 전달을 기다리고 있어요. 연결이 돌아오면 결과만 다시 전달합니다.");
        return true;
      }
    }
    return false;
  } finally { active.delete(store); }
}
