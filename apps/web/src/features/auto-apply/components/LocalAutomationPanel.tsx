"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { pcCall } from "@/features/application-form/pc-api";
import { type AutomationState, useIsDesktop } from "@/lib/desktop";
import { AutomationWorkPreview } from "./AutomationWorkPreview";

// 앱(IPC) 쪽 실패는 오류 문구 안의 코드로만 구분할 수 있다. 서버 쪽 실패는 pcCall이 이미 한국어 문구로 바꿔 준다.
const bridgeErrors: Record<string, string> = {
  PC_APP_SIGNIN_REQUIRED: "앱에서 Jobis 계정에 로그인한 뒤 다시 연결해 주세요.",
  PC_APP_SESSION_UNAVAILABLE: "앱의 로그인 상태를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.",
  PC_CONNECTION_EXISTS: "앱이 연결 상태를 확인하는 중이에요. 잠시 후 다시 눌러 주세요.",
  PC_PAIRING_RATE_LIMITED: "같은 네트워크에서 연결 시도가 많아 잠시 막혔어요. 10분 뒤 다시 시도해 주세요.",
  PC_NETWORK_UNAVAILABLE: "앱이 서버에 연결하지 못했어요. 네트워크를 확인한 뒤 다시 시도해 주세요.",
  PC_SESSION_STORAGE_FAILED: "앱의 보호 저장소에 연결 정보를 저장하지 못했어요. 앱을 다시 실행해 주세요.",
  PC_PAIRING_REQUIRED: "앱이 연결 코드를 만들지 못했어요. 앱을 다시 실행한 뒤 시도해 주세요.",
};
function connectError(step: "code" | "approve", cause: unknown): string {
  const text = cause instanceof Error ? cause.message : "";
  // 승인 요청이 서버에 닿지 못하면 fetch의 영어 문구가 온다.
  if (step === "approve" && /[가-힣]/.test(text)) return text;
  if (step === "approve")
    return "연결 승인 요청이 서버에 닿지 않았어요. 네트워크를 확인한 뒤 다시 시도해 주세요.";
  const code = text.match(/PC_[A-Z_]+/)?.[0] ?? "";
  return (
    bridgeErrors[code] ||
    "이 앱을 연결하지 못했어요. Jobis 로그인과 네트워크를 확인한 뒤 다시 시도해 주세요."
  );
}

/** 앱 표식은 실행 준비 증거가 아니다. main의 현재 연결 상태를 별도로 조회한다. */
export function LocalAutomationPanel() {
  const desktop = useIsDesktop();
  const auth = useAuth();
  const [state, setState] = useState<AutomationState | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    const bridge = window.jobisAutomation;
    if (!desktop || !bridge) return;
    let active = true;
    const refresh = () =>
      bridge
        .status()
        .then((value) => {
          if (active) {
            setAvailable(true);
            setState(value);
          }
        })
        .catch(() => {
          if (active) setError("앱 연결 상태를 확인하지 못했어요. 다시 시도해 주세요.");
        });
    void refresh();
    const timer = setInterval(() => void refresh(), 2000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [desktop, auth.user?.id]);
  if (!desktop) return null;

  async function connect() {
    const bridge = window.jobisAutomation;
    if (!bridge) return;
    setBusy(true);
    setError("");
    let step: "code" | "approve" = "code";
    try {
      const current = await bridge.status();
      const pairing = current.connectionCode ? current : await bridge.connect();
      if (!/^[A-Z0-9]{10}$/.test(pairing.connectionCode)) throw new Error("PC_PAIRING_REQUIRED");
      step = "approve";
      await pcCall("pc-question-devices/approve", { connectionCode: pairing.connectionCode });
      setState(await bridge.status());
    } catch (cause) {
      setError(connectError(step, cause));
    } finally {
      setBusy(false);
    }
  }
  async function disconnect() {
    setBusy(true);
    setError("");
    try {
      setState(await window.jobisAutomation!.disconnect());
    } catch {
      setError("연결 해제를 확인하지 못했어요. 네트워크를 확인해 주세요.");
    } finally {
      setBusy(false);
    }
  }
  const canConnect =
    available &&
    auth.status === "authenticated" &&
    ["disconnected", "pairing", "account_required"].includes(state?.state || "") &&
    !state?.ownerId;
  return (
    <section
      aria-label="이 앱의 자동화 연결"
      className="space-y-2.5 border-t border-[#f0f0ee] py-5 text-[13px]"
    >
      <h2 className="text-[15px] font-semibold">이 앱의 자동화 연결</h2>
      <p role="status">{state?.message || "이 앱의 자동화 연결을 확인하고 있어요."}</p>
      {!available && (
        <p className="text-[#5c5e68]">
          연결 기능이 없는 이전 앱이라면 최신 버전을 내려받아 주세요.
        </p>
      )}
      {auth.status !== "authenticated" && (
        <p className="text-[#5c5e68]">Jobis 로그인 후 이 앱을 내 계정에 연결할 수 있어요.</p>
      )}
      <div className="flex flex-wrap gap-2">
        {canConnect && (
          <button
            disabled={busy}
            onClick={() => void connect()}
            className="inline-flex h-9 items-center rounded-md bg-[#1c1d22] px-4 text-[13px] font-semibold text-white hover:bg-[#33353d] disabled:bg-[#e4e4e0] disabled:text-[#8a8c95]"
          >
            이 앱을 내 계정에 연결
          </button>
        )}
        {available && (state?.ownerId || state?.connectionCode) && (
          <button
            disabled={busy}
            onClick={() => void disconnect()}
            className="inline-flex h-9 items-center rounded-md border border-[#d8d8d4] px-3 text-[13px] font-semibold hover:bg-[#f6f6f4] disabled:opacity-40"
          >
            이 앱 연결 해제
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="rounded-md bg-[#fbeeea] px-3.5 py-2 text-[#b0452f]">
          {error}
        </p>
      )}
      <p className="text-xs leading-5 text-[#8a8c95]">
        자동 입력이 시작되면 채용 사이트 창이 열리고, AI가 작업하는 동안에도 창을 숨기지 않아요.
        멈춘 경우에도 창은 그대로 남아 있어 화면을 보고 이어갈 수 있어요. 입력·저장 결과는 진행
        상태에서 따로 확인할 수 있어요.
      </p>
      <AutomationWorkPreview />
    </section>
  );
}
