import { Monitor, MonitorDown } from "lucide-react";

export function DesktopAppStatus({ isDesktop }: { isDesktop: boolean | null }) {
  return (
    <div
      aria-label="실행 환경"
      className="flex flex-wrap items-center gap-3 rounded-lg border border-primary/30 bg-accent px-4 py-3"
    >
      <Monitor aria-hidden className="size-5 shrink-0 text-primary" />
      <div className="min-w-0 flex-1 text-sm">
        <p role="status" className="font-semibold text-[#333]">
          {isDesktop === null
            ? "실행 환경 확인 중…"
            : isDesktop
              ? "현재 데스크톱 앱입니다"
              : "데스크톱 앱으로도 이용할 수 있어요"}
        </p>
        {isDesktop === false && (
          <p className="mt-0.5 text-[#555]">Windows 64비트 · 시험 버전 · 다운로드 후 실행</p>
        )}
      </div>
      {isDesktop === false && (
        <a
          href="https://k15b103.p.ssafy.io:28443/downloads/Jobis-Web-Preview-x64.exe"
          download
          className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-primary px-4 py-2.5 text-sm font-semibold text-white sm:w-auto"
        >
          <MonitorDown aria-hidden className="size-4" />
          데스크톱 앱 다운로드
        </a>
      )}
    </div>
  );
}
