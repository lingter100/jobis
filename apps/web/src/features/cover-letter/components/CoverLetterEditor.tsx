"use client";

import { PageHead } from "@/components/layout/PageHead";
import { LoginGate } from "@/features/application-status/components/LoginGate";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ChevronDown,
  Download,
  FilePlus2,
  FolderOpen,
  List,
  Minus,
  Plus,
  Sparkles,
  type LucideIcon,
} from "lucide-react";

import { ROUTES } from "@/constants/routes";
import {
  requestCoverLetterSuggestion,
  type CoverLetterAiMode,
  type CoverLetterAiSuggestion,
} from "@/features/cover-letter/ai-api";
import {
  canApplyCoverLetterSuggestion,
  type CoverLetterSuggestionSnapshot,
} from "@/features/cover-letter/suggestion-guard";
import type { CoverLetterItem } from "@/features/cover-letter/types";
import { useJobPosting } from "@/features/job-posting/api";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { coverLetterApi, type DraftContent } from "../api";
import { DraftSession } from "../draft-session";
import type { JobPosting } from "@/features/job-posting/types";
import { cn } from "@/lib/utils";
import {
  FormCheckPanel,
  type ConfirmedFormQuestion,
} from "@/features/application-form/FormCheckPanel";

const DEFAULT_MAX_LENGTH = 1000;
const headButton =
  "inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-[#d8d8d4] px-2.5 text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4] disabled:opacity-50";
const sideButton =
  "flex size-8 items-center justify-center rounded-md text-[#8a8c95] hover:bg-[#f6f6f4] hover:text-[#1c1d22] disabled:opacity-40";

function createEmptyItem(): CoverLetterItem {
  return { id: crypto.randomUUID(), question: "", answer: "", maxLength: DEFAULT_MAX_LENGTH };
}

type Draft = { title: string; items: CoverLetterItem[] };

function draftFor(posting: JobPosting | undefined, positionId: string | null): Draft {
  const position = posting?.positions.find((p) => p.id === positionId) ?? posting?.positions[0];
  if (!posting || !position) return { title: "새 자기소개서", items: [createEmptyItem()] };
  const items = position.questions.map((q) => ({
    id: crypto.randomUUID(),
    question: q.question,
    answer: "",
    // 0은 공고에 글자 수 제한이 적혀 있지 않은 문항
    maxLength: q.maxLength,
  }));
  // 공개된 문항이 없는 공고는 빈 문항 하나로 시작해 지원서의 문항을 직접 옮겨 적는다
  return {
    title: `${posting.companyName} ${position.name}`,
    items: items.length ? items : [createEmptyItem()],
  };
}

/**
 * 공고에서 넘어온 경우(?jobId=&positionId=) 그 직무의 문항으로 시작한다.
 * 저장된 원문은 중앙 문서 ID로 조회한다. 계정 없는 과거 로컬 초안은 자동 이관하지 않는다.
 */
