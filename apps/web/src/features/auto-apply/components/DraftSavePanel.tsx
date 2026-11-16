"use client";

import { useEffect, useRef, useState } from "react";
import { personalRequest } from "@/features/personal-api";
import type { MaterialSelection, SelectedMaterial } from "../input-review";
import { formatDateTime } from "@/lib/date";

type Question = {
  key: string;
  label: string;
  minLength: number | null;
  maxLength: number | null;
  kind?: "TEXT" | "FILE_REFERENCE";
  purpose?: string;
  sourceSha256?: string;
  size?: number;
};
type Draft = {
  id: string;
  ownerId: string;
  postingId: string;
  positionId: string;
  state: string;
  preparationHash: string;
  approvalHash: string | null;
  executionState: string;
  canRecheck: boolean;
  nextStep?: { available: boolean; jobId: string | null; step: string | null };
  recheck: Recheck | null;
  recheckHistory: Recheck[];
  expiresAt: string;
  applicationUrl: string;
  preparation: {
    adapterId: string;
    sectorId: string;
    questions: Question[];
    recovery?: { fields: { key: string }[] };
  };
  savedInSite: boolean;
  result: { fieldsVerified: number; writeAttempted: boolean } | null;
};
type Recheck = {
  id: string;
  state: string;
  checkedAt: string | null;
  result: { fieldsVerified: number; fieldsTotal: number; reason: string | null } | null;
};
type Preview = { previewHash: string; status: string; materials: SelectedMaterial[] };
type DraftListener = (rows: Draft[] | null, checkedAt: number) => void;
type PollingLifetime = {
  ownerId: string;
  controller: AbortController;
  timer?: ReturnType<typeof setTimeout>;
  listeners: Map<string, DraftListener>;
  latest: Draft[] | null;
};
// 같은 문서의 같은 계정은 목록 조회 하나를 공유한다. 각 패널은 구독만 한다.
// 계정 교체 또는 마지막 구독 종료 시 이전 요청·캐시·타이머를 함께 폐기한다.
let activePolling: PollingLifetime | null = null;
function subscribeDrafts(ownerId: string, consumerId: string, listener: DraftListener) {
  let current = activePolling;
  if (!current || current.ownerId !== ownerId || current.controller.signal.aborted) {
    current?.controller.abort();
    clearTimeout(current?.timer);
    current?.listeners.clear();
    if (current) current.latest = null;
    current = { ownerId, controller: new AbortController(), listeners: new Map(), latest: null };
    activePolling = current;
  }
  const channel = current;
  const first = channel.listeners.size === 0;
  channel.listeners.set(consumerId, listener);
  if (channel.latest) listener(channel.latest, Date.now());
  const load = async () => {
    if (channel.controller.signal.aborted || activePolling !== channel) return;
    let rows: Draft[] | null = null;
    try {
      rows = await personalRequest<Draft[]>("/automation-drafts", channel.controller.signal);
      if (channel.controller.signal.aborted || activePolling !== channel) return;
      channel.latest = rows;
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "status" in error &&
        [401, 403].includes(Number(error.status))
      ) {
        channel.controller.abort();
        channel.latest = null;
      }
    } finally {
      if (!channel.controller.signal.aborted && activePolling === channel) {
        const checkedAt = Date.now();
        for (const subscriber of channel.listeners.values()) subscriber(rows, checkedAt);
        channel.timer = setTimeout(() => void load(), 2000);
      }
    }
  };
  if (first) void load();
  return () => {
    if (channel.listeners.get(consumerId) === listener) channel.listeners.delete(consumerId);
    if (!channel.listeners.size) {
      channel.controller.abort();
      clearTimeout(channel.timer);
      channel.latest = null;
      if (activePolling === channel) activePolling = null;
    }
  };
}
const states: Record<string, string> = {
  awaiting_approval: "저장할 답변을 확인해 주세요.",
  approved: "PC의 임시저장 실행을 기다립니다.",
  consumed: "PC가 임시저장과 새 연결에서의 재조회를 진행하고 있습니다.",
  saved_verified: "지원 사이트에 저장된 답변을 PC가 새 연결로 읽어 원문과 대조했습니다.",
  saved_reference_verified:
    "답변 원문과 첨부 연결을 새 연결에서 확인했습니다. 파일 전체를 다시 내려받는 검증은 미지원입니다.",
  needs_review:
    "저장 결과가 불명확합니다. 자동으로 다시 저장하지 않으니 지원 사이트에서 확인해 주세요.",
  readback_verified:
    "승인했던 항목이 현재 저장본과 일치합니다. 입력하거나 다시 저장하지 않았습니다.",
  readback_reference_verified:
    "승인했던 첨부 연결을 현재 저장본에서 확인했습니다. 파일 바이트 재다운로드 검증은 아닙니다.",
  revoked: "저장 승인을 철회했습니다.",
  expired: "저장 승인 기한이 끝났습니다. 지원 양식 확인부터 다시 진행해 주세요.",
};

