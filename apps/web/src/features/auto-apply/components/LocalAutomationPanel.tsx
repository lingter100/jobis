"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/features/auth/components/AuthProvider";
import {
  PC_DEVICE_MAX,
  PcApiError,
  pcCall,
  pcUnreachableMessage,
} from "@/features/application-form/pc-api";
import { type AutomationState, useIsDesktop } from "@/lib/desktop";
import { cn } from "@/lib/utils";
import { AutomationWorkPreview } from "./AutomationWorkPreview";

type Bridge = NonNullable<Window["jobisAutomation"]>;
type Failure = { text: string; limit?: boolean };

const SERVER_MESSAGE = "Jobis 서버가 응답하지 않아요. 잠시 후 다시 시도해 주세요.";
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 앱이 돌려준 오류에서 코드만 꺼낸다. 앱은 "Error invoking remote method ...: Error: 코드" 꼴로 감싸 보낸다. */
function errorCode(error: unknown) {
  if (error instanceof PcApiError) return error.code;
  const message = error instanceof Error ? error.message : "";
  return /([A-Z][A-Z0-9_]{2,80})\s*$/.exec(message)?.[1] ?? "";
}

// 앱 안에서 난 실패. 서버나 인터넷이 아니라 앱을 다시 실행해야 풀리는 것들이다.
const APP_FAILURES: Record<string, string> = {
  PC_APP_SESSION_UNAVAILABLE: "앱의 로그인 상태를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.",
  PC_SESSION_STORAGE_FAILED:
    "앱의 보호 저장소에 연결 정보를 저장하지 못했어요. 앱을 다시 실행해 주세요.",
  PC_PAIRING_REQUIRED: "앱이 연결 코드를 만들지 못했어요. 앱을 다시 실행한 뒤 시도해 주세요.",
};

/** 연결하지 못한 이유를 원인별로 안내한다. 5대 제한·인터넷·서버·로그인·시도 제한을 같은 문구로 뭉치지 않는다. */
function connectFailure(error: unknown): Failure {
  const code = errorCode(error);
  const status = error instanceof PcApiError ? error.status : 0;
  if (code === "PC_DEVICE_LIMIT") return { text: "", limit: true };
  if (code === "NETWORK_ERROR" || code === "PC_NETWORK_UNAVAILABLE")
    return { text: pcUnreachableMessage() };
  if (code === "AUTHENTICATION_REQUIRED" || code === "PC_APP_SIGNIN_REQUIRED" || status === 401)
    return { text: "로그인이 풀렸어요. 다시 로그인한 뒤 연결해 주세요." };
  if (code === "PC_PAIRING_RATE_LIMITED" || status === 429)
    return { text: "연결 시도가 많아 잠시 막혔어요. 10분쯤 뒤에 다시 시도해 주세요." };
  if (
    status >= 500 ||
    ["SERVER_ERROR", "PC_RESPONSE_INVALID", "PC_REQUEST_FAILED"].includes(code) ||
    code.endsWith("_NOT_CONFIGURED")
  )
    return { text: SERVER_MESSAGE };
  return { text: APP_FAILURES[code] ?? "이 앱을 연결하지 못했어요. 잠시 후 다시 시도해 주세요." };
}

/** 연결 준비(10분 동안 쓰는 임시 코드)를 받는다. 이미 받아 둔 것이 있으면 그대로 쓴다. */
async function prepare(bridge: Bridge) {
  const current = await bridge.status();
  if (current.connectionCode) return current;
  for (let attempt = 0; ; attempt += 1) {
    try {
      const next = await bridge.connect();
      if (!/^[A-Z0-9]{10}$/.test(next.connectionCode)) throw new Error("PC_PAIRING_REQUIRED");
      return next;
    } catch (error) {
      // 앱이 서버 상태를 확인하는 짧은 순간에는 준비 요청을 받지 않는다. 잠깐 기다렸다 다시 요청한다.
      if (attempt >= 2 || errorCode(error) !== "PC_CONNECTION_EXISTS") throw error;
      await wait(700);
      const again = await bridge.status();
      if (again.connectionCode) return again;
    }
  }
}

/** 이 앱을 내 계정에 연결한다. 준비 시간이 지났으면 한 번만 새로 준비해 다시 요청한다. */
async function link(bridge: Bridge, renew = true): Promise<void> {
  const pairing = await prepare(bridge);
  try {
    await pcCall("pc-question-devices/approve", { connectionCode: pairing.connectionCode });
  } catch (error) {
    if (!renew || errorCode(error) !== "PC_CONNECTION_CODE_INVALID") throw error;
    await bridge.disconnect();
    await link(bridge, false);
  }
}

