"use client";

import { useEffect, useRef, useState } from "react";
import { PersonalApiError, personalRequest } from "@/features/personal-api";
import {
  actionProgramStatus,
  checkedActionProgram,
  verifiedActionRecheck,
  savedActionReadback,
  SOURCE_ALLOCATION_POLICY,
  type ActionProgram,
  type ActionRecheck,
  type ActionReadback,
  type ActionExecutionReceipt,
  type ActionProgramRequest,
  type InputApproval,
  type InputTargetSummary,
  type MaterialSelection,
  type SelectedMaterial,
} from "../input-review";
import { categoryLabel } from "@/features/career-profile/types";
import { useIsDesktop } from "@/lib/desktop";
import { GenericCompletionSummary, type GenericCompletion } from "./GenericCompletionSummary";
import { GenericPauseNotice } from "./GenericPauseNotice";

type Device = { deviceId: string; label: string; online: boolean; capabilities?: string[] };
type Job = {
  id: string;
  ownerId: string;
  deviceId: string;
  postingId: string;
  positionId: string;
  state: string;
  executionMode?: string;
  actionProgram?: { id: string };
  applicationUrl?: string;
  observationId: string | null;
  approvalId: string | null;
  expiresAt: string;
  errorCode: string | null;
  result: {
    receipts?: ActionExecutionReceipt[];
    readback?: ActionReadback | null;
    completion?: GenericCompletion | null;
    latestResultAccepted?: boolean;
    unconfirmedActions?: { fieldRef: string; action: string; state: string }[];
  } | null;
  rounds?: {
    sequence: number;
    state: string;
    result: { receipts: { fieldRef: string }[] } | null;
  }[];
};
const activeStates = [
  "queued",
  "observing",
  "waiting_auth",
  "awaiting_approval",
  "input_queued",
  "applying",
];
const labels: Record<string, string> = {
  queued: "PC가 작업을 받기를 기다리고 있습니다. 앱이 켜져 있어야 합니다.",
  observing: "PC가 지원 페이지의 현재 입력칸을 확인하고 있습니다.",
  waiting_auth:
    "PC 앱이 별도로 연 채용 사이트 창에서 로그인해 주세요. 지원 양식이 확인되면 창이 닫히고 자동으로 이어갑니다. 다른 창의 로그인은 연결되지 않습니다.",
  awaiting_approval: "양식을 확인했습니다. 아래에서 문항과 자료를 연결해 승인해 주세요.",
  input_queued: "승인한 칸의 입력을 요청했습니다.",
  applying: "PC가 승인한 원문과 파일을 입력하고 확인하고 있습니다.",
  input_verified: "선택한 칸의 입력값을 확인했습니다. 지원서 저장·제출은 하지 않았습니다.",
  needs_review: "작업을 중지했습니다. 일부 입력됐을 수 있어 자동으로 반복하지 않습니다.",
  cancelled: "입력을 시작하기 전에 취소했습니다.",
  expired: "PC 연결 또는 양식 확인 기한이 끝났습니다. 다시 확인해 주세요.",
};
function failure(error: unknown) {
  if (error instanceof PersonalApiError) {
    if (error.code === "INPUT_DEVICE_BUSY")
      return "이 PC가 다른 작업을 처리하고 있습니다. 먼저 해당 작업을 마치거나 취소해 주세요.";
    if (error.code === "INPUT_APPROVAL_INACTIVE")
      return "자료 승인이 철회되거나 만료됐습니다. 다시 확인해 주세요.";
    if (error.code === "MATERIAL_PREVIEW_CHANGED")
      return "선택한 자료가 바뀌었습니다. 최신 자료를 다시 확인한 뒤 승인해 주세요.";
    if (error.code === "WEB_ACTION_DEVICE_UPGRADE_REQUIRED")
      return "선택한 PC에서 최신 Jobis 앱을 실행해 주세요. 자동 입력 지원이 확인되면 승인할 수 있습니다.";
    if (
      ["WEB_ACTION_MODEL_CONTEXT_EXCEEDED", "MATERIAL_MODEL_CONTEXT_EXCEEDED"].includes(error.code)
    )
      return "양식이나 자료 정보가 현재 모델의 처리 범위를 넘었습니다. 항목을 잘라 진행하지 않고 멈췄습니다. 기존 입력·첨부는 자동으로 반복하지 않습니다.";
    if (["WEB_ACTION_TOKENIZER_UNAVAILABLE", "MATERIAL_TOKENIZER_UNAVAILABLE"].includes(error.code))
      return "모델의 입력 분량을 확인하지 못했습니다. 입력·첨부를 반복하지 않고 현재 작업 상태를 확인해 주세요.";
    if (error.code === "MATERIAL_REQUEST_TOO_LARGE")
      return "비교할 자료 설명이 한 번에 보낼 수 있는 크기를 넘었습니다. 자료를 잘라 진행하지 않고 멈췄습니다.";
  }
  return error instanceof Error ? error.message : "작업 상태를 확인하지 못했습니다.";
}

