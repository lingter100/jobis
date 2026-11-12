"use client";

import { useEffect, useState } from "react";
import { useIsDesktop } from "@/lib/desktop";

/** 살아 있는 PC 화면만 이어간다. 기록만 남은 작업은 새 입력으로 복원하지 않는다. */
export function GenericPauseNotice({
  jobId,
  authorizationActive,
}: {
  jobId: string;
  authorizationActive: boolean;
}) {
  const desktop = useIsDesktop(),
    [available, setAvailable] = useState<boolean | null>(null),
    [preserved, setPreserved] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    if (!desktop || !window.jobisAutomation?.genericPause) return;
    let closed = false,
      timer: ReturnType<typeof setTimeout>;
    const read = async () => {
      try {
        const status = await window.jobisAutomation!.genericPause!(jobId);
        if (!closed) {
          setAvailable(status.available && status.browserPreserved);
          setPreserved(status.browserPreserved);
        }
      } catch {
        if (!closed) {
          setAvailable(false);
          setPreserved(false);
        }
      } finally {
        if (!closed) timer = setTimeout(() => void read(), 3000);
      }
    };
    void read();
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, [desktop, jobId]);
  if (!desktop || !window.jobisAutomation?.resumeGeneric) return null;
  return (
    <div className="mt-2 rounded-md border border-[#ececea] px-3 py-2.5">
      <p>
        {available === null
          ? "이 PC에 미저장 화면이 남아 있는지 확인하고 있습니다."
          : available
            ? "미저장 화면을 이 PC 앱에 잠시 보관하고 있습니다. 앱을 종료하면 저장되지 않은 값은 사라집니다."
            : preserved
              ? "미저장 화면은 이 PC 앱에 남아 있지만 현재 쓰기 권한으로 이어갈 수 없습니다. 앱을 종료하면 저장되지 않은 값은 사라집니다."
              : "이어갈 화면이 없습니다. 이전 입력은 자동 반복하지 않으며 저장 상태 재조회가 필요합니다."}
      </p>
      {available && !authorizationActive && (
        <p>기존 자료 승인의 유효 상태를 확인하지 못해 이어갈 수 없습니다.</p>
      )}
      {available && authorizationActive && (
        <button
          type="button"
          disabled={busy}
          className="mt-2 inline-flex min-h-9 items-center rounded-md border border-[#d8d8d4] px-3 py-1.5 text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4] disabled:opacity-40"
          onClick={() => {
            setBusy(true);
            setError("");
            void window.jobisAutomation!.resumeGeneric!(jobId)
              .catch(() =>
                setError(
                  "현재 값·로그인·승인 또는 이전 행동 확인이 달라 이어가지 못했습니다. 새 입력 요청은 만들지 않았습니다.",
                ),
              )
              .finally(() => setBusy(false));
          }}
        >
          {busy ? "기존 값 확인 후 이어가는 중" : "기존 입력 확인 후 남은 작업 이어가기"}
        </button>
      )}
      {error && (
        <p role="alert" className="mt-2 text-[#b0452f]">
          {error}
        </p>
      )}
    </div>
  );
}
