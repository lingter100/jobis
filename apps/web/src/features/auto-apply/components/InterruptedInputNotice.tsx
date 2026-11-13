"use client";

import { useEffect, useRef, useState } from "react";
import type { InputInterruption } from "@/lib/desktop";

type NoticeProps = { jobId: string; recoverable?: boolean };

export function InterruptedInputNotice(props: NoticeProps) {
  return <JobInterruptionNotice key={props.jobId} {...props} />;
}

function JobInterruptionNotice({ jobId, recoverable = false }: NoticeProps) {
  const [record, setRecord] = useState<InputInterruption | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  const read = async () => {
    const current = generation.current;
    setBusy(true);
    setError("");
    setRecord(null);
    try {
      const value = await window.jobisAutomation!.interruption!(jobId);
      if (current === generation.current) setRecord(value);
    } catch {
      if (current === generation.current)
        setError("이 PC의 중단 기록을 확인하지 못했습니다. 입력은 다시 실행하지 않았습니다.");
    } finally {
      if (current === generation.current) setBusy(false);
    }
  };
  return (
    <div className="mt-2" aria-label="PC 중단 기록">
      <button
        type="button"
        className="font-semibold text-[#1c1d22] underline decoration-[#b5b6bb] underline-offset-[3px] hover:text-[#0e7596] disabled:opacity-40"
        disabled={busy}
        onClick={() => void read()}
      >
        {busy ? "기록 확인 중" : "PC 중단 기록 확인"}
      </button>
      {record && (
        <div role="status" className="mt-1">
          {record.source === "none" ? (
            <p>이 PC에 남은 확인 기록이 없습니다. 입력이 없었다는 뜻은 아닙니다.</p>
          ) : (
            <>
              <p>
                남아 있는 입력 확인 기록 {record.confirmedFieldCount}개 · 사이트 저장 여부 미확인
              </p>
              {!!record.transferredFileCount && (
                <p>
                  파일 전송 확인 기록 {record.transferredFileCount}개 · 지원서 첨부 저장과는
                  별개입니다.
                </p>
              )}
              <p>
                {record.valuesPreserved
                  ? "당시 확인한 값은 이 PC에 보호 보관돼 있습니다."
                  : "이 PC에는 확인 기록만 남아 있습니다. 복구할 때 중앙 원본과 당시 확인값의 일치 여부를 검사합니다."}
              </p>
            </>
          )}
          <p>현재 지원서 상태를 확인하기 전에는 입력·첨부·저장을 반복하지 않습니다.</p>
          {recoverable &&
            !!record.confirmedFieldCount &&
            !record.transferredFileCount &&
            window.jobisAutomation?.recoverInterruptedDraft && (
              <button
                type="button"
                disabled={busy}
                className="mt-2 font-semibold text-[#1c1d22] underline decoration-[#b5b6bb] underline-offset-[3px] hover:text-[#0e7596] disabled:opacity-40"
                onClick={() => {
                  const current = generation.current;
                  setBusy(true);
                  setError("");
                  void window.jobisAutomation!.recoverInterruptedDraft!(jobId)
                    .catch(() => {
                      if (current === generation.current)
                        setError(
                          "중단 복구를 완료하지 못했습니다. 이전 입력을 자동 반복하지 않았습니다. 저장 내역과 PC 연결 상태를 확인해 주세요.",
                        );
                    })
                    .finally(() => {
                      if (current === generation.current) setBusy(false);
                    });
                }}
              >
                중단 복구·저장 준비
              </button>
            )}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-1 text-[#b0452f]">
          {error}
        </p>
      )}
    </div>
  );
}
