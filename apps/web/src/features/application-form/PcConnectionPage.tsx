"use client";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { PageHead } from "@/components/layout/PageHead";
import { LoginGate } from "@/features/application-status/components/LoginGate";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { pcCall, pcDevices, type PcDevice } from "./pc-api";
import { LocalAutomationPanel } from "@/features/auto-apply/components/LocalAutomationPanel";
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
  const params = useSearchParams();
  const [code, setCode] = useState((params.get("code") || "").toUpperCase());
  const [devices, setDevices] = useState<PcDevice[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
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
  return (
    <main className="flex min-h-dvh flex-1 flex-col bg-white text-[#1c1d22]">
      <PageHead title="PC 연결" />
      <div className="w-full max-w-[760px] space-y-4 px-5 pb-12 text-[13px]">
        <h2 className="pt-5 text-[15px] font-semibold">문항 확인용 PC 연결</h2>
        <LocalAutomationPanel />
        <p className="leading-[1.6] text-[#5c5e68]">
          Jobis PC 앱에 표시된 연결 코드를 확인해 주세요. 연결하면 웹의 문항 확인 요청을 이 PC가
          처리합니다.
        </p>
        <label className="block text-[#5c5e68]">
          PC 연결 코드{" "}
          <input
            className="ml-3 h-9 w-44 rounded-md border border-[#e2e2de] bg-white px-3 font-mono text-[13px] tracking-[0.08em] text-[#1c1d22] outline-none hover:border-[#c9c9c4] focus:border-[#1c1d22]"
            maxLength={10}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
            autoComplete="off"
          />
        </label>
        <button
          className="inline-flex h-9 items-center rounded-md bg-[#1c1d22] px-4 text-[13px] font-semibold text-white hover:bg-[#33353d] disabled:bg-[#e4e4e0] disabled:text-[#8a8c95]"
          disabled={busy || !/^[A-Z0-9]{10}$/.test(code)}
          onClick={() =>
            void action(
              () => pcCall("pc-question-devices/approve", { connectionCode: code }),
              "PC를 연결했습니다. 공고의 문항 확인 화면에서 요청할 수 있어요.",
            )
          }
        >
          내 계정에 이 PC 연결
        </button>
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
          {devices.map((d) => (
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
          ))}
        </section>
        <p className="text-xs leading-5 text-[#8a8c95]">
          채용 사이트 로그인 정보는 PC에 보호 보관합니다. 연결은 30일 후 만료되며, 앱이 꺼져 있으면
          수집 요청은 대기합니다. 현재 문항 자동 수집 대상은 LG Careers입니다.
        </p>
      </div>
    </main>
  );
}