type InputJobPanelProps = {
  selection: MaterialSelection;
  materials?: SelectedMaterial[];
  previewHash?: string;
  targetSummary?: InputTargetSummary;
  grants: InputApproval[];
  onObserved: (observationId: string) => void;
};

export function InputJobPanel(props: InputJobPanelProps) {
  const { selection, previewHash } = props;
  // 승인 범위가 달라지면 조회·요청·동의 상태를 함께 폐기하고 이전 조회를 중단한다.
  const scope = JSON.stringify([
    selection.expectedOwnerId,
    selection.postingId,
    selection.positionId,
    previewHash,
  ]);
  return <ScopedInputJobPanel key={scope} {...props} />;
}

function ScopedInputJobPanel({
  selection,
  materials = [],
  previewHash,
  targetSummary,
  grants,
  onObserved,
}: InputJobPanelProps) {
  const isDesktop = useIsDesktop();
  const [devices, setDevices] = useState<Device[]>([]),
    [deviceId, setDeviceId] = useState("");
  const [jobs, setJobs] = useState<Job[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [preparedJobs, setPreparedJobs] = useState<string[]>([]);
  const [request, setRequest] = useState<{ id: string; deviceId: string } | null>(null);
  const [programRequest, setProgramRequest] = useState<ActionProgramRequest | null>(null);
  const pendingProgram = useRef<ActionProgramRequest | null>(null);
  const pendingRechecks = useRef<Record<string, string>>({});
  const [programs, setPrograms] = useState<Record<string, ActionProgram>>({});
  const [confirmed, setConfirmed] = useState(false);
  const [recoverySourceJobId, setRecoverySourceJobId] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [notice, setNotice] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const creatingProgram = useRef(false);
  const genericReady = devices.some(
    (device) =>
      device.deviceId === deviceId &&
      device.online &&
      device.capabilities?.includes("generic-action.v1"),
  );
  // 상세 복구 지원은 PC가 작업을 받기 전에 중앙 계약으로 확인한다. 기존 접속 표시는 별도 권한이 아니다.
  const recoveryReady = genericReady;
  // 화면의 후보 표시는 복구 가능 판정이 아니다. 중앙과 PC가 원 ACK·현재 원본을 다시 대조한다.
  const recoveryCandidates = jobs.filter(
    (job) =>
      job.ownerId === selection.expectedOwnerId &&
      job.deviceId === deviceId &&
      job.postingId === selection.postingId &&
      job.positionId === selection.positionId &&
      job.executionMode === "generic-action.v1" &&
      ["needs_review", "expired"].includes(job.state) &&
      job.result?.latestResultAccepted !== false &&
      job.result?.receipts?.some(
        (receipt) => receipt.action === "upload" && receipt.verified === true,
      ),
  );
  const lifetime = useRef<AbortController | null>(null),
    observed = useRef(new Set<string>());
  const callback = useRef(onObserved);
  useEffect(() => {
    callback.current = onObserved;
  }, [onObserved]);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      setNow(Date.now());
      try {
        const [list, pc, drafts] = await Promise.all([
          personalRequest<Job[]>("/automation-input/jobs", controller.signal),
          personalRequest<Device[]>("/pc-question-devices", controller.signal),
          personalRequest<{ preparation: { inputJobId: string } }[]>(
            "/automation-drafts",
            controller.signal,
          ),
        ]);
        if (controller.signal.aborted) return;
        const current = list.filter(
          (row) =>
            row.ownerId === selection.expectedOwnerId &&
            row.postingId === selection.postingId &&
            row.positionId === selection.positionId,
        );
        setJobs(current);
        setDevices(pc);
        setPreparedJobs(drafts.map((d) => d.preparation.inputJobId));
        const programStates = await Promise.all(
          current
            .filter((row) => row.executionMode === "generic-action.v1")
            .map(async (row) => {
              const program = await personalRequest<ActionProgram>(
                `/automation-input/jobs/${row.id}/action-program`,
                controller.signal,
              );
              if (
                program.ownerId !== selection.expectedOwnerId ||
                program.deviceId !== row.deviceId ||
                program.jobId !== row.id ||
                program.submissionAuthorized !== false
              )
                throw new Error("자동 입력 승인 범위가 달라 상태를 표시하지 못했습니다.");
              return program;
            }),
        );
        if (controller.signal.aborted) return;
        setPrograms(Object.fromEntries(programStates.map((program) => [program.jobId, program])));
        for (const program of programStates) {
          if (program.recheck?.id === pendingRechecks.current[program.jobId])
            delete pendingRechecks.current[program.jobId];
        }
        const pending = pendingProgram.current;
        const recovered =
          pending && programStates.find((program) => program.jobId === pending.jobId);
        if (recovered && pending) {
          checkedActionProgram(recovered, pending);
          pendingProgram.current = null;
          setProgramRequest(null);
          setConfirmed(false);
          setError("");
          setNotice("기존 승인 요청을 확인했습니다. 새 입력 요청은 만들지 않았습니다.");
        }
        for (const row of current)
          if (
            row.executionMode !== "generic-action.v1" &&
            row.state === "awaiting_approval" &&
            row.observationId &&
            !observed.current.has(row.observationId)
          ) {
            observed.current.add(row.observationId);
            callback.current(row.observationId);
          }
      } catch (reason) {
        if (!controller.signal.aborted) setError(failure(reason));
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(() => void load(), 2000);
      }
    };
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
      lifetime.current = null;
    };
  }, [selection.expectedOwnerId, selection.postingId, selection.positionId, refresh]);
  const update = (row: Job) => setJobs((old) => [row, ...old.filter((item) => item.id !== row.id)]);
  async function create() {
    if (busy || programRequest || !lifetime.current || (!deviceId && !request)) return;
    const input = request ?? { id: crypto.randomUUID(), deviceId };
    setRequest(input);
    setBusy(true);
    setError("");
    const signal = lifetime.current.signal;
    try {
      const row = await personalRequest<Job>("/automation-input/jobs", signal, "POST", {
        ...input,
        expectedOwnerId: selection.expectedOwnerId,
        postingId: selection.postingId,
        positionId: selection.positionId,
      });
      if (!signal.aborted) {
        update(row);
        setRequest(null);
      }
    } catch (reason) {
      if (!signal.aborted) {
        if (reason instanceof PersonalApiError && reason.status >= 400 && reason.status < 500)
          setRequest(null);
        setError(failure(reason));
      }
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  async function approveProgram() {
    if (
      busy ||
      creatingProgram.current ||
      request ||
      !lifetime.current ||
      !previewHash ||
      !targetSummary
    )
      return;
    if (
      !pendingProgram.current &&
      (!confirmed ||
        !genericReady ||
        !materials.length ||
        jobs.some((job) => activeStates.includes(job.state)))
    )
      return;
    if (
      !pendingProgram.current &&
      recoverySourceJobId &&
      (!recoveryReady || !recoveryCandidates.some((job) => job.id === recoverySourceJobId))
    ) {
      setError(
        "선택한 이전 전송 기록을 현재 PC에서 다시 확인할 수 없습니다. 새 입력을 시작하지 않았습니다.",
      );
      return;
    }
    const input = pendingProgram.current ?? {
      jobId: crypto.randomUUID(),
      body: {
        id: crypto.randomUUID(),
        deviceId,
        expectedOwnerId: selection.expectedOwnerId,
        selection,
        previewHash,
        maxSteps: 200,
        sourceAllocationPolicy: SOURCE_ALLOCATION_POLICY,
        ...(recoverySourceJobId ? { protocolRecoverySourceJobId: recoverySourceJobId } : {}),
      },
    };
    pendingProgram.current = input;
    setProgramRequest(input);
    creatingProgram.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    const signal = lifetime.current.signal;
    try {
      const result = checkedActionProgram(
        await personalRequest<ActionProgram>(
          `/automation-input/jobs/${input.jobId}/action-program`,
          signal,
          "POST",
          input.body,
        ),
        input,
      );
      if (signal.aborted) return;
      setPrograms((old) => ({ ...old, [result.jobId]: result }));
      pendingProgram.current = null;
      setProgramRequest(null);
      setConfirmed(false);
      setNotice(
        "자동 입력 범위를 승인했습니다. PC 작업 상태를 확인하고 있습니다. 입력·저장 완료를 뜻하지 않습니다.",
      );
      setRefresh((value) => value + 1);
    } catch (reason) {
      if (!signal.aborted) {
        // 통신 실패는 처리 여부가 불명확하므로 같은 ID와 본문으로만 확인한다.
        if (reason instanceof PersonalApiError && [400, 401, 403, 422].includes(reason.status)) {
          pendingProgram.current = null;
          setProgramRequest(null);
          setConfirmed(false);
        }
        setError(failure(reason));
      }
    } finally {
      creatingProgram.current = false;
      if (!signal.aborted) setBusy(false);
    }
  }
  async function change(job: Job, grant?: InputApproval) {
    if (busy || !lifetime.current) return;
    setBusy(true);
    setError("");
    const signal = lifetime.current.signal;
    try {
      if (job.executionMode === "generic-action.v1") {
        if (grant) return;
        await personalRequest<void>(
          `/automation-input/jobs/${job.id}/action-program?expectedOwnerId=${encodeURIComponent(selection.expectedOwnerId)}`,
          signal,
          "DELETE",
        );
        if (!signal.aborted) {
          setNotice(
            "추가 자동 입력 승인을 철회했습니다. 이미 입력된 값은 남을 수 있으므로 반복하지 않고 확인해 주세요.",
          );
          setRefresh((value) => value + 1);
        }
        return;
      }
      const row = grant
        ? await personalRequest<Job>(`/automation-input/jobs/${job.id}/start`, signal, "POST", {
            expectedOwnerId: selection.expectedOwnerId,
            approvalId: grant.id,
          })
        : await personalRequest<Job>(
            `/automation-input/jobs/${job.id}?expectedOwnerId=${encodeURIComponent(selection.expectedOwnerId)}`,
            signal,
            "DELETE",
          );
      if (!signal.aborted) update(row);
    } catch (reason) {
      if (!signal.aborted) setError(failure(reason));
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  async function recheck(job: Job, cancel = false) {
    if (busy || !lifetime.current) return;
    const prior = programs[job.id]?.recheck;
    const id = cancel ? prior?.id : (pendingRechecks.current[job.id] ?? crypto.randomUUID());
    if (!id) return;
    if (!cancel) pendingRechecks.current[job.id] = id;
    setBusy(true);
    setError("");
    const signal = lifetime.current.signal;
    try {
      const base = `/automation-input/jobs/${job.id}/action-rechecks`;
      const result = await personalRequest<ActionRecheck>(
        cancel
          ? `${base}/${id}?expectedOwnerId=${encodeURIComponent(selection.expectedOwnerId)}`
          : base,
        signal,
        cancel ? "DELETE" : "POST",
        cancel ? undefined : { id, expectedOwnerId: selection.expectedOwnerId },
      );
      if (result.id !== id || result.jobId !== job.id || result.readOnly !== true)
        throw new Error("재조회 범위를 확인하지 못했습니다.");
      if (signal.aborted) return;
      delete pendingRechecks.current[job.id];
      setPrograms((old) => ({ ...old, [job.id]: { ...old[job.id], recheck: result } }));
      setNotice(
        cancel
          ? "읽기 재조회를 취소했습니다. 기존 입력 기록은 보존합니다."
          : "읽기 재조회를 요청했습니다. 이전 입력·첨부·저장은 반복하지 않습니다.",
      );
      setRefresh((value) => value + 1);
    } catch (reason) {
      if (!signal.aborted) setError(failure(reason));
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  return (
    <section aria-label="PC 지원 양식 작업" className="mb-5 border-b border-[#f0f0ee] pb-5">
      <h3 className="text-[13px] font-semibold text-[#5c5e68]">PC에서 지원 양식 확인·입력</h3>
      <p className="mt-1 text-[13px] leading-[1.6] text-[#5c5e68]">
        선택한 자료로 자동 입력하거나, 입력칸을 먼저 확인해 개별 연결할 수 있습니다. 로그인이
        필요하면 PC 앱이 여는 창에서 직접 로그인해 주세요. 각 단계에서 확인한 항목과 아직 확인하지
        못한 항목은 구분해 표시합니다.
      </p>
      <label className="mt-3 block text-[13px] text-[#5c5e68]">
        작업할 PC
        <select
          aria-label="작업할 PC"
          value={deviceId}
          disabled={busy || !!request || !!programRequest}
          onChange={(e) => {
            setDeviceId(e.target.value);
            setRecoverySourceJobId("");
            setConfirmed(false);
          }}
          className="mt-1 block h-9 w-full rounded-md border border-[#e2e2de] bg-white px-3 text-[13px] text-[#1c1d22] outline-none hover:border-[#c9c9c4] focus:border-[#1c1d22] disabled:bg-[#f6f6f4] disabled:text-[#8a8c95]"
        >
          <option value="">연결한 PC를 선택하세요</option>
          {devices.map((pc) => (
            <option key={pc.deviceId} value={pc.deviceId}>
              {pc.label} · {pc.online ? "연결됨" : "앱 실행 대기"}
            </option>
          ))}
        </select>
      </label>
      {!devices.length && (
        <p className="mt-2 text-[13px] text-[#5c5e68]">Jobis PC 앱에서 계정을 연결해 주세요.</p>
      )}
      {previewHash && targetSummary && materials.length > 0 && (
        <section
          aria-label="선택 자료 자동 입력 승인"
          className="mt-4 rounded-md border border-[#ececea] p-4"
        >
          <h4 className="text-[13px] font-semibold text-[#5c5e68]">이 자료로 자동 입력</h4>
          <p className="mt-2 text-[13px] font-semibold text-[#1c1d22]">
            {targetSummary.company} · {targetSummary.posting} · {targetSummary.position}
          </p>
          <p className="mt-1 text-[13px] leading-[1.6] text-[#5c5e68]">
            작업할 PC: {devices.find((pc) => pc.deviceId === deviceId)?.label ?? "선택 필요"}
          </p>
          {deviceId && !genericReady && (
            <p className="mt-1 text-[13px] leading-[1.6] text-[#5c5e68]">
              이 PC의 자동 입력 지원을 아직 확인하지 못했습니다. 최신 Jobis PC 앱을 실행하고 연결을
              확인해 주세요. 양식만 확인하는 기존 기능은 계속 사용할 수 있습니다.
            </p>
          )}
          <p className="mt-1 text-[13px] leading-[1.6] text-[#5c5e68]">
            이력 {materials.filter((material) => material.kind === "profile").length}개 · 답변{" "}
            {materials.filter((material) => material.kind === "answer").length}개 · 파일{" "}
            {materials.filter((material) => material.kind === "file").length}개
          </p>
          <ul className="mt-1 text-[13px] leading-[1.6] text-[#5c5e68]">
            {materials
              .filter((material) => material.kind === "file")
              .map((material) => (
                <li key={material.materialRef}>
                  {categoryLabel(material.purpose)} · {material.file.name}
                </li>
              ))}
          </ul>
          <p className="mt-2 text-[13px] leading-[1.6] text-[#5c5e68]">
            선택한 회사·직무의 자료만 원문 그대로 사용합니다. 매칭이 불확실하거나 자료가 없고,
            분량이 넘거나 기존 값과 충돌하면 멈춥니다. 로그인·새 동의는 직접 확인해야 합니다.
          </p>
          <p className="mt-2 text-[13px] leading-[1.6] text-[#5c5e68]">
            학력·경력은 한 이력의 학교·전공·날짜를 묶어서 입력합니다. 지원서의 학위·순서 지시를 먼저
            따르고, 지시가 없는 일반 반복 양식은 이번에 승인한 Jobis 저장 이력의 표시순서를
            따릅니다. 안내를 확인하지 못하거나 어느 이력을 넣을지 모호하면 멈춥니다.
          </p>
          <p className="mt-1 text-[13px] leading-[1.6] text-[#5c5e68]">
            페이지 이동과 입력을 진행하되 최종 제출은 하지 않습니다. 임시저장은 별도 확인 기록이
            있어야 완료로 표시합니다.
          </p>
          {recoveryCandidates.length > 0 && (
            <div className="mt-3 rounded-md border border-[#ececea] p-3 text-[13px] leading-[1.6] text-[#5c5e68]">
              <label>
                이전 전송 기록 재사용
                <select
                  aria-label="이전 전송 기록 재사용"
                  className="mt-1 block h-9 w-full rounded-md border border-[#e2e2de] bg-white px-3 text-[13px] text-[#1c1d22] outline-none hover:border-[#c9c9c4] focus:border-[#1c1d22] disabled:bg-[#f6f6f4] disabled:text-[#8a8c95]"
                  value={recoverySourceJobId}
                  disabled={!recoveryReady || busy || !!programRequest || !!request}
                  onChange={(event) => {
                    setRecoverySourceJobId(event.target.value);
                    setConfirmed(false);
                  }}
                >
                  <option value="">재사용할 기록 선택 안 함</option>
                  {recoveryCandidates.map((job, index) => (
                    <option key={job.id} value={job.id}>
                      중단된 전송 기록 {index + 1} · {job.id.slice(0, 8)}
                    </option>
                  ))}
                </select>
              </label>
              {!recoveryReady && (
                <p className="mt-1">이전 전송 복구를 지원하는 최신 PC 앱을 연결해 주세요.</p>
              )}
              <p className="mt-1">
                지원되는 양식에서 이전 전송 증거와 현재 지원서가 같을 때만 완료한 값·파일을 다시
                보내지 않고 임시저장에 연결합니다. 기록 선택만으로 작업을 시작하지 않습니다.
              </p>
              {recoverySourceJobId && (
                <p className="mt-1">
                  아래 승인에는 선택한 이전 기록의 재사용이 포함됩니다. 새로 입력한 항목과 복구한
                  항목은 구분하며, 저장·재조회 전에는 완료로 표시하지 않습니다.
                </p>
              )}
            </div>
          )}
          <label className="mt-3 flex items-start gap-2.5 text-[13px]">
            <input
              type="checkbox"
              className="mt-0.5 shrink-0 accent-[#1c1d22]"
              checked={confirmed}
              disabled={busy || !!programRequest || !!request}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            위 회사·직무·PC에서 선택 자료를 변경 없이 자동 입력하고 위 이력 배정 순서를 적용하는 데
            동의합니다. 최종 제출은 제외합니다.
          </label>
          <button
            type="button"
            disabled={
              busy ||
              !!request ||
              (!programRequest &&
                (!confirmed ||
                  !genericReady ||
                  jobs.some((job) => activeStates.includes(job.state))))
            }
            onClick={() => void approveProgram()}
            className="mt-3 inline-flex min-h-9 items-center rounded-md bg-[#1c1d22] px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-[#33353d] disabled:bg-[#e4e4e0] disabled:text-[#8a8c95]"
          >
            {programRequest ? "같은 자동 입력 요청 다시 확인" : "이 자료로 PC 자동 입력 승인"}
          </button>
          {programRequest && (
            <p className="mt-2 text-[13px] leading-[1.6] text-[#5c5e68]">
              응답을 아직 확인하지 못했습니다. PC나 자료를 바꾸지 않고 같은 요청만 확인하며, 새
              요청을 중복 생성하지 않습니다.
            </p>
          )}
        </section>
      )}
      <button
        type="button"
        disabled={
          busy ||
          !!programRequest ||
          (!request && (!deviceId || jobs.some((j) => activeStates.includes(j.state))))
        }
        onClick={() => void create()}
        className="mt-3 inline-flex min-h-9 items-center rounded-md border border-[#d8d8d4] px-3 py-1.5 text-[13px] font-semibold hover:bg-[#f6f6f4] disabled:opacity-40"
      >
        {request ? "같은 양식 확인 요청 다시 확인" : "PC에서 지원 양식 확인"}
      </button>
      {error && (
        <p
          role="alert"
          className="mt-3 rounded-md bg-[#fbeeea] px-3.5 py-2 text-[13px] text-[#b0452f]"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="mt-3 rounded-md border border-[#ececea] bg-[#f6f6f4] px-3.5 py-2 text-[13px] text-[#5c5e68]"
        >
          {notice}
        </p>
      )}
      <ul className="mt-4">
        {jobs.slice(0, 5).map((job) => {
          const generic = job.executionMode === "generic-action.v1";
          const latestRecheck =
            generic && programs[job.id]?.recheck?.jobId === job.id
              ? verifiedActionRecheck(programs[job.id].recheck)
              : null;
          const savedReadback = generic ? savedActionReadback(job.result) : null;
          const savedStatus = savedReadback?.displayOnlyFiles
            ? "임시저장 후 값 확인 · 첨부 표시 확인 · 파일 내용 미검증"
            : "임시저장 후 입력 자료 확인 · 전체 지원서 완료를 뜻하지 않습니다.";
          const ExecutionRecord = latestRecheck ? "details" : "div";
          const choices = grants.filter(
            (g) =>
              g.state === "active" &&
              g.deviceId === job.deviceId &&
              g.approval.observationId === job.observationId &&
              Date.parse(g.expiresAt) > now,
          );
          return (
            <li
              key={job.id}
              className="border-t border-[#f0f0ee] py-3.5 text-[13px] leading-[1.6] text-[#5c5e68]"
            >
              <p role="status" className="font-semibold text-[#1c1d22]">
                {generic
                  ? savedReadback && !programs[job.id]?.recheck
                    ? savedStatus
                    : actionProgramStatus(job.state, programs[job.id])
                  : (labels[job.state] ?? "작업 상태를 다시 확인해 주세요.")}
              </p>
              {latestRecheck && (
                <section
                  aria-label="최신 저장 상태 확인"
                  className="mt-2 rounded-md border border-[#ececea] px-3 py-2.5"
                >
                  <p className="font-semibold text-[#1c1d22]">최신 읽기 재조회 결과</p>
                  <p>
                    별도 읽기 재조회: 원본 일치 {latestRecheck.fieldsVerified}/
                    {latestRecheck.fieldsTotal}개. 원래 실행 기록은 그대로 보관합니다.
                  </p>
                  {latestRecheck.readback && (
                    <>
                      <p>
                        원문 대조 기록 {latestRecheck.readback.fields.length}/
                        {latestRecheck.readback.fields.length}건 · 첨부 원본 바이트 일치{" "}
                        {latestRecheck.readback.files.length}/{latestRecheck.readback.files.length}
                        개
                      </p>
                      <p>동일 항목을 확인한 여러 기록이 포함될 수 있습니다.</p>
                    </>
                  )}
                  <p>
                    입력·첨부·저장을 반복하지 않고 확인했습니다. 확인한 자료 범위의 결과이며 전체
                    양식 완성·최종 제출을 뜻하지 않습니다.
                  </p>
                </section>
              )}
              <ExecutionRecord
                className={
                  latestRecheck ? "mt-2 rounded-md border border-[#ececea] px-3 py-2.5" : undefined
                }
              >
                {latestRecheck && <summary>이전 실행 당시 기록</summary>}
                {!!job.rounds?.some((round) => round.state === "reobserved") && (
                  <p className="mt-1">
                    조건 변경이나 다음 단계에서 추가 문항을 확인한 기록이 있습니다. 이전 입력{" "}
                    {job.rounds
                      .filter((round) => round.state === "reobserved")
                      .reduce((sum, round) => sum + (round.result?.receipts.length ?? 0), 0)}
                    개는 당시 확인 기록이며 임시저장은 아직 확인하지 않았습니다.
                  </p>
                )}
                {job.result && (
                  <p className="mt-1">
                    {generic
                      ? Array.isArray(job.result.receipts)
                        ? `확인한 입력·첨부 동작 ${job.result.receipts.filter((receipt) => receipt.verified === true && receipt.materialRef && ["fill", "select", "check", "upload"].includes(receipt.action ?? "")).length}건 · ${savedReadback ? "임시저장 후 값 재조회" : "당시 임시저장 미확인"}`
                        : "행동별 확인 기록이 아직 없습니다. 임시저장 여부는 미확인입니다."
                      : `확인한 입력칸 ${job.result.receipts?.length ?? 0}개 · 임시저장 미확인`}
                  </p>
                )}
                {generic && job.result?.latestResultAccepted === false && (
                  <p className="mt-1">
                    최근 중단 결과는 아직 확정되지 않았습니다. 이전 점검·재조회 결과는 현재 상태로
                    표시하지 않습니다.
                    {` 완료 여부가 미확정인 동작 ${job.result.unconfirmedActions?.length ?? 0}건은 자동으로 반복하지 않습니다.`}
                  </p>
                )}
                {generic &&
                  job.result?.readback?.schemaVersion === "generic-readback.v1" &&
                  job.result.readback.freshContext === true &&
                  job.result.readback.writeRequests === 0 && (
                    <div className="mt-2 rounded-md border border-[#ececea] px-3 py-2.5">
                      {savedReadback && (
                        <p className="font-semibold text-[#1c1d22]">{savedStatus}</p>
                      )}
                      <p>
                        {savedReadback
                          ? "작업 대상 항목의 새 연결 재조회"
                          : "이번에 입력한 항목의 새 연결 재조회"}
                        : 원문 일치{" "}
                        {
                          job.result.readback.fields.filter(
                            (field) => field.status === "exact_match",
                          ).length
                        }
                        /{job.result.readback.fields.length}개
                      </p>
                      <p>
                        첨부 원본 비교{" "}
                        {
                          job.result.readback.files.filter(
                            (file) =>
                              file.status === "bytes_match" && file.verificationLevel === "bytes",
                          ).length
                        }
                        개 · 화면 표시만 확인{" "}
                        {
                          job.result.readback.files.filter(
                            (file) =>
                              file.status === "display_match" &&
                              file.verificationLevel === "display",
                          ).length
                        }
                        개
                      </p>
                      <p>
                        화면 표시는 파일 원본 일치의 증거가 아닙니다. 이번 입력 부분의 확인이며 전체
                        지원서 완주·최종 제출을 뜻하지 않습니다.
                      </p>
                    </div>
                  )}
                {generic && job.result?.completion && (
                  <GenericCompletionSummary value={job.result.completion} />
                )}
              </ExecutionRecord>
              {generic && !latestRecheck && !savedReadback && job.state === "needs_review" && (
                <GenericPauseNotice
                  jobId={job.id}
                  authorizationActive={
                    programs[job.id]?.state === "needs_review" &&
                    Date.parse(programs[job.id].expiresAt) > now
                  }
                />
              )}
              {job.state === "needs_review" && !latestRecheck && (
                <p className="mt-1">
                  {savedReadback
                    ? savedReadback.displayOnlyFiles > 0
                      ? "작업 기록은 확인 필요 상태로 유지합니다. 파일 내용 비교는 아직 확인되지 않았으며 입력·첨부·저장을 반복하지 않습니다."
                      : "원래 작업 상태와 실행 기록은 보존합니다. 확인한 입력 부분의 결과이며 전체 지원서 완료로 바꾸지 않습니다."
                    : job.errorCode === "PC_GENERIC_INCOMPLETE_FORM"
                      ? "저장 전 항목 점검에서 미입력 또는 확인되지 않은 자료를 발견했습니다. 위 점검 기록을 확인해 주세요."
                      : job.errorCode === "PC_LOGIN_EXPIRED"
                        ? "채용 사이트 로그인이 만료됐습니다. PC 앱에서 다시 로그인한 뒤 기존 입력 상태를 먼저 확인해 주세요."
                        : job.errorCode === "PC_INPUT_MODEL_CONTEXT_EXCEEDED"
                          ? "양식이나 자료 정보가 현재 모델의 처리 범위를 넘었습니다. 항목을 빼거나 원문을 잘라 실행하지 않았습니다. 기존 입력·첨부는 자동으로 반복하지 않습니다."
                          : job.errorCode === "PC_INPUT_TOKENIZER_UNAVAILABLE"
                            ? "모델의 입력 분량을 확인하지 못해 멈췄습니다. 분량 확인에 실패한 요청은 모델로 보내지 않았습니다. 기존 입력·첨부는 자동으로 반복하지 않습니다."
                            : job.errorCode === "PC_INPUT_MATERIAL_REQUEST_TOO_LARGE"
                              ? "비교할 자료 설명이 한 번에 보낼 수 있는 크기를 넘었습니다. 자료를 잘라 진행하지 않고 멈췄으며 기존 입력·첨부는 자동으로 반복하지 않습니다."
                              : job.errorCode === "PC_INPUT_MATERIAL_UNCERTAIN"
                                ? "어떤 승인 자료를 이 항목에 넣을지 확정하지 못했습니다. 해당 항목은 입력하지 않았으며 완료한 입력·첨부는 반복하지 않습니다."
                                : job.errorCode === "PC_INPUT_SOURCE_RECORD_UNCERTAIN"
                                  ? "이 학력·경력 묶음에 어떤 승인 이력을 넣을지 확정하지 못했습니다. 다른 이력과 섞거나 완료한 입력을 반복하지 않고 멈췄습니다."
                                  : job.errorCode === "PC_GENERIC_SOURCE_INSTRUCTIONS_UNCONFIRMED"
                                    ? "이력의 입력 순서와 양식 안내를 모두 확인하지 못해 멈췄습니다. 순서를 추측하거나 완료한 입력을 반복하지 않습니다."
                                    : job.errorCode === "PC_INPUT_RESTART_REQUIRES_REVIEW"
                                      ? "앱이 다시 시작돼 기존 실행 기록을 확인해야 합니다. 이전 입력·업로드는 자동으로 반복하지 않습니다."
                                      : job.errorCode === "PC_LOGIN_WINDOW_CLOSED"
                                        ? "로그인 창이 닫혔습니다. 양식 확인을 다시 요청해 주세요."
                                        : job.errorCode?.startsWith("PC_INPUT_PREVIOUS_STEP_")
                                          ? "이전 단계의 저장 내용을 새 연결에서 확인하지 못했습니다. 다음 단계 입력·업로드·저장은 시작하지 않았으니, 로그인과 기존 저장 내용을 확인해 주세요."
                                          : "로그인을 마치지 못했거나 양식·승인·연결 상태가 바뀌었습니다. 현재 지원 페이지를 확인해 주세요."}
                </p>
              )}
              {generic && !latestRecheck && programs[job.id]?.recheck?.result && (
                <p className="mt-2">
                  별도 읽기 재조회: 원본 일치 {programs[job.id].recheck!.result!.fieldsVerified}/
                  {programs[job.id].recheck!.result!.fieldsTotal}개. 원래 실행 기록은 그대로
                  보관합니다.
                </p>
              )}
              {generic &&
                programs[job.id]?.canRecheck &&
                !["queued", "running"].includes(programs[job.id]?.recheck?.state ?? "") && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void recheck(job)}
                    className="mt-2 inline-flex min-h-9 items-center rounded-md border border-[#d8d8d4] px-3 py-1.5 text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4] disabled:opacity-40"
                  >
                    입력 없이 저장 상태 다시 확인
                  </button>
                )}
              {generic &&
                ["queued", "running"].includes(programs[job.id]?.recheck?.state ?? "") && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void recheck(job, true)}
                    className="mt-2 font-semibold text-[#1c1d22] underline decoration-[#b5b6bb] underline-offset-[3px] hover:text-[#0e7596] disabled:opacity-40"
                  >
                    읽기 재조회 취소
                  </button>
                )}
              {!generic && job.state === "awaiting_approval" && choices.length === 1 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void change(job, choices[0])}
                  className="mt-2 inline-flex min-h-9 items-center rounded-md bg-[#1c1d22] px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-[#33353d] disabled:bg-[#e4e4e0] disabled:text-[#8a8c95]"
                >
                  {choices[0].approval.bindings.length
                    ? `승인한 ${choices[0].approval.bindings.length}개 칸 입력 확인`
                    : "승인한 영역에 새 이력 칸 추가"}
                </button>
              )}
              {!generic && job.state === "awaiting_approval" && choices.length > 1 && (
                <p className="mt-2">
                  이 양식에 승인이 여러 개 있습니다. 사용할 승인 하나만 남기고 나머지는 철회해
                  주세요.
                </p>
              )}
              {(generic
                ? programs[job.id]?.state === "active"
                : activeStates.includes(job.state)) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void change(job)}
                  className="mt-2 ml-3 font-semibold text-[#1c1d22] underline decoration-[#b5b6bb] underline-offset-[3px] hover:text-[#0e7596] disabled:opacity-40"
                >
                  {generic ? "자동 입력 승인 철회" : "이 작업 취소"}
                </button>
              )}
              {!generic &&
                isDesktop &&
                !preparedJobs.includes(job.id) &&
                job.state === "input_verified" &&
                job.applicationUrl?.startsWith(
                  "https://kimm.fairy.im/application/application-forms/",
                ) &&
                window.jobisAutomation?.resumeDraft && (
                  <button
                    type="button"
                    disabled={busy || Date.parse(job.expiresAt) <= now}
                    className="mt-2 ml-3 font-semibold text-[#1c1d22] underline decoration-[#b5b6bb] underline-offset-[3px] hover:text-[#0e7596] disabled:opacity-40"
                    onClick={() => {
                      setBusy(true);
                      setError("");
                      void window.jobisAutomation!.resumeDraft!(job.id)
                        .catch(() =>
                          setError(
                            "이어갈 미전송 저장 기록이 없거나 현재 연결에서 확인하지 못했습니다. 기존 입력은 반복하지 않았습니다.",
                          ),
                        )
                        .finally(() => setBusy(false));
                    }}
                  >
                    보관된 입력으로 저장 준비 이어가기
                  </button>
                )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
