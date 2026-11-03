import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { AgentError } from "./agent-client.mjs";
import { advanceInputPage } from "./input-next-step.mjs";
import { expandInputRow } from "./input-repeat-row.mjs";
import {recoveredMrsPhoto} from './mrs-upload-recovery.mjs';
import {preserveInputInterruption} from './input-interruption.mjs';
import {
  captureInputPage,
  applyApprovedField,
  verifyAppliedFields,
  remainingInputFields,
  verifyExistingInputFields,
} from "./approved-input-page.mjs";

function require(ok, code) {
  if (!ok) throw new AgentError(code);
}
const active = ["observing", "waiting_auth", "awaiting_approval", "input_queued", "applying"];

/** 재관찰한 미입력 핸들로 앞선 실행의 검색 선택·첨부 증거를 덮어쓰지 않는다. */
export function approvedDraftTargets(rounds) {
  const targets = new Map();
  for (const round of rounds) for (const receipt of round.receipts) {
    const target = round.snapshot.targets.get(receipt.fieldRef);
    require(target && !targets.has(receipt.fieldRef), "PC_DRAFT_FIELDS_DUPLICATE");
    targets.set(receipt.fieldRef, target);
  }
  return targets;
}

/** 앱 main에서만 호출한다. 쓰기 시작 기록은 보호 저장소에 먼저 쓰며 재시작해 재입력하지 않는다. */
export async function runInputJob({
  job,
  device,
  jobs,
  materials,
  store,
  openPage,
  assertOwner,
  signal,
  notify = (_state, _message) => {},
  pollMs = 2000,
  afterInputVerified,
}) {
  require(job.ownerId === device.ownerId &&
    job.deviceId === device.deviceId &&
    job.state === "observing", "PC_INPUT_JOB_INVALID");
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  if (signal?.aborted) abort();
  const localSignal = controller.signal;
  const snapshots = new Set(),
    completed = [];
  let currentStep = [];
  let activeRound;
  const transferredUploads = [];
  let session,
    snapshot,
    heartbeat,
    pending = Promise.resolve(),
    lastAck = Date.now(),
    finished = false;
  const journalKey = "input-job-" + job.id;
  let phase = "observing",
    receiptSent = false,
    journalCreated = false;
  const check = async () => {
    localSignal.throwIfAborted();
    await assertOwner();
    require(Date.now() < Date.parse(job.expiresAt), "PC_INPUT_SESSION_EXPIRED");
  };
  const ping = () => {
    const result = pending.then(async () => {
      await check();
      const state = await jobs.event(device, job, "heartbeat");
      lastAck = Date.now();
      require(state.id === job.id &&
        state.ownerId === device.ownerId &&
        state.deviceId === device.deviceId &&
        (active.includes(state.state) ||
          (phase === "receipt_pending" &&
            state.state === "input_verified")), "PC_INPUT_JOB_STOPPED");
      return state;
    });
    pending = result.catch(() => {});
    return result;
  };
  try {
    await check();
    const previous = await store.read(journalKey);
    require(!previous, "PC_INPUT_RESTART_REQUIRES_REVIEW");
    await store.write(journalKey, {
      ownerId: device.ownerId,
      jobId: job.id,
      phase,
      at: Date.now(),
    });
    journalCreated = true;
    heartbeat = setInterval(() => {
      if (Date.now() - lastAck > 45000) {
        controller.abort();
        return;
      }
      void ping().catch((error) => {
        if (
          error.status === 401 ||
          error.status === 409 ||
          error.message?.startsWith("PC_APP_") ||
          error.message === "PC_INPUT_JOB_STOPPED"
        )
          controller.abort();
      });
    }, 10000);
    notify("observing", "지원 페이지의 입력칸을 확인하고 있어요.");
    session = await openPage(job, localSignal, async (waiting) => {
      await check();
      const state = await jobs.event(device, job, waiting ? "auth-required" : "auth-resumed");
      require(state.id === job.id && state.deviceId === device.deviceId && state.ownerId === device.ownerId &&
        state.state === (waiting ? "waiting_auth" : "observing"), "PC_INPUT_JOB_STATE_CHANGED");
      notify(waiting ? "waiting_auth" : "observing", waiting
        ? "별도로 열린 채용 사이트 창에서 로그인해 주세요. 확인되면 창이 닫히고 자동으로 이어갑니다."
        : "로그인 뒤 지원 페이지를 확인했어요. 백그라운드에서 양식을 읽고 있습니다.");
    });
    await check();
    snapshot = await captureInputPage(session.page, {
      allowedOrigin: new URL(job.applicationUrl).origin,
      expectedOwnerId: device.ownerId,
      postingId: job.postingId,
      positionId: job.positionId,
      siteSessionId: randomUUID(),
    });
    snapshots.add(snapshot);
    let observation = await materials.observe(device, snapshot.input);
    require(observation.id === snapshot.input.id &&
      observation.deviceId ===
        device.deviceId, "PC_INPUT_OBSERVATION_MISMATCH");
    await jobs.event(device, job, "observed", {
      observationId: observation.id,
    });
    let receipts;
    for (let round = 1; ; round++) {
      require(round <= 10, "PC_INPUT_ROUND_LIMIT");
      phase = "awaiting_approval";
      notify(
        phase,
        "현재 페이지를 확인했어요. Jobis에서 문항과 자료 연결을 승인해 주세요.",
      );
      let state;
      do {
        await wait(pollMs, undefined, { signal: localSignal });
        state = await ping();
      } while (state.state === "awaiting_approval");
      require(state.state === "input_queued", "PC_INPUT_JOB_STATE_CHANGED");
      // 이 기록과 begin 사이에 종료되더라도 자동 재시작하지 않는다.
      phase = "starting_input";
      await store.write(journalKey, {
        ownerId: device.ownerId,
        jobId: job.id,
        phase,
        at: Date.now(),
      });
      await check();
      const started = await jobs.event(device, job, "begin", {
        observationId: observation.id,
        approvalId: state.approvalId,
      });
      require(started.job?.id === job.id &&
        started.job?.state === "applying" &&
        started.approval?.id === state.approvalId &&
        started.approval?.deviceId === device.deviceId &&
        started.observation?.id === observation.id &&
        started.observation?.observationHash === observation.observationHash &&
        started.approval?.approval?.observationId ===
          observation.id, "PC_INPUT_APPROVAL_MISMATCH");
      phase = "applying";
      notify(phase, "승인한 원문과 파일을 현재 입력칸에 넣고 확인하고 있어요.");
      receipts = [];
      activeRound = {snapshot,receipts};
      const bindings = started.approval.approval.bindings;
      const addOnly=bindings?.length===0&&snapshot.input.controls.some(c=>c.ref===started.approval.approval.navigationRef&&c.action==='ADD_ROW');
      let nextSnapshot, transitionKind = "CONDITIONAL";
      require(Array.isArray(bindings) &&
        (bindings.length > 0 || addOnly) &&
        bindings.length <= 80 &&
        new Set(bindings.map((b) => b.fieldRef)).size ===
          bindings.length, "PC_INPUT_BINDINGS_INVALID");
      for (const binding of bindings) {
        const target = snapshot.targets.get(binding.fieldRef);
        require(target, "PC_INPUT_FIELD_UNKNOWN");
        await store.write(journalKey, {
          ownerId: device.ownerId,
          jobId: job.id,
          phase,
          fieldRef: binding.fieldRef,
          receipts,
          transferredUploads,
          at: Date.now(),
        });
        try {
          receipts.push(
            await applyApprovedField({
              page: session.page,
              snapshot,
              client: materials,
              device,
              approvalId: started.approval.id,
              observationHash: observation.observationHash,
              action: {
                action:
                  target.field.kind === "FILE"
                    ? "upload"
                    : target.field.kind === "SELECT"
                      ? "select"
                      : target.field.kind === "RADIO"
                        ? "check"
                        : "fill",
                fieldRef: binding.fieldRef,
                materialRef: binding.materialRef,
              },
              signal: localSignal,
              prepareUpload: session.prepareUpload?async args=>session.prepareUpload({...args,recoveredProof:await recoveredMrsPhoto(store,device,job,args.field,binding.materialRef,args.file)}):undefined,
              onUploadTransferred: async upload => {
                transferredUploads.push(upload);
                // 입력 영수증이 완료돼도 저장 전송은 아직 미완료일 수 있다. 파일 참조를 별도로 보존한다.
                await store.write("input-upload-" + job.id, {ownerId:device.ownerId,deviceId:device.deviceId,
                  jobId:job.id,applicationUrl:job.applicationUrl,phase:"transferred_not_saved",transferredUploads,
                  expiresAt:job.expiresAt,at:Date.now()});
                await store.write(journalKey, {ownerId:device.ownerId,jobId:job.id,phase,
                  fieldRef:binding.fieldRef,receipts,transferredUploads,at:Date.now()});
              },
              assertOwner: async () => {
                await check();
                require((await ping()).state ===
                  "applying", "PC_INPUT_JOB_STOPPED");
              },
            }),
          );
          // 마지막 칸 직후의 재관찰·검증이 실패해도 방금 받은 영수증을 잃지 않는다.
          await store.write(journalKey,{ownerId:device.ownerId,jobId:job.id,phase,
            fieldRef:binding.fieldRef,receipts,transferredUploads,at:Date.now()});
        } catch (error) {
          if (!error.reobserve) throw error;
          nextSnapshot = await captureInputPage(session.page, snapshot.context);
          snapshots.add(nextSnapshot);
          break;
        }
        const refreshed = await captureInputPage(
          session.page,
          snapshot.context,
        );
        if (refreshed.input.pageRevision !== snapshot.input.pageRevision) {
          nextSnapshot = refreshed;
          snapshots.add(refreshed);
          break;
        }
        await refreshed.close();
      }
      completed.push(activeRound);
      currentStep.push(activeRound);
      for (const previous of currentStep)
        await verifyAppliedFields(
          session.page,
          previous.snapshot,
          previous.receipts,
        );
      const navigationRef = started.approval.approval.navigationRef;
      if (!nextSnapshot && navigationRef) {
        require(round < 10, "PC_INPUT_ROUND_LIMIT");
        phase = "navigating";
        await store.write(journalKey, {ownerId:device.ownerId,jobId:job.id,phase,receipts,navigationRef,at:Date.now()});
        const control=snapshot.input.controls.find(c=>c.ref===navigationRef);
        require(control&&["NEXT","ADD_ROW"].includes(control.action),"PC_INPUT_CONTROL_UNKNOWN");
        const navigate=control.action==="ADD_ROW"?expandInputRow:advanceInputPage;
        nextSnapshot = await navigate({page:session.page,snapshot,navigationRef,capture:captureInputPage,
          verifyCurrent:async()=>{for(const previous of currentStep) await verifyAppliedFields(session.page,previous.snapshot,previous.receipts);},
          verifyExisting:()=>verifyExistingInputFields(session.page,snapshot),
          signal:localSignal,check:async()=>{
            await check();
            require((await ping()).state === "applying", "PC_INPUT_JOB_STOPPED");
            const checked=await materials.resolve(device, started.approval.id, {observationHash:observation.observationHash,
              siteSessionId:snapshot.input.siteSessionId,pageRevision:snapshot.input.pageRevision,fieldRef:addOnly?navigationRef:bindings[0].fieldRef});
            if(addOnly)require(checked.approvalId===started.approval.id&&checked.navigationRef===navigationRef&&checked.observationHash===observation.observationHash&&checked.action==='ADD_ROW'&&checked.submissionAuthorized===false,'PC_INPUT_NAVIGATION_REQUIRES_REVIEW');
          }});
        snapshots.add(nextSnapshot);
        transitionKind = control.action;
      }
      if (nextSnapshot) {
        require(round < 10, "PC_INPUT_ROUND_LIMIT");
        if(transitionKind !== "NEXT") await remainingInputFields(session.page, nextSnapshot, currentStep);
        const nextObservation = await materials.observe(
          device,
          nextSnapshot.input,
        );
        require(nextObservation.id === nextSnapshot.input.id &&
          nextObservation.deviceId ===
            device.deviceId, "PC_INPUT_OBSERVATION_MISMATCH");
        phase = "reobserving";
        await store.write(journalKey, {
          ownerId: device.ownerId,
          jobId: job.id,
          phase,
          observationId: nextObservation.id,
          approvalId: started.approval.id,
          receipts,
          at: Date.now(),
        });
        for (let attempt = 0; ; attempt++) {
          await check();
          try {
            const changed = await jobs.event(device, job, "reobserve", {
              observationId: nextObservation.id,
              approvalId: started.approval.id,
              receipts,
              transitionKind,
              navigationRef:transitionKind !== "CONDITIONAL" ? navigationRef : null,
            });
            require(changed.observationId === nextObservation.id &&
              ["awaiting_approval", "input_queued"].includes(
                changed.state,
              ), "PC_INPUT_REOBSERVATION_UNCONFIRMED");
            break;
          } catch (error) {
            if (attempt >= 2 || (error.status >= 400 && error.status < 500))
              throw error;
            await wait(1000, undefined, { signal: localSignal });
          }
        }
        snapshot = nextSnapshot;
        if(transitionKind === "NEXT") currentStep = [];
        observation = nextObservation;
        continue;
      }
      phase = "receipt_pending";
      await store.write(journalKey, {
        ownerId: device.ownerId,
        jobId: job.id,
        phase,
        receipts,
        at: Date.now(),
      });
      // 재전송은 결과 영수증만 한다. 입력 동작으로 돌아가지 않는다.
      for (let attempt = 0; ; attempt++) {
        await check();
        try {
          const result = await jobs.event(device, job, "result", { receipts, observationId: observation.id, approvalId: started.approval.id });
          require(result.state ===
            "input_verified", "PC_INPUT_RECEIPT_UNCONFIRMED");
          receiptSent = true;
          break;
        } catch (error) {
          if (attempt >= 2 || (error.status >= 400 && error.status < 500))
            throw error;
          await wait(1000, undefined, { signal: localSignal });
        }
      }
      break;
    }
    finished = true;
    await store.remove(journalKey);
    notify(
      "input_verified",
      "승인한 칸의 입력값을 확인했어요. 지원서 저장·제출은 실행하지 않았습니다.",
    );
    // 저장 승인을 기다리는 동안 같은 입력 세션을 유지한다. 입력 권한으로 저장하지 않는다.
    if (heartbeat) {clearInterval(heartbeat); heartbeat=undefined;}
    const draft = afterInputVerified && session.prepareDraft
      ? await afterInputVerified({session,snapshot:{...snapshot,targets:approvedDraftTargets(currentStep)},
        receipts:currentStep.flatMap(r=>r.receipts),signal:localSignal}) : null;
    return {
      state: "input_verified",
      receipts,
      rounds: completed.map((round) => ({
        observationId: round.snapshot.input.id,
        receipts: round.receipts,
      })),
      persisted: false,
      submissionAuthorized: false,
      ...(draft ? {draft} : {}),
    };
  } catch (error) {
    if(journalCreated&&!receiptSent){
      const rounds=activeRound&&!completed.includes(activeRound)?[...completed,activeRound]:completed;
      // 브라우저 재조작 없이 마지막 확인 증거를 보존한다. 별도 저장 준비 기록으로 승격하지 않는다.
      await preserveInputInterruption({store,device,job,phase,rounds,transferredUploads}).catch(()=>{});
    }
    // 원문·경로·토큰이 섞일 수 있는 예외 메시지를 남기지 않고 복구 판단에 필요한 코드만 보존한다.
    if (journalCreated) {
      const reason = /^[A-Z][A-Z_]{1,79}$/.test(error.code || error.message || "")
        ? (error.code || error.message) : "UNEXPECTED_ERROR";
      await store.write("input-failure-" + job.id, {ownerId:device.ownerId,jobId:job.id,phase,
        reason,type:["TypeError","ReferenceError","AgentError","Error"].includes(error.name)?error.name:"Error",
        httpStatus:Number.isInteger(error.status)?error.status:0,at:Date.now()}).catch(()=>{});
    }
    if (!receiptSent) {
      const code =
        /^PC_(?:INPUT|SITE|APP|NETWORK|LOGIN|EXISTING|APPROVED|ANSWER|FILE|EXACT|UPLOAD|SESSION)_[A-Z_]{1,45}$/.test(
          error.message || "",
        )
          ? error.message
          : "PC_INPUT_CHECK_REQUIRED";
      await jobs
        .event(device, job, "failed", { errorCode: code })
        .catch(() => {});
    }
    notify(
      "needs_review",
      "작업을 중지했어요. 입력 여부와 현재 양식을 다시 확인해 주세요.",
    );
    throw error;
  } finally {
    if (heartbeat) clearInterval(heartbeat);
    controller.abort();
    signal?.removeEventListener("abort", abort);
    await pending.catch(() => {});
    for (const saved of snapshots) await saved.close().catch(() => {});
    await session?.close().catch(() => {});
    // 중단 기록은 원문 없이 보호 저장한다. 입력 성공/실패를 임의로 단정하지 않는다.
    if (!finished && journalCreated && phase === "observing")
      await store.remove(journalKey).catch(() => {});
  }
}