type LocalAutomationPanelProps = {
  /** 연결이나 해제가 끝나 연결된 PC 목록이 바뀌었을 때 */
  onChanged?: () => void;
  /** 5대가 꽉 차 연결하지 못했을 때. 연결된 PC 목록이 같은 화면에 있으면 넘긴다. */
  onDeviceLimit?: () => void;
};

/** 앱 표식은 실행 준비 증거가 아니다. main의 현재 연결 상태를 별도로 조회한다. */
export function LocalAutomationPanel({ onChanged, onDeviceLimit }: LocalAutomationPanelProps) {
  const desktop = useIsDesktop();
  const auth = useAuth();
  const [state, setState] = useState<AutomationState | null>(null);
  const [unreadable, setUnreadable] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  // 서버는 연결을 받아들였지만 앱이 아직 확인하지 못한 동안. 앱은 서버 상태를 몇 초마다 확인한다.
  const [confirming, setConfirming] = useState(false);
  const [linkSeen, setLinkSeen] = useState(false);

  const linked = Boolean(state?.ownerId);
  // 연결 여부가 바뀐 때를 잡는다. 이 화면에서 해제한 것이 아닌데 연결이 사라졌으면(만료, 다른 화면에서 해제) 알린다.
  if (state && linked !== linkSeen) {
    setLinkSeen(linked);
    if (linked) {
      // 연결이 확인되면 그 전에 남아 있던 실패 안내를 지운다.
      setFailure(null);
      setNotice("");
    } else if (!busy) setNotice("연결이 만료되거나 해제됐어요. 다시 연결해 주세요.");
  }

  useEffect(() => {
    const bridge = window.jobisAutomation;
    if (!desktop || !bridge) return;
    let active = true;
    const refresh = () =>
      bridge
        .status()
        .then((value) => {
          if (active) {
            setUnreadable(false);
            setState(value);
          }
        })
        .catch(() => {
          if (active) setUnreadable(true);
        });
    void refresh();
    const timer = setInterval(() => void refresh(), confirming ? 1000 : 2000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [desktop, auth.user?.id, confirming]);

  useEffect(() => {
    const bridge = window.jobisAutomation;
    if (!confirming || !bridge) return;
    let active = true;
    const timer = setTimeout(() => {
      bridge
        .status()
        .then((value) => {
          if (!active) return;
          setState(value);
          if (!value.ownerId)
            setFailure({
              text: "연결을 요청했지만 앱에서 아직 확인하지 못했어요. 잠시 뒤에도 그대로면 다시 연결해 주세요.",
            });
        })
        .catch(() => undefined)
        .finally(() => {
          if (active) setConfirming(false);
        });
    }, 20000);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [confirming]);

  if (!desktop) return null;

  async function connect() {
    const bridge = window.jobisAutomation;
    if (!bridge) return;
    setBusy(true);
    setFailure(null);
    setNotice("");
    try {
      await link(bridge);
      setConfirming(true);
      onChanged?.();
    } catch (error) {
      const reason = connectFailure(error);
      setFailure(reason);
      if (reason.limit) onDeviceLimit?.();
    } finally {
      // 성공·실패와 관계없이 앱의 실제 상태를 다시 읽어 단추와 안내가 어긋나지 않게 한다.
      await bridge
        .status()
        .then(setState)
        .catch(() => undefined);
      setBusy(false);
    }
  }
  async function disconnect() {
    const bridge = window.jobisAutomation;
    if (!bridge) return;
    setBusy(true);
    setFailure(null);
    setNotice("");
    try {
      setState(await bridge.disconnect());
      setLinkSeen(false);
      setConfirming(false);
      setNotice("이 앱의 연결을 해제했어요. 이 PC에 저장된 채용 사이트 로그인 정보도 지웠어요.");
      onChanged?.();
    } catch (error) {
      const unreachable = ["NETWORK_ERROR", "PC_NETWORK_UNAVAILABLE"].includes(errorCode(error));
      setFailure({
        text: `연결을 해제하지 못했어요. ${unreachable ? pcUnreachableMessage() : "잠시 후 다시 시도해 주세요."}`,
      });
    } finally {
      setBusy(false);
    }
  }

  const awaiting = confirming && !linked;
  // 준비만 됐거나 한 번 실패한 뒤다. 연결된 것이 아니므로 해제가 아니라 다시 연결을 보여 준다.
  const retry = !linked && (Boolean(state?.connectionCode) || failure !== null);
  const canConnect =
    state !== null &&
    auth.status === "authenticated" &&
    !linked &&
    !awaiting &&
    ["disconnected", "pairing", "account_required", "offline"].includes(state.state);

  let status: string;
  let tone: "on" | "warn" | "off" = "off";
  if (!state) {
    status = unreadable
      ? "앱 연결 상태를 확인하지 못했어요. 앱을 다시 실행해 주세요."
      : "이 앱의 연결 상태를 확인하고 있어요.";
  } else if (linked) {
    if (state.state === "offline") {
      tone = "warn";
      status = "연결돼 있지만 서버와 통신이 끊겼어요. 자동으로 다시 시도해요.";
    } else if (state.state === "ready") {
      tone = "on";
      status = "연결됐어요.";
    } else {
      // 작업 진행이나 계정 확인처럼 앱이 알려 주는 안내는 그대로 보여 준다.
      tone = state.state === "account_required" ? "warn" : "on";
      status = state.message || "연결됐어요.";
    }
  } else if (["unavailable", "storage_error", "account_required"].includes(state.state)) {
    tone = "warn";
    status = state.message;
  } else if (awaiting) status = "연결을 확인하고 있어요.";
  else if (state.state === "starting") status = "이 앱의 연결 상태를 확인하고 있어요.";
  else {
    status = retry ? "아직 연결되지 않았어요." : "연결되지 않았어요.";
    if (state.state === "offline") status += " 서버와 통신이 끊겨 있어요.";
  }

  return (
    <section
      aria-label="이 앱의 자동화 연결"
      className="space-y-2.5 border-t border-[#f0f0ee] py-5 text-[13px]"
    >
      <h2 className="text-[15px] font-semibold">이 앱의 자동화 연결</h2>
      <p role="status" className="flex items-start gap-2">
        <i
          aria-hidden
          className={cn(
            "mt-[7px] size-[7px] shrink-0 rounded-full",
            tone === "on" ? "bg-[#2c9d82]" : tone === "warn" ? "bg-[#c98318]" : "bg-[#b5b6bb]",
          )}
        />
        <span>{status}</span>
      </p>
      {!state && !unreadable && (
        <p className="text-[#5c5e68]">
          연결 기능이 없는 이전 앱이라면 최신 버전을 내려받아 주세요.
        </p>
      )}
      {auth.status !== "authenticated" && (
        <p className="text-[#5c5e68]">Jobis 로그인 후 이 앱을 내 계정에 연결할 수 있어요.</p>
      )}
      {(canConnect || linked) && (
        <div className="flex flex-wrap gap-2">
          {canConnect && (
            <button
              disabled={busy}
              onClick={() => void connect()}
              className="inline-flex h-9 items-center rounded-md bg-[#1c1d22] px-4 text-[13px] font-semibold text-white hover:bg-[#33353d] disabled:bg-[#e4e4e0] disabled:text-[#8a8c95]"
            >
              {busy ? "연결하는 중…" : retry ? "다시 연결" : "이 앱을 내 계정에 연결"}
            </button>
          )}
          {/* 실제로 연결된 때만 해제를 보여 준다. 연결 준비만 된 상태는 10분 뒤 저절로 없어진다. */}
          {linked && (
            <button
              disabled={busy}
              onClick={() => void disconnect()}
              className="inline-flex h-9 items-center rounded-md border border-[#d8d8d4] px-3 text-[13px] font-semibold hover:bg-[#f6f6f4] disabled:opacity-40"
            >
              이 앱 연결 해제
            </button>
          )}
        </div>
      )}
      {failure && (
        <p role="alert" className="rounded-md bg-[#fbeeea] px-3.5 py-2 text-[#b0452f]">
          {failure.limit ? (
            <>
              연결된 PC가 {PC_DEVICE_MAX}대라 더 연결할 수 없어요.{" "}
              {onDeviceLimit ? (
                "아래 목록에서"
              ) : (
                <Link href="/pc-connect" className="font-semibold underline underline-offset-2">
                  PC 연결 화면에서
                </Link>
              )}{" "}
              쓰지 않는 PC를 해제한 뒤 다시 시도해 주세요.
            </>
          ) : (
            failure.text
          )}
        </p>
      )}
      {notice && !failure && (
        <p
          role="status"
          className="rounded-md border border-[#ececea] bg-[#f6f6f4] px-3.5 py-2 text-[#5c5e68]"
        >
          {notice}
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
