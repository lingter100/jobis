"use client";

import { useEffect, useRef, useState } from "react";
import { categoryLabel, fileSize } from "@/features/career-profile/types";
import { PersonalApiError, personalRequest } from "@/features/personal-api";
import { InputJobPanel } from "./InputJobPanel";
import {
  bindingProblem,
  canReviewObservation,
  suggestBindings,
  checkedSuggestions,
  type InputApproval,
  type InputObservation,
  type MaterialSelection,
  type SelectedMaterial,
  type MaterialSuggestions,
  type InputTargetSummary,
} from "../input-review";

type ApprovalRequest = {
  id: string;
  expectedOwnerId: string;
  observationId: string;
  observationHash: string;
  previewHash: string;
  selection: MaterialSelection;
  bindings: { fieldRef: string; materialRef: string }[];
  navigationRef: string | null;
};
const control =
  "h-9 w-full rounded-md border border-[#e2e2de] bg-white px-3 text-[13px] text-[#1c1d22] outline-none hover:border-[#c9c9c4] focus:border-[#1c1d22] disabled:bg-[#f6f6f4] disabled:text-[#8a8c95]";
const linkButton =
  "text-[13px] font-semibold text-[#1c1d22] underline decoration-[#b5b6bb] underline-offset-[3px] hover:text-[#0e7596] disabled:opacity-40";

