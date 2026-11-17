"use client";
import { useCallback, useEffect, useState } from "react";
import { PageHead } from "@/components/layout/PageHead";
import { LoginGate } from "@/features/application-status/components/LoginGate";
import { useAuth } from "@/features/auth/components/AuthProvider";
import {
  PC_DEVICE_MAX,
  pcCall,
  pcDeviceName,
  pcDevices,
  pcLastSeen,
  thisPcDeviceId,
  type PcDevice,
} from "./pc-api";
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
  // 목록을 한 번도 받지 못한 동안에는 "없음"이나 개수를 보여 주지 않는다.
  const [devices, setDevices] = useState<PcDevice[] | null>(null);
  // 목록을 받지 못한 이유와, 해제 같은 조작의 결과를 따로 보여 준다.
  const [listError, setListError] = useState("");
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // 꺼진 PC는 접어 둔다. 잃어버리거나 안 쓰는 PC를 끊을 수 있게 펼치면 연결 해제를 그대로 쓸 수 있다.
  const [showOffline, setShowOffline] = useState(false);
  // 지금 이 앱의 PC. 목록에서 "이 PC"로 표시한다.
  const [thisPc, setThisPc] = useState("");
  // 이름을 바꾸는 중인 PC와 입력 중인 이름.
  const [renaming, setRenaming] = useState<{ deviceId: string; label: string } | null>(null);
  // 연결 해제는 되돌릴 수 없어 한 번 더 확인한 뒤에만 보낸다. 확인을 기다리는 PC.
  const [revoking, setRevoking] = useState("");
  const online = (devices ?? []).filter((d) => d.online);
  const offline = (devices ?? []).filter((d) => !d.online);
  const refresh = useCallback(
    () =>
      pcDevices().then(
        async (v) => {
          setDevices(v);
          setListError("");
          setThisPc(await thisPcDeviceId());
        },
        (e) => setListError(e instanceof Error ? e.message : "연결된 PC를 확인하지 못했어요."),
      ),
    [],
  );
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 10000);
    return () => clearInterval(timer);
  }, [refresh]);
  async function action(work: () => Promise<unknown>, success: string) {
    setBusy(true);
    try {
      await work();
      setResult({ ok: true, text: success });
      await refresh();
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : "PC 연결을 확인해 주세요." });
    } finally {
      setBusy(false);
    }
  }
  const deviceRow = (d: PcDevice) => (
    <div
      key={d.deviceId}
      className="flex flex-wrap items-center justify-between gap-3 border-t border-[#f0f0ee] py-2.5"
    >
      {renaming?.deviceId === d.deviceId ? (
        <form
          className="flex min-w-0 flex-1 items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const label = renaming.label.trim();
            if (!label) return;
            void action(
              () => pcCall(`pc-question-devices/${d.deviceId}/label`, { label }),
              "PC 이름을 바꿨습니다.",
            ).then(() => setRenaming(null));
          }}
        >
          <input
            aria-label="PC 이름"
            autoFocus
            maxLength={64}
            value={renaming.label}
            onChange={(event) => setRenaming({ deviceId: d.deviceId, label: event.target.value })}
            className="h-8 min-w-0 flex-1 rounded-md border border-[#d8d8d4] px-2"
          />
          <button
            type="submit"
            disabled={busy || !renaming.label.trim()}
            className="inline-flex h-8 shrink-0 items-center rounded-md bg-[#1c1d22] px-3 text-[13px] font-semibold text-white disabled:opacity-40"
          >
            저장
          </button>
          <button
            type="button"
            onClick={() => setRenaming(null)}
            className="inline-flex h-8 shrink-0 items-center rounded-md border border-[#d8d8d4] px-3 text-[13px] font-medium text-[#3c3e47]"
          >
            취소
          </button>
        </form>
      ) : (
        <p className="min-w-0 font-semibold">
          {pcDeviceName(d, thisPc, devices ?? [])}
          <br />
          <span className="text-xs font-normal text-[#8a8c95]">
            {d.online ? "온라인" : `${pcLastSeen(d)} · 앱을 켜 주세요`}
          </span>
        </p>
      )}
      {renaming?.deviceId !== d.deviceId && (
        <button
          disabled={busy}
          className="ml-auto inline-flex h-8 shrink-0 items-center rounded-md border border-[#d8d8d4] px-3 text-[13px] font-medium text-[#3c3e47] hover:bg-[#f6f6f4] disabled:opacity-40"
          onClick={() => setRenaming({ deviceId: d.deviceId, label: d.label })}
        >
          이름 바꾸기
        </button>
      )}
      {revoking !== d.deviceId && (
        <button
          disabled={busy}
          className="inline-flex h-8 shrink-0 items-center rounded-md border border-[#d8d8d4] px-3 text-[13px] font-medium text-[#3c3e47] hover:bg-[#f6f6f4] disabled:opacity-40"
          onClick={() => setRevoking(d.deviceId)}
        >
          연결 해제
        </button>
      )}
      {revoking === d.deviceId && (
        <div className="w-full rounded-[7px] border border-[#ecd2c9] bg-[#fbeeea] p-3">
          <p className="text-[#7a2f1f]">
            이 PC의 연결을 해제합니다. 이 PC에서 진행 중인 문항 확인·자동 입력·임시 저장 작업도 함께
            끝나며 되돌릴 수 없습니다. 다시 쓰려면 PC 앱에서 새로 연결해야 합니다.
          </p>
          <div className="mt-2.5 flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void action(
                  () => pcCall(`pc-question-devices/${d.deviceId}/revoke`, {}),
                  "PC 연결을 해제했습니다. 이 PC에서 진행 중이던 작업도 함께 끝냈습니다.",
                ).then(() => setRevoking(""))
              }
              className="inline-flex h-8 flex-1 items-center justify-center rounded-md bg-[#b0452f] font-semibold text-white hover:bg-[#963a27] disabled:opacity-50"
            >
              {busy ? "해제하는 중" : "연결 해제"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setRevoking("")}
              className="inline-flex h-8 flex-1 items-center justify-center rounded-md border border-[#d8d8d4] bg-white font-semibold hover:bg-[#f6f6f4] disabled:opacity-50"
            >
              취소
            </button>
          </div>
        </div>
      )}
    </div>
  );
  return (
    <main className="flex min-h-dvh flex-1 flex-col bg-white text-[#1c1d22]">
      <PageHead title="PC 연결" />
      <div className="w-full max-w-[760px] space-y-4 px-5 pb-12 text-[13px]">
        <h2 className="pt-5 text-[15px] font-semibold">문항 확인용 PC 연결</h2>
        {/* 작업은 모두 PC 앱에서 한다(ADR-0162). 브라우저에서는 앱 다운로드만 안내하고, 연결 코드로 짝짓는 흐름은 두지 않는다. */}
        <DesktopAppStatus isDesktop={desktop} />
        {desktop && (
          <LocalAutomationPanel
            onChanged={() => void refresh()}
            // 5대가 꽉 차면 무엇을 해제할지 바로 보이도록 꺼진 PC도 펼친다.
            onDeviceLimit={() => setShowOffline(true)}
          />
        )}
        <section className="border-t border-[#f0f0ee] pt-5">
          <h2 className="mb-2 text-[13px] font-semibold text-[#5c5e68]">
            연결된 PC
            {devices && (
              <span className="ml-1.5 font-normal tabular-nums">
                {devices.length}/{PC_DEVICE_MAX}대
              </span>
            )}
          </h2>
          {result && (
            <p
              role={result.ok ? "status" : "alert"}
              className={
                result.ok
                  ? "mb-2 rounded-md border border-[#ececea] bg-[#f6f6f4] px-3.5 py-2 text-[#5c5e68]"
                  : "mb-2 rounded-md bg-[#fbeeea] px-3.5 py-2 text-[#b0452f]"
              }
            >
              {result.text}
            </p>
          )}
          {listError && (
            <p role="alert" className="mb-2 rounded-md bg-[#fbeeea] px-3.5 py-2 text-[#b0452f]">
              {listError}
            </p>
          )}
          {!devices && !listError && (
            <p role="status" className="text-[#5c5e68]">
              연결된 PC를 확인하고 있어요.
            </p>
          )}
          {devices?.length === 0 && (
            <p className="text-[#5c5e68]">
              연결된 PC가 없습니다. PC 앱에서 ‘이 앱을 내 계정에 연결’을 눌러 주세요.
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
          수집 요청은 대기합니다.
        </p>
      </div>
    </main>
  );
}
