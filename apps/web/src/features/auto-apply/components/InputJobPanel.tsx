"use client";

import { useEffect, useRef, useState } from "react";
import { PersonalApiError, personalRequest } from "@/features/personal-api";
import type { InputApproval, MaterialSelection } from "../input-review";
import {useIsDesktop} from '@/lib/desktop';

type Device = { deviceId: string; label: string; online: boolean };
type Job = {
  id: string;
  ownerId: string;
  deviceId: string;
  postingId: string;
  positionId: string;
  state: string;
  applicationUrl?: string;
  observationId: string | null;
  approvalId: string | null;
  expiresAt: string;
  errorCode: string | null;
  result: { receipts: { fieldRef: string }[] } | null;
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
  }
  return error instanceof Error ? error.message : "작업 상태를 확인하지 못했습니다.";
}

export function InputJobPanel({
  selection,
  grants,
  onObserved,
}: {
  selection: MaterialSelection;
  grants: InputApproval[];
  onObserved: (observationId: string) => void;
}) {
  const isDesktop=useIsDesktop();
  const [devices, setDevices] = useState<Device[]>([]),
    [deviceId, setDeviceId] = useState("");
  const [jobs, setJobs] = useState<Job[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [preparedJobs,setPreparedJobs]=useState<string[]>([]);
  const [request, setRequest] = useState<{ id: string; deviceId: string } | null>(null);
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
      try {
        const [list, pc, drafts] = await Promise.all([
          personalRequest<Job[]>("/automation-input/jobs", controller.signal),
          personalRequest<Device[]>("/pc-question-devices", controller.signal),
          personalRequest<{preparation:{inputJobId:string}}[]>("/automation-drafts",controller.signal),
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
        setPreparedJobs(drafts.map(d=>d.preparation.inputJobId));
        for (const row of current)
          if (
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
  }, [selection.expectedOwnerId, selection.postingId, selection.positionId]);
  const update = (row: Job) => setJobs((old) => [row, ...old.filter((item) => item.id !== row.id)]);
  async function create() {
    if (busy || !lifetime.current || (!deviceId && !request)) return;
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
  async function change(job: Job, grant?: InputApproval) {
    if (busy || !lifetime.current) return;
    setBusy(true);
    setError("");
    const signal = lifetime.current.signal;
    try {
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
  return (
    <section aria-label="PC 지원 양식 작업" className="my-4 rounded border border-[#ddd] p-4">
      <h3 className="font-semibold">PC에서 현재 지원 양식 확인</h3>
      <p className="mt-1 text-sm text-[#666]">
        현재 페이지의 답변·파일 입력칸을 가져옵니다. 로그인이 필요하면 PC 앱이 여는 창에서 직접
        로그인해 주세요. 확인한 ‘다음’ 버튼의 이동까지 승인하면 다음 화면의 문항도 이어서
        확인합니다.
      </p>
      <label className="mt-3 block text-sm">
        작업할 PC
        <select
          aria-label="작업할 PC"
          value={deviceId}
          disabled={busy || !!request}
          onChange={(e) => setDeviceId(e.target.value)}
          className="mt-1 block w-full rounded border p-2"
        >
          <option value="">연결한 PC를 선택하세요</option>
          {devices.map((pc) => (
            <option key={pc.deviceId} value={pc.deviceId}>
              {pc.label} · {pc.online ? "연결됨" : "앱 실행 대기"}
            </option>
          ))}
        </select>
      </label>
      {!devices.length && <p className="mt-2 text-sm">Jobis PC 앱에서 계정을 연결해 주세요.</p>}
      <button
        type="button"
        disabled={
          busy || (!request && (!deviceId || jobs.some((j) => activeStates.includes(j.state))))
        }
        onClick={() => void create()}
        className="mt-3 rounded bg-primary px-3 py-2 text-sm text-white disabled:opacity-40"
      >
        {request ? "같은 양식 확인 요청 다시 확인" : "PC에서 지원 양식 확인"}
      </button>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <ul className="mt-3 space-y-3">
        {jobs.slice(0, 5).map((job) => {
          const choices = grants.filter(
            (g) =>
              g.state === "active" &&
              g.deviceId === job.deviceId &&
              g.approval.observationId === job.observationId &&
              Date.parse(g.expiresAt) > Date.now(),
          );
          return (
            <li key={job.id} className="rounded bg-ivory p-3 text-sm">
              <p role="status">{labels[job.state] ?? "작업 상태를 다시 확인해 주세요."}</p>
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
                  확인한 입력칸 {job.result.receipts.length}개 · 임시저장 미확인
                </p>
              )}
              {job.state === "needs_review" && (
                <p className="mt-1">
                  {job.errorCode === "PC_LOGIN_WINDOW_CLOSED"
                    ? "로그인 창이 닫혔습니다. 양식 확인을 다시 요청해 주세요."
                    : job.errorCode?.startsWith("PC_INPUT_PREVIOUS_STEP_")
                      ? "이전 단계의 저장 내용을 새 연결에서 확인하지 못했습니다. 다음 단계 입력·업로드·저장은 시작하지 않았으니, 로그인과 기존 저장 내용을 확인해 주세요."
                      : "로그인을 마치지 못했거나 양식·승인·연결 상태가 바뀌었습니다. 현재 지원 페이지를 확인해 주세요."}
                </p>
              )}
              {job.state === "awaiting_approval" && choices.length === 1 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void change(job, choices[0])}
                  className="mt-2 rounded bg-primary px-3 py-2 text-white disabled:opacity-40"
                >
                  {choices[0].approval.bindings.length?`승인한 ${choices[0].approval.bindings.length}개 칸 입력 확인`:'승인한 영역에 새 이력 칸 추가'}
                </button>
              )}
              {job.state === "awaiting_approval" && choices.length > 1 && (
                <p className="mt-2">
                  이 양식에 승인이 여러 개 있습니다. 사용할 승인 하나만 남기고 나머지는 철회해
                  주세요.
                </p>
              )}
              {activeStates.includes(job.state) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void change(job)}
                  className="mt-2 ml-3 underline"
                >
                  이 작업 취소
                </button>
              )}
              {isDesktop&&!preparedJobs.includes(job.id)&&job.state==='input_verified'&&job.applicationUrl?.startsWith('https://kimm.fairy.im/application/application-forms/')&&window.jobisAutomation?.resumeDraft&&(
                <button type="button" disabled={busy||Date.parse(job.expiresAt)<=Date.now()} className="mt-2 ml-3 underline"
                  onClick={()=>{setBusy(true);setError('');void window.jobisAutomation!.resumeDraft!(job.id).catch(()=>setError('이어갈 미전송 저장 기록이 없거나 현재 연결에서 확인하지 못했습니다. 기존 입력은 반복하지 않았습니다.')).finally(()=>setBusy(false));}}>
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
