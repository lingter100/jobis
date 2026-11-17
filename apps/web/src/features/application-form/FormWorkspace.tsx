"use client";
import { PageHead } from "@/components/layout/PageHead";
import { LoginGate } from "@/features/application-status/components/LoginGate";
import { desktopHoldsUnsavedForm, HELD_FORM_MESSAGE } from "@/lib/desktop";
import { useEffect, useImperativeHandle, useState, useSyncExternalStore, type Ref } from "react";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { LgSectorQuestions } from "./LgSectorQuestions";
import { GenericQuestionResults } from "./GenericQuestionResults";
import { AutomationWorkPreview } from "@/features/auto-apply/components/AutomationWorkPreview";
import {
  pcCall,
  pcDevices,
  pcJobMessage,
  activePcJob,
  pcDeviceName,
  pcLastSeen,
  preferredPc,
  thisPcDeviceId,
  type PcDevice,
  type PcJob,
} from "./pc-api";
import {
  createWorkspace,
  readWorkspace,
  workspaceAction,
  type Workspace,
  type LocalQuestionRequest,
} from "./workspace-api";
import { formatDateTime } from "@/lib/date";

const button =
  "inline-flex min-h-9 items-center rounded-md border border-[#d8d8d4] px-3 py-1.5 text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4] disabled:opacity-40";
const primaryButton =
  "inline-flex min-h-9 items-center rounded-md bg-[#1c1d22] px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-[#33353d] disabled:bg-[#e4e4e0] disabled:text-[#8a8c95]";
const select =
  "h-9 max-w-full rounded-md border border-[#e2e2de] bg-white px-2 text-[13px] text-[#1c1d22] outline-none hover:border-[#c9c9c4] focus:border-[#1c1d22] disabled:bg-[#f6f6f4]";
const notice =
  "rounded-md border border-[#ececea] bg-[#f6f6f4] px-3.5 py-2 text-[13px] text-[#5c5e68]";
