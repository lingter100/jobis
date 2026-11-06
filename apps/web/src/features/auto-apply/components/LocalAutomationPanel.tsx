"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { pcCall } from "@/features/application-form/pc-api";
import { type AutomationState, useIsDesktop } from "@/lib/desktop";
import { AutomationWorkPreview } from "./AutomationWorkPreview";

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
    try {
      const current = await bridge.status();
      const pairing = current.connectionCode ? current : await bridge.connect();
      if (!/^[A-Z0-9]{10}$/.test(pairing.connectionCode)) throw new Error("PC_PAIRING_REQUIRED");
      await pcCall("pc-question-devices/approve", { connectionCode: pairing.connectionCode });
      setState(await bridge.status());
    } catch {
      setError(
        "이 앱을 연결하지 못했어요. Jobis 로그인과 네트워크를 확인한 뒤 다시 시도해 주세요.",
      );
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
      className="space-y-3 rounded-lg border border-primary/30 bg-accent/30 p-4"
    >
      <h2 className="font-semibold">이 앱의 자동화 연결</h2>
      <p role="status">{state?.message || "이 앱의 자동화 연결을 확인하고 있어요."}</p>
      {!available && (
        <p className="text-sm">연결 기능이 없는 이전 앱이라면 최신 버전을 내려받아 주세요.</p>
      )}
      {auth.status !== "authenticated" && (
        <p>Jobis 로그인 후 이 앱을 내 계정에 연결할 수 있어요.</p>
      )}
      <div className="flex gap-2">
        {canConnect && (
          <button
            disabled={busy}
            onClick={() => void connect()}
            className="rounded bg-primary px-4 py-2 text-white disabled:opacity-40"
          >
            이 앱을 내 계정에 연결
          </button>
        )}
        {available && (state?.ownerId || state?.connectionCode) && (
          <button
            disabled={busy}
            onClick={() => void disconnect()}
            className="rounded border px-4 py-2 disabled:opacity-40"
          >
            이 앱 연결 해제
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      <p className="text-sm text-[#555]">
        평소에는 백그라운드에서 작업해요. 로그인이 필요하거나 직접 수정하기를 선택하면 채용 사이트
        창이 열려요. 연결 준비와 입력·저장 결과는 진행 상태에서 따로 확인할 수 있어요.
      </p>
      <AutomationWorkPreview />
    </section>
  );
}
