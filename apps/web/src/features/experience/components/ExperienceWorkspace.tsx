"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BookOpen, Plus, Save, Trash2 } from "lucide-react";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { experienceApi, ExperienceApiError, type Experience, type ExperienceInput } from "../api";
import { ROUTES } from "@/constants/routes";

const empty: ExperienceInput = {
  id: "",
  title: "",
  content: "",
  startYm: null,
  endYm: null,
  role: "",
  action: "",
  result: "",
  skills: [],
  revision: 0,
};
const inputClass =
  "w-full rounded-lg border border-[#ddd] bg-white px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/10";

export function ExperienceWorkspace() {
  const { status, user, refresh } = useAuth();
  // 계정 전환 시 이전 계정의 본문과 진행 중 응답을 새 화면에 넘기지 않는다.
  return <ExperienceEditor key={user?.id ?? "guest"} authStatus={status} refreshAuth={refresh} />;
}

function ExperienceEditor({
  authStatus,
  refreshAuth,
}: {
  authStatus: string;
  refreshAuth: () => Promise<void>;
}) {
  const [entries, setEntries] = useState<Experience[]>([]);
  const [form, setForm] = useState<ExperienceInput>(empty);
  const [saved, setSaved] = useState<ExperienceInput>(empty);
  const [exists, setExists] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [conflict, setConflict] = useState(false);
  const [latest, setLatest] = useState<Experience | null>(null);
  const [skillsText, setSkillsText] = useState("");
  const alive = useRef(true);
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (authStatus !== "authenticated") return;
    let active = true;
    experienceApi.list().then(
      (data) => {
        if (active) setEntries(data);
      },
      (reason) => {
        if (active) setError(message(reason));
      },
    );
    return () => {
      active = false;
    };
  }, [authStatus]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    // 같은 앱의 링크 이동도 입력 손실 전에 확인한다.
    const guard = (event: MouseEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest("a[href]")) return;
      if (!window.confirm("저장하지 않은 내용이 있습니다. 페이지를 이동할까요?")) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", guard, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", guard, true);
    };
  }, [dirty]);

  function message(reason: unknown) {
    return reason instanceof ExperienceApiError
      ? reason.message
      : "서버에 연결하지 못했습니다. 입력 내용은 유지됩니다. 연결 후 다시 시도해 주세요.";
  }
  function select(item: ExperienceInput, persisted: boolean) {
    setForm(item);
    setSaved(item);
    setExists(persisted);
    setSkillsText(item.skills.join(", "));
    setError("");
    setNotice("");
    setConflict(false);
    setLatest(null);
  }
  function canLeave() {
    return !dirty || window.confirm("저장하지 않은 내용이 있습니다. 다른 경험을 열까요?");
  }
  async function load(id: string) {
    if (!canLeave()) return;
    setLoading(true);
    setError("");
    try {
      const entry = await experienceApi.get(id);
      if (alive.current) select(entry, true);
    } catch (reason) {
      if (alive.current) setError(message(reason));
    } finally {
      if (alive.current) setLoading(false);
    }
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy || authStatus !== "authenticated" || conflict) return;
    if (form.startYm && form.endYm && form.endYm < form.startYm) {
      setError("종료 월은 시작 월 이후여야 합니다.");
      return;
    }
    const payload = { ...form, id: form.id || crypto.randomUUID() };
    setForm(payload);
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await experienceApi.save(payload, exists);
      if (!alive.current) return;
      select(result, true);
      setEntries((prev) => [result, ...prev.filter((entry) => entry.id !== result.id)]);
      setNotice("경험을 저장했습니다.");
    } catch (reason) {
      if (!alive.current) return;
      setError(message(reason));
      if (reason instanceof ExperienceApiError && reason.code === "EXPERIENCE_REVISION_CONFLICT")
        setConflict(true);
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function remove() {
    if (!window.confirm("이 경험을 삭제할까요?")) return;
    setBusy(true);
    setError("");
    try {
      await experienceApi.remove(form.id, form.revision);
      if (!alive.current) return;
      setEntries((prev) => prev.filter((entry) => entry.id !== form.id));
      select(empty, false);
      setNotice("경험을 삭제했습니다.");
    } catch (reason) {
      if (alive.current) {
        setError(message(reason));
        if (reason instanceof ExperienceApiError && reason.code === "EXPERIENCE_REVISION_CONFLICT")
          setConflict(true);
      }
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function compare() {
    setBusy(true);
    try {
      const result = await experienceApi.get(form.id);
      if (alive.current) setLatest(result);
    } catch (reason) {
      if (alive.current) setError(message(reason));
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  function importDraft() {
    if (!canLeave()) return;
    try {
      const draft = JSON.parse(localStorage.getItem("b103.coverLetterDraft.new:") || "null");
      const items = Array.isArray(draft?.items) ? draft.items : [];
      const content = items
        .map((item: { question?: string; answer?: string }) =>
          [item.question, item.answer].filter(Boolean).join("\n"),
        )
        .filter(Boolean)
        .join("\n\n");
      if (!content.trim()) {
        setError("이 브라우저에 가져올 기존 초안이 없습니다.");
        return;
      }
      select(empty, false);
      setForm({ ...empty, title: draft.title || "가져온 경험", content });
      setNotice("기존 초안을 가져왔습니다. 내용을 확인한 후 저장해 주세요.");
    } catch {
      setError("기존 초안을 읽을 수 없습니다.");
    }
  }
  const locked = busy || loading;
  return (
    <section className="flex-1 bg-[#f6f7f9] px-4 py-8 md:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="mb-1 text-sm font-semibold text-primary">나의 경험 노트</p>
            <h1 className="text-2xl font-bold">경험을 기록하고, 다음 지원에 활용하세요</h1>
            <p className="mt-2 text-sm text-[#777]">
              프로젝트, 활동, 업무에서 직접 한 일과 배운 점을 자유롭게 남겨보세요.
            </p>
          </div>
          <Link href={ROUTES.coverLetterNew} className="text-sm font-semibold text-primary">
            자소서 작성으로 이동 →
          </Link>
        </div>
        {authStatus !== "authenticated" && (
          <div
            className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm"
            role="status"
          >
            {authStatus === "loading"
              ? "로그인 상태를 확인하고 있습니다."
              : authStatus === "unavailable"
                ? "서버 연결을 확인해 주세요. 로그인 후 경험을 저장할 수 있습니다."
                : "경험을 저장하고 불러오려면 로그인해 주세요."}{" "}
            <Link className="ml-2 font-semibold underline" href={ROUTES.auth}>
              로그인
            </Link>
            <button className="ml-3 underline" type="button" onClick={() => void refreshAuth()}>
              다시 확인
            </button>
          </div>
        )}
        <div className="grid gap-5 md:grid-cols-[260px_1fr]">
          <aside className="self-start rounded-xl border border-[#e5e7eb] bg-white p-4">
            <div className="mb-4 flex items-center gap-2">
              <BookOpen className="size-4 text-primary" />
              <h2 className="font-semibold">내 경험</h2>
              <span className="text-sm text-[#888]">{entries.length}</span>
            </div>
            <button
              type="button"
              disabled={locked}
              onClick={() => {
                if (canLeave()) select(empty, false);
              }}
              className="mb-3 flex w-full items-center justify-center gap-2 rounded-lg bg-primary py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            >
              <Plus className="size-4" />새 경험
            </button>
            <div className="max-h-[480px] space-y-2 overflow-y-auto">
              {entries.map((entry) => (
                <button
                  key={entry.id}
                  disabled={locked}
                  type="button"
                  onClick={() => void load(entry.id)}
                  className={`w-full rounded-lg border p-3 text-left ${form.id === entry.id ? "border-primary bg-accent" : "border-transparent bg-[#f8f9fa]"}`}
                >
                  <span className="block truncate text-sm font-medium">{entry.title}</span>
                  <span className="mt-1 block text-xs text-[#888]">
                    {new Date(entry.updatedAt).toLocaleDateString("ko-KR")}
                  </span>
                </button>
              ))}
              {entries.length === 0 && (
                <p className="py-6 text-center text-sm text-[#888]">
                  저장한 경험이 여기에 표시됩니다.
                </p>
              )}
            </div>
            <button
              type="button"
              disabled={locked}
              onClick={importDraft}
              className="mt-4 w-full text-xs text-[#777] underline"
            >
              기존 브라우저 초안 가져오기
            </button>
          </aside>
          <form onSubmit={save} className="rounded-xl border border-[#e5e7eb] bg-white p-5 md:p-7">
            <div className="mb-5 flex items-center justify-between">
              <h2 className="text-lg font-bold">{exists ? "경험 수정" : "새 경험 등록"}</h2>
              <span className="text-xs text-[#888]">
                {dirty
                  ? "저장하지 않은 변경 사항"
                  : exists
                    ? "저장된 경험"
                    : "제목과 본문은 필수입니다"}
              </span>
            </div>
            {error && (
              <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">
                {error}
              </p>
            )}
            {notice && (
              <p
                role="status"
                className="mb-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800"
              >
                {notice}
              </p>
            )}
            {conflict && (
              <div className="mb-4 rounded-lg border border-amber-300 p-3 text-sm">
                <p>내 입력을 유지하고 있습니다. 최신 내용을 확인해 주세요.</p>
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => void compare()}
                  className="mt-2 text-primary underline"
                >
                  최신 내용과 비교
                </button>
                {latest && (
                  <div className="mt-3">
                    <p className="font-semibold">서버에 저장된 제목: {latest.title}</p>
                    <dl className="my-3 max-h-64 overflow-auto rounded-lg bg-[#f7f7f7] p-3">
                      {[
                        ["경험 내용", latest.content],
                        [
                          "기간",
                          [latest.startYm?.slice(0, 7), latest.endYm?.slice(0, 7)]
                            .filter(Boolean)
                            .join(" ~ "),
                        ],
                        ["역할", latest.role],
                        ["행동", latest.action],
                        ["결과", latest.result],
                        ["사용 기술", latest.skills.join(", ")],
                      ].map(([label, value]) => (
                        <div className="mb-3" key={label}>
                          <dt className="font-semibold">{label}</dt>
                          <dd className="mt-1 whitespace-pre-wrap">{value || "입력 없음"}</dd>
                        </div>
                      ))}
                    </dl>
                    <button
                      type="button"
                      className="mr-4 underline"
                      onClick={() => {
                        if (
                          window.confirm(
                            "최신 저장 내용을 내 입력으로 덮어쓸 준비를 할까요? 다음 저장 버튼을 눌러야 반영됩니다.",
                          )
                        ) {
                          setForm((prev) => ({ ...prev, revision: latest.revision }));
                          setExists(true);
                          setConflict(false);
                          setLatest(null);
                          setError("");
                        }
                      }}
                    >
                      내 입력을 유지하고 다시 저장 준비
                    </button>
                    <button
                      type="button"
                      className="underline"
                      onClick={() => {
                        if (canLeave()) select(latest, true);
                      }}
                    >
                      최신 내용으로 교체
                    </button>
                  </div>
                )}
              </div>
            )}
            <fieldset disabled={locked} className="space-y-5 disabled:opacity-60">
              <label className="block text-sm font-medium">
                경험 제목 <span className="text-primary">*</span>
                <input
                  required
                  maxLength={300}
                  value={form.title}
                  onChange={(event) => setForm({ ...form, title: event.target.value })}
                  className={`${inputClass} mt-2`}
                  placeholder="예: 팀 프로젝트에서 배포 시간을 줄인 경험"
                />
              </label>
              <label className="block text-sm font-medium">
                경험 내용 <span className="text-primary">*</span>
                <textarea
                  required
                  maxLength={50000}
                  rows={12}
                  value={form.content}
                  onChange={(event) => setForm({ ...form, content: event.target.value })}
                  className={`${inputClass} mt-2 resize-y leading-7`}
                  placeholder="어떤 상황이었나요? 무엇을 했고, 어떤 결과를 얻었나요? 기억나는 내용을 자유롭게 적어주세요."
                />
                <span className="mt-1 block text-right text-xs text-[#888]">
                  {form.content.length.toLocaleString()} / 50,000자
                </span>
              </label>
              <div className="grid grid-cols-2 gap-4">
                {(["startYm", "endYm"] as const).map((field, index) => (
                  <label key={field} className="text-sm font-medium">
                    {index === 0 ? "시작 월" : "종료 월"}
                    <input
                      type="month"
                      value={form[field]?.slice(0, 7) || ""}
                      onChange={(event) =>
                        setForm({
                          ...form,
                          [field]: event.target.value ? `${event.target.value}-01` : null,
                        })
                      }
                      className={`${inputClass} mt-2`}
                    />
                  </label>
                ))}
              </div>
              <details>
                <summary className="cursor-pointer text-sm font-semibold text-[#666]">
                  역할·행동·결과와 사용 기술 추가하기 (선택)
                </summary>
                <div className="mt-4 space-y-4">
                  {(["role", "action", "result"] as const).map((field, index) => (
                    <label key={field} className="block text-sm font-medium">
                      {["본인 역할", "직접 한 행동", "결과·성과"][index]}
                      <textarea
                        rows={3}
                        maxLength={10000}
                        value={form[field] || ""}
                        onChange={(event) => setForm({ ...form, [field]: event.target.value })}
                        className={`${inputClass} mt-2`}
                      />
                    </label>
                  ))}
                  <label className="block text-sm font-medium">
                    사용 기술
                    <input
                      value={skillsText}
                      onChange={(event) => {
                        setSkillsText(event.target.value);
                        setForm({
                          ...form,
                          skills: [
                            ...new Set(
                              event.target.value
                                .split(",")
                                .map((skill) => skill.trim())
                                .filter(Boolean),
                            ),
                          ],
                        });
                      }}
                      className={`${inputClass} mt-2`}
                      placeholder="예: Java, React, Docker (쉼표로 구분)"
                    />
                  </label>
                </div>
              </details>
            </fieldset>
            <div className="mt-6 flex items-center justify-between border-t border-[#eee] pt-5">
              <div>
                {exists && (
                  <button
                    type="button"
                    disabled={locked || authStatus !== "authenticated"}
                    onClick={() => void remove()}
                    className="flex items-center gap-1 text-sm text-red-600 disabled:opacity-50"
                  >
                    <Trash2 className="size-4" />
                    삭제
                  </button>
                )}
              </div>
              <button
                disabled={locked || conflict || authStatus !== "authenticated"}
                type="submit"
                className="flex items-center gap-2 rounded-lg bg-primary px-6 py-3 text-sm font-semibold text-white disabled:opacity-50"
              >
                <Save className="size-4" />
                {busy ? "처리 중…" : "경험 저장"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </section>
  );
}
