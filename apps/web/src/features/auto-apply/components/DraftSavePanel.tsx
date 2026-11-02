"use client";

import { useEffect, useRef, useState } from "react";
import { personalRequest } from "@/features/personal-api";
import type { MaterialSelection, SelectedMaterial } from "../input-review";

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
  expiresAt: string;
  applicationUrl: string;
  preparation: { adapterId: string; sectorId: string; questions: Question[] };
  savedInSite: boolean;
  result: { fieldsVerified: number; writeAttempted: boolean } | null;
};
type Preview = { previewHash: string; status: string; materials: SelectedMaterial[] };
const states: Record<string, string> = {
  awaiting_approval: "저장할 답변을 확인해 주세요.",
  approved: "PC의 임시저장 실행을 기다립니다.",
  consumed: "PC가 임시저장과 새 연결에서의 재조회를 진행하고 있습니다.",
  saved_verified: "지원 사이트에 저장된 답변을 PC가 새 연결로 읽어 원문과 대조했습니다.",
  saved_reference_verified:
    "답변 원문과 첨부 연결을 새 연결에서 확인했습니다. 파일 전체를 다시 내려받는 검증은 미지원입니다.",
  needs_review:
    "저장 결과가 불명확합니다. 자동으로 다시 저장하지 않으니 지원 사이트에서 확인해 주세요.",
  revoked: "저장 승인을 철회했습니다.",
  expired: "저장 승인 기한이 끝났습니다. 지원 양식 확인부터 다시 진행해 주세요.",
};

/** 원문 선택과 저장 승인을 한 화면에 표시한다. 입력 승인으로 저장을 자동 승인하지 않는다. */
export function DraftSavePanel({
  selection,
  materials,
}: {
  selection: MaterialSelection;
  materials: SelectedMaterial[];
}) {
  const [rows, setRows] = useState<Draft[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [chosen, setChosen] = useState<Record<string, Record<string, string>>>({});
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({});
  const [pending, setPending] = useState<{ id: string; body: unknown } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const lifetime = useRef<AbortController | null>(null);
  const answers = materials.filter((m) => m.kind === "answer");
  const candidates = (row: Draft, question: Question) =>
    question.kind === "FILE_REFERENCE"
      ? materials.filter((m) => m.kind === "file" && m.purpose === question.purpose)
      : row.preparation.adapterId === "mrs-step.v1" && ["2", "3"].includes(row.preparation.sectorId)
        ? materials.filter((m) => m.kind === "profile") : answers;
  const digest = (material: SelectedMaterial | undefined) =>
    !material ? null : material.kind === "file" ? material.file.sha256 : material.sha256;
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const list = await personalRequest<Draft[]>("/automation-drafts", controller.signal);
        if (!controller.signal.aborted) {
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
        }
      } catch {
        /* 아직 배포되지 않은 API는 기존 입력 화면을 막지 않는다. 저장 완료 표시는 하지 않는다. */
      } finally {
        if (!controller.signal.aborted) {
          setNow(Date.now());
          timer = setTimeout(() => void load(), 2000);
        }
      }
    };
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
      lifetime.current = null;
    };
  }, [selection.expectedOwnerId, selection.postingId, selection.positionId]);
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
          profile: (selection.profile || []).filter((p) => selectedRefs.has(`profile:${p.rowId}:${p.fieldKey}`)),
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
  if (!rows.length) return null;
  return (
    <section aria-label="지원서 임시저장 승인" className="my-4 rounded border border-[#ddd] p-4">
      <h3 className="font-semibold">지원서 임시저장</h3>
      <p className="mt-1 text-sm text-[#666]">
        아래에 표시한 답변과 첨부만 저장합니다. 다른 항목의 완료를 뜻하지 않으며 최종 제출은 하지
        않습니다.
      </p>
      {error && (
        <p role="alert" className="mt-2 text-red-700">
          {error}
        </p>
      )}
      {rows.slice(0, 5).map((row) => {
        const refs = chosen[row.id] || {},
          available = row.state === "awaiting_approval" && Date.parse(row.expiresAt) > now;
        return (
          <article key={row.id} className="mt-3 rounded bg-ivory p-3 text-sm">
            <p role="status">{states[row.state] || "상태를 다시 확인해 주세요."}</p>
            <a
              href={row.applicationUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-block underline"
            >
              저장 대상 지원 페이지
            </a>
            {row.savedInSite && (
              <p>확인한 항목 {row.result?.fieldsVerified ?? 0}개 · 최종 제출 안 함</p>
            )}
            {available && (
              <>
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
                    <div key={question.key} className="mt-3 rounded border bg-white p-3">
                      <p className="font-medium whitespace-pre-wrap">{question.label}</p>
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
                          className="mt-1 w-full rounded border p-2"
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
                        <p className="mt-2 border-l-2 pl-3 whitespace-pre-wrap">
                          {selected.kind === "file"
                            ? `${selected.file.name} (${selected.file.sizeBytes}바이트)`
                            : selected.text}
                        </p>
                      )}
                      {issue && <p className="mt-1 text-red-700">{issue}</p>}
                    </div>
                  );
                })}
                <label className="mt-3 flex items-start gap-2">
                  <input
                    type="checkbox"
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
                  className="mt-2 rounded bg-primary px-3 py-2 text-white disabled:opacity-40"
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
                className="mt-2 ml-3 underline"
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
