"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { LgSectorQuestions } from "./LgSectorQuestions";
import { pcCall, pcDevices, pcJobMessage, activePcJob, type PcDevice, type PcJob } from "./pc-api";
import {
  createWorkspace,
  readWorkspace,
  workspaceAction,
  type Workspace,
  type LocalQuestionRequest,
} from "./workspace-api";

const button = "rounded border border-primary/30 px-3 py-2 text-sm disabled:opacity-40";
const subscribe = () => () => {};
const collectorAvailable = () => typeof window.jobisQuestionCollector === "function";
export function FormWorkspace() {
  const auth = useAuth();
  if (auth.status !== "authenticated" || !auth.user)
    return <p className="p-6">Jobis에 로그인한 뒤 문항 확인 기록을 이용해 주세요.</p>;
  return (
    <>
      <p className="mx-auto max-w-6xl px-6 pt-4 text-sm text-[#666]">
        {auth.user.nickname}님의 비공개 문항 확인 기록입니다.
      </p>
      <OwnedWorkspace key={auth.user.id} />
    </>
  );
}
function OwnedWorkspace() {
  const params = useSearchParams();
  const [value, setValue] = useState<Workspace | null>(null);
  const [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const connected = useSyncExternalStore(subscribe, collectorAvailable, () => false);
  const [devices, setDevices] = useState<PcDevice[]>([]);
  const [deviceId, setDeviceId] = useState("");
  const [job, setJob] = useState<PcJob | null>(null);
  const [sector, setSector] = useState("");
  const id = params.get("id"),
    posting = params.get("postingId"),
    position = params.get("positionId");
  useEffect(() => {
    let active = true;
    const request = id
      ? readWorkspace(id)
      : posting && position
        ? createWorkspace(posting, position)
        : null;
    if (request)
      request
        .then((v) => {
          if (active) setValue(v);
        })
        .catch((e) => {
          if (active) setMessage(e.message);
        });
    return () => {
      active = false;
    };
  }, [id, posting, position]);
  useEffect(() => {
    let active = true;
    const refresh = () =>
      pcDevices()
        .then((v) => {
          if (active) {
            setDevices(v);
            setDeviceId((prior) =>
              v.some((d) => d.deviceId === prior) ? prior : v[0]?.deviceId || "",
            );
          }
        })
        .catch(() => {});
    void refresh();
    const timer = setInterval(() => void refresh(), 10000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);
  const applicationId = value?.applicationId;
  useEffect(() => {
    if (!applicationId) return;
    let active = true;
    void pcCall<Partial<PcJob>>(`application-form-workspaces/${applicationId}/pc-jobs/latest`)
      .then((j) => {
        if (active && j.jobId) setJob((current) => current || (j as PcJob));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [applicationId]);
  const runningJobId = activePcJob(job) ? job?.jobId : undefined;
  useEffect(() => {
    if (!applicationId || !runningJobId) return;
    let active = true,
      polling = false;
    const poll = async () => {
      if (polling) return;
      polling = true;
      try {
        const next = await pcCall<PcJob>(
          `application-form-workspaces/${applicationId}/pc-jobs/${runningJobId}`,
        );
        if (!active) return;
        if (next.state === "succeeded") {
          const saved = await readWorkspace(applicationId);
          if (!active) return;
          setValue(saved);
          setSector("");
        }
        setJob(next);
        setMessage(pcJobMessage(next));
      } catch (e) {
        if (active) setMessage(e instanceof Error ? e.message : "PC 작업 상태를 확인해 주세요.");
      } finally {
        polling = false;
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), 2000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [applicationId, runningJobId]);
  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      await work();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "문항 확인에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  }
  async function collect(includeAuthenticated = false, forceRefresh = false) {
    const collector = window.jobisQuestionCollector;
    const app = value || (posting && position ? await createWorkspace(posting, position) : null);
    if (!app) throw new Error("공고의 직무에서 문항 확인을 시작해 주세요.");
    setValue(app);
    window.history.replaceState(
      null,
      "",
      `/application-forms/?id=${encodeURIComponent(app.applicationId)}`,
    );
    if (deviceId || !collector) {
      const queued = await pcCall<PcJob>(
        `application-form-workspaces/${app.applicationId}/pc-jobs`,
        { deviceId: deviceId || undefined, includeAuthenticated, forceRefresh },
      );
      if (queued.state === "cached") {
        setValue(await readWorkspace(app.applicationId));
        setJob(null);
        setMessage(pcJobMessage(queued));
        return;
      }
      setJob(queued);
      setMessage(pcJobMessage(queued));
      return;
    }
    const request = await workspaceAction<LocalQuestionRequest>(
      app.applicationId,
      "local-questions/requests",
    );
    setMessage(
      "모집 분야별 문항을 확인하고 있어요. LG 로그인 화면이 열리면 로그인만 해 주세요. 완료 후 수집을 자동으로 이어갑니다.",
    );
    const result = await collector!({
      requestId: request.requestId,
      applicationUrl: request.applicationUrl,
      includeAuthenticated,
    }).catch((error: unknown) => {
      const code = error instanceof Error ? error.message : "";
      if (code.includes("LOCAL_ACCOUNT_CHANGED_RESTART"))
        throw new Error("Jobis 계정이 바뀌었습니다. PC 연결 창을 닫고 다시 열어 주세요.");
      if (code.includes("LG_SECTORS_UNAVAILABLE"))
        throw new Error(
          "LG에서 이 공고의 모집 분야를 조회하지 못했습니다. 공고가 마감됐는지 확인해 주세요.",
        );
      throw new Error(
        "문항 조회를 마치지 못했습니다. PC 연결 창과 LG 접속 상태를 확인한 뒤 다시 시도해 주세요.",
      );
    });
    await workspaceAction(
      app.applicationId,
      `local-questions/requests/${request.requestId}/result`,
      result,
    );
    setValue(await readWorkspace(app.applicationId));
    setSector("");
    setMessage(
      result.sectors.some((s) => s.status === "needs_auth") ||
        (includeAuthenticated && result.formMetadata?.status === "needs_auth")
        ? "로그인을 완료하지 못했어요. 로그인 후 문항 확인을 다시 시작해 주세요."
        : "모집 분야별 조회 결과를 저장하고 다시 확인했어요.",
    );
  }
  const observation = value?.observation;
  const collection = observation && "collection" in observation ? observation.collection : null;
  return (
    <main className="mx-auto max-w-6xl space-y-4 p-6">
      <h1 className="text-xl font-semibold">LG 지원 문항 확인</h1>
      <p className="text-sm text-[#666]">
        저장된 문항을 먼저 보여 드립니다. 새 확인이 필요하면 PC에서 LG 모집 분야별 문항을 수집하며,
        로그인이 필요할 때만 LG 로그인 화면이 열려요.
      </p>
      {value && (
        <div className="rounded border p-3">
          <strong>{value.title}</strong>
          <p>{value.positionName}</p>
          <a
            href={value.applicationUrl}
            target="_blank"
            rel="noreferrer"
            className="text-sm underline"
          >
            LG 공고 원문
          </a>
        </div>
      )}
      {!connected && !devices.length && (
        <p className="rounded bg-accent p-3 text-sm">
          <a className="underline" href="/pc-connect/">
            PC 앱을 연결
          </a>
          하면 이 웹에서 문항 확인을 요청할 수 있어요. 저장된 결과는 앱 없이도 조회할 수 있습니다.
        </p>
      )}
      {devices.length > 0 && (
        <label className="block text-sm">
          수집할 PC{" "}
          <select
            className="ml-2 rounded border p-2"
            value={deviceId}
            onChange={(e) => setDeviceId(e.target.value)}
            disabled={activePcJob(job)}
          >
            {devices.map((d) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.label} · {d.deviceId.slice(0, 8)} · {d.online ? "온라인" : "오프라인"}
              </option>
            ))}
          </select>{" "}
          <a className="underline" href="/pc-connect/">
            연결 관리
          </a>
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          className={button}
          disabled={busy || activePcJob(job)}
          onClick={() => void run(collect)}
        >
          저장 문항 확인·필요 시 수집
        </button>
        <button
          className={button}
          disabled={busy || activePcJob(job)}
          onClick={() => void run(() => collect(true))}
        >
          로그인 후 분량까지 확인
        </button>
        {value && (
          <button
            className={button}
            disabled={busy}
            onClick={() =>
              void run(async () => {
                setValue(await readWorkspace(value.applicationId));
              })
            }
          >
            저장한 문항 조회
          </button>
        )}
        {value?.observation && (
          <button
            className={button}
            disabled={busy || activePcJob(job) || (!connected && !deviceId)}
            onClick={() => void run(() => collect(!!collection?.formMetadata, true))}
          >
            지원 사이트에서 새로 확인
          </button>
        )}
      </div>
      {activePcJob(job) && value && (
        <button
          className={button}
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await pcCall(
                `application-form-workspaces/${value.applicationId}/pc-jobs/${job!.jobId}/cancel`,
                {},
              );
              setJob({ ...job!, state: "cancelled" });
              setMessage("문항 확인 요청을 취소했습니다.");
            })
          }
        >
          요청 취소
        </button>
      )}
      {message && (
        <p role="status" className="rounded bg-accent p-3">
          {message}
        </p>
      )}
      {collection && (
        <section className="space-y-4 rounded border p-4" aria-label="중앙 DB에 저장한 LG 문항">
          <h2 className="font-semibold">모집 분야별 자기소개서 문항</h2>
          <p className="text-sm text-[#666]">
            이 계정의 공고·직무에 저장된 문항입니다. 조회만으로 다시 수집하지 않습니다. 최근 확인된
            같은 범위는 재사용하며, 5분이 지나거나 선택 조건이 바뀌면 새 확인이 필요합니다. 실제
            지원서 입력 전에는 현재 문항을 다시 대조합니다.
          </p>
          <p className="text-xs text-[#777]">
            확인 시각: {new Date(collection.observedAt).toLocaleString("ko-KR")}
          </p>
          <p className="text-sm text-[#666]">
            공식 모집 분야별 미리보기와 로그인 후 확보한 작성 양식입니다. 분량은 LG 응답에 명시된
            분야에만 표시합니다. 개인 조건에 따른 추가 문항·이후 단계·필수 여부는 미확인입니다.
          </p>
          <label className="block text-sm">
            모집 분야{" "}
            <select
              value={sector}
              onChange={(e) => setSector(e.target.value)}
              className="ml-2 max-w-full rounded border p-2"
            >
              <option value="">모든 분야</option>
              {collection.sectors.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.organization} · {s.job}
                </option>
              ))}
            </select>
          </label>
          {collection.sectors
            .filter((s) => !sector || s.id === sector)
            .map((s) => (
              <article key={s.id} className="space-y-3 rounded border p-3">
                <h3 className="font-medium">
                  {s.organization} · {s.job}
                </h3>
                <p className="text-xs text-[#777]">
                  {s.location} · LG 모집 분야 {s.id} 선택 시
                </p>
                <LgSectorQuestions sector={s} form={collection.formMetadata} />
              </article>
            ))}
        </section>
      )}
      {observation && "capture" in observation && (
        <section className="space-y-3 rounded border p-4">
          <h2 className="font-semibold">이전에 저장한 화면 관찰</h2>
          <p className="text-sm">현재 자동 확인 이전에 저장된 일부 화면의 기록입니다.</p>
          {observation.capture.stages
            .flatMap((s) => s.fields)
            .map((f, i) => (
              <p key={i} className="whitespace-pre-wrap">
                {f.label}
                {f.description ? `\n${f.description}` : ""}
              </p>
            ))}
        </section>
      )}
    </main>
  );
}