export function CoverLetterEditor() {
  const searchParams = useSearchParams();
  const jobId = searchParams.get("jobId");
  const positionId = searchParams.get("positionId");
  const letterId = searchParams.get("letterId");
  const { user, status } = useAuth();
  const fetched = useJobPosting(jobId);
  // 새로 쓰는 글의 문서 ID. 첫 저장 뒤 주소에 이 ID가 붙어도 같은 편집 화면을 유지한다
  // (ID가 주소에 생겼다고 화면을 다시 만들면 안내·문항 확인 표시·AI 제안이 사라진다).
  const [fresh, setFresh] = useState(() => ({ id: crypto.randomUUID(), seen: letterId }));
  if (fresh.seen !== letterId)
    setFresh({ id: letterId === null ? crypto.randomUUID() : fresh.id, seen: letterId });
  // 공고에서 넘어왔고 그 공고·직무로 쓰던 글이 있으면 새로 만들지 않고 이어서 쓴다.
  const lookup = !letterId && jobId && positionId ? `${user?.id ?? ""}:${jobId}:${positionId}` : "";
  // 조회에 실패하면(failed) 글이 없다고 보지 않는다. 새 글로 열면 입력이 중복 문서로 자동 저장된다.
  const [found, setFound] = useState<{ key: string; id: string | null; failed?: boolean } | null>(
    null,
  );
  const [lookupAttempt, setLookupAttempt] = useState(0);
  useEffect(() => {
    if (!lookup || status !== "authenticated") return;
    const controller = new AbortController();
    coverLetterApi
      .list(controller.signal)
      .then((rows) => {
        const latest = rows
          .filter((row) => row.jobPostingId === jobId && row.positionId === positionId)
          .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0];
        if (!controller.signal.aborted) setFound({ key: lookup, id: latest?.id ?? null });
      })
      .catch(() => {
        if (!controller.signal.aborted) setFound({ key: lookup, id: null, failed: true });
      });
    return () => controller.abort();
  }, [lookup, status, jobId, positionId, lookupAttempt]);
  const searching = !!lookup && status === "authenticated" && found?.key !== lookup;

  if (status === "loading" || (jobId && fetched.status === "loading") || searching) {
    return (
      <p className="flex-1 py-24 text-center text-[13px] text-[#8a8c95]">
        공고 문항을 불러오는 중입니다…
      </p>
    );
  }
  if (!user || status !== "authenticated")
    return (
      <LoginGate title="자기소개서 쓰기" demo="apply-check">
        지원 문항에 맞춰 초안을 쓰고 첨삭받을 수 있습니다. 로그인하면 쓴 글이 내 자료에 저장돼요.
      </LoginGate>
    );
  if (lookup && found?.key === lookup && found.failed)
    return (
      <div className="p-8 text-[13px]">
        <p role="alert" className="text-[#b0452f]">
          이 공고로 쓰던 자기소개서가 있는지 확인하지 못했습니다. 같은 글이 두 개 생기지 않도록 새
          글을 열지 않았습니다.
        </p>
        <button
          type="button"
          onClick={() => {
            setFound(null);
            setLookupAttempt((value) => value + 1);
          }}
          className="mt-3 font-semibold underline decoration-[#b5b6bb] underline-offset-[3px] hover:text-[#0e7596]"
        >
          다시 확인하기
        </button>
      </div>
    );
  if (letterId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(letterId))
    return <p className="p-8 text-[13px] text-[#5c5e68]">올바른 자기소개서 주소가 아닙니다.</p>;
  const posting = fetched.status === "ready" ? fetched.data : undefined;
  // 이 화면에서 처음 저장한 글(fresh.id)은 주소에 ID가 붙은 뒤에도 같은 글로 본다.
  const savedId =
    letterId && letterId !== fresh.id ? letterId : (found?.key === lookup && found.id) || null;
  const draftKey = `${user.id}:${savedId ?? fresh.id}:${jobId ?? ""}:${positionId ?? ""}`;
  const position = posting?.positions.find((p) => p.id === positionId) ?? posting?.positions[0];
  return (
    <EditorBody
      key={draftKey}
      ownerId={String(user.id)}
      exists={!!savedId}
      initial={{
        ...draftFor(posting, positionId),
        id: savedId ?? fresh.id,
        jobPostingId: jobId,
        positionId: position?.id ?? positionId,
      }}
      applicationUrl={position?.applyUrl || posting?.applyUrl}
    />
  );
}

