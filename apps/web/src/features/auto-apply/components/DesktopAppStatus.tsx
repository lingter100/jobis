import { Monitor, MonitorDown } from "lucide-react";
import { DESKTOP_DOWNLOAD_URL } from "@/lib/desktop-release";
import { DesktopVersionStatus } from "./DesktopVersionStatus";

export function DesktopAppStatus({ isDesktop }: { isDesktop: boolean | null }) {
  return (
    <div
      aria-label="실행 환경"
      className="flex flex-wrap items-center gap-3 border-t border-[#f0f0ee] py-3"
    >
      <Monitor aria-hidden className="size-4 shrink-0 text-[#5c5e68]" />
      {isDesktop === true ? (
        <DesktopVersionStatus />
      ) : (
        <div className="min-w-0 flex-1 text-[13px]">
          <p role="status" className="font-semibold text-[#1c1d22]">
            {isDesktop === null ? "실행 환경 확인 중…" : "데스크톱 앱으로도 이용할 수 있어요"}
          </p>
          {isDesktop === false && (
            <p className="mt-0.5 text-xs text-[#8a8c95]">
              Windows 64비트 · 시험 버전 · 다운로드 후 실행
            </p>
          )}
        </div>
      )}
      {isDesktop === false && (
        <a
          href={DESKTOP_DOWNLOAD_URL}
          download
          className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-md border border-[#d8d8d4] px-3 text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4] sm:w-auto"
        >
          <MonitorDown aria-hidden className="size-4" />
          데스크톱 앱 다운로드
        </a>
      )}
    </div>
  );
}
