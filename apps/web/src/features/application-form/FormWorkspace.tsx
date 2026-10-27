"use client";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/features/auth/components/AuthProvider";
import {
  createWorkspace,
  readWorkspace,
  workspaceAction,
  encryptCommand,
  type Workspace,
  type BrowserSession,
  type BrowserScreen,
} from "./workspace-api";

const button = "rounded border border-primary/30 px-3 py-2 text-sm disabled:opacity-40";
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
  const [value, setValue] = useState<Workspace | null>(null),
    [session, setSession] = useState<BrowserSession | null>(null);
  const [screen, setScreen] = useState<BrowserScreen | null>(null),
    [input, setInput] = useState("");
  const [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [confirmed, setConfirmed] = useState(false);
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
      setMessage(e instanceof Error ? e.message : "연결에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  }
  async function refresh(app = value) {
    if (app) setScreen(await workspaceAction<BrowserScreen>(app.applicationId, "screen"));
  }
  async function open() {
    const app = value || (posting && position ? await createWorkspace(posting, position) : null);
    if (!app) throw new Error("공고의 직무에서 문항 확인을 시작해 주세요.");
    setValue(app);
    window.history.replaceState(
      null,
      "",
      `/application-forms/?id=${encodeURIComponent(app.applicationId)}`,
    );
    const s = await workspaceAction<BrowserSession>(app.applicationId, "open");
    setSession(s);
    setConfirmed(false);
    await refresh(app);
  }
  async function command(c: object) {
    if (!session || !value) return;
    setConfirmed(false);
    await workspaceAction(value.applicationId, "command", await encryptCommand(session, c));
    await refresh();
  }
  async function capture() {
    if (!value) return;
    const result = await workspaceAction<{
      status: string;
      stored: boolean;
      application?: Workspace;
    }>(value.applicationId, "capture", { currentPositionConfirmed: confirmed });
    if (result.stored && result.application) {
      setValue(await readWorkspace(value.applicationId));
      setMessage("현재 화면의 문항을 중앙 DB에 저장하고 다시 조회했습니다.");
    } else
      setMessage(
        result.status === "needs_auth"
          ? "로그인이 필요한 화면입니다. 로그인 후 다시 확인해 주세요."
          : "이 화면의 지원 양식을 읽지 못했습니다. 실제 문항이 표시된 단계에서 다시 시도해 주세요.",
      );
  }
  return (
    <main className="mx-auto max-w-6xl space-y-4 p-6">
      <h1 className="text-xl font-semibold">지원 페이지에서 문항 확인</h1>
      <p className="text-sm text-[#666]">
        지원 페이지에 직접 로그인하고 직무·조건을 선택한 뒤 현재 화면을 확인합니다. 다른 단계의
        문항은 따로 확인해야 합니다.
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
            원래 지원 페이지
          </a>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button className={button} disabled={busy} onClick={() => void run(open)}>
          지원 페이지 열기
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
        {session && (
          <button className={button} disabled={busy} onClick={() => void run(() => refresh())}>
            화면 새로고침
          </button>
        )}
        {value && (
          <button
            className={button}
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await workspaceAction(value.applicationId, "revoke");
                setSession(null);
                setScreen(null);
                setInput("");
                setConfirmed(false);
                setValue(await readWorkspace(value.applicationId));
                setMessage("연결과 저장된 로그인 정보를 삭제했습니다. 확인한 문항은 보관됩니다.");
              })
            }
          >
            연결 종료·로그인 정보 삭제
          </button>
        )}
      </div>
      {busy && <p role="status">처리 중입니다…</p>}
      {message && (
        <p role="status" className="rounded bg-accent p-3">
          {message}
        </p>
      )}
      {screen && session && (
        <section aria-label="채용 사이트 로그인 화면" className="space-y-3 rounded border p-3">
          <p className="text-xs text-[#777]">
            이 화면은 서버에서 열린 채용 사이트입니다. 로그인 정보는 실행기에 암호화 보관되며, 30일
            미사용 시 삭제됩니다. 연결 종료 버튼으로 즉시 삭제할 수 있습니다.
          </p>
          <p className="text-xs break-all">{screen.pageUrl}</p>
          {/* 스크린샷은 인증된 응답으로만 전달되며 파일·브라우저 저장소에 보관하지 않는다. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`data:image/jpeg;base64,${screen.image}`}
            alt="채용 사이트 원격 화면. 입력할 칸을 클릭하세요."
            width={screen.width}
            height={screen.height}
            className="w-full border"
            onClick={(e) => {
              if (busy) return;
              const r = e.currentTarget.getBoundingClientRect();
              void run(() =>
                command({
                  type: "click",
                  x: Math.floor(((e.clientX - r.left) * screen.width) / r.width),
                  y: Math.floor(((e.clientY - r.top) * screen.height) / r.height),
                }),
              );
            }}
          />
          <div className="flex flex-wrap gap-2">
            <label className="flex flex-1 items-center gap-2">
              선택한 칸에 입력
              <input
                aria-label="채용 사이트에 입력할 내용"
                type="password"
                autoComplete="off"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                className="min-w-0 flex-1 rounded border p-2"
              />
            </label>
            <button
              className={button}
              disabled={busy || !input}
              onClick={() => {
                const text = input;
                setInput("");
                void run(() => command({ type: "text", text }));
              }}
            >
              입력
            </button>
            {(
              [
                ["다음 칸", "Tab"],
                ["전체 선택", "Control+A"],
                ["지우기", "Backspace"],
                ["로그인 Enter", "Enter"],
                ["선택 아래", "ArrowDown"],
              ] as const
            ).map(([label, key]) => (
              <button
                key={key}
                className={button}
                disabled={busy}
                onClick={() => void run(() => command({ type: "key", key }))}
              >
                {label}
              </button>
            ))}
            <button
              className={button}
              disabled={busy}
              onClick={() => void run(() => command({ type: "scroll", dy: 600 }))}
            >
              화면 아래로
            </button>
            <button
              className={button}
              disabled={busy}
              onClick={() => void run(() => command({ type: "scroll", dy: -600 }))}
            >
              화면 위로
            </button>
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            로그인을 마쳤고, 현재 화면이 위 직무의 지원 양식임을 확인했습니다.
          </label>
          <button
            className={button}
            disabled={busy || !confirmed}
            onClick={() => void run(capture)}
          >
            현재 문항 확인·저장
          </button>
          <p className="text-xs text-[#777]">
            추가 본인 인증이나 지원하지 않는 로그인 방식에서는 진행이 멈출 수 있습니다. 답변
            작성·첨부·지원서 제출은 이 화면에서 제공하지 않습니다.
          </p>
        </section>
      )}
      {value?.observation && (
        <section className="space-y-3 rounded border p-4" aria-label="중앙 DB에 저장한 문항">
          <h2 className="font-semibold">저장한 현재 화면 문항·필드</h2>
          <p className="text-xs">관찰 시각: {value.observation.capture.observed_at}</p>
          <p className="text-sm text-[#777]">
            현재 단계만 확인한 결과입니다. 자소서 문항 여부·분량 계산 방식과 나머지 조건부 단계는
            추가 확인이 필요합니다.
          </p>
          {value.observation.capture.stages
            .flatMap((s) => s.fields)
            .map((f, i) => (
              <article key={`${f.control_ref}-${i}`} className="rounded bg-ivory p-3">
                <h3 className="font-medium">{f.label}</h3>
                {f.description && (
                  <p className="mt-1 text-sm whitespace-pre-wrap">{f.description}</p>
                )}
                <p className="mt-1 text-xs">
                  {f.control_type === "textarea" ? "서술 입력란" : "지원 양식 항목"}
                  {f.required === true ? " · 필수 표시 있음" : " · 필수 여부 미확인"}
                  {f.html_maxlength !== null
                    ? ` · 화면 입력 제한 ${f.html_maxlength} (사이트 계산 방식 확인 필요)`
                    : ""}
                </p>
              </article>
            ))}
        </section>
      )}
    </main>
  );
}
