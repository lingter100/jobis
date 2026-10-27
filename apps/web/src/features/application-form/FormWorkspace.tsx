"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/features/auth/components/AuthProvider";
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
  const [sector, setSector] = useState("");
  const id = params.get("id"),
    posting = params.get("postingId"),
    position = params.get("positionId");
  useEffect(() => {
    let active = true;
    if (id)
      readWorkspace(id)
        .then((v) => {
          if (active) setValue(v);
        })
        .catch((e) => {
          if (active) setMessage(e.message);
        });
    return () => {
      active = false;
    };
  }, [id]);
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
  async function collect() {
    const collector = window.jobisQuestionCollector;
    if (!collector) throw new Error("PC 연결 창에서 이 공고를 열어 주세요.");
    const app = value || (posting && position ? await createWorkspace(posting, position) : null);
    if (!app) throw new Error("공고의 직무에서 문항 확인을 시작해 주세요.");
    setValue(app);
    window.history.replaceState(
      null,
      "",
      `/application-forms/?id=${encodeURIComponent(app.applicationId)}`,
    );
    const request = await workspaceAction<LocalQuestionRequest>(
      app.applicationId,
      "local-questions/requests",
    );
    setMessage(
      "모집 분야별 문항을 확인하고 있어요. LG 로그인 화면이 열리면 로그인만 해 주세요. 완료 후 수집을 자동으로 이어갑니다.",
    );
    const result = await collector({
      requestId: request.requestId,
      applicationUrl: request.applicationUrl,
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
      result.sectors.some((s) => s.status === "needs_auth")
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
        PC에서 LG 모집 분야별 문항을 자동으로 확인합니다. 로그인이 필요할 때만 LG 로그인 화면이
        열려요.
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
      {!connected && (
        <p className="rounded bg-accent p-3 text-sm">
          새 문항 확인은 PC 연결 창에서 사용할 수 있어요. 저장된 결과는 이 웹에서도 조회할 수
          있습니다.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button className={button} disabled={busy || !connected} onClick={() => void run(collect)}>
          문항 자동 확인·저장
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
      </div>
      {message && (
        <p role="status" className="rounded bg-accent p-3">
          {message}
        </p>
      )}
      {collection && (
        <section className="space-y-4 rounded border p-4" aria-label="중앙 DB에 저장한 LG 문항">
          <h2 className="font-semibold">모집 분야별 자기소개서 문항</h2>
          <p className="text-xs text-[#777]">
            확인 시각: {new Date(collection.observedAt).toLocaleString("ko-KR")}
          </p>
          <p className="text-sm text-[#666]">
            LG가 제공한 분야별 미리보기입니다. 개인 조건에 따른 추가 문항, 이후 단계, 필수 여부와
            분량 제한은 아직 확인되지 않았습니다.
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
                {s.status === "observed" ? (
                  s.questions.map((q) => (
                    <div key={q.order} className="rounded bg-ivory p-3">
                      <p className="whitespace-pre-wrap">
                        {q.order}. {q.text}
                      </p>
                    </div>
                  ))
                ) : s.status === "unparsed" ? (
                  <>
                    <p className="text-sm">문항 구분을 확인해야 하는 미리보기입니다.</p>
                    <p className="whitespace-pre-wrap">{s.previewText}</p>
                  </>
                ) : (
                  <p className="text-sm">
                    {s.status === "needs_auth"
                      ? "LG 로그인이 필요합니다."
                      : s.status === "unavailable"
                        ? "LG에서 문항 미리보기를 제공하지 않았습니다. 문항이 없다는 뜻은 아닙니다."
                        : "이 분야의 문항을 확인하지 못했습니다. 다시 조회해 주세요."}
                  </p>
                )}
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