/** 승인 화면에서도 서버의 관찰과 원본을 쓰며, 모델 제안은 사용자 승인을 대신하지 않는다. */
export function InputFieldReview({
  selection,
  materials,
  previewHash,
  targetSummary,
}: {
  selection: MaterialSelection;
  materials: SelectedMaterial[];
  previewHash: string;
  targetSummary?: InputTargetSummary;
}) {
  const [rows, setRows] = useState<InputObservation[]>([]);
  const [grants, setGrants] = useState<InputApproval[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [bindings, setBindings] = useState<Record<string, string>>({});
  const [aiBindings, setAiBindings] = useState<Record<string, string>>({});
  const [confirmed, setConfirmed] = useState(false);
  const [allowNext, setAllowNext] = useState(false);
  const [rowControlRef, setRowControlRef] = useState("");
  const [request, setRequest] = useState<ApprovalRequest | null>(null);
  const [requestDeadline, setRequestDeadline] = useState(0);
  const [approved, setApproved] = useState<InputApproval | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const lifetime = useRef<AbortController | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const pendingObservation = useRef<string | null>(null);
  const reviewedObservation = useRef("");
  const currentMaterials = useRef({ selection, materials });
  useEffect(() => {
    currentMaterials.current = { selection, materials };
  }, [selection, materials]);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    const interval = setInterval(() => setNow(Date.now()), 5000);
    return () => {
      controller.abort();
      clearInterval(interval);
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      personalRequest<InputObservation[]>("/automation-input/observations", controller.signal),
      personalRequest<InputApproval[]>("/automation-input/approvals", controller.signal),
    ])
      .then(([observations, approvals]) => {
        if (!controller.signal.aborted) {
          setRows(observations);
          setGrants(approvals);
          const next = observations.find(
            (row) =>
              row.id === pendingObservation.current &&
              canReviewObservation(row, currentMaterials.current.selection, Date.now()),
          );
          if (next) {
            pendingObservation.current = null;
            if (reviewedObservation.current === next.id) return;
            reviewedObservation.current = next.id;
            setSelectedId(next.id);
            setBindings(
              suggestBindings(next.observation.fields, currentMaterials.current.materials),
            );
            setAiBindings({});
            setRequest(null);
            setApproved(null);
            setConfirmed(false);
            setAllowNext(false);
            setRowControlRef("");
            setNotice("");
            setError("");
          }
        }
      })
      .catch((reason) => {
        if (!controller.signal.aborted)
          setError(reason instanceof Error ? reason.message : "지원 양식을 불러오지 못했습니다.");
      });
    return () => controller.abort();
  }, [refresh]);
  const eligible = rows.filter((row) => canReviewObservation(row, selection, now));
  const selected = eligible.find((row) => row.id === selectedId);
  const fields = selected?.observation.fields ?? [];
  const controls = selected?.observation.controls ?? [];
  const nextControls = controls.filter((c) => c.action === "NEXT");
  const nextControl = nextControls.length === 1 ? nextControls[0] : null;
  const rowControls = controls.filter((c) => c.action === "ADD_ROW");
  const chosen = fields.flatMap((field) => {
    const material = materials.find((item) => item.materialRef === bindings[field.ref]);
    return material ? [{ field, material, problem: bindingProblem(field, material) }] : [];
  });
  const active = grants.filter(
    (grant) =>
      grant.state === "active" &&
      Date.parse(grant.expiresAt) > now &&
      grant.approval.selection.expectedOwnerId === selection.expectedOwnerId &&
      grant.approval.previewHash === previewHash &&
      grant.approval.selection.postingId === selection.postingId &&
      grant.approval.selection.positionId === selection.positionId,
  );
  const locked = !!request;
  async function suggest() {
    if (busy || locked || !selected || !lifetime.current) return;
    const missing = fields.filter((field) => !bindings[field.ref]).map((field) => field.ref);
    if (!missing.length) return;
    const signal = lifetime.current.signal,
      observation = selected;
    setBusy(true);
    setError("");
    setNotice("");
    setConfirmed(false);
    try {
      const proposed: Record<string, string> = {};
      for (let i = 0; i < missing.length; i += 8) {
        const requested = missing.slice(i, i + 8);
        const result = await personalRequest<MaterialSuggestions>(
          "/automation-input/suggestions",
          signal,
          "POST",
          {
            expectedOwnerId: selection.expectedOwnerId,
            observationId: observation.id,
            observationHash: observation.observationHash,
            previewHash,
            selection,
            fieldRefs: requested,
          },
        );
        Object.assign(
          proposed,
          checkedSuggestions(result, observation, previewHash, requested, materials),
        );
      }
      if (!signal.aborted && reviewedObservation.current === observation.id) {
        setAiBindings((old) => ({ ...old, ...proposed }));
        setBindings((old) => {
          const next = { ...old };
          for (const [field, material] of Object.entries(proposed))
            if (!next[field]) next[field] = material;
          return next;
        });
        setNotice(
          `${Object.keys(proposed).length}개 칸의 자료 연결을 AI가 제안했습니다. 문항과 원문을 확인한 뒤 승인해 주세요. 나머지 칸은 직접 확인이 필요합니다.`,
        );
      }
    } catch (reason) {
      if (!signal.aborted)
        setError(
          reason instanceof PersonalApiError && [429, 502, 503].includes(reason.status)
            ? "지금 AI 제안을 받을 수 없습니다. 자료를 직접 연결하거나 잠시 뒤 다시 요청해 주세요."
            : reason instanceof Error
              ? reason.message
              : "자료 연결 제안을 받지 못했습니다.",
        );
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  async function approve() {
    if (busy || !lifetime.current) return;
    let input = request;
    if (!input) {
      if (
        !selected ||
        !confirmed ||
        (!chosen.length && !rowControls.some((c) => c.ref === rowControlRef)) ||
        chosen.some((item) => item.problem)
      )
        return;
      input = {
        id: crypto.randomUUID(),
        expectedOwnerId: selection.expectedOwnerId,
        observationId: selected.id,
        observationHash: selected.observationHash,
        previewHash,
        selection,
        bindings: chosen.map(({ field, material }) => ({
          fieldRef: field.ref,
          materialRef: material.materialRef,
        })),
        navigationRef: rowControls.some((c) => c.ref === rowControlRef)
          ? rowControlRef
          : allowNext && nextControl
            ? nextControl.ref
            : null,
      };
      setRequest(input);
      setRequestDeadline(Date.parse(selected.expiresAt));
    }
    const signal = lifetime.current.signal;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const value = await personalRequest<InputApproval>(
        "/automation-input/approvals",
        signal,
        "POST",
        input,
      );
      if (!signal.aborted) {
        setApproved(value);
        setRefresh((value) => value + 1);
        setNotice("자료 연결을 승인했습니다. 지원서 입력·임시저장은 아직 실행하지 않았습니다.");
      }
    } catch (reason) {
      if (!signal.aborted) {
        const rejected =
          reason instanceof PersonalApiError && reason.status >= 400 && reason.status < 500;
        if (rejected) {
          setRequest(null);
          setConfirmed(false);
        }
        setError(
          `${reason instanceof Error ? reason.message : "승인 응답을 받지 못했습니다."} ${rejected ? "양식과 최신 자료를 다시 확인해 주세요." : "같은 요청 다시 확인으로 저장 상태를 확인할 수 있습니다."}`,
        );
      }
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  async function revoke(grant: InputApproval) {
    if (busy || !lifetime.current) return;
    const signal = lifetime.current.signal;
    setBusy(true);
    setError("");
    try {
      await personalRequest(
        `/automation-input/approvals/${encodeURIComponent(grant.id)}?expectedOwnerId=${encodeURIComponent(selection.expectedOwnerId)}`,
        signal,
        "DELETE",
      );
      if (!signal.aborted) {
        if (grant.id === approved?.id) {
          setRequest(null);
          setApproved(null);
          setConfirmed(false);
        }
        setRefresh((value) => value + 1);
        setNotice("승인을 철회했습니다. 이 승인으로 다음 입력 자료를 받을 수 없습니다.");
      }
    } catch (reason) {
      if (!signal.aborted)
        setError(reason instanceof Error ? reason.message : "철회하지 못했습니다.");
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  return (
    <section aria-label="실제 지원 문항과 자료 연결" className="border-t border-[#f0f0ee] py-5">
      <h2 className="mb-3 text-[15px] font-semibold">4. 실제 문항과 자료 연결</h2>
      <InputJobPanel
        selection={selection}
        materials={materials}
        previewHash={previewHash}
        targetSummary={targetSummary}
        grants={active}
        onObserved={(id) => {
          pendingObservation.current = id;
          setRefresh((value) => value + 1);
        }}
      />
      <p className="text-[13px] leading-[1.6] text-[#5c5e68]">
        PC가 확인한 현재 페이지의 입력칸입니다. 다음 단계나 조건에 따라 다른 문항이 더 나올 수
        있습니다.
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setError("");
          setRefresh((value) => value + 1);
        }}
        className={`mt-2 ${linkButton}`}
      >
        지원 양식 다시 확인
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
      {request &&
        Math.min(requestDeadline, approved ? Date.parse(approved.expiresAt) : Infinity) <= now && (
          <p className="mt-3 text-[13px] text-[#5c5e68]">
            이 페이지 확인 기한이 지났습니다. 최신 양식을 다시 확인해 주세요.{" "}
            <button
              type="button"
              disabled={busy}
              className="underline"
              onClick={() => {
                setRequest(null);
                setApproved(null);
                setSelectedId("");
                reviewedObservation.current = "";
                setConfirmed(false);
                setRefresh((value) => value + 1);
                setNotice("");
                setError("");
              }}
            >
              만료된 연결 다시 준비
            </button>
          </p>
        )}
      <label className="mt-4 block text-[13px] text-[#5c5e68]">
        확인한 지원 페이지
        <select
          aria-label="확인한 지원 페이지"
          className={`${control} mt-1`}
          disabled={busy || locked}
          value={selectedId}
          onChange={(event) => {
            const row = eligible.find((item) => item.id === event.target.value);
            setSelectedId(event.target.value);
            reviewedObservation.current = event.target.value;
            setBindings(row ? suggestBindings(row.observation.fields, materials) : {});
            setAiBindings({});
            setConfirmed(false);
            setAllowNext(false);
            setRowControlRef("");
            setNotice("");
          }}
        >
          <option value="">페이지를 선택하세요</option>
          {eligible.map((row) => (
            <option key={row.id} value={row.id}>
              {new URL(row.observation.pageUrl).hostname} · 입력칸 {row.observation.fields.length}개
            </option>
          ))}
        </select>
      </label>
      {!eligible.length && (
        <p className="mt-2 text-[13px] text-[#5c5e68]">
          아직 이 공고·직무에서 확인한 양식이 없습니다. PC의 양식 확인이 완료되면 여기에 표시됩니다.
        </p>
      )}
      {selected && (
        <>
          <p className="mt-3 text-[13px] break-all text-[#5c5e68]">
            대상 페이지: {selected.observation.pageUrl}
          </p>
          <p className="mt-1 text-[13px] leading-[1.6] text-[#5c5e68]">
            문항 이름이 같은 답변과 용도가 같은 유일한 파일만 미리 선택했습니다. 다른 답변은 직접
            확인해 주세요.
          </p>
          <button
            type="button"
            className={`mt-2 ${linkButton}`}
            disabled={busy || locked || fields.every((field) => !!bindings[field.ref])}
            onClick={() => void suggest()}
          >
            미연결 문항에 AI 자료 제안 받기
          </button>
          <ol className="mt-4">
            {fields.map((field, index) => {
              const material = materials.find((item) => item.materialRef === bindings[field.ref]);
              const problem = material ? bindingProblem(field, material) : null;
              return (
                <li key={field.ref} className="border-t border-[#f0f0ee] py-3.5">
                  <p className="text-[13px] font-semibold whitespace-pre-wrap">
                    {index + 1}. {field.label}{" "}
                    {field.required && (
                      <span className="text-xs font-normal text-[#b0452f]">필수</span>
                    )}
                  </p>
                  {material && aiBindings[field.ref] === material.materialRef && (
                    <p className="mt-1 text-xs text-[#0e7596]">
                      AI가 제안한 자료입니다. 원문을 확인해 주세요.
                    </p>
                  )}
                  {field.maxLength !== null && (
                    <p className="mt-1 text-xs text-[#8a8c95]">
                      분량 제한: {field.maxLength}{" "}
                      {field.lengthUnit === "UTF8_BYTE" ? "바이트" : "자"}
                      {field.lengthUnit === "UTF16" ? " (해당 입력칸의 계산 기준)" : ""}
                    </p>
                  )}
                  {(field.kind === "SELECT" || field.kind === "RADIO") && (
                    <p className="mt-1 text-xs text-[#8a8c95]">
                      선택지:{" "}
                      {field.options
                        ?.filter((o) => !o.disabled)
                        .map((o) => o.label)
                        .join(" · ")}
                    </p>
                  )}
                  <select
                    aria-label={`연결할 자료 ${index + 1}`}
                    value={bindings[field.ref] ?? ""}
                    disabled={busy || locked}
                    className={`${control} mt-2`}
                    onChange={(event) => {
                      setBindings((old) => ({ ...old, [field.ref]: event.target.value }));
                      setAiBindings((old) => {
                        const next = { ...old };
                        delete next[field.ref];
                        return next;
                      });
                      setConfirmed(false);
                    }}
                  >
                    <option value="">이번에는 입력하지 않음</option>
                    {materials
                      .filter((item) =>
                        field.kind === "TEXT"
                          ? item.kind !== "file"
                          : field.kind === "SELECT" || field.kind === "RADIO"
                            ? item.kind === "profile"
                            : item.kind === "file",
                      )
                      .map((item) => (
                        <option key={item.materialRef} value={item.materialRef}>
                          {item.kind === "answer"
                            ? item.question
                            : item.kind === "profile"
                              ? item.label
                              : `${categoryLabel(item.purpose)} · ${item.title}`}
                        </option>
                      ))}
                  </select>
                  {material && material.kind !== "file" && (
                    <details className="mt-2 text-[13px]">
                      <summary className="w-fit cursor-pointer text-[#5c5e68] hover:text-[#1c1d22]">
                        입력할 원문 확인
                      </summary>
                      <p className="mt-2 border-l-2 border-[#e2e2de] pl-3 leading-[1.7] whitespace-pre-wrap">
                        {material.text}
                      </p>
                    </details>
                  )}
                  {material?.kind === "file" && (
                    <p className="mt-2 text-[13px] text-[#5c5e68]">
                      {material.file.name} · {fileSize(material.file.sizeBytes)}
                    </p>
                  )}
                  {problem && (
                    <p role="alert" className="mt-2 text-[13px] text-[#b0452f]">
                      {problem}
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
          {rowControls.length > 0 && (
            <label className="mt-4 block text-[13px] text-[#5c5e68]">
              입력 후 추가할 이력 칸
              <select
                className={control + " mt-2"}
                value={rowControlRef}
                disabled={busy || locked}
                onChange={(event) => {
                  setRowControlRef(event.target.value);
                  setAllowNext(false);
                  setConfirmed(false);
                }}
              >
                <option value="">추가하지 않음</option>
                {rowControls.map((c) => (
                  <option key={c.ref} value={c.ref}>
                    {c.label}
                  </option>
                ))}
              </select>
              <span className="mt-1 block text-xs text-[#8a8c95]">
                선택한 버튼을 한 번 눌러 빈 칸을 추가합니다. 새 칸의 자료 연결은 다시 확인합니다.
              </span>
            </label>
          )}
          {nextControl && (
            <label className="mt-4 flex items-start gap-2.5 text-[13px]">
              <input
                type="checkbox"
                className="mt-0.5 shrink-0 accent-[#1c1d22]"
                checked={allowNext}
                disabled={busy || locked}
                onChange={(event) => {
                  setAllowNext(event.target.checked);
                  setRowControlRef("");
                  setConfirmed(false);
                }}
              />
              <span>
                입력 확인 후 ‘{nextControl.label}’로 이동해 다음 문항도 확인합니다. 다음 화면의 자료
                연결은 다시 확인하며, 저장·제출은 포함하지 않습니다.
              </span>
            </label>
          )}
          <label className="mt-4 flex items-start gap-2.5 text-[13px]">
            <input
              type="checkbox"
              className="mt-0.5 shrink-0 accent-[#1c1d22]"
              checked={confirmed}
              disabled={busy || locked}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            <span>
              {chosen.length
                ? `선택한 ${chosen.length}개 칸의 문항·답변 원문·첨부파일을 확인했고, 이 연결을 승인합니다.`
                : "선택한 영역에 빈 이력 칸만 추가합니다. 기존 입력은 유지하고 새 칸의 자료는 다음 화면에서 확인합니다."}
            </span>
          </label>
          <button
            type="button"
            className="mt-4 inline-flex min-h-9 items-center rounded-md bg-[#1c1d22] px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-[#33353d] disabled:bg-[#e4e4e0] disabled:text-[#8a8c95]"
            onClick={() => void approve()}
            disabled={
              busy ||
              !!approved ||
              (!request &&
                (!confirmed ||
                  (!chosen.length && !rowControls.some((c) => c.ref === rowControlRef)) ||
                  chosen.some((item) => item.problem)))
            }
          >
            {busy ? "처리 중…" : request && !approved ? "같은 요청 다시 확인" : "이 자료 연결 승인"}
          </button>
        </>
      )}
      {active.length > 0 && (
        <div className="mt-5 border-t border-[#f0f0ee] pt-4">
          <h3 className="text-[13px] font-semibold text-[#5c5e68]">유효한 승인</h3>
          <p className="mt-1 text-xs text-[#8a8c95]">
            자료나 양식이 바뀌면 이 기록이 있어도 입력 전에 재확인이 필요합니다.
          </p>
          {active.map((grant) => (
            <div
              key={grant.id}
              className="mt-1 flex min-h-[34px] items-center justify-between gap-3 text-[13px]"
            >
              <span>
                {grant.approval.bindings.length}개 칸 ·{" "}
                {new Date(grant.expiresAt).toLocaleTimeString("ko-KR")}까지
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void revoke(grant)}
                className={linkButton}
              >
                승인 철회
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
