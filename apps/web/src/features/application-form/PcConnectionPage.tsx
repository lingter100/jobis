"use client";
import { useEffect, useState } from "react";
import { PageHead } from "@/components/layout/PageHead";
import { LoginGate } from "@/features/application-status/components/LoginGate";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { pcCall, pcDevices, type PcDevice } from "./pc-api";
import { LocalAutomationPanel } from "@/features/auto-apply/components/LocalAutomationPanel";
import { DesktopAppStatus } from "@/features/auto-apply/components/DesktopAppStatus";
import { useIsDesktop } from "@/lib/desktop";
export function PcConnectionPage() {
  const auth = useAuth();
  if (auth.status !== "authenticated" || !auth.user)
    return (
      <LoginGate title="PC 연결">
        이 PC가 채용 사이트의 문항을 읽고 지원서를 대신 입력합니다. 로그인하면 이 PC를 내 계정에
        연결할 수 있어요.
      </LoginGate>
    );
  return <Connection key={auth.user.id} />;
}
function Connection() {
  const desktop = useIsDesktop();
  const [devices, setDevices] = useState<PcDevice[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  // 꺼진 PC는 접어 둔다. 잃어버리거나 안 쓰는 PC를 끊을 수 있게 펼치면 연결 해제를 그대로 쓸 수 있다.
  const [showOffline, setShowOffline] = useState(false);
  const online = devices.filter((d) => d.online);
  const offline = devices.filter((d) => !d.online);
  useEffect(() => {
    let active = true;
    const refresh = () =>
      pcDevices()
        .then((v) => {
          if (active) setDevices(v);
        })
        .catch((e) => {
          if (active) setMessage(e.message);
        });
    void refresh();
    const timer = setInterval(() => void refresh(), 10000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);
  async function action(work: () => Promise<unknown>, success: string) {
    setBusy(true);
    try {
      await work();
      setMessage(success);
      setDevices(await pcDevices());
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "PC 연결을 확인해 주세요.");
    } finally {
      setBusy(false);
    }
  }
  const deviceRow = (d: PcDevice) => (
    <div
      key={d.deviceId}
      className="flex items-center justify-between gap-3 border-t border-[#f0f0ee] py-2.5"
    >
      <p className="font-semibold">
        {d.label} · {d.deviceId.slice(0, 8)}
        <br />
        <span className="text-xs font-normal text-[#8a8c95]">
          {d.online ? "온라인" : "오프라인 · 앱을 켜 주세요"}
        </span>
      </p>
      <button
        disabled={busy}
        className="inline-flex h-8 shrink-0 items-center rounded-md border border-[#d8d8d4] px-3 text-[13px] font-medium text-[#3c3e47] hover:bg-[#f6f6f4] disabled:opacity-40"
        onClick={() =>
          void action(
            () => pcCall(`pc-question-devices/${d.deviceId}/revoke`, {}),
            "PC 연결을 해제했습니다. 진행 중인 요청도 취소됩니다.",
          )
        }
      >
        연결 해제
      </button>
    </div>
  );
  return (
    <main className="flex min-h-dvh flex-1 flex-col bg-white text-[#1c1d22]">
      <PageHead title="PC 연결" />
      <div className="w-full max-w-[760px] space-y-4 px-5 pb-12 text-[13px]">
        <h2 className="pt-5 text-[15px] font-semibold">문항 확인용 PC 연결</h2>
        {/* 작업은 모두 PC 앱에서 한다(ADR-0162). 브라우저에서는 앱 다운로드만 안내하고, 연결 코드로 짝짓는 흐름은 두지 않는다. */}
        <DesktopAppStatus isDesktop={desktop} />
        {desktop && <LocalAutomationPanel />}
        {message && (
          <p
            role="status"
            className="rounded-md border border-[#ececea] bg-[#f6f6f4] px-3.5 py-2 text-[#5c5e68]"
          >
            {message}
          </p>
        )}
        <section className="border-t border-[#f0f0ee] pt-5">
          <h2 className="mb-2 text-[13px] font-semibold text-[#5c5e68]">연결된 PC</h2>
          {!devices.length && (
            <p className="text-[#5c5e68]">
              연결된 PC가 없습니다. PC 앱에서 ‘이 PC 연결하기’를 눌러 주세요.
            </p>
          )}
          {online.map((d) => deviceRow(d))}
          {offline.length > 0 && (
            <button
              type="button"
              aria-expanded={showOffline}
              onClick={() => setShowOffline((v) => !v)}
              className="mt-1 flex w-full items-center justify-between border-t border-[#f0f0ee] py-2.5 text-left text-[13px] text-[#5c5e68] hover:text-[#1c1d22]"
            >
              <span>
                꺼진 PC {offline.length}대 {showOffline ? "접기" : "보기"}
              </span>
              <span aria-hidden>{showOffline ? "▴" : "▾"}</span>
            </button>
          )}
          {showOffline && offline.map((d) => deviceRow(d))}
        </section>
        <p className="text-xs leading-5 text-[#8a8c95]">
          채용 사이트 로그인 정보는 PC에 보호 보관합니다. 연결은 30일 후 만료되며, 앱이 꺼져 있으면
          수집 요청은 대기합니다. 현재 문항 자동 수집 대상은 LG Careers입니다.
        </p>
      </div>
    </main>
  );
}
