"use client";

import { useEffect, useState } from "react";
import { personalRequest } from "@/features/personal-api";
import { useIsDesktop } from "@/lib/desktop";
import { InterruptedInputNotice } from "./InterruptedInputNotice";

type Row = {
  id: string;
  ownerId: string;
  postingId: string;
  positionId: string;
  state: string;
  applicationUrl?: string;
};
type HistoryScope = { ownerId: string; postingId: string; positionId: string };

/** 자료 재선택·새 승인 없이 기존 중단 작업을 읽는다. */
export function InterruptedInputHistory(props: HistoryScope) {
  const desktop = useIsDesktop();
  if (!desktop || !props.postingId || !props.positionId) return null;
  return (
    <ScopedInterruptedInputHistory
      key={JSON.stringify([props.ownerId, props.postingId, props.positionId])}
      {...props}
    />
  );
}

function ScopedInterruptedInputHistory({ ownerId, postingId, positionId }: HistoryScope) {
  const [rows, setRows] = useState<Row[]>([]),
    [error, setError] = useState("");
  useEffect(() => {
    if (!window.jobisAutomation?.interruption) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const all = await personalRequest<Row[]>("/automation-input/jobs", controller.signal);
        if (!controller.signal.aborted) {
          setRows(
            all.filter(
              (r) =>
                r.ownerId === ownerId &&
                r.postingId === postingId &&
                r.positionId === positionId &&
                ["needs_review", "failed", "cancelled", "expired"].includes(r.state),
            ),
          );
          setError("");
        }
      } catch {
        if (!controller.signal.aborted) {
          setRows([]);
          setError("중단된 작업 목록을 확인하지 못했습니다. 다시 연결되면 조회합니다.");
        }
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(() => void load(), 5000);
      }
    };
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [ownerId, postingId, positionId]);
  if (!rows.length && !error) return null;
  return (
    <section className="border-t border-[#f0f0ee] py-5" aria-label="중단된 입력 기록">
      <h2 className="text-[15px] font-semibold">중단된 입력 확인</h2>
      <p className="mt-1 text-[13px] text-[#5c5e68]">
        자료를 다시 고르거나 입력을 시작하지 않고 이전 기록만 확인합니다.
      </p>
      {error && (
        <p role="alert" className="mt-2 text-[13px] text-[#b0452f]">
          {error}
        </p>
      )}
      <ul className="mt-3">
        {rows.map((row, index) => (
          <li
            key={row.id}
            data-input-job-id={row.id}
            className="border-t border-[#f0f0ee] py-3 text-[13px] leading-[1.6] text-[#5c5e68]"
          >
            <p className="font-semibold text-[#1c1d22]">중단 기록 {index + 1}</p>
            <InterruptedInputNotice
              jobId={row.id}
              recoverable={
                row.state === "needs_review" &&
                row.applicationUrl?.startsWith(
                  "https://kimm.fairy.im/application/application-forms/",
                )
              }
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