const link = "underline decoration-[#b5b6bb] underline-offset-[3px] hover:text-[#0e7596]";
const body = "text-[13px] leading-[1.6] text-[#5c5e68]";
const meta = "text-xs text-[#8a8c95]";
const subscribe = () => () => {};
const collectorAvailable = () => typeof window.jobisQuestionCollector === "function";
type QuestionChoice = { question: string; maxLength: number; requiresConfirmation?: boolean };
type WorkspaceProps = {
  postingId?: string;
  positionId?: string;
  embedded?: boolean;
  onUseQuestion?: (question: QuestionChoice) => void;
  ref?: Ref<{ start: () => void }>;
};
/** 공고 상세·자소서 편집기도 같은 중앙 문항과 PC 작업을 사용한다. */
export function PositionQuestionPanel(props: WorkspaceProps) {
  const auth = useAuth();
  if (auth.status !== "authenticated" || !auth.user)
    return (
      <p className="p-4 text-[13px] text-[#5c5e68]">
        Jobis에 로그인한 뒤 저장 문항을 조회하거나 새로 가져올 수 있어요.
      </p>
    );
  return (
    <OwnedWorkspace
      {...props}
      embedded
      key={`${auth.user.id}:${props.postingId}:${props.positionId}`}
    />
  );
}
export function FormWorkspace() {
  const auth = useAuth();
  if (auth.status !== "authenticated" || !auth.user)
    return (
      <LoginGate title="문항 확인" demo="jobs-import">
        지원서 페이지에서 실제 문항과 글자 수 제한을 찾아 둡니다. 로그인하면 확인한 문항이 기록으로
        남아요.
      </LoginGate>
    );
  return (
    <div className="flex min-h-dvh flex-1 flex-col bg-white text-[#1c1d22]">
      <PageHead title="문항 확인" />
      <p className="px-5 pt-4 text-xs text-[#8a8c95]">
        {auth.user.nickname}님의 비공개 문항 확인 기록입니다.
      </p>
      <OwnedWorkspace key={auth.user.id} />
    </div>
  );
}
function OwnedWorkspace({
  postingId,
  positionId,
  embedded = false,
  onUseQuestion,
  ref,
}: WorkspaceProps) {
  const params = useSearchParams();
  const [value, setValue] = useState<Workspace | null>(null);
  const [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const connected = useSyncExternalStore(subscribe, collectorAvailable, () => false);
  const [devices, setDevices] = useState<PcDevice[]>([]);
  const [deviceId, setDeviceId] = useState("");
  const [thisPc, setThisPc] = useState("");
  const [job, setJob] = useState<PcJob | null>(null);
  const [sector, setSector] = useState("");
  const id = embedded ? null : params.get("id"),
    posting = postingId || params.get("postingId"),
    position = positionId || params.get("positionId");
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
            void thisPcDeviceId().then((mine) => {
              if (!active) return;
              setThisPc(mine);
              setDeviceId((prior) =>
                v.some((d) => d.deviceId === prior)
                  ? prior
                  : (preferredPc(v, mine)?.deviceId ?? v[0]?.deviceId ?? ""),
              );
            });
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
    // 앱이 미저장 지원서 화면을 보관하는 동안에는 새 작업을 받지 않는다. 대기만 하다 끝나지 않게 먼저 알린다.
    if (await desktopHoldsUnsavedForm()) throw new Error(HELD_FORM_MESSAGE);
    const collector = window.jobisQuestionCollector;
    const app = value || (posting && position ? await createWorkspace(posting, position) : null);
    if (!app) throw new Error("공고의 직무에서 문항 확인을 시작해 주세요.");
    setValue(app);
    if (!embedded)
      window.history.replaceState(
        null,
        "",
        `/application-forms/?id=${encodeURIComponent(app.applicationId)}`,
      );
    if (deviceId || !collector || new URL(app.applicationUrl).hostname !== "careers.lg.com") {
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
  useImperativeHandle(ref, () => ({ start: () => void run(() => collect()) }));
  const observation = value?.observation;
  const collection =
    observation && "collection" in observation && "sectors" in observation.collection
      ? observation.collection
      : null;
  const genericCollection =
    observation && "collection" in observation && "pages" in observation.collection
      ? observation.collection
      : null;
  const lgTarget =
    value?.applicationUrl && new URL(value.applicationUrl).hostname === "careers.lg.com";
  const Container = embedded ? "section" : "main";
  return (
    <Container
      className={
        embedded
          ? "space-y-3 rounded-md border border-[#ececea] bg-white p-4 text-[13px]"
          : "w-full max-w-[760px] space-y-4 px-5 pt-3 pb-12 text-[13px]"
      }
    >
      <h2 className="text-[15px] font-semibold">실제 지원 문항 확인</h2>
      <p className={body}>
        저장된 문항을 먼저 보여 드립니다. 새 확인이 필요하면 PC 앱이 지원 페이지를 읽고 AI가 문항을
        찾아 저장합니다. 로그인이 필요할 때만 해당 채용 사이트의 로그인 화면이 열려요.
      </p>
      {value && (
        <div className="border-y border-[#f0f0ee] py-3">
          <strong className="font-semibold">{value.title}</strong>
          <p className="text-[#5c5e68]">{value.positionName}</p>
          <a
            href={value.applicationUrl}
            target="_blank"
            rel="noreferrer"
            className={`mt-1 inline-block font-semibold ${link}`}
          >
            지원 페이지 원문
          </a>
        </div>
      )}
      {!connected && !devices.length && (
        <p className={notice}>
          <a className={`font-semibold text-[#1c1d22] ${link}`} href="/pc-connect/">
            PC 앱을 연결
          </a>
          하면 이 웹에서 문항 확인을 요청할 수 있어요. 저장된 결과는 앱 없이도 조회할 수 있습니다.
        </p>
      )}
      {devices.length > 0 && (
        <label className="block text-[#5c5e68]">
          수집할 PC{" "}
          <select
            className={`ml-2 ${select}`}
            value={deviceId}
            onChange={(e) => setDeviceId(e.target.value)}
            disabled={activePcJob(job)}
          >
            {devices.map((d) => (
              <option key={d.deviceId} value={d.deviceId}>
                {pcDeviceName(d, thisPc, devices)} · {pcLastSeen(d)}
              </option>
            ))}
          </select>{" "}
          <a className={`ml-1 ${link}`} href="/pc-connect/">
            연결 관리
          </a>
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          className={embedded ? button : primaryButton}
          disabled={busy || activePcJob(job)}
          onClick={() => void run(collect)}
        >
          저장 문항 확인·필요 시 수집
        </button>
        {lgTarget && (
          <button
            className={button}
            disabled={busy || activePcJob(job)}
            onClick={() => void run(() => collect(true))}
          >
            로그인 후 분량까지 확인
          </button>
        )}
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
        <p role="status" className={notice}>
          {message}
        </p>
      )}
      <AutomationWorkPreview jobId={job?.jobId} />
      {genericCollection && (
        <GenericQuestionResults collection={genericCollection} onUseQuestion={onUseQuestion} />
      )}
      {collection && (
        <section
          className="space-y-3 border-t border-[#f0f0ee] pt-5"
          aria-label="중앙 DB에 저장한 LG 문항"
        >
          <h2 className="text-[15px] font-semibold">모집 분야별 자기소개서 문항</h2>
          <p className={body}>
            이 계정의 공고·직무에 저장된 문항입니다. 조회만으로 다시 수집하지 않습니다. 최근 확인된
            같은 범위는 재사용하며, 5분이 지나거나 선택 조건이 바뀌면 새 확인이 필요합니다. 실제
            지원서 입력 전에는 현재 문항을 다시 대조합니다.
          </p>
          <p className={meta}>확인 시각: {formatDateTime(collection.observedAt)}</p>
          <p className={body}>
            공식 모집 분야별 미리보기와 로그인 후 확보한 작성 양식입니다. 분량은 LG 응답에 명시된
            분야에만 표시합니다. 개인 조건에 따른 추가 문항·이후 단계·필수 여부는 미확인입니다.
          </p>
          <label className="block text-[#5c5e68]">
            모집 분야{" "}
            <select
              value={sector}
              onChange={(e) => setSector(e.target.value)}
              className={`ml-2 ${select}`}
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
              <article key={s.id} className="space-y-2.5 border-t border-[#f0f0ee] pt-4">
                <h3 className="text-[13px] font-semibold">
                  {s.organization} · {s.job}
                </h3>
                <p className={meta}>
                  {s.location} · LG 모집 분야 {s.id} 선택 시
                </p>
                <LgSectorQuestions sector={s} form={collection.formMetadata} />
                {onUseQuestion &&
                  s.status === "observed" &&
                  s.questions.map((q) => (
                    <button
                      key={q.order}
                      className={button}
                      type="button"
                      onClick={() => onUseQuestion({ question: q.text, maxLength: 0 })}
                    >
                      {q.order}번 문항을 편집기에 사용
                    </button>
                  ))}
              </article>
            ))}
        </section>
      )}
      {observation && "capture" in observation && (
        <section className="space-y-3 border-t border-[#f0f0ee] pt-5">
          <h2 className="text-[15px] font-semibold">이전에 저장한 화면 관찰</h2>
          <p className={body}>현재 자동 확인 이전에 저장된 일부 화면의 기록입니다.</p>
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
    </Container>
  );
}
