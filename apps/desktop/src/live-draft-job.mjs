import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { draftManifestHash, runDraftSave } from "./draft-save-runner.mjs";
import { createAutoeverDraftAdapter } from "./autoever-draft-state.mjs";
import { verifyAppliedFields } from "./approved-input-page.mjs";
import { deliverLiveReceipt } from "./live-draft-recovery.mjs";
import {createMrsDraftAdapter,MRS_ADAPTER} from './mrs-draft-state.mjs';
import {createFairyDraftAdapter} from './fairy-draft-state.mjs';
import {FAIRY_ADAPTER} from './fairy-form.mjs';

const require = (ok, code = "PC_DRAFT_APPROVAL_CHANGED") => {
  if (!ok) throw new Error(code);
};

/** 입력 브라우저가 살아 있는 동안만 실행한다. 재시작하면 새 저장을 자동으로 만들지 않는다. */
export async function runLiveDraftJob({
  device,
  job,
  session,
  snapshot,
  receipts,
  client,
  store,
  openSession,
  assertOwner,
  signal,
  notify = (_state, _message) => {},
  pollMs = 2000,
  save = runDraftSave,
  makeAdapter = options => options.plan.adapterId===FAIRY_ADAPTER?createFairyDraftAdapter(options):options.plan.adapterId===MRS_ADAPTER ? createMrsDraftAdapter(options) : createAutoeverDraftAdapter(options),
  verify = verifyAppliedFields,
  afterConsume = undefined,
}) {
  const check = async () => {
    signal?.throwIfAborted();
    await assertOwner();
    require(Date.now() < Date.parse(job.expiresAt), "PC_DRAFT_SOURCE_EXPIRED");
  };
  let plan, row, token, result;
  const id = randomUUID(),
    journal = "live-draft-" + job.id;
  const persist = value => store.write(journal, {
    schema:"live-draft-job.v1", id, inputJobId:job.id, ownerId:device.ownerId, deviceId:device.deviceId,
    expiresAt:row?.expiresAt ?? job.expiresAt, at:Date.now(),
    ...(row?.approvalHash ? {approvalSha256:row.approvalHash} : {}), ...value,
  });
  try {
    await check();
    require(!(await store.read(journal)), "PC_DRAFT_RESTART_REQUIRES_REVIEW");
    plan = await session.prepareDraft(snapshot, receipts, checkpoint=>store.write('input-unsaved-'+job.id,{
      ownerId:device.ownerId,deviceId:device.deviceId,inputJobId:job.id,at:Date.now(),checkpoint,
    }));
    await check();
    require(["autoever-application.v1",MRS_ADAPTER,FAIRY_ADAPTER].includes(plan.adapterId));
    await persist({
      id,
      ownerId: device.ownerId,
      phase: "preparing",
      at: Date.now(),
    });
    row = await client.prepare(device, {
      id,
      expectedOwnerId: device.ownerId,
      inputJobId: job.id,
      adapterId: plan.adapterId,
      sectorId: plan.sectorId,
      before: plan.before,
      questions: plan.questions,
      ...(plan.recovery?{recovery:plan.recovery}:{}),
    });
    require(
      row.id === id &&
        row.ownerId === device.ownerId &&
        row.deviceId === device.deviceId &&
        row.state === "awaiting_approval",
    );
    notify(
      "awaiting_draft_approval",
      "입력한 답변과 첨부를 확인했어요. 앱에서 임시저장을 승인해 주세요.",
    );
    while (row.state === "awaiting_approval") {
      await wait(pollMs, undefined, { signal });
      await check();
      require(Date.now() <
        Date.parse(row.expiresAt), "PC_DRAFT_APPROVAL_EXPIRED");
      const queue = await client.poll(device);
      row = queue.drafts.find((r) => r.id === id);
      require(row, "PC_DRAFT_APPROVAL_STOPPED");
    }
    require(
      row.state === "approved" &&
        row.approval?.adapterId === plan.adapterId &&
        row.submissionAuthorized === false &&
        row.approvalHash === draftManifestHash(row.approval) &&
        row.approval.ownerId === device.ownerId &&
        draftManifestHash(row.approval.before) ===
          draftManifestHash(plan.before) &&
        draftManifestHash(row.approval.after) === draftManifestHash(plan.after),
    );
    await verify(session.page, snapshot, receipts);
    await check();
    await persist({
      id,
      ownerId: device.ownerId,
      phase: "consuming",
      at: Date.now(),
    });
    const consumed = await client.event(device, id, "consume", {
      approvalHash: row.approvalHash,
    });
    require(
      consumed.preparation?.id === id &&
        consumed.preparation?.approvalHash === row.approvalHash &&
        /^[a-f0-9]{64}$/.test(consumed.consumeToken),
    );
    token = consumed.consumeToken;
    // 앱이 여기서 종료돼도 결과만 보고할 수 있게 토큰을 사이트 쓰기 전에 보호 보관한다.
    await persist({phase:"consumed",consumeToken:token});
    const checkApproval = async () => {
      await check();
      const current = await client.event(device, id, "check", {
        consumeToken: token,
      });
      require(
        current.state === "consumed" &&
          current.approvalHash === row.approvalHash,
      );
      await verify(session.page, snapshot, receipts);
    };
    if(afterConsume)await afterConsume({plan,consumed,checkApproval});
    const adapter = makeAdapter({ plan, openSession, checkApproval });
    result = await save({
      approval: row.approval,
      adapter,
      store,
      checkApproval,
      signal,
    });
  } catch (error) {
    if (!token) {
      notify(
        "needs_review",
        "저장 승인을 완료하지 못했어요. 자동 재시도 없이 현재 입력을 확인해 주세요.",
      );
      throw error;
    }
    const attempt = await store.read("draft-save-" + id);
    result = {
      status: "needs_review",
      reason: "PC_DRAFT_EXECUTION_STOPPED",
      writeAttempted: attempt?.writeAttempted === true,
      fieldsVerified: 0,
      approvalSha256: row.approvalHash,
      manifestSha256: null,
      submissionAuthorized: false,
    };
  } finally {
    plan?.private?.body?.fill(0);
  }
  // 결과 전송 실패는 본문 재저장으로 복구하지 않는다. 토큰/영수증만 OS 보호 저장한다.
  await persist({
    id,
    ownerId: device.ownerId,
    phase: "receipt_pending",
    consumeToken: token,
    result,
    at: Date.now(),
  });
  for (let attempt = 0; ; attempt++) {
    await check();
    try {
      await deliverLiveReceipt(client,device,{id,result,consumeToken:token,approvalSha256:row.approvalHash});
      break;
    } catch (error) {
      if (attempt >= 2 || (error.status >= 400 && error.status < 500))
        throw error;
      await wait(1000, undefined, { signal });
    }
  }
  await persist({
    id,
    ownerId: device.ownerId,
    phase: "finished",
    result,
    at: Date.now(),
  });
  notify(
    result.status,
    result.status === "saved_reference_verified"
      ? "답변 원문과 첨부 연결을 새 연결에서 확인했어요. 파일 내용의 재다운로드 검증은 지원하지 않는 사이트예요."
      : result.status === "saved_verified"
        ? "새 연결에서 저장된 답변 원문을 확인했어요."
        : "저장 결과가 불명확해 다시 저장하지 않았어요.",
  );
  return result;
}
