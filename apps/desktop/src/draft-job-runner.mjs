import { randomUUID } from "node:crypto";
import { AgentError } from "./agent-client.mjs";
import { createLgDraftAdapter, inspectLgDraft } from "./lg-draft-adapter.mjs";
import { draftManifestHash, runDraftSave } from "./draft-save-runner.mjs";

const require = (value, code = "PC_DRAFT_JOB_INVALID") => {
  if (!value) throw new AgentError(code);
};
const active = new WeakSet();
const key = "draft-current-task";
const idValid = (value) =>
  typeof value === "string" && /^[a-f0-9-]{36}$/.test(value);

/** 앱 main에서 순차 호출한다. 소비 응답을 잃으면 새 저장을 시도하지 않는다. */
export async function runDraftCycle({
  device,
  client,
  store,
  openSession,
  assertOwner,
  signal,
  notify = (_state, _message) => {},
  inspect = inspectLgDraft,
  makeAdapter = createLgDraftAdapter,
  save = runDraftSave,
  now = Date.now,
}) {
  require(!active.has(store), "PC_DRAFT_ALREADY_RUNNING");
  active.add(store);
  const check = async () => {
    signal?.throwIfAborted();
    await assertOwner();
    require(now() < Date.parse(device.expiresAt), "PC_DRAFT_DEVICE_EXPIRED");
  };
  const persist = async (value) =>
    store.write(key, {
      ...value,
      ownerId: device.ownerId,
      deviceId: device.deviceId,
    });
  try {
    await check();
    let pending = await store.read(key);
    if (pending) {
      require(pending.ownerId === device.ownerId &&
        pending.deviceId === device.deviceId, "PC_DRAFT_OWNER_CHANGED");
      require(
        idValid(pending.id) && Number.isFinite(Date.parse(pending.expiresAt)),
      );
      if (now() >= Date.parse(pending.expiresAt)) {
        await store.remove(key);
        pending = null;
      }
    }
    // 응답 유실 복구는 영수증만 다시 보낸다. 원문과 소비 토큰은 보호 저장소에만 있다.
    if (pending?.phase === "receipt_pending") {
      await client.event(device, pending.id, "result", {
        ...pending.result,
        consumeToken: pending.consumeToken,
      });
      await store.remove(key);
      notify(
        pending.result.status,
        pending.result.status === "saved_verified"
          ? "LG 자기소개서 임시저장을 새 연결에서 다시 확인했어요."
          : "임시저장 결과가 불명확해 다시 저장하지 않았어요.",
      );
      return true;
    }
    const queue = await client.poll(device);
    require(Array.isArray(queue.drafts) && Array.isArray(queue.candidates));
    await check();
    let row = pending
      ? queue.drafts.find((d) => d.id === pending.id)
      : queue.drafts.find((d) => d.state === "approved" && d.preparation?.adapterId === "lg-introduces.v1");
    if (pending && !row) {
      await store.remove(key);
      return false;
    }
    if (row) {
      require(
        idValid(row.id) &&
          row.ownerId === device.ownerId &&
          row.deviceId === device.deviceId &&
          row.submissionAuthorized === false,
      );
      require(
        row.approval &&
          row.approvalHash === draftManifestHash(row.approval) &&
          row.approval.id === row.id &&
          row.approval.ownerId === device.ownerId,
      );
      require(
        row.preparation?.adapterId === "lg-introduces.v1" &&
          row.approval.adapterId === "lg-introduces.v1",
      );
      if (pending?.phase === "consuming") {
        // 첫 응답이 유실되면 실행 토큰이 없다. 자동 재소비/저장을 금지한다.
        notify(
          "needs_review",
          "저장 승인 응답을 확인하지 못해 실행을 중지했어요. 현재 지원서를 확인해 주세요.",
        );
        return false;
      }
      if (!pending) {
        require(row.state === "approved");
        pending = { id: row.id, expiresAt: row.expiresAt, phase: "consuming" };
        await persist(pending);
        await check();
        const consumed = await client.event(device, row.id, "consume", {
          approvalHash: row.approvalHash,
        });
        require(
          consumed.preparation?.id === row.id &&
            consumed.preparation?.approvalHash === row.approvalHash &&
            /^[a-f0-9]{64}$/.test(consumed.consumeToken),
        );
        pending = {
          ...pending,
          phase: "consumed",
          consumeToken: consumed.consumeToken,
          materials: consumed.materials,
        };
        await persist(pending);
      }
      require(pending.phase === "consumed" && Array.isArray(pending.materials));
      const checkApproval = async () => {
        await check();
        const current = await client.event(device, row.id, "check", {
          consumeToken: pending.consumeToken,
        });
        require(current.state === "consumed" &&
          current.approvalHash ===
            row.approvalHash, "PC_DRAFT_APPROVAL_CHANGED");
      };
      let result;
      try {
        await checkApproval();
        const answers = pending.materials.map(({ key, material }) => {
          require(
            /^question-[1-9][0-9]{0,3}$/.test(key) &&
              material?.kind === "answer" &&
              typeof material.text === "string",
          );
          return { sequence: Number(key.substring(9)), value: material.text };
        });
        const adapter = makeAdapter({
          applicationUrl: row.applicationUrl,
          sectorId: row.preparation.sectorId,
          answers,
          openSession,
          checkApproval,
        });
        result = await save({
          approval: row.approval,
          adapter,
          store,
          checkApproval,
          signal,
        });
      } catch {
        const journal = await store.read("draft-save-" + row.id);
        result = {
          status: "needs_review",
          reason: "PC_DRAFT_EXECUTION_STOPPED",
          writeAttempted: journal?.writeAttempted === true,
          fieldsVerified: 0,
          approvalSha256: row.approvalHash,
          manifestSha256: null,
          submissionAuthorized: false,
        };
      }
      // 원문은 실행이 끝나는 즉시 제거하고 결과 재전송 정보만 보호 보관한다.
      await persist({
        id: row.id,
        expiresAt: row.expiresAt,
        phase: "receipt_pending",
        consumeToken: pending.consumeToken,
        result,
      });
      await check();
      await client.event(device, row.id, "result", {
        ...result,
        consumeToken: pending.consumeToken,
      });
      await store.remove(key);
      notify(
        result.status,
        result.status === "saved_verified"
          ? "LG 자기소개서 임시저장을 새 연결에서 다시 확인했어요."
          : "임시저장 결과가 불명확해 다시 저장하지 않았어요.",
      );
      return true;
    }
    for (const candidate of queue.candidates) {
      require(idValid(candidate.inputJobId));
      if (now() >= Date.parse(candidate.expiresAt)) continue;
      const preparationKey = "draft-prepare-" + candidate.inputJobId;
      let prepared = await store.read(preparationKey);
      if (prepared?.blocked) continue;
      if (prepared)
        require(prepared.expectedOwnerId === device.ownerId &&
          prepared.inputJobId ===
            candidate.inputJobId, "PC_DRAFT_OWNER_CHANGED");
      if (!prepared) {
        let observed;
        try {
          await check();
          observed = await inspect({
            applicationUrl: candidate.applicationUrl,
            openSession,
            signal,
          });
        } catch {
          await store.write(preparationKey, { blocked: true });
          notify(
            "needs_review",
            "저장할 직무와 문항을 확인하지 못했어요. 로그인과 지원 양식을 다시 확인해 주세요.",
          );
          continue;
        }
        prepared = {
          id: randomUUID(),
          expectedOwnerId: device.ownerId,
          inputJobId: candidate.inputJobId,
          ...observed,
        };
        await store.write(preparationKey, prepared);
      }
      await check();
      await client.prepare(device, prepared);
      notify(
        "awaiting_draft_approval",
        "LG 자기소개서 저장 대상을 확인했어요. 앱 화면에서 답변을 확인하고 임시저장을 승인해 주세요.",
      );
      return true;
    }
    return false;
  } finally {
    active.delete(store);
  }
}
