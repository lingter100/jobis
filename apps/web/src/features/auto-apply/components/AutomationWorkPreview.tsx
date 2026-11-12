"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { type AutomationInteractionState, useIsDesktop } from "@/lib/desktop";

const stateText = {
  ai_running: "AI가 지원 페이지를 처리하고 있어요. 직접 수정하려면 아래 버튼을 눌러 주세요.",
  pause_requested:
    "진행 중인 입력·파일 처리·저장이 끝나기를 기다리고 있어요. AI가 안전하게 멈추면 실제 작업 창이 열려요.",
  user_control: "열린 지원 페이지에서 직접 수정할 수 있어요. 지금은 AI가 조작하지 않아요.",
  resuming: "수정한 화면을 다시 확인하고 있어요. 확인이 끝나면 AI가 이어서 처리해요.",
  needs_review: "자동으로 이어가기 전에 확인이 필요해요. 입력 내용과 작업 결과를 확인해 주세요.",
  closed: "이 작업의 브라우저 연결이 끝났어요. 저장 여부는 작업 결과에서 확인해 주세요.",
};
const reasonText: Record<string, string> = {
  PC_INTERACTION_CHANGED: "작업 상태가 바뀌었어요. 현재 진행 상태를 확인한 뒤 다시 눌러 주세요.",
  PC_INTERACTION_ACCOUNT_CHANGED:
    "연결된 Jobis 계정이 바뀌어 조작을 중단했어요. 원래 작업 계정으로 로그인해 주세요.",
  PC_INTERACTION_UNSUPPORTED:
    "이 작업에서는 직접 수정을 지원하지 않아요. 일반 문항 확인과 범용 지원서 입력 작업에서 사용할 수 있어요.",
  PC_INTERACTION_EXPIRED:
    "작업 시간이 만료돼 이어갈 수 없어요. 기존 입력과 저장 결과를 먼저 확인해 주세요.",
  PC_INTERACTION_CLOSED:
    "지원 페이지 창이 닫혔어요. 미저장 변경이 남아 있는지는 확인하지 못했어요. 작업 결과를 먼저 확인해 주세요.",
  PC_INTERACTION_WINDOW_CLOSED:
    "지원 페이지 창이 닫혔어요. 미저장 변경이 남아 있는지는 확인하지 못했어요. 작업 결과를 먼저 확인해 주세요.",
  PC_INTERACTION_WINDOW_UNAVAILABLE:
    "지원 페이지 창을 제어하지 못해 멈췄어요. 현재 작업과 저장 결과를 먼저 확인해 주세요.",
  PC_INTERACTION_REVIEW_REQUIRED:
    "직접 수정한 내용이나 페이지 상태를 자동으로 확인하지 못했어요. 승인한 자료와 충돌하는 값을 덮어쓰지 않고 멈췄어요.",
  PC_INTERACTION_RETURN_FROM_APP_REQUIRED:
    "작업 창에서 Jobis 앱으로 돌아온 상태를 확인하지 못해 멈췄어요. 입력·저장은 다시 실행하지 않았어요.",
  PC_INTERACTION_PAGE_CHANGED:
    "다른 사이트로 이동했거나 페이지 연결이 끊겨 이어갈 수 없어요. 현재 지원 페이지와 로그인 상태를 확인해 주세요.",
};

/** 기존 연결점을 유지하되 캡처 대신 실제 작업 브라우저의 제어권을 전환한다. */
export function AutomationWorkPreview({ jobId }: { jobId?: string }) {
  const desktop = useIsDesktop();
  const auth = useAuth();
  if (auth.status !== "authenticated") return null;
  if (desktop === false)
    return (
      <p className="text-[13px] leading-[1.6] text-[#5c5e68]">
        진행 단계는 이 화면에서 확인할 수 있어요. 지원 페이지를 직접 수정하려면 작업을 실행 중인 PC
        앱을 열어 주세요.
      </p>
    );
  if (!desktop) return null;
  return <OwnedInteraction key={`${auth.user?.id}:${jobId ?? "active"}`} jobId={jobId} />;
}

