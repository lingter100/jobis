"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  Check,
  Copy,
  Download,
  Eye,
  Info,
  Upload,
  Plus,
  Save,
  Search,
  Trash2,
} from "lucide-react";
import { PageHead } from "@/components/layout/PageHead";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { experienceApi, ExperienceApiError, type Experience, type ExperienceInput } from "../api";
import { ROUTES } from "@/constants/routes";
import { experienceValidationError } from "../validation";
import { formatDate, formatDateKey } from "@/lib/date";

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
  "w-full rounded-md border border-[#e2e2de] bg-white px-3 py-2 text-[13px] outline-none hover:border-[#c9c9c4] focus:border-[#1c1d22]";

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
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("updated");
  const [listOpen, setListOpen] = useState(false);
  const [preview, setPreview] = useState(false);
  const [writingStyle, setWritingStyle] = useState<"guided" | "free">("guided");
  const [listStatus, setListStatus] = useState<"idle" | "ready" | "error">("idle");
  const [listRetry, setListRetry] = useState(0);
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
        if (active) {
          setEntries(data);
          setListStatus("ready");
        }
      },
      (reason) => {
        if (active) {
          setError(message(reason));
          setListStatus("error");
        }
      },
    );
    return () => {
      active = false;
    };
  }, [authStatus, listRetry]);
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
  function select(item: ExperienceInput, persisted: boolean, preserveStyle = false) {
    setForm(item);
    setSaved(item);
    setExists(persisted);
    setSkillsText(item.skills.join(", "));
    setError("");
    setNotice("");
    setConflict(false);
    setLatest(null);
    setPreview(false);
    if (!preserveStyle)
      setWritingStyle(persisted && !item.role && !item.action && !item.result ? "free" : "guided");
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
      if (alive.current) {
        select(entry, true);
        setListOpen(false);
      }
    } catch (reason) {
      if (alive.current) setError(message(reason));
    } finally {
      if (alive.current) setLoading(false);
    }
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy || loading || authStatus !== "authenticated" || conflict) return;
    const validationError = experienceValidationError(form);
    if (validationError) {
      setError(validationError);
      return;
    }
    const payload = { ...form, title: form.title.trim(), id: form.id || crypto.randomUUID() };
    setForm(payload);
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await experienceApi.save(payload, exists);
      if (!alive.current) return;
      select(result, true, true);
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
    if (busy || loading || authStatus !== "authenticated" || !exists) return;
    if (!window.confirm("이 경험을 삭제할까요?\n삭제한 경험은 다시 볼 수 없어요.")) return;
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
        .filter(
          (item: unknown): item is { question?: string; answer?: string } =>
            Boolean(item) && typeof item === "object",
        )
        .map((item: { question?: string; answer?: string }) =>
          [item.question, item.answer].filter((value) => typeof value === "string").join("\n"),
        )
        .filter(Boolean)
        .join("\n\n");
      if (!content.trim()) {
        setError("이 브라우저에 가져올 기존 초안이 없습니다.");
        return;
      }
      select(empty, false);
      setForm({
        ...empty,
        title: typeof draft.title === "string" ? draft.title.slice(0, 300) : "가져온 경험",
        content: content.slice(0, 50000),
      });
      setNotice("기존 초안을 가져왔습니다. 내용을 확인한 후 저장해 주세요.");
    } catch {
      setError("기존 초안을 읽을 수 없습니다.");
    }
  }
  function experienceText() {
    return [
      form.title,
      form.content && `경험 내용: ${form.content}`,
      [form.startYm?.slice(0, 10), form.endYm?.slice(0, 10)].filter(Boolean).join(" ~ "),
      form.role && `역할: ${form.role}`,
      form.action && `행동: ${form.action}`,
      form.result && `결과: ${form.result}`,
      form.skills.length && `사용 기술: ${form.skills.join(", ")}`,
    ]
      .filter(Boolean)
      .join("\n\n");
  }
  function downloadExperience() {
    const url = URL.createObjectURL(
      new Blob([experienceText()], { type: "text/plain;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    const name = Array.from(form.title.trim() || "나의 경험")
      .filter((character) => character.charCodeAt(0) >= 32)
      .join("");
    link.download = `${name.replace(/[<>:"/\\|?*]/g, "_").slice(0, 80)}.txt`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice("텍스트 파일 내려받기를 요청했습니다. 파일 내려받기와 서버 저장은 별개입니다.");
  }
  async function copyExperience() {
    try {
      await navigator.clipboard.writeText(experienceText());
      if (alive.current)
        setNotice(
          "내용을 복사했습니다. 자소서 작성 화면에 붙여 넣어 활용하세요. 서버 저장과는 별개입니다.",
        );
    } catch {
      if (alive.current)
        setError("복사하지 못했습니다. 입력란의 내용을 직접 선택해 복사해 주세요.");
    }
  }
  const visibleEntries = entries
    .filter((entry) =>
      `${entry.title} ${entry.skills.join(" ")}`
        .toLocaleLowerCase()
        .includes(query.trim().toLocaleLowerCase()),
    )
    .sort((first, second) =>
      sort === "title"
        ? first.title.localeCompare(second.title, "ko")
        : second.updatedAt.localeCompare(first.updatedAt),
    );
  const invalidPeriod = Boolean(form.startYm && form.endYm && form.endYm < form.startYm);
  const hasContent =
    [form.title, form.content, form.role, form.action, form.result].some((value) => value.trim()) ||
    form.skills.length > 0 ||
    Boolean(form.startYm || form.endYm);
  const missingFields = [
    ["제목", form.title],
    [writingStyle === "free" ? "경험 내용" : "상황·과제", form.content],
  ]
    .filter(([, value]) => !value.trim())
    .map(([label]) => label);
  const skillsError = form.skills.length > 30 || form.skills.some((skill) => skill.length > 100);
  const locked = busy || loading;
  const canSave =
    authStatus === "authenticated" &&
    !locked &&
    !conflict &&
    !experienceValidationError(form) &&
    dirty &&
    Boolean(form.title.trim() && form.content.trim());
  return (
    <section className="flex min-h-dvh flex-1 flex-col bg-white text-[#1c1d22]">
      <PageHead title="내 경험">
        <Link
          href={ROUTES.coverLetters}
          className="text-[13px] font-medium text-[#5c5e68] hover:text-[#1c1d22]"
        >
          내 자료
        </Link>
        <Link
          href={ROUTES.coverLetterNew}
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#d8d8d4] px-3 text-[13px] font-semibold hover:bg-[#f6f6f4]"
        >
          자기소개서 쓰기 <ArrowRight className="size-3.5" />
        </Link>
      </PageHead>
      <div className="flex flex-1 flex-col">
        <div className="grid flex-1 items-stretch lg:grid-cols-[minmax(0,1fr)_340px]">
          <aside className="flex flex-col border-b border-[#ececea] px-5 py-4 lg:sticky lg:top-[52px] lg:order-2 lg:h-[calc(100dvh-52px)] lg:border-b-0 lg:border-l">
            <div className="flex items-center gap-2 lg:mb-3">
              <h2 className="text-[13px] font-semibold text-[#5c5e68]">경험 목록</h2>
              <span className="text-[13px] text-[#8a8c95] tabular-nums">{entries.length}</span>
              <button
                type="button"
                aria-expanded={listOpen}
                aria-controls="experience-library"
                onClick={() => setListOpen((value) => !value)}
                className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-primary lg:hidden"
              >
                {listOpen ? "목록 접기" : "목록 열기"}
                <ChevronDown
                  className={`size-4 transition-transform ${listOpen ? "rotate-180" : ""}`}
                />
              </button>
            </div>
            <div
              id="experience-library"
              className={
                listOpen
                  ? "mt-4 flex flex-1 flex-col lg:mt-0"
                  : "hidden lg:flex lg:flex-1 lg:flex-col"
              }
            >
              <button
                type="button"
                disabled={locked}
                onClick={() => {
                  if (canLeave()) {
                    select(empty, false);
                    setListOpen(false);
                  }
                }}
                className="mb-2 flex h-9 w-full items-center justify-center gap-1.5 rounded-md border border-[#d8d8d4] text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4] disabled:opacity-50"
              >
                <Plus className="size-4" />새 경험
              </button>
              <label className="mb-2 flex h-9 items-center gap-2 rounded-md border border-[#e2e2de] px-3 focus-within:border-[#1c1d22]">
                <Search aria-hidden className="size-4 shrink-0 text-[#88909d]" />
                <input
                  aria-label="내 경험 검색"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="제목·사용 기술 검색"
                  className="w-full min-w-0 bg-transparent text-[13px] outline-none placeholder:text-[#8a8c95]"
                />
              </label>
              <div className="mb-2 flex items-center justify-between gap-2 text-xs text-[#8a8c95]">
                <span>
                  {query ? `검색 결과 ${visibleEntries.length}개` : `전체 ${entries.length}개`}
                </span>
                <select
                  aria-label="경험 정렬"
                  value={sort}
                  onChange={(event) => setSort(event.target.value)}
                  className="cursor-pointer rounded-[5px] bg-transparent py-1 text-xs text-[#5c5e68] outline-none hover:bg-[#f4f4f2]"
                >
                  <option value="updated">최근 수정순</option>
                  <option value="title">제목순</option>
                </select>
              </div>
              <div className="-mx-2 max-h-52 space-y-0.5 overflow-y-auto lg:max-h-none lg:flex-1">
                {listStatus === "error" && authStatus === "authenticated" && (
                  <button
                    type="button"
                    className="mx-2 w-[calc(100%-16px)] rounded-md border border-[#e2e2de] p-2 text-[13px]"
                    onClick={() => {
                      setListStatus("idle");
                      setError("");
                      setListRetry((value) => value + 1);
                    }}
                  >
                    목록 다시 불러오기
                  </button>
                )}
                {visibleEntries.map((entry) => (
                  <button
                    key={entry.id}
                    disabled={locked}
                    type="button"
                    aria-pressed={form.id === entry.id}
                    onClick={() => void load(entry.id)}
                    className={`w-full rounded-md px-3 py-2 text-left ${form.id === entry.id ? "bg-[#f1f1ee]" : "hover:bg-[#f8f8f6]"}`}
                  >
                    <span className="block truncate text-[13px] font-semibold">{entry.title}</span>
                    {entry.skills.length > 0 && (
                      <span className="mt-0.5 block truncate text-xs text-[#5c5e68]">
                        {entry.skills.join(" · ")}
                      </span>
                    )}
                    <span className="mt-0.5 block text-xs text-[#8a8c95]">
                      {formatDate(entry.updatedAt)}
                    </span>
                  </button>
                ))}
                {visibleEntries.length === 0 && (
                  <div className="px-3 py-8 text-center">
                    <p className="text-[13px] font-semibold text-[#1c1d22]">
                      {query
                        ? "검색 결과가 없어요"
                        : authStatus === "authenticated" && listStatus === "idle"
                          ? "경험을 불러오는 중이에요"
                          : authStatus === "authenticated" && listStatus === "error"
                            ? "목록을 불러오지 못했어요"
                            : "첫 경험을 기록해 보세요"}
                    </p>
                    <p className="mt-1 text-xs leading-5 text-[#8a8c95]">
                      {query
                        ? "다른 제목이나 기술로 검색해 보세요."
                        : "프로젝트부터 아르바이트까지, 직접 해본 일이라면 충분해요."}
                    </p>
                  </div>
                )}
              </div>
              <button
                type="button"
                disabled={locked}
                onClick={importDraft}
                className="mt-3 inline-flex h-9 w-full shrink-0 items-center justify-center gap-1.5 rounded-md border border-[#e2e2de] text-[13px] font-medium text-[#3c3e47] hover:bg-[#f6f6f4]"
              >
                <Upload aria-hidden className="size-4" />
                기존 초안 가져오기
              </button>
            </div>
          </aside>
          <form onSubmit={save} className="flex min-w-0 flex-col" aria-busy={locked}>
            <div className="mx-auto w-full max-w-[760px] flex-1 px-8 pt-7 pb-6">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[13px] font-semibold text-[#5c5e68]">
                  {exists ? "경험 수정" : "새 경험"}
                </h2>
                <span className="sr-only">
                  {dirty ? "저장하지 않은 변경 사항" : exists ? "저장된 경험" : ""}
                </span>
                <button
                  type="button"
                  aria-pressed={preview}
                  onClick={() => setPreview((value) => !value)}
                  className="h-8 rounded-md border border-[#e2e2de] px-3 text-[13px] font-medium text-[#3c3e47] hover:bg-[#f6f6f4] aria-pressed:bg-[#f1f1ee]"
                >
                  <span className="flex items-center gap-2">
                    <Eye aria-hidden className="size-3.5" />
                    {preview ? "작성으로 돌아가기" : "미리보기"}
                  </span>
                </button>
              </div>
              {error && (
                <p
                  role="alert"
                  className="mb-4 rounded-md bg-[#fbeeea] px-3.5 py-2 text-[13px] text-[#b0452f]"
                >
                  {error}
                </p>
              )}
              {notice && (
                <p
                  role="status"
                  className="mb-4 rounded-md bg-[#eaf5f1] px-3.5 py-2 text-[13px] text-[#1f7a63]"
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
                          ["상황·과제", latest.content],
                          [
                            "기간",
                            [latest.startYm, latest.endYm]
                              .filter((value): value is string => Boolean(value))
                              .map(formatDateKey)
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
              {preview && (
                <section
                  aria-label="경험 미리보기"
                  className="rounded-md border border-[#ececea] bg-[#fafaf8] p-6"
                >
                  <p className="mb-2 text-xs font-medium text-[#8a8c95]">나의 경험</p>
                  <h3 className="text-[20px] font-semibold break-words text-[#1c1d22]">
                    {form.title.trim() || "아직 제목이 없어요"}
                  </h3>
                  {(form.startYm || form.endYm) && (
                    <p className="mt-2 text-xs text-[#82909f]">
                      {form.startYm ? formatDateKey(form.startYm) : "시작일 미입력"} —{" "}
                      {form.endYm ? formatDateKey(form.endYm) : "종료일 미입력"}
                    </p>
                  )}
                  <div className="mt-6 space-y-6">
                    {(
                      [
                        [writingStyle === "free" ? "경험 내용" : "상황·과제", form.content],
                        ["내 역할", form.role],
                        ["행동", form.action],
                        ["결과·배운 점", form.result],
                      ] as const
                    ).map(([label, text]) => (
                      <div key={label}>
                        <h4 className="mb-1.5 text-xs font-semibold text-[#5c5e68]">{label}</h4>
                        <p
                          className={`text-sm leading-7 break-words whitespace-pre-wrap ${text.trim() ? "text-[#1c1d22]" : "text-[#a8aab2]"}`}
                        >
                          {text.trim() ? text : "아직 작성하지 않은 항목입니다."}
                        </p>
                      </div>
                    ))}
                  </div>
                  {form.skills.length > 0 && (
                    <p className="mt-6 border-t border-[#e5eaf0] pt-4 text-xs leading-6 text-[#82909f]">
                      사용 기술 · {form.skills.join(" · ")}
                    </p>
                  )}
                  <p className="mt-6 text-xs text-[#98a2b3]">
                    작성 중인 내용의 미리보기이며, 서버 저장은 별도입니다.
                  </p>
                </section>
              )}
              <fieldset disabled={locked} className={preview ? "hidden" : "disabled:opacity-60"}>
                <div className="flex flex-col">
                  <label className="block text-xs font-medium text-[#8a8c95]">
                    경험 제목 <span className="text-[#b0452f]">*</span>
                    <input
                      required
                      maxLength={300}
                      value={form.title}
                      onChange={(event) => setForm({ ...form, title: event.target.value })}
                      placeholder="경험에 이름을 붙여주세요"
                      className="mt-1 w-full bg-transparent pb-4 text-[28px] leading-[1.25] font-bold tracking-[-0.02em] text-[#1c1d22] outline-none placeholder:font-semibold placeholder:text-[#c4c5cb]"
                    />
                  </label>
                  <div className="grid min-h-11 grid-cols-[110px_minmax(0,1fr)] items-center border-y border-[#f0f0ee]">
                    <p className="text-[13px] text-[#5c5e68]">
                      활동 기간 <span className="font-normal text-[#8a8c95]">(선택)</span>
                    </p>
                    <div className="flex items-center gap-1">
                      {(["startYm", "endYm"] as const).map((field, index) => (
                        <label key={field} className="text-sm font-medium">
                          <span className="sr-only">{index === 0 ? "시작일" : "종료일"}</span>
                          <input
                            type="date"
                            aria-invalid={invalidPeriod}
                            aria-describedby={invalidPeriod ? "experience-period-error" : undefined}
                            min={field === "endYm" ? form.startYm?.slice(0, 10) : undefined}
                            value={form[field]?.slice(0, 10) || ""}
                            onChange={(event) =>
                              setForm({
                                ...form,
                                [field]: event.target.value || null,
                              })
                            }
                            className="h-8 rounded-[5px] bg-transparent px-1.5 text-[13px] text-[#1c1d22] outline-none hover:bg-[#f4f4f2] focus:bg-[#f4f4f2]"
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
                {invalidPeriod && (
                  <p
                    id="experience-period-error"
                    role="alert"
                    className="-mt-2 text-sm text-red-600"
                  >
                    종료일을 시작일 이후로 선택해 주세요.
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-4 pb-1">
                  <div role="group" aria-label="경험 기록 방식" className="inline-flex gap-0.5">
                    <button
                      type="button"
                      aria-pressed={writingStyle === "guided"}
                      onClick={() => setWritingStyle("guided")}
                      className={`h-7 rounded-[5px] px-2.5 text-[13px] ${writingStyle === "guided" ? "bg-[#f1f1ee] font-semibold text-[#1c1d22]" : "text-[#5c5e68] hover:bg-[#f6f6f4]"}`}
                    >
                      항목별로 정리
                    </button>
                    <button
                      type="button"
                      aria-pressed={writingStyle === "free"}
                      onClick={() => setWritingStyle("free")}
                      className={`h-7 rounded-[5px] px-2.5 text-[13px] ${writingStyle === "free" ? "bg-[#f1f1ee] font-semibold text-[#1c1d22]" : "text-[#5c5e68] hover:bg-[#f6f6f4]"}`}
                    >
                      자유롭게 기록
                    </button>
                  </div>
                  <p className="text-xs leading-5 text-[#8a8c95]">
                    {writingStyle === "guided"
                      ? "기억나는 내용부터 적어도 괜찮아요."
                      : "내가 겪은 일과 직접 한 행동을 자유롭게 남겨보세요."}
                  </p>
                </div>
                {writingStyle === "guided" ? (
                  <div className="flex flex-col">
                    {(
                      [
                        {
                          field: "content",
                          number: "01",
                          title: "상황·과제",
                          hint: "어떤 경험이었고, 해결해야 할 문제나 목표는 무엇이었나요?",
                          limit: 50000,
                        },
                        {
                          field: "action",
                          number: "02",
                          title: "역할·행동",
                          hint: "내가 내린 판단과 직접 실행한 일을 구체적으로 적어주세요.",
                          limit: 10000,
                        },
                        {
                          field: "result",
                          number: "03",
                          title: "결과·배운 점",
                          hint: "무엇이 달라졌고, 무엇을 배웠나요?",
                          limit: 10000,
                        },
                      ] as const
                    ).map(({ field, number, title, hint, limit }) => (
                      <div
                        key={field}
                        className={
                          field === "content"
                            ? "flex min-w-0 flex-col py-4"
                            : "flex min-w-0 flex-col border-t border-[#f0f0ee] py-4"
                        }
                      >
                        <label
                          htmlFor={`experience-${field}`}
                          className="flex w-fit cursor-text items-center gap-2"
                        >
                          <span className="text-xs text-[#8a8c95] tabular-nums">{number}</span>
                          <span className="text-[13px] font-semibold text-[#1c1d22]">{title}</span>
                          {field === "content" ? (
                            <span className="text-xs text-[#b0452f]">필수</span>
                          ) : (
                            <span className="text-xs text-[#8a8c95]">선택</span>
                          )}
                        </label>
                        <textarea
                          id={`experience-${field}`}
                          required={field === "content"}
                          aria-label={title}
                          maxLength={limit}
                          rows={3}
                          value={form[field]}
                          onChange={(event) =>
                            setForm((previous) => ({ ...previous, [field]: event.target.value }))
                          }
                          placeholder={hint}
                          className="mt-2 field-sizing-content min-h-[84px] w-full resize-none bg-transparent text-[15px] leading-7 text-[#1c1d22] outline-none placeholder:text-[#b4b6bd]"
                        />
                        {field === "action" && (
                          <details
                            className="mt-1.5 text-xs text-[#5c5e68]"
                            open={form.role ? true : undefined}
                          >
                            <summary className="w-fit cursor-pointer rounded py-1 hover:text-[#1c1d22]">
                              내 역할 별도로 기록
                            </summary>
                            <label className="mt-2 block">
                              <span className="sr-only">내 역할</span>
                              <input
                                value={form.role}
                                maxLength={10000}
                                onChange={(event) =>
                                  setForm((previous) => ({ ...previous, role: event.target.value }))
                                }
                                className={`${inputClass} mt-1`}
                              />
                            </label>
                          </details>
                        )}
                        <span className="sr-only">
                          {form[field].length.toLocaleString()}자
                          {form[field].length >= limit * 0.9
                            ? ` / ${limit.toLocaleString()}자`
                            : ""}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <label className="block py-4">
                    <span className="text-[13px] font-semibold text-[#1c1d22]">
                      경험 내용 <span className="text-[#b0452f]">*</span>
                    </span>
                    <textarea
                      aria-label="자유롭게 기록할 경험 내용"
                      required
                      maxLength={50000}
                      rows={10}
                      value={form.content}
                      onChange={(event) =>
                        setForm((previous) => ({ ...previous, content: event.target.value }))
                      }
                      placeholder="어떤 경험이었나요? 상황, 내가 한 일, 기억에 남는 결과를 자유롭게 적어주세요. 정리되지 않은 메모여도 좋아요."
                      className="mt-2 field-sizing-content min-h-72 w-full resize-none bg-transparent text-[15px] leading-7 text-[#1c1d22] outline-none placeholder:text-[#b4b6bd]"
                    />
                    <span className="block text-right text-xs text-[#98a2b3] tabular-nums">
                      {form.content.length.toLocaleString()}자
                    </span>
                    {(form.role || form.action || form.result) && (
                      <span className="mt-3 block text-xs leading-5 text-[#82909f]">
                        항목별로 적은 역할·행동·결과도 유지돼요. 미리보기에서 함께 확인할 수 있어요.
                      </span>
                    )}
                  </label>
                )}
                <details className="border-t border-[#f0f0ee] py-3">
                  <summary className="w-fit cursor-pointer text-[13px] font-medium text-[#5c5e68] hover:text-[#1c1d22]">
                    사용 기술 추가 (선택)
                  </summary>
                  <label className="mt-2 block text-xs font-medium text-[#5c5e68]">
                    사용 기술 <span className="ml-1 text-xs font-normal text-[#98a2b3]">선택</span>
                    <input
                      aria-invalid={skillsError}
                      aria-describedby="experience-skills-help"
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
                      placeholder="쉼표로 구분해 주세요"
                    />
                    <span
                      id="experience-skills-help"
                      className={`mt-2 block text-xs ${skillsError ? "text-red-600" : "text-[#88909d]"}`}
                      role={skillsError ? "alert" : undefined}
                    >
                      {skillsError
                        ? "기술은 최대 30개, 각각 100자 이내로 입력해 주세요."
                        : `${form.skills.length} / 30개 · 쉼표로 구분해 주세요. 중복 기술은 한 번만 저장해요.`}
                    </span>
                    <span className="mt-2 flex flex-wrap gap-1.5">
                      {form.skills.slice(0, 30).map((skill) => (
                        <span
                          key={skill}
                          className="max-w-full truncate rounded-full bg-[#f1f1ee] px-2.5 py-1 text-xs font-normal text-[#1c1d22]"
                        >
                          {skill}
                        </span>
                      ))}
                    </span>
                  </label>
                </details>
              </fieldset>
              {authStatus !== "authenticated" && (
                <div
                  className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-[#ececea] bg-[#f6f6f4] px-3.5 py-2 text-[13px] leading-5 text-[#5c5e68]"
                  role="status"
                >
                  {authStatus === "loading" ? (
                    "로그인 상태를 확인하고 있습니다."
                  ) : authStatus === "unavailable" ? (
                    <>
                      <Info aria-hidden className="size-4 shrink-0 text-[#bd741b]" />
                      <span className="sm:hidden">
                        현재 서버 저장을 쓸 수 없어요. 파일로 보관해 주세요.
                      </span>
                      <span className="hidden sm:inline">
                        서버에 연결되지 않았어요. 작성한 내용은 복사하거나 파일로 내려받을 수
                        있어요.
                      </span>
                    </>
                  ) : (
                    "로그인하면 경험을 저장하고 다음에도 이어서 볼 수 있어요."
                  )}{" "}
                  {authStatus === "guest" && (
                    <Link
                      className="font-semibold text-[#1c1d22] underline underline-offset-4"
                      href={ROUTES.auth}
                    >
                      로그인
                    </Link>
                  )}
                  {authStatus !== "loading" && (
                    <button
                      className="ml-auto shrink-0 text-[#5c5e68] hover:text-[#1c1d22]"
                      type="button"
                      onClick={() => void refreshAuth()}
                    >
                      다시 확인
                    </button>
                  )}
                </div>
              )}
            </div>
            <div className="sticky bottom-0 border-t border-[#ececea] bg-white">
              <div className="mx-auto flex w-full max-w-[760px] flex-wrap items-center justify-between gap-2 px-8 pt-2.5">
                <div>
                  {exists && (
                    <button
                      type="button"
                      disabled={locked || authStatus !== "authenticated"}
                      onClick={() => void remove()}
                      className="flex h-9 items-center gap-1 text-[13px] text-[#b0452f] disabled:opacity-50"
                    >
                      <Trash2 className="size-4" />
                      삭제
                    </button>
                  )}
                </div>
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    aria-label="파일 받기"
                    onClick={downloadExperience}
                    disabled={!hasContent || locked}
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-[#e2e2de] px-3 text-[13px] font-medium whitespace-nowrap text-[#3c3e47] hover:bg-[#f6f6f4] disabled:opacity-40"
                  >
                    <Download className="size-4" />
                    파일 받기
                  </button>
                  <button
                    type="button"
                    aria-label="내용 복사"
                    onClick={() => void copyExperience()}
                    disabled={!hasContent || locked}
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-[#e2e2de] px-3 text-[13px] font-medium whitespace-nowrap text-[#3c3e47] hover:bg-[#f6f6f4] disabled:opacity-40"
                  >
                    <Copy className="size-4" />
                    내용 복사
                  </button>
                  <span className="ml-auto hidden items-center gap-1.5 text-xs text-[#8a8c95] xl:inline-flex">
                    {authStatus !== "authenticated"
                      ? "서버 저장 불가"
                      : !dirty && exists
                        ? "저장됨"
                        : "저장 대기"}
                  </span>
                  <button
                    disabled={!canSave}
                    aria-label="경험 저장"
                    type="submit"
                    className="ml-auto flex h-9 items-center justify-center gap-1.5 rounded-md bg-[#1c1d22] px-4 text-[13px] font-semibold whitespace-nowrap text-white hover:bg-[#33353d] disabled:bg-[#e4e4e0] disabled:text-[#8a8c95] xl:ml-0"
                  >
                    {exists && !dirty ? <Check className="size-4" /> : <Save className="size-4" />}
                    {busy ? "처리 중…" : "경험 저장"}
                  </button>
                </div>
              </div>
              <p className="mx-auto min-h-7 w-full max-w-[760px] px-8 pt-1 pb-2 text-xs leading-5 text-[#8a8c95]">
                {invalidPeriod
                  ? "활동 기간을 확인해 주세요. 종료일은 시작일보다 빠를 수 없습니다."
                  : skillsError
                    ? "사용 기술의 개수와 길이를 확인해 주세요."
                    : authStatus !== "authenticated"
                      ? ""
                      : conflict
                        ? "다른 곳에서 수정된 내용이 있습니다. 최신 내용과 비교한 뒤 저장해 주세요."
                        : missingFields.length > 0
                          ? `${missingFields.join(" · ")} 항목을 입력하면 저장할 수 있어요.`
                          : dirty
                            ? "아직 저장하지 않은 내용이 있습니다. 경험 저장을 눌러 보관해 주세요."
                            : exists
                              ? "저장된 경험입니다. 내용을 수정하면 다시 저장할 수 있어요."
                              : "제목과 경험 내용을 입력해 주세요. 자동 저장은 지원하지 않습니다."}
              </p>
            </div>
          </form>
        </div>
      </div>
    </section>
  );
}
