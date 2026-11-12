"use client";

import { useEffect, useState } from "react";
import { Download, RefreshCw } from "lucide-react";
import { useDesktopVersion } from "@/lib/desktop";
import {
  compareVersions,
  DESKTOP_RELEASE_URL,
  parseDesktopRelease,
  type DesktopRelease,
} from "@/lib/desktop-release";

type State =
  | { status: "checking" | "error" }
  | { status: "current" | "outdated" | "ahead"; release: DesktopRelease };

export function DesktopVersionStatus() {
  const version = useDesktopVersion();
  const [attempt, setAttempt] = useState(0);
  return (
    <VersionCheck
      key={`${version}:${attempt}`}
      version={version}
      onRetry={() => setAttempt((value) => value + 1)}
    />
  );
}

function VersionCheck({ version, onRetry }: { version: string | null; onRetry: () => void }) {
  const [state, setState] = useState<State>({ status: "checking" });
  useEffect(() => {
    const controller = new AbortController();
    let disposed = false;
    const timeout = setTimeout(() => controller.abort(), 8000);
    async function check() {
      try {
        if (!version) throw new Error("MISSING_VERSION");
        compareVersions(version, version);
        const response = await fetch(DESKTOP_RELEASE_URL, {
          cache: "no-store",
          credentials: "omit",
          redirect: "error",
          signal: controller.signal,
        });
        if (!response.ok || !response.headers.get("content-type")?.includes("application/json"))
          throw new Error("RELEASE_UNAVAILABLE");
        const release = parseDesktopRelease(await response.json());
        const comparison = compareVersions(version, release.version);
        if (!disposed)
          setState({
            status: comparison === 0 ? "current" : comparison < 0 ? "outdated" : "ahead",
            release,
          });
      } catch {
        if (!disposed) setState({ status: "error" });
      } finally {
        clearTimeout(timeout);
      }
    }
    void check();
    return () => {
      disposed = true;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [version]);

  const messages = {
    checking: "최신 버전을 확인하고 있습니다",
    current: "최신 버전입니다",
    outdated: "최신 버전이 아닙니다",
    ahead: "서버 배포 버전보다 새로운 앱입니다",
    error: "버전을 확인할 수 없습니다",
  };
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3 text-[13px]">
      <div className="min-w-0 flex-1 basis-60">
        <p role="status" className="font-semibold text-[#1c1d22]">
          {messages[state.status]}
        </p>
        <p className="mt-0.5 text-xs break-words text-[#8a8c95]">
          현재 버전: {version || "확인 불가"}
          {"release" in state && ` · 최신 버전: ${state.release.version}`}
        </p>
        {state.status === "error" && (
          <p className="mt-1 text-xs text-[#5c5e68]">인터넷 연결을 확인한 뒤 다시 시도해 주세요.</p>
        )}
        {state.status === "outdated" && (
          <p className="mt-1 text-xs text-[#5c5e68]">
            다운로드 후 현재 앱을 종료하고 새 파일을 실행해 주세요.
          </p>
        )}
      </div>
      {state.status === "outdated" && (
        <a
          href={state.release.downloadUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-md bg-[#1c1d22] px-4 text-[13px] font-semibold text-white hover:bg-[#33353d] sm:w-auto"
        >
          <Download aria-hidden className="size-4" />
          최신 버전 다운로드
        </a>
      )}
      {state.status !== "checking" && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#d8d8d4] px-3 text-[13px] font-medium text-[#3c3e47] hover:bg-[#f6f6f4]"
        >
          <RefreshCw aria-hidden className="size-3.5" />
          다시 확인
        </button>
      )}
    </div>
  );
}