/** 원문 선택과 저장 승인을 한 화면에 표시한다. 입력 승인으로 저장을 자동 승인하지 않는다. */
export function DraftSavePanel({
  selection,
  materials,
  pollingKey = "auto-apply",
}: {
  selection: MaterialSelection;
  materials: SelectedMaterial[];
  pollingKey?: string;
}) {
  const [rows, setRows] = useState<Draft[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [chosen, setChosen] = useState<Record<string, Record<string, string>>>({});
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({});
  const [pending, setPending] = useState<{ id: string; body: unknown } | null>(null);
  const [recheckPending, setRecheckPending] = useState<{
    draftId: string;
    id: string;
    approvalHash: string;
  } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const lifetime = useRef<AbortController | null>(null);
  const answers = materials.filter((m) => m.kind === "answer");
  const candidates = (row: Draft, question: Question) =>
    question.kind === "FILE_REFERENCE"
      ? materials.filter((m) => m.kind === "file" && m.purpose === question.purpose)
      : (row.preparation.adapterId === "mrs-step.v1" &&
            ["2", "3"].includes(row.preparation.sectorId)) ||
          (row.preparation.adapterId === "fairy-step.v1" &&
            ["1", "2", "3", "4"].includes(row.preparation.sectorId))
        ? materials.filter((m) => m.kind === "profile")
        : answers;
  const digest = (material: SelectedMaterial | undefined) =>
    !material ? null : material.kind === "file" ? material.file.sha256 : material.sha256;
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    const unsubscribe = subscribeDrafts(
      selection.expectedOwnerId,
      pollingKey,
      (list, checkedAt) => {
        if (!controller.signal.aborted) {
          setNow(checkedAt);
          if (list) {
            setRows(
              list.filter(
                (row) =>
                  row.ownerId === selection.expectedOwnerId &&
                  row.postingId === selection.postingId &&
                  row.positionId === selection.positionId,
              ),
            );
            // 승인 응답을 잃어도 서버에 반영된 상태가 확인되면 다른 승인을 막지 않는다.
            setPending((old) =>
              old && list.some((row) => row.id === old.id && row.state !== "awaiting_approval")
                ? null
                : old,
            );
            setRecheckPending((old) =>
              old &&
              list.some(
                (row) => row.id === old.draftId && row.recheckHistory?.some((r) => r.id === old.id),
              )
                ? null
                : old,
            );
          }
        }
      },
    );
    return () => {
      controller.abort();
      unsubscribe();
      if (lifetime.current === controller) lifetime.current = null;
    };
  }, [selection.expectedOwnerId, selection.postingId, selection.positionId, pollingKey]);
  function problem(row: Draft, question: Question, ref: string | undefined) {
    const selected = candidates(row, question).find((m) => m.materialRef === ref);
    if (question.kind === "FILE_REFERENCE") {
      if (!selected || selected.kind !== "file") return "입력한 첨부파일을 선택해 주세요.";
      return selected.file.sha256 === question.sourceSha256 &&
        selected.file.sizeBytes === question.size
        ? null
        : "입력한 파일과 선택한 원본이 다릅니다. 저장할 수 없습니다.";
    }
    const answer = selected && selected.kind !== "file" ? selected : null;
    if (!answer) return "저장할 기존 자료를 선택해 주세요.";
    if (!answer.text.trim() || answer.text.includes("\r"))
      return "비어 있거나 이 사이트에서 원문 그대로 저장할 수 없는 답변입니다.";
    if (question.minLength != null && answer.text.length < question.minLength)
      return "최소 분량보다 짧습니다. 원문을 임의로 늘리지 않습니다.";
    if (question.maxLength != null && answer.text.length > question.maxLength)
      return "최대 분량을 넘었습니다. 원문을 임의로 줄이지 않습니다.";
    return null;
  }
  async function approve(row: Draft) {
    if (busy || !lifetime.current || (!pending && !confirmed[row.id])) return;
    const signal = lifetime.current.signal;
    setBusy(true);
    setError("");
    try {
      let body = pending?.id === row.id ? pending.body : null;
      if (!body) {
        const refs = chosen[row.id] || {};
        if (row.preparation.questions.some((q) => problem(row, q, refs[q.key])))
          throw new Error("문항과 답변을 모두 확인해 주세요.");
        const selectedRefs = new Set(Object.values(refs));
        const input: MaterialSelection = {
          ...selection,
          answers: selection.answers.filter((a) =>
            selectedRefs.has(`answer:${a.documentId}:${a.itemId}`),
          ),
          files: selection.files.filter((f) => selectedRefs.has(`file:${f.materialId}`)),
          profile: (selection.profile || []).filter((p) =>
            selectedRefs.has(`profile:${p.rowId}:${p.fieldKey}`),
          ),
        };
        const preview = await personalRequest<Preview>(
          "/automation-material-previews",
          signal,
          "POST",
          input,
        );
        if (
          preview.status !== "ready_for_field_review" ||
          [...selectedRefs].some(
            (ref) =>
              digest(preview.materials.find((m) => m.materialRef === ref)) !==
              digest(materials.find((m) => m.materialRef === ref)),
          )
        )
          throw new Error("검토한 답변이 바뀌었습니다. 자료를 새로 확인해 주세요.");
        body = {
          expectedOwnerId: selection.expectedOwnerId,
          preparationHash: row.preparationHash,
          previewHash: preview.previewHash,
          selection: input,
          bindings: row.preparation.questions.map((q) => ({
            key: q.key,
            materialRef: refs[q.key],
          })),
          allowSave: true,
        };
        setPending({ id: row.id, body });
      }
      const result = await personalRequest<Draft>(
        `/automation-drafts/${row.id}/approve`,
        signal,
        "POST",
        body,
      );
      if (!signal.aborted) {
        setRows((old) => old.map((r) => (r.id === result.id ? result : r)));
        setPending(null);
      }
    } catch (reason) {
      if (!signal.aborted)
        setError(reason instanceof Error ? reason.message : "저장 승인을 확인하지 못했습니다.");
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  async function revoke(row: Draft) {
    if (busy || !lifetime.current) return;
    const signal = lifetime.current.signal;
    setBusy(true);
    setError("");
    try {
      const result = await personalRequest<Draft>(
        `/automation-drafts/${row.id}?expectedOwnerId=${encodeURIComponent(selection.expectedOwnerId)}`,
        signal,
        "DELETE",
      );
      if (!signal.aborted) {
        setRows((old) => old.map((r) => (r.id === result.id ? result : r)));
        setPending(null);
      }
    } catch (reason) {
      if (!signal.aborted)
        setError(reason instanceof Error ? reason.message : "승인을 철회하지 못했습니다.");
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  async function recheck(row: Draft, cancel = false) {
    if (busy || !lifetime.current || !row.approvalHash) return;
    const signal = lifetime.current.signal;
    setBusy(true);
    setError("");
    try {
      if (cancel && row.recheck) {
        await personalRequest(
          `/automation-drafts/${row.id}/rechecks/${row.recheck.id}?expectedOwnerId=${encodeURIComponent(selection.expectedOwnerId)}`,
          signal,
          "DELETE",
        );
      } else {
        const request =
          recheckPending?.draftId === row.id
            ? recheckPending
            : { draftId: row.id, id: crypto.randomUUID(), approvalHash: row.approvalHash };
        setRecheckPending(request);
        await personalRequest(`/automation-drafts/${row.id}/rechecks`, signal, "POST", {
          id: request.id,
          expectedOwnerId: selection.expectedOwnerId,
          approvalHash: request.approvalHash,
        });
        if (!signal.aborted) setRecheckPending(null);
      }
      const current = await personalRequest<Draft>(`/automation-drafts/${row.id}`, signal);
      if (!signal.aborted) setRows((old) => old.map((r) => (r.id === row.id ? current : r)));
    } catch (reason) {
      if (!signal.aborted)
        setError(reason instanceof Error ? reason.message : "재조회 요청을 확인하지 못했습니다.");
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  async function nextStep(row: Draft) {
    if (busy || !lifetime.current || !row.approvalHash) return;
    const signal = lifetime.current.signal;
    setBusy(true);
    setError("");
    try {
      await personalRequest(`/automation-drafts/${row.id}/next-step`, signal, "POST", {
        expectedOwnerId: selection.expectedOwnerId,
        approvalHash: row.approvalHash,
      });
      const current = await personalRequest<Draft>(`/automation-drafts/${row.id}`, signal);
      if (!signal.aborted) setRows((old) => old.map((r) => (r.id === row.id ? current : r)));
    } catch {
      if (!signal.aborted)
        setError("다음 단계 연결을 확인하지 못했습니다. 다시 누르면 같은 요청을 확인합니다.");
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  if (!rows.length) return null;
  return (
    <section aria-label="지원서 임시저장 승인" className="border-t border-[#f0f0ee] py-5">
      <h3 className="text-[15px] font-semibold">지원서 임시저장</h3>
      <p className="mt-1 text-[13px] leading-[1.6] text-[#5c5e68]">
        아래에 표시한 답변과 첨부만 저장합니다. 다른 항목의 완료를 뜻하지 않으며 최종 제출은 하지
        않습니다.
      </p>
      {error && (
        <p
          role="alert"
          className="mt-3 rounded-md bg-[#fbeeea] px-3.5 py-2 text-[13px] text-[#b0452f]"
        >
          {error}
        </p>
      )}
      {rows.slice(0, 5).map((row) => {
        const refs = chosen[row.id] || {},
          available = row.state === "awaiting_approval" && Date.parse(row.expiresAt) > now;
        return (
          <article
            key={row.id}
            data-draft-id={row.id}
            className="mt-4 border-t border-[#f0f0ee] pt-3.5 text-[13px] leading-[1.6] text-[#5c5e68]"
          >
            <p role="status" className="font-semibold text-[#1c1d22]">
              {states[row.state] || "상태를 다시 확인해 주세요."}
            </p>
            <a
              href={row.applicationUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-block font-semibold text-[#1c1d22] underline decoration-[#b5b6bb] underline-offset-[3px] hover:text-[#0e7596]"
            >
              저장 대상 지원 페이지
            </a>
            {row.savedInSite && (
              <p>
                확인한 항목{" "}
                {(row.state.startsWith("readback_")
                  ? row.recheck?.result?.fieldsVerified
                  : row.result?.fieldsVerified) ?? 0}
                개 · 최종 제출 안 함
              </p>
            )}
            {row.nextStep?.available && (
              <div className="mt-2 rounded-md border border-[#ececea] px-3 py-2.5">
                <p>
                  확인한 저장 내용을 다시 읽고 {row.nextStep.step}단계의 입력칸을 확인합니다. 다음
                  단계 자료는 별도로 확인하며 이전 입력·첨부·저장은 반복하지 않습니다.
                </p>
                <button
                  type="button"
                  className="mt-2 font-semibold text-[#1c1d22] underline decoration-[#b5b6bb] underline-offset-[3px] hover:text-[#0e7596] disabled:opacity-40"
                  disabled={busy || !!pending || !!recheckPending}
                  onClick={() => void nextStep(row)}
                >
                  다음 단계 이어서 확인
                </button>
              </div>
            )}
            {row.nextStep?.jobId && (
              <p className="mt-2">
                다음 단계 작업이 연결됐습니다. 위 입력 진행 화면에서 확인해 주세요.
              </p>
            )}
            {row.canRecheck && (
              <div className="mt-2 rounded-md border border-[#ececea] px-3 py-2.5">
                <p>
                  처음 승인한 {row.preparation.questions.length}개 항목의 현재 저장 상태만
                  대조합니다. 다른 항목의 완료를 뜻하지 않습니다.
                </p>
                {row.recheck && (
                  <p role="status">
                    {row.recheck.state === "queued"
                      ? "연결된 PC의 재조회를 기다립니다."
                      : row.recheck.state === "running"
                        ? "PC가 읽기 전용으로 재조회하고 있습니다."
                        : row.recheck.state === "cancelled"
                          ? "재조회가 취소됐습니다."
                          : row.recheck.state === "expired"
                            ? "재조회 기한이 끝났습니다."
                            : row.recheck.result?.reason === "PC_DRAFT_RECHECK_LOGIN_REQUIRED"
                              ? "채용 사이트 로그인이 필요합니다. 로그인 후 다시 확인해 주세요."
                              : row.recheck.state === "needs_review"
                                ? "저장본이 다르거나 조회하지 못했습니다. 확인 필요 상태를 유지합니다."
                                : `재조회 확인 ${row.recheck.result?.fieldsVerified ?? 0}/${row.recheck.result?.fieldsTotal ?? 0}개`}
                  </p>
                )}
                <button
                  type="button"
                  className="mt-2 font-semibold text-[#1c1d22] underline decoration-[#b5b6bb] underline-offset-[3px] hover:text-[#0e7596] disabled:opacity-40"
                  disabled={busy || (!!recheckPending && recheckPending.draftId !== row.id)}
                  onClick={() =>
                    void recheck(row, ["queued", "running"].includes(row.recheck?.state || ""))
                  }
                >
                  {["queued", "running"].includes(row.recheck?.state || "")
                    ? "읽기 전용 재조회 취소"
                    : recheckPending?.draftId === row.id
                      ? "같은 재조회 요청 확인"
                      : "저장 내용 다시 확인"}
                </button>
                {!!row.recheckHistory?.length && (
                  <details className="mt-2">
                    <summary>처음 저장 결과와 재조회 이력</summary>
                    <p>
                      처음 저장 결과:{" "}
                      {row.executionState === "needs_review" ? "확인 필요" : row.executionState}{" "}
                      (원래 기록 보존)
                    </p>
                    {row.recheckHistory.map((r) => (
                      <p key={r.id}>
                        {r.checkedAt ? formatDateTime(r.checkedAt) : "대기 중"} ·{" "}
                        {r.state.startsWith("readback_")
                          ? "승인 항목 일치"
                          : r.state === "needs_review"
                            ? "확인 필요"
                            : r.state === "cancelled"
                              ? "취소"
                              : r.state === "expired"
                                ? "기한 만료"
                                : "재조회 중"}
                      </p>
                    ))}
                  </details>
                )}
              </div>
            )}
            {available && (
              <>
                {row.preparation.recovery && (
                  <p className="mt-2">
                    중단 전 확인한 {row.preparation.recovery.fields.length}개 값은 중앙 원본과
                    대조하여 저장 본문에 복원합니다. 해당 칸의 화면 입력을 반복하지 않고, 남은{" "}
                    {row.preparation.questions.length - row.preparation.recovery.fields.length}개만
                    처리한 뒤 임시저장합니다. 이전 중단 기록은 보존하며 최종 제출은 하지 않습니다.
                  </p>
                )}
                <p className="mt-2">
                  선택된 지원서의 항목 {row.preparation.questions.length}개입니다. 아래 원문과
                  파일을 그대로 저장합니다.
                </p>
                {row.preparation.questions.map((question) => {
                  const selected = candidates(row, question).find(
                      (m) => m.materialRef === refs[question.key],
                    ),
                    issue = problem(row, question, refs[question.key]);
                  return (
                    <div
                      key={question.key}
                      className="mt-3 rounded-md border border-[#ececea] p-3.5"
                    >
                      <p className="font-semibold whitespace-pre-wrap text-[#1c1d22]">
                        {question.label}
                      </p>
                      {question.kind !== "FILE_REFERENCE" && (
                        <p>
                          최소 {question.minLength ?? "미지정"} · 최대{" "}
                          {question.maxLength ?? "미지정"}자
                        </p>
                      )}
                      <label className="mt-2 block">
                        {question.kind === "FILE_REFERENCE"
                          ? "저장할 첨부 연결"
                          : "저장할 기존 자료"}
                        <select
                          aria-label={`임시저장 ${question.kind === "FILE_REFERENCE" ? "파일" : "답변"} ${question.key}`}
                          className="mt-1 block h-9 w-full rounded-md border border-[#e2e2de] bg-white px-3 text-[13px] text-[#1c1d22] outline-none hover:border-[#c9c9c4] focus:border-[#1c1d22] disabled:bg-[#f6f6f4] disabled:text-[#8a8c95]"
                          value={refs[question.key] || ""}
                          disabled={busy || !!pending}
                          onChange={(e) => {
                            setChosen((old) => ({
                              ...old,
                              [row.id]: { ...old[row.id], [question.key]: e.target.value },
                            }));
                            setConfirmed((old) => ({ ...old, [row.id]: false }));
                          }}
                        >
                          <option value="">자료 선택</option>
                          {candidates(row, question).map((a) => (
                            <option key={a.materialRef} value={a.materialRef}>
                              {a.kind === "file"
                                ? a.title
                                : a.kind === "answer"
                                  ? a.question
                                  : a.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      {selected && (
                        <p className="mt-2 border-l-2 border-[#e2e2de] pl-3 leading-[1.7] whitespace-pre-wrap text-[#1c1d22]">
                          {selected.kind === "file"
                            ? `${selected.file.name} (${selected.file.sizeBytes}바이트)`
                            : selected.text}
                        </p>
                      )}
                      {issue && <p className="mt-1 text-[#b0452f]">{issue}</p>}
                    </div>
                  );
                })}
                <label className="mt-3 flex items-start gap-2.5 text-[#1c1d22]">
                  <input
                    type="checkbox"
                    className="mt-0.5 shrink-0 accent-[#1c1d22]"
                    checked={!!confirmed[row.id]}
                    disabled={busy || !!pending}
                    onChange={(e) =>
                      setConfirmed((old) => ({ ...old, [row.id]: e.target.checked }))
                    }
                  />
                  답변 원문과 첨부 대상을 확인했고, 이 내용의 임시저장을 승인합니다.
                </label>
                <button
                  type="button"
                  className="mt-3 inline-flex min-h-9 items-center rounded-md bg-[#1c1d22] px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-[#33353d] disabled:bg-[#e4e4e0] disabled:text-[#8a8c95]"
                  disabled={
                    busy ||
                    (!!pending && pending.id !== row.id) ||
                    (!pending &&
                      (!confirmed[row.id] ||
                        row.preparation.questions.some((q) => problem(row, q, refs[q.key]))))
                  }
                  onClick={() => void approve(row)}
                >
                  {pending?.id === row.id
                    ? "같은 저장 승인 응답 다시 확인"
                    : "확인한 답변 임시저장 승인"}
                </button>
              </>
            )}
            {["awaiting_approval", "approved", "consumed"].includes(row.state) && (
              <button
                type="button"
                disabled={busy}
                className="mt-2 ml-3 font-semibold text-[#1c1d22] underline decoration-[#b5b6bb] underline-offset-[3px] hover:text-[#0e7596] disabled:opacity-40"
                onClick={() => void revoke(row)}
              >
                이 저장 승인 철회
              </button>
            )}
          </article>
        );
      })}
    </section>
  );
}
