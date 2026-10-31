"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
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
import type { CoverLetterItem } from "@/features/cover-letter/types";
import { useJobPosting } from "@/features/job-posting/api";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { coverLetterApi, type DraftContent } from "../api";
import { DraftSession } from "../draft-session";
import type { JobPosting } from "@/features/job-posting/types";
import { cn } from "@/lib/utils";
import { FormCheckPanel, type FormCheckHandle } from "@/features/application-form/FormCheckPanel";

const DEFAULT_MAX_LENGTH = 1000;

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

  if (status === "loading" || (jobId && fetched.status === "loading")) {
    return (
      <p className="flex-1 py-24 text-center text-sm text-[#777]">공고 문항을 불러오는 중입니다…</p>
    );
  }
  if (!user || status !== "authenticated")
    return (
      <p className="p-8">
        로그인 후 자기소개서를 저장할 수 있습니다.{" "}
        <Link href={ROUTES.auth} className="underline">
          로그인
        </Link>
      </p>
    );
  if (letterId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(letterId))
    return <p className="p-8">올바른 자기소개서 주소가 아닙니다.</p>;
  const posting = fetched.status === "ready" ? fetched.data : undefined;
  const draftKey = `${user.id}:${letterId ?? "new"}:${jobId ?? ""}:${positionId ?? ""}`;
  const position = posting?.positions.find((p) => p.id === positionId) ?? posting?.positions[0];
  return (
    <EditorBody
      key={draftKey}
      ownerId={String(user.id)}
      exists={!!letterId}
      initial={{
        ...draftFor(posting, positionId),
        id: letterId ?? crypto.randomUUID(),
        jobPostingId: jobId,
        positionId,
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
  const formCheck = useRef<FormCheckHandle>(null);
  const [session] = useState(() => new DraftSession(ownerId, initial, exists, coverLetterApi));
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  const { draft, savedAt } = state;
  const items = draft.items;
  const setItems = (update: (before: CoverLetterItem[]) => CoverLetterItem[]) =>
    session.change({ ...draft, items: update(items) });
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
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    const guard = (event: MouseEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest("a[href]") &&
        !window.confirm("저장하지 않은 내용이 있습니다. 페이지를 이동할까요?")
      ) {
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
  const [activeIndex, setActiveIndex] = useState(0);
  const active = items[Math.min(activeIndex, items.length - 1)];

  const updateActive = (patch: Partial<CoverLetterItem>) =>
    setItems((prev) => prev.map((item, i) => (i === activeIndex ? { ...item, ...patch } : item)));

  const addItem = () => {
    if (items.length >= 60) return;
    setItems((prev) => [...prev, createEmptyItem()]);
    setActiveIndex(items.length);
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

  if (state.loading) return <p className="p-8">저장된 자기소개서를 불러오는 중입니다…</p>;
  if (state.exists && !state.savedAt)
    return (
      <div className="p-8">
        <p role="alert">{state.error}</p>
        <button onClick={() => void session.load()} className="mt-3 underline">
          다시 불러오기
        </button>
      </div>
    );

  const removeActive = () => {
    if (items.length === 1) return;
    setItems((prev) => prev.filter((_, i) => i !== activeIndex));
    setActiveIndex(Math.max(0, activeIndex - 1));
  };

  return (
    <div className="flex flex-1 flex-col bg-[#f1f1f1]">
      {/* 도구 모음 */}
      <div className="flex h-[60px] items-center gap-2 border-b border-[#ddd] bg-white px-2 md:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto">
          <div className="flex shrink-0">
            <ToolButton icon={List} label="자소서목록" href={ROUTES.coverLetters} />
            <ToolButton icon={FolderOpen} label="불러오기" href={ROUTES.coverLetters} />
            <ToolButton icon={FilePlus2} label="새자소서" href={ROUTES.coverLetterNew} />
            <ToolButton icon={Download} label="내보내기" onClick={exportDraft} />
          </div>
          <span aria-hidden className="h-8 w-px shrink-0 bg-[#ddd]" />
          <button
            type="button"
            onClick={() => formCheck.current?.start()}
            className="flex h-8 shrink-0 items-center gap-1 rounded-full border border-primary/30 bg-accent px-3 text-xs text-primary"
          >
            <Sparkles aria-hidden className="size-3.5" />
            AI 초안 생성
          </button>
        </div>
        <button
          type="button"
          onClick={() => void session.save()}
          disabled={state.busy || !state.dirty}
          className="h-10 shrink-0 rounded-md bg-primary px-5 text-sm font-semibold text-white md:w-[120px]"
        >
          {state.busy ? "저장 중…" : "저장하기"}
        </button>
      </div>

      <div className="mx-auto w-full max-w-[820px] px-4">
        {state.error && (
          <div role="alert" className="my-3 rounded border border-red-300 bg-red-50 p-3 text-sm">
            <p>{state.error} 입력 내용은 화면에 유지됩니다.</p>
            <button onClick={exportDraft} className="mt-2 mr-4 underline">
              작성 내용 내보내기
            </button>
            {state.exists && (
              <button
                onClick={() => {
                  if (
                    window.confirm(
                      "현재 화면의 작성 내용을 바꾸고 중앙 저장본을 다시 불러올까요? 필요한 내용은 먼저 내보내 주세요.",
                    )
                  )
                    void session.load();
                }}
                className="underline"
              >
                중앙 저장본 다시 불러오기
              </button>
            )}
          </div>
        )}
        <FormCheckPanel applicationUrl={applicationUrl} purpose="prepare_draft" ref={formCheck} />
      </div>
      {/* 편집 영역 */}
      <div className="flex flex-1 justify-center px-2 py-4 md:px-4 md:py-8">
        <div className="flex w-full max-w-[740px] flex-col gap-2 md:flex-row md:items-start">
          {/* 문항 번호 탭: PC는 세로, 모바일은 가로 */}
          <div className="flex shrink-0 gap-1 md:mt-[34px] md:flex-col">
            {items.map((item, index) => (
              <button
                key={item.id}
                type="button"
                aria-label={`${index + 1}번 문항`}
                aria-pressed={index === activeIndex}
                onClick={() => setActiveIndex(index)}
                className={cn(
                  "size-8 rounded-sm bg-[#999] text-sm font-semibold text-white",
                  index === activeIndex && "bg-primary",
                )}
              >
                {index + 1}
              </button>
            ))}
            <button
              type="button"
              aria-label="문항 추가"
              onClick={addItem}
              className="flex size-8 items-center justify-center rounded-sm bg-[#999] text-white"
            >
              <Plus aria-hidden className="size-4" />
            </button>
            <button
              type="button"
              aria-label="현재 문항 삭제"
              onClick={removeActive}
              disabled={items.length === 1}
              className="flex size-8 items-center justify-center rounded-sm bg-[#999] text-white disabled:opacity-40"
            >
              <Minus aria-hidden className="size-4" />
            </button>
          </div>

          <div className="flex min-h-[600px] flex-1 flex-col">
            <div className="flex items-center gap-2 self-start rounded-t-md bg-white px-4 py-2">
              <input
                aria-label="자기소개서 제목"
                value={draft.title}
                maxLength={300}
                onChange={(event) => session.change({ ...draft, title: event.target.value })}
                className="min-w-0 text-sm font-semibold text-primary"
              />
              {savedAt && (
                <span className="text-[11px] text-[#999]">
                  {state.dirty ? "저장하지 않은 변경" : "중앙 저장됨"}{" "}
                  {new Date(savedAt).toLocaleTimeString("ko-KR", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              )}
              <Link
                href={ROUTES.jobs}
                className="rounded-sm border border-[#ddd] px-1 text-[11px] text-[#999]"
              >
                변경
              </Link>
            </div>

            <div className="flex flex-1 flex-col rounded-tr-md rounded-b-md bg-white px-4 pt-4 pb-3 shadow-sm md:px-6">
              <textarea
                aria-label="질문"
                value={active.question}
                onChange={(event) => updateActive({ question: event.target.value })}
                placeholder="질문을 입력하세요."
                rows={3}
                className="resize-none border-b border-[#ddd] pb-3 text-[15px] leading-6 font-semibold text-[#333] outline-none placeholder:font-normal placeholder:text-[#bbb]"
              />
              <textarea
                aria-label="답변"
                value={active.answer}
                onChange={(event) => updateActive({ answer: event.target.value })}
                placeholder="답변을 입력하세요"
                className="mt-4 flex-1 resize-none text-[15px] leading-7 text-[#333] outline-none placeholder:text-[#bbb]"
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
      <Icon aria-hidden className="size-5 text-[#777]" />
      <span className="text-[11px] text-[#777]">{label}</span>
    </>
  );
  const className = "flex w-16 flex-col items-center gap-0.5 py-1";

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

/** 글자 수 (공백 포함 / 공백 제외). maxLength 0은 제한이 정해지지 않은 문항 */
function CharacterCount({ text, maxLength }: { text: string; maxLength: number }) {
  const length = [...text].length;
  const withoutSpaces = [...text.replace(/\s/gu, "")].length;
  const ratio = maxLength > 0 ? Math.min(1, length / maxLength) : 0;
  return (
    <div className="mt-3 flex items-center gap-4 border-t border-[#eee] pt-3">
      <p className="shrink-0 text-sm text-[#555]">
        <strong
          className={cn("text-[#333]", maxLength > 0 && length > maxLength && "text-destructive")}
        >
          {length.toLocaleString()}
        </strong>
        {maxLength > 0 ? ` / ${maxLength.toLocaleString()}` : " (제한 미표기)"}{" "}
        <span className="text-xs text-[#999]">
          ( 공백 포함 · 공백 제외 {withoutSpaces.toLocaleString()} )
        </span>
      </p>
      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#eee]">
        <span className="block h-full bg-primary" style={{ width: `${ratio * 100}%` }} />
      </span>
    </div>
  );
}