/** 자소서 편집기: 상단 도구 모음 + 문항 번호 탭 + 질문·답변 입력 + 글자 수 */
function EditorBody({
  ownerId,
  exists,
  initial,
  applicationUrl,
}: {
  ownerId: string;
  exists: boolean;
  initial: DraftContent;
  applicationUrl?: string;
}) {
  const [session] = useState(() => new DraftSession(ownerId, initial, exists, coverLetterApi));
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  const { draft, savedAt } = state;
  const items = draft.items;
  const setItems = (update: (before: CoverLetterItem[]) => CoverLetterItem[]) =>
    session.change({ ...draft, items: update(items) });
  const [showFormCheck, setShowFormCheck] = useState(false);
  const [formCheckOpened, setFormCheckOpened] = useState(false);
  const aiRequest = useRef<AbortController | null>(null);
  const [confirmedItems, setConfirmedItems] = useState<Set<string>>(() => new Set());
  const [aiBusy, setAiBusy] = useState(false);
  const [aiMessage, setAiMessage] = useState("");
  const [suggestion, setSuggestion] = useState<{
    result: CoverLetterAiSuggestion;
    snapshot: CoverLetterSuggestionSnapshot;
  } | null>(null);

  // 입력이 멈추고 1초 뒤 자동 저장
  useEffect(() => {
    session.activate();
    void session.load();
    return () => session.dispose();
  }, [session]);
  // 저장 중 입력은 그대로 두고 다음 요청에서 저장한다. 실패 뒤에는 자동 재시도하지 않는다.
  useEffect(() => {
    if (!state.dirty || state.busy || state.loading || state.error) return;
    const timer = window.setTimeout(() => {
      void session.save();
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [session, state]);
  useEffect(() => {
    if (!state.exists || state.dirty || !state.savedAt || exists) return;
    const url = new URL(window.location.href);
    url.searchParams.set("letterId", draft.id);
    window.history.replaceState(null, "", url);
  }, [draft.id, exists, state.dirty, state.exists, state.savedAt]);
  useEffect(() => {
    if (!state.dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const guard = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (
        !(link instanceof HTMLAnchorElement) ||
        link.hasAttribute("download") ||
        (link.target && link.target !== "_self")
      )
        return;
      const destination = new URL(link.href);
      if (!["http:", "https:", "file:"].includes(destination.protocol)) return;
      if (
        destination.origin === location.origin &&
        destination.pathname === location.pathname &&
        destination.search === location.search
      )
        return;
      if (!window.confirm("아직 저장하지 못한 내용이 있습니다. 페이지를 이동할까요?")) {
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
  }, [state.dirty]);

  useEffect(
    () => () => {
      aiRequest.current?.abort();
    },
    [],
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const active = items[Math.min(activeIndex, items.length - 1)];
  const answeredCount = items.filter((item) => item.answer.trim()).length;

  const updateActive = (patch: Partial<CoverLetterItem>) =>
    setItems((prev) => prev.map((item) => (item.id === active.id ? { ...item, ...patch } : item)));

  const cancelAiRequest = () => {
    aiRequest.current?.abort();
    aiRequest.current = null;
    setAiBusy(false);
  };

  const addItem = () => {
    cancelAiRequest();
    if (items.length >= 60) return;
    setItems((prev) => [...prev, createEmptyItem()]);
    setActiveIndex(items.length);
    setSuggestion(null);
    setAiMessage("");
  };

  const exportDraft = () => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(draft, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "jobis-cover-letter.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (state.loading)
    return <p className="p-8 text-[13px] text-[#8a8c95]">저장된 자기소개서를 불러오는 중입니다…</p>;
  if (state.exists && !state.savedAt)
    return (
      <div className="p-8 text-[13px]">
        <p role="alert" className="text-[#b0452f]">
          {state.error}
        </p>
        <button
          onClick={() => void session.load()}
          className="mt-3 font-semibold underline decoration-[#b5b6bb] underline-offset-[3px] hover:text-[#0e7596]"
        >
          다시 불러오기
        </button>
      </div>
    );

  const removeActive = () => {
    if (items.length === 1) return;
    if (
      (active.question.trim() || active.answer.trim()) &&
      !window.confirm("이 문항과 작성한 답변을 삭제할까요?")
    )
      return;
    cancelAiRequest();
    setItems((prev) => prev.filter((_, i) => i !== activeIndex));
    setActiveIndex(Math.min(activeIndex, items.length - 2));
    setConfirmedItems((prev) => {
      const next = new Set(prev);
      next.delete(active.id);
      return next;
    });
    setSuggestion(null);
    setAiMessage("");
  };

  const changeQuestion = (question: string) => {
    cancelAiRequest();
    updateActive({ question });
    setConfirmedItems((prev) => {
      const next = new Set(prev);
      next.delete(active.id);
      return next;
    });
    setSuggestion(null);
    setAiMessage("");
  };

  const changeMaxLength = (value: number) => {
    cancelAiRequest();
    updateActive({ maxLength: Math.max(0, Math.min(10_000, value)) });
    setConfirmedItems((prev) => {
      const next = new Set(prev);
      next.delete(active.id);
      return next;
    });
    setSuggestion(null);
    setAiMessage("");
  };

  const confirmQuestion = (confirmed: boolean) => {
    setConfirmedItems((prev) => {
      const next = new Set(prev);
      if (confirmed) next.add(active.id);
      else next.delete(active.id);
      return next;
    });
  };

  const useConfirmedQuestion = ({
    question,
    maxLength,
    requiresConfirmation,
  }: ConfirmedFormQuestion) => {
    cancelAiRequest();
    updateActive({ question, maxLength: Math.min(10_000, maxLength) });
    setConfirmedItems((prev) => {
      const next = new Set(prev);
      if (requiresConfirmation) next.delete(active.id);
      else next.add(active.id);
      return next;
    });
    setSuggestion(null);
    setAiMessage(
      requiresConfirmation
        ? "AI가 찾은 문항 후보를 가져왔습니다. 자소서 문항인지와 원문·분량을 실제 지원 페이지에서 확인한 뒤 확인 완료를 선택해 주세요. 기존 답변은 그대로 두었습니다."
        : maxLength > 10_000
          ? "확인한 문항을 반영했습니다. AI 제안은 현재 최대 10,000자로 생성됩니다."
          : "확인한 실제 지원 문항을 편집기에 반영했습니다.",
    );
  };

  const runAi = async (mode: CoverLetterAiMode) => {
    if (!active.question.trim()) {
      setAiMessage("먼저 지원 문항을 입력해 주세요.");
      return;
    }
    if (!confirmedItems.has(active.id)) {
      setAiMessage("실제 지원 페이지에서 문항과 글자 수를 확인한 뒤 확인 완료를 선택해 주세요.");
      return;
    }
    if (mode === "revise" && !active.answer.trim()) {
      setAiMessage("첨삭할 현재 답변을 먼저 입력해 주세요.");
      return;
    }

    aiRequest.current?.abort();
    const controller = new AbortController();
    aiRequest.current = controller;
    const snapshot = snapshotOf(active);
    setAiBusy(true);
    setAiMessage("");
    setSuggestion(null);
    try {
      const result = await requestCoverLetterSuggestion(
        {
          question: active.question,
          ...(draft.jobPostingId && draft.positionId
            ? { postingId: draft.jobPostingId, positionId: draft.positionId }
            : { jobContext: draft.title }),
          maxLength: active.maxLength,
          mode,
          currentAnswer: mode === "revise" ? active.answer : "",
          questionConfirmed: true,
        },
        controller.signal,
      );
      if (aiRequest.current !== controller) return;
      setSuggestion({ result, snapshot });
      setAiMessage("AI 제안을 만들었습니다. 근거와 내용을 확인한 뒤 적용해 주세요.");
    } catch (error) {
      if (!controller.signal.aborted) {
        setAiMessage(error instanceof Error ? error.message : "AI 요청을 처리하지 못했습니다.");
      }
    } finally {
      if (aiRequest.current === controller) {
        aiRequest.current = null;
        setAiBusy(false);
      }
    }
  };

  const applySuggestion = () => {
    if (!suggestion) return;
    if (!confirmedItems.has(active.id)) {
      setAiMessage("문항 확인이 해제되어 AI 제안을 적용하지 않았습니다.");
      return;
    }
    if (!canApplyCoverLetterSuggestion(suggestion.snapshot, snapshotOf(active))) {
      setAiMessage(
        "AI 요청 뒤 문항이나 답변이 바뀌었습니다. 현재 내용을 덮어쓰지 않았으니 다시 생성해 주세요.",
      );
      return;
    }
    updateActive({ answer: suggestion.result.answer });
    setSuggestion(null);
    setAiMessage("AI 제안을 현재 답변에 적용했습니다. 사실과 표현을 최종 확인해 주세요.");
  };

  return (
    <div className="flex min-h-dvh flex-1 flex-col bg-white text-[#1c1d22]">
      {/* 도구 모음 */}
      <PageHead title="자기소개서 쓰기">
        <div className="flex min-w-0 items-center gap-1.5">
          <div className="flex shrink-0">
            <ToolButton icon={List} label="자소서 목록" href={ROUTES.coverLetters} />
            <ToolButton icon={FolderOpen} label="불러오기" href={ROUTES.coverLetters} />
            <ToolButton icon={FilePlus2} label="새 자소서" href={ROUTES.coverLetterNew} />
            <ToolButton icon={Download} label="내보내기" onClick={exportDraft} />
          </div>
          <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-[#e2e2de]" />
          <button
            type="button"
            aria-expanded={showFormCheck}
            aria-controls="cover-letter-form-check"
            onClick={() => {
              setFormCheckOpened(true);
              setShowFormCheck((visible) => !visible);
            }}
            className={cn(headButton, showFormCheck && "bg-[#f1f1ee]")}
          >
            <ChevronDown aria-hidden className={cn("size-3.5", showFormCheck && "rotate-180")} />
            지원 문항 확인
          </button>
          <button
            type="button"
            onClick={() => void runAi("draft")}
            disabled={aiBusy}
            className={headButton}
          >
            <Sparkles aria-hidden className="size-3.5" />
            {aiBusy ? "AI 작성 중…" : "AI 초안 생성"}
          </button>
          <button
            type="button"
            onClick={() => void runAi("revise")}
            disabled={aiBusy || !active.answer.trim()}
            className={headButton}
          >
            <Sparkles aria-hidden className="size-3.5" />
            AI 첨삭
          </button>
          <button
            type="button"
            onClick={() => void session.save()}
            disabled={state.busy || !state.dirty}
            className="ml-1 h-8 shrink-0 rounded-md bg-[#1c1d22] px-3.5 text-[13px] font-semibold text-white hover:bg-[#33353d] disabled:bg-[#e4e4e0] disabled:text-[#8a8c95]"
          >
            {state.busy ? "저장 중…" : "저장하기"}
          </button>
        </div>
      </PageHead>

      <div
        id="cover-letter-form-check"
        hidden={!showFormCheck}
        className="mx-auto w-full max-w-[760px] px-5 md:px-8"
      >
        {showFormCheck || formCheckOpened ? (
          <FormCheckPanel
            postingId={draft.jobPostingId || undefined}
            positionId={draft.positionId || undefined}
            applicationUrl={applicationUrl}
            purpose="prepare_draft"
            onUseQuestion={useConfirmedQuestion}
          />
        ) : null}
      </div>
      <div className="mx-auto w-full max-w-[760px] px-5 md:px-8">
        {state.error && (
          <div
            role="alert"
            className="my-3 rounded-md bg-[#fbeeea] px-3.5 py-2.5 text-[13px] text-[#b0452f]"
          >
            <p>{state.error} 입력 내용은 화면에 유지됩니다.</p>
            <button
              onClick={exportDraft}
              className="mt-1.5 mr-4 font-semibold underline underline-offset-[3px]"
            >
              작성 내용 내보내기
            </button>
            {state.exists && (
              <button
                onClick={() => {
                  if (
                    window.confirm(
                      "현재 화면의 작성 내용을 바꾸고 저장된 내용을 다시 불러올까요? 필요한 내용은 먼저 내보내 주세요.",
                    )
                  ) {
                    cancelAiRequest();
                    setConfirmedItems(new Set());
                    setSuggestion(null);
                    void session.load();
                  }
                }}
                className="mt-1.5 font-semibold underline underline-offset-[3px]"
              >
                저장된 내용 다시 불러오기
              </button>
            )}
          </div>
        )}
        <AiSuggestionPanel
          busy={aiBusy}
          message={aiMessage}
          suggestion={suggestion?.result ?? null}
          onApply={applySuggestion}
          onClose={() => setSuggestion(null)}
        />
      </div>
      {/* 편집 영역 */}
      <div className="flex flex-1 justify-center px-5 pt-6 pb-10 md:px-8">
        <div className="flex w-full max-w-[760px] flex-col gap-4 md:flex-row md:items-start md:gap-5">
          <div
            className="flex items-center justify-between gap-2 border-b border-[#f0f0ee] pb-2 md:hidden"
            aria-label="문항 이동"
          >
            <button
              type="button"
              disabled={activeIndex === 0}
              onClick={() => setActiveIndex(activeIndex - 1)}
              className="min-h-9 rounded-md px-3 text-[13px] font-medium text-[#5c5e68] hover:bg-[#f6f6f4] disabled:opacity-40"
            >
              이전
            </button>
            <span role="status" className="text-[13px] font-semibold tabular-nums">
              {items.length ? activeIndex + 1 : 0} / {items.length}번 문항
            </span>
            <button
              type="button"
              disabled={activeIndex >= items.length - 1}
              onClick={() => setActiveIndex(activeIndex + 1)}
              className="min-h-9 rounded-md px-3 text-[13px] font-medium text-[#5c5e68] hover:bg-[#f6f6f4] disabled:opacity-40"
            >
              다음
            </button>
          </div>
          {/* 문항 번호 탭: PC는 세로, 모바일은 가로 */}
          <div className="flex shrink-0 flex-wrap gap-0.5 md:mt-0.5 md:flex-col">
            {items.map((item, index) => (
              <button
                key={item.id}
                type="button"
                aria-label={`${index + 1}번 문항 · ${item.answer.trim() ? "답변 있음" : "답변 없음"}`}
                aria-pressed={index === activeIndex}
                onClick={() => {
                  cancelAiRequest();
                  setActiveIndex(index);
                  setSuggestion(null);
                  setAiMessage("");
                }}
                className={cn(
                  "relative size-8 rounded-md text-[13px] font-medium text-[#8a8c95] tabular-nums hover:bg-[#f6f6f4]",
                  index === activeIndex &&
                    "bg-[#f1f1ee] font-semibold text-[#1c1d22] hover:bg-[#f1f1ee]",
                )}
              >
                {index + 1}
                {!!item.answer.trim() && (
                  <span
                    aria-hidden
                    className="absolute top-1 right-1 size-1 rounded-full bg-[#2c9d82]"
                  />
                )}
              </button>
            ))}
            <button type="button" aria-label="문항 추가" onClick={addItem} className={sideButton}>
              <Plus aria-hidden className="size-4" />
            </button>
            <button
              type="button"
              aria-label="현재 문항 삭제"
              onClick={removeActive}
              disabled={items.length === 1}
              className={sideButton}
            >
              <Minus aria-hidden className="size-4" />
            </button>
          </div>

          <div className="flex min-h-[480px] min-w-0 flex-1 flex-col">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-[#f0f0ee] pb-3">
              <input
                aria-label="자기소개서 제목"
                value={draft.title}
                maxLength={300}
                onChange={(event) => session.change({ ...draft, title: event.target.value })}
                className="min-w-0 basis-full bg-transparent pb-1 text-[24px] leading-[1.3] font-bold tracking-[-0.02em] text-[#1c1d22] outline-none placeholder:text-[#c4c5cb]"
              />
              <span className="rounded-full bg-[#f1f1ee] px-2.5 py-0.5 text-xs font-medium text-[#1c1d22] tabular-nums">
                답변 작성 {answeredCount}/{items.length}
              </span>
              <span role="status" className="text-xs text-[#8a8c95]">
                {state.error
                  ? "저장 여부 미확인"
                  : state.busy
                    ? "저장 중…"
                    : state.dirty
                      ? "저장 대기 중"
                      : savedAt
                        ? "저장됨"
                        : "작성 시작"}
              </span>
              <Link
                href={ROUTES.jobs}
                className="ml-auto text-[13px] font-medium text-[#5c5e68] hover:text-[#1c1d22]"
              >
                공고 목록
              </Link>
            </div>

            <div className="flex flex-1 flex-col pt-4">
              <span className="text-xs font-medium text-[#8a8c95]">지원 문항</span>
              <textarea
                aria-label="질문"
                value={active.question}
                onChange={(event) => changeQuestion(event.target.value)}
                placeholder="질문을 입력하세요."
                rows={3}
                className="mt-1 field-sizing-content min-h-[56px] w-full resize-none bg-transparent text-[16px] leading-7 font-semibold text-[#1c1d22] outline-none placeholder:font-medium placeholder:text-[#b4b6bd]"
              />
              <div className="mt-2 flex flex-wrap items-center gap-x-6 gap-y-2 border-y border-[#f0f0ee] py-2.5">
                <label className="flex items-start gap-2 text-xs text-[#5c5e68]">
                  <input
                    type="checkbox"
                    checked={confirmedItems.has(active.id)}
                    onChange={(event) => confirmQuestion(event.target.checked)}
                    className="mt-0.5 accent-[#1c1d22]"
                  />
                  실제 지원 페이지에서 이 문항과 글자 수를 확인했습니다.
                </label>
                <label className="flex items-center gap-2 text-xs text-[#5c5e68]">
                  글자 수 제한
                  <input
                    type="number"
                    min={0}
                    max={10_000}
                    value={active.maxLength}
                    onChange={(event) => changeMaxLength(Number(event.target.value) || 0)}
                    className="h-7 w-20 rounded-[5px] border border-[#e2e2de] bg-white px-2 text-[13px] text-[#1c1d22] tabular-nums outline-none hover:border-[#c9c9c4] focus:border-[#1c1d22]"
                  />
                  <span className="text-[#8a8c95]">0은 제한 미표기</span>
                </label>
              </div>
              <span className="mt-4 text-xs font-medium text-[#8a8c95]">내 답변</span>
              <textarea
                aria-label="답변"
                value={active.answer}
                onChange={(event) => updateActive({ answer: event.target.value })}
                placeholder="답변을 입력하세요"
                className="mt-1 field-sizing-content min-h-64 w-full flex-1 resize-none bg-transparent text-[15px] leading-7 text-[#1c1d22] outline-none placeholder:text-[#b4b6bd]"
              />
              <CharacterCount text={active.answer} maxLength={active.maxLength} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function ToolButton({
  icon: Icon,
  label,
  href,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  href?: string;
  onClick?: () => void;
}) {
  const content = (
    <>
      <Icon aria-hidden className="size-4" />
      <span className="sr-only xl:not-sr-only">{label}</span>
    </>
  );
  const className =
    "inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-[13px] font-medium text-[#5c5e68] hover:bg-[#f6f6f4] hover:text-[#1c1d22]";

  return href ? (
    <Link href={href} className={className}>
      {content}
    </Link>
  ) : (
    <button type="button" className={className} onClick={onClick}>
      {content}
    </button>
  );
}

function snapshotOf(item: CoverLetterItem): CoverLetterSuggestionSnapshot {
  return {
    itemId: item.id,
    question: item.question,
    answer: item.answer,
    maxLength: item.maxLength,
  };
}

function AiSuggestionPanel({
  busy,
  message,
  suggestion,
  onApply,
  onClose,
}: {
  busy: boolean;
  message: string;
  suggestion: CoverLetterAiSuggestion | null;
  onApply: () => void;
  onClose: () => void;
}) {
  if (!busy && !message && !suggestion) return null;
  return (
    <section
      aria-label="AI 자소서 제안"
      className="my-3 rounded-md border border-[#ececea] bg-white p-4 text-[13px]"
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[13px] font-semibold text-[#5c5e68]">AI 자소서 제안</h3>
        {suggestion && (
          <button
            type="button"
            onClick={onClose}
            className="text-xs text-[#8a8c95] hover:text-[#1c1d22]"
          >
            닫기
          </button>
        )}
      </div>
      <p role="status" aria-live="polite" className="mt-1 text-xs leading-5 text-[#5c5e68]">
        {busy ? "저장된 경험을 확인해 제안을 작성하고 있습니다…" : message}
      </p>
      {suggestion && (
        <div className="mt-3 space-y-3">
          <div className="rounded-md bg-[#f6f6f4] px-3.5 py-3">
            <p className="text-sm leading-7 whitespace-pre-wrap text-[#1c1d22]">
              {suggestion.answer}
            </p>
            <p className="mt-2 text-xs text-[#8a8c95]">
              공백 포함 {suggestion.characterCount.toLocaleString()}자
              {suggestion.maxLength > 0
                ? ` · 권장 ${suggestion.minimumLength.toLocaleString()}~${suggestion.maxLength.toLocaleString()}자 · 목표 ${suggestion.targetLength.toLocaleString()}자`
                : " · 제한 미표기"}
              {` · ${suggestion.model}`}
            </p>
          </div>
          {suggestion.safetyTrimmed && (
            <p className="text-xs text-[#b0452f]">
              모델 답변이 제한을 넘어 서버에서 안전하게 줄였습니다. 문장 연결을 확인해 주세요.
            </p>
          )}
          {suggestion.minimumLength > 0 && suggestion.characterCount < suggestion.minimumLength && (
            <p className="text-xs text-[#b0452f]">
              분량 미달: 보정 후에도 최소 권장 분량보다
              {` ${(suggestion.minimumLength - suggestion.characterCount).toLocaleString()}자 `}
              짧아 현재 결과를 그대로 제공합니다.
            </p>
          )}
          {suggestion.corrected && (
            <p className="text-xs text-[#5c5e68]">
              최초 제안의 분량 또는 공고·경험 연결을 서버가 한 번 보정했습니다.
            </p>
          )}
          {!!suggestion.matchedJobRequirementIds.length && (
            <p className="text-xs text-[#5c5e68]">
              실제 공고 근거 {suggestion.matchedJobRequirementIds.length.toLocaleString()}개를
              연결했습니다.
            </p>
          )}
          <div>
            <h4 className="text-xs font-semibold text-[#1c1d22]">작성·교정 이유</h4>
            <ul className="mt-1 list-inside list-disc text-xs leading-5 text-[#5c5e68]">
              {suggestion.reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="text-xs font-semibold text-[#1c1d22]">사용한 경험 근거</h4>
            {suggestion.evidence.length ? (
              <ul className="mt-1 space-y-1 text-xs leading-5 text-[#5c5e68]">
                {suggestion.evidence.map((evidence) => (
                  <li key={evidence.experienceId}>
                    <strong>{evidence.title}</strong>
                    {evidence.usedFacts.length ? ` · ${evidence.usedFacts.join(" · ")}` : ""}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-xs text-[#8a8c95]">답변에 연결한 저장 경험이 없습니다.</p>
            )}
          </div>
          {!!suggestion.missingInformation.length && (
            <div>
              <h4 className="text-xs font-semibold text-[#b0452f]">추가 확인이 필요한 정보</h4>
              <ul className="mt-1 list-inside list-disc text-xs leading-5 text-[#b0452f]">
                {suggestion.missingInformation.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-xs text-[#8a8c95]">
            AI 제안은 자동 저장·제출되지 않습니다. 경험 사실과 기업 표현을 확인한 뒤 적용하세요.
          </p>
          <button
            type="button"
            onClick={onApply}
            className="inline-flex h-8 items-center rounded-md bg-[#1c1d22] px-3.5 text-[13px] font-semibold text-white hover:bg-[#33353d]"
          >
            현재 답변에 적용
          </button>
        </div>
      )}
    </section>
  );
}

/** 글자 수 (공백 포함 / 공백 제외). maxLength 0은 제한이 정해지지 않은 문항 */
function CharacterCount({ text, maxLength }: { text: string; maxLength: number }) {
  const length = [...text].length;
  const withoutSpaces = [...text.replace(/\s/gu, "")].length;
  const ratio = maxLength > 0 ? Math.min(1, length / maxLength) : 0;
  return (
    <div className="mt-3 flex items-center gap-4 border-t border-[#f0f0ee] pt-3">
      <p className="shrink-0 text-[13px] text-[#5c5e68] tabular-nums">
        <strong
          className={cn("text-[#1c1d22]", maxLength > 0 && length > maxLength && "text-[#b0452f]")}
        >
          {length.toLocaleString()}
        </strong>
        {maxLength > 0 ? ` / ${maxLength.toLocaleString()}` : " (제한 미표기)"}{" "}
        <span className="text-xs text-[#8a8c95]">
          ( 공백 포함 · 공백 제외 {withoutSpaces.toLocaleString()} )
        </span>
      </p>
      <span className="h-1 flex-1 overflow-hidden rounded-full bg-[#ececea]">
        <span className="block h-full bg-[#1c1d22]" style={{ width: `${ratio * 100}%` }} />
      </span>
    </div>
  );
}