function OwnedInteraction({ jobId }: { jobId?: string }) {
  const [state, setState] = useState<AutomationInteractionState>({ available: false });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const alive = useRef(false);
  const bridge = typeof window === "undefined" ? undefined : window.jobisAutomation;
  const supported = Boolean(
    bridge?.interactionStatus && bridge?.takeControl && bridge?.returnControl,
  );

  useEffect(() => {
    if (!bridge?.interactionStatus || !bridge.takeControl || !bridge.returnControl) return;
    alive.current = true;
    let refreshing = false;
    const refresh = async () => {
      if (refreshing) return;
      refreshing = true;
      try {
        const next = await bridge.interactionStatus!();
        if (!alive.current) return;
        const owned =
          !jobId || !next.jobId || next.jobId === jobId ? next : ({ available: false } as const);
        setState((previous) =>
          previous.available &&
          owned.available &&
          previous.controlId === owned.controlId &&
          owned.revision < previous.revision
            ? previous
            : owned,
        );
        setError((previous) =>
          previous.startsWith("작업 연결을 확인하지 못했어요.") ? "" : previous,
        );
      } catch {
        if (alive.current) {
          setState({ available: false });
          setError(
            "작업 연결을 확인하지 못했어요. 앱과 Jobis 로그인 상태를 확인해 주세요. 입력·저장을 다시 실행하지는 않았어요.",
          );
        }
      } finally {
        refreshing = false;
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 1500);
    return () => {
      alive.current = false;
      clearInterval(timer);
    };
  }, [bridge, jobId]);

  async function transferControl() {
    if (!state.available || busy || !bridge?.takeControl || !bridge.returnControl) return;
    const method =
      state.state === "ai_running"
        ? bridge.takeControl
        : state.state === "user_control"
          ? bridge.returnControl
          : null;
    if (!method) return;
    setBusy(true);
    setError("");
    try {
      const result = await method({
        jobId: state.jobId,
        controlId: state.controlId,
        revision: state.revision,
      });
      if (!alive.current) return;
      if (
        result.available &&
        (result.jobId !== state.jobId || result.controlId !== state.controlId)
      )
        throw Error("PC_INTERACTION_CHANGED");
      setState((previous) =>
        previous.available &&
        result.available &&
        previous.controlId === result.controlId &&
        result.revision < previous.revision
          ? previous
          : result,
      );
    } catch (cause) {
      if (alive.current) {
        const code =
          (cause instanceof Error ? cause.message : "").match(/PC_INTERACTION_[A-Z_]+/)?.[0] ?? "";
        setError(
          reasonText[code] ??
            "작업 창의 조작 상태를 바꾸지 못했어요. 현재 진행 상태를 확인해 주세요. 자동으로 다시 요청하지는 않아요.",
        );
      }
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  const canTransfer = state.available && ["ai_running", "user_control"].includes(state.state);
  const statusMessage =
    state.reasonCode && reasonText[state.reasonCode]
      ? reasonText[state.reasonCode]
      : state.available
        ? stateText[state.state]
        : "이 PC에서 조작할 작업 창이 없어요. 다른 PC에서 실행 중인 작업은 그 PC 앱에서 확인해 주세요.";
  return (
    <section
      aria-label="지원 페이지 직접 수정"
      className="space-y-2 rounded-md border border-[#ececea] p-3.5"
    >
      <h3 className="text-[13px] font-semibold text-[#5c5e68]">지원 페이지 직접 수정</h3>
      {!supported ? (
        <p className="text-[13px]">
          이 앱에는 실제 작업 창을 직접 수정하는 기능이 없어요. 최신 PC 앱으로 업데이트해 주세요.
        </p>
      ) : (
        <>
          <p role="status" className="text-[13px] leading-[1.6]">
            {statusMessage}
          </p>
          {state.available && (
            <p className="text-xs leading-5 text-[#8a8c95]">
              {state.kind === "generic_question" ? "문항 확인" : "지원서 입력"} · 작업{" "}
              {state.jobId.slice(0, 8)}
            </p>
          )}
          <button
            type="button"
            disabled={busy || !canTransfer}
            onClick={() => void transferControl()}
            className="inline-flex min-h-9 items-center rounded-md border border-[#d8d8d4] px-3 py-1.5 text-[13px] font-semibold hover:bg-[#f6f6f4] disabled:opacity-40"
          >
            {busy
              ? "요청 전달 중…"
              : state.available && state.state === "user_control"
                ? "AI 작업 이어가기"
                : "직접 수정하기"}
          </button>
          <p className="text-xs leading-5 text-[#8a8c95]">
            직접 수정하는 동안 AI는 기다려요. 이어가기를 누르면 바뀐 화면을 다시 확인하며, 승인한
            자료와 충돌하면 덮어쓰지 않고 확인을 요청해요.
          </p>
          <p className="text-xs leading-5 text-[#8a8c95]">
            새 동의·파일 전송·저장은 작업 범위에 따라 제한될 수 있어요. 직접 수정한 내용이
            저장됐다고 자동으로 판단하지 않으며, 최종 제출은 자동으로 하지 않아요.
          </p>
        </>
      )}
      {error && (
        <p role="alert" className="text-[13px] text-[#b0452f]">
          {error}
        </p>
      )}
    </section>
  );
}
