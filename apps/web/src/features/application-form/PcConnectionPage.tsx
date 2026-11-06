"use client";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { pcCall, pcDevices, type PcDevice } from "./pc-api";
import { LocalAutomationPanel } from "@/features/auto-apply/components/LocalAutomationPanel";
export function PcConnectionPage() {
  const auth = useAuth();
  if (auth.status !== "authenticated" || !auth.user)
    return <p className="p-6">Jobis 로그인 후 이 화면에서 PC를 연결해 주세요.</p>;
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
    <main className="mx-auto max-w-3xl space-y-5 p-6">
      <h1 className="text-2xl font-semibold">문항 확인용 PC 연결</h1>
      <LocalAutomationPanel />
      <p>
        Jobis PC 앱에 표시된 연결 코드를 확인해 주세요. 연결하면 웹의 문항 확인 요청을 이 PC가
        처리합니다.
      </p>
      <label className="block">
        PC 연결 코드{" "}
        <input
          className="ml-3 rounded border p-2 font-mono"
          maxLength={10}
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
          autoComplete="off"
        />
      </label>
      <button
        className="rounded bg-primary px-4 py-2 text-white disabled:opacity-40"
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
        <p role="status" className="rounded bg-accent p-3">
          {message}
        </p>
      )}
      <section className="space-y-3">
        <h2 className="font-semibold">연결된 PC</h2>
        {!devices.length && <p>연결된 PC가 없습니다. PC 앱에서 ‘이 PC 연결하기’를 눌러 주세요.</p>}
        {devices.map((d) => (
          <div
            key={d.deviceId}
            className="flex items-center justify-between gap-3 rounded border p-3"
          >
            <p>
              {d.label} · {d.deviceId.slice(0, 8)}
              <br />
              <span className="text-sm">{d.online ? "온라인" : "오프라인 · 앱을 켜 주세요"}</span>
            </p>
            <button
              disabled={busy}
              className="rounded border px-3 py-2"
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
      <p className="text-sm text-[#666]">
        채용 사이트 로그인 정보는 PC에 보호 보관합니다. 연결은 30일 후 만료되며, 앱이 꺼져 있으면
        수집 요청은 대기합니다. 현재 문항 자동 수집 대상은 LG Careers입니다.
      </p>
    </main>
  );
}
