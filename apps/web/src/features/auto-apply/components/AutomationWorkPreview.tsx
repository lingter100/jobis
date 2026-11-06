"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/features/auth/components/AuthProvider";
import {
  type AutomationPreviewCapture,
  type AutomationPreviewState,
  useIsDesktop,
} from "@/lib/desktop";

const phaseText = {
  observing: "지원 페이지를 읽고 있어요.",
  thinking: "문항과 입력할 자료를 확인하고 있어요.",
  applying: "승인한 자료를 입력하고 있어요.",
  reading_back: "저장된 내용을 다시 확인하고 있어요.",
  waiting_user: "확인이나 추가 정보를 기다리고 있어요.",
  authentication: "채용 사이트 로그인을 기다리고 있어요. 로그인 화면은 여기 표시하지 않아요.",
};

/** 사진은 로컬 IPC로만 받고 컴포넌트 메모리에서만 표시한다. */
export function AutomationWorkPreview({ jobId }: { jobId?: string }) {
  const desktop = useIsDesktop();
  const auth = useAuth();
  if (auth.status !== "authenticated") return null;
  if (desktop === false)
    return <p className="text-sm text-[#555]">진행 단계는 이 화면에서, 실제 작업 화면은 실행 중인 PC 앱에서 확인할 수 있어요.</p>;
  if (!desktop) return null;
  // 계정 또는 요청 작업을 바꾸면 이전 이미지·진행 상태를 즉시 버린다.
  return <OwnedPreview key={`${auth.user?.id}:${jobId ?? "active"}`} jobId={jobId} />;
}

function OwnedPreview({ jobId }: { jobId?: string }) {
  const [state, setState] = useState<AutomationPreviewState>({ available: false });
  const [frame, setFrame] = useState<AutomationPreviewCapture | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const alive = useRef(false);
  const bridge = typeof window === "undefined" ? undefined : window.jobisAutomation;
  const supported = Boolean(bridge?.previewStatus && bridge?.previewCapture);

  useEffect(() => {
    if (!bridge?.previewStatus || !bridge.previewCapture) return;
    alive.current = true;
    let refreshing = false;
    const refresh = async () => {
      if (refreshing) return;
      refreshing = true;
      try {
        const next = await bridge.previewStatus!();
        if (!alive.current) return;
        const owned = next.available && (!jobId || next.jobId === jobId) ? next : { available: false } as const;
        setState(owned);
        setFrame(previous => previous && owned.available && owned.captureAllowed &&
          previous.previewId === owned.previewId && previous.revision === owned.revision ? previous : null);
      } catch {
        if (alive.current) { setState({ available: false }); setFrame(null); }
      } finally { refreshing = false; }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 2000);
    return () => { alive.current = false; clearInterval(timer); };
  }, [bridge, jobId]);

  async function capture() {
    if (!state.available || !state.captureAllowed || !bridge?.previewCapture || busy) return;
    setBusy(true); setError(""); setFrame(null);
    try {
      const result = await bridge.previewCapture({ jobId: state.jobId, previewId: state.previewId, revision: state.revision });
      if (!alive.current) return;
      if (result.jobId !== state.jobId || result.previewId !== state.previewId || result.revision !== state.revision ||
          !result.imageDataUrl.startsWith("data:image/jpeg;base64,") || result.imageDataUrl.length > 3 * 1024 * 1024)
        throw Error("PC_PREVIEW_CHANGED");
      // 캡처 도중 작업·계정·페이지가 바뀌었으면 main의 확인을 다시 거친다.
      const current = await bridge.previewStatus!();
      if (!alive.current) return;
      if (!current.available || !current.captureAllowed || current.previewId !== result.previewId || current.revision !== result.revision)
        throw Error("PC_PREVIEW_CHANGED");
      setState(current); setFrame(result);
    } catch (cause) {
      if (alive.current) {
        const message = cause instanceof Error ? cause.message : "";
        setError(message.includes("PC_PREVIEW_AUTHENTICATION")
          ? "로그인·인증 화면은 표시하지 않아요. 로그인 창에서 완료해 주세요."
          : "화면이 바뀌었거나 작업 연결을 확인하지 못했어요. 진행 상태를 확인한 뒤 다시 눌러 주세요.");
      }
    } finally { if (alive.current) setBusy(false); }
  }

  return (
    <section aria-label="백그라운드 작업 화면" className="space-y-2 rounded border p-3">
      <h3 className="font-medium">백그라운드 작업 화면</h3>
      {!supported ? <p className="text-sm">이 앱에는 작업 화면 확인 기능이 없어요. 최신 PC 앱으로 업데이트해 주세요.</p> : <>
        <p role="status" className="text-sm">{state.available ? phaseText[state.phase] : "이 PC에서 표시할 작업 화면이 없어요. 다른 PC에서 실행 중인 작업은 그 PC 앱에서 확인해 주세요."}</p>
        {state.available && <p className="text-xs text-[#555]">{state.kind === "generic_question" ? "문항 확인" : "지원서 입력"} · 작업 {state.jobId.slice(0, 8)}</p>}
        <button type="button" disabled={busy || !state.available || !state.captureAllowed}
          onClick={() => void capture()} className="rounded border px-3 py-2 text-sm disabled:opacity-40">
          {busy ? "화면 확인 중…" : "현재 작업 화면 보기"}
        </button>
        <p className="text-xs text-[#555]">버튼을 누른 시점의 화면이에요. 마우스·키보드를 조작하거나 작업 창을 앞으로 가져오지 않아요. 화면은 이 PC에서만 표시하며 서버에 보내지 않아요.</p>
      </>}
      {frame && <figure className="space-y-2">
        {/* 로컬 메모리 이미지는 Next 이미지 서버에 전달하지 않는다. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={frame.imageDataUrl} alt="백그라운드에서 처리 중인 지원 페이지" className="max-h-[600px] w-full rounded border object-contain" />
        <figcaption className="text-xs text-[#555]">확인 시각: {new Date(frame.capturedAt).toLocaleTimeString("ko-KR")}</figcaption>
        <button type="button" onClick={() => setFrame(null)} className="text-sm underline">화면 닫기</button>
      </figure>}
      {error && <p role="alert" className="text-sm">{error}</p>}
    </section>
  );
}
