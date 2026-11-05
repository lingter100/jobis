"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChevronDown, List, Minus, Plus, type LucideIcon } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import type { CoverLetterItem } from "@/features/cover-letter/types";
import { useJobPosting } from "@/features/job-posting/api";
import { findMockJobPosting } from "@/features/job-posting/mocks/job-postings";
import type { JobPosting } from "@/features/job-posting/types";
import { cn } from "@/lib/utils";
import { FormCheckPanel } from "@/features/application-form/FormCheckPanel";

const DEFAULT_MAX_LENGTH = 1000;

function createEmptyItem(index: number): CoverLetterItem {
  return { id: `new-${index}`, question: "", answer: "", maxLength: DEFAULT_MAX_LENGTH };
}

type Draft = { title: string; items: CoverLetterItem[] };

const DRAFT_KEY_PREFIX = "b103.coverLetterDraft.";

function draftFor(posting: JobPosting | undefined, positionId: string | null): Draft {
  const position = posting?.positions.find((p) => p.id === positionId) ?? posting?.positions[0];
  if (!posting || !position) return { title: "새 자기소개서", items: [createEmptyItem(0)] };
  const items = position.questions.map((q) => ({
    id: q.id,
    question: q.question,
    answer: "",
    // 0은 공고에 글자 수 제한이 적혀 있지 않은 문항
    maxLength: q.maxLength,
  }));
  // 공개된 문항이 없는 공고는 빈 문항 하나로 시작해 지원서의 문항을 직접 옮겨 적는다
  return {
    title: `${posting.companyName} ${position.name}`,
    items: items.length ? items : [createEmptyItem(0)],
  };
}

/** 작성 중인 자소서를 이 브라우저에 자동 저장한다. 저장소를 못 쓰는 환경이면 저장하지 않는다. */
function loadDraft(key: string): Draft | null {
  try {
    const raw = window.localStorage.getItem(DRAFT_KEY_PREFIX + key);
    return raw ? (JSON.parse(raw) as Draft) : null;
  } catch {
    return null;
  }
}

function saveDraft(key: string, draft: Draft) {
  try {
    window.localStorage.setItem(DRAFT_KEY_PREFIX + key, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

/**
 * 공고에서 넘어온 경우(?jobId=&positionId=) 그 직무의 문항으로 시작한다.
 * 더미 공고가 아니면 공고 API에서 공고를 받아 문항을 가져온다.
 */
export function CoverLetterEditor() {
  const searchParams = useSearchParams();
  const jobId = searchParams.get("jobId");
  const positionId = searchParams.get("positionId");
  const mock = jobId ? findMockJobPosting(jobId) : undefined;
  const fetched = useJobPosting(jobId && !mock ? jobId : null);

  if (jobId && !mock && fetched.status === "loading") {
    return (
      <p className="flex-1 py-24 text-center text-sm text-[#777]">공고 문항을 불러오는 중입니다…</p>
    );
  }
  const posting = mock ?? (fetched.status === "ready" ? fetched.data : undefined);
  const draftKey = `${jobId ?? "new"}:${positionId ?? ""}`;
  const position = posting?.positions.find((p) => p.id === positionId) ?? posting?.positions[0];
  return (
    <EditorBody
      key={draftKey}
      draftKey={draftKey}
      initial={draftFor(posting, positionId)}
      applicationUrl={position?.applyUrl || posting?.applyUrl}
    />
  );
}

/** 자소서 편집기: 상단 도구 모음 + 문항 번호 탭 + 질문·답변 입력 + 글자 수 */
function EditorBody({
  draftKey,
  initial,
  applicationUrl,
}: {
  draftKey: string;
  initial: Draft;
  applicationUrl?: string;
}) {
  const [showFormCheck, setShowFormCheck] = useState(false);
  const [formCheckOpened, setFormCheckOpened] = useState(false);
  const [items, setItems] = useState<CoverLetterItem[]>(() => {
    const saved = loadDraft(draftKey)?.items;
    return Array.isArray(saved) && saved.length > 0 ? saved : initial.items;
  });
  const [initialItems] = useState(items);
  const [saveResult, setSaveResult] = useState<{ items: CoverLetterItem[]; saved: boolean } | null>(
    null,
  );

  // 입력이 멈추고 1초 뒤 자동 저장
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSaveResult({ items, saved: saveDraft(draftKey, { title: initial.title, items }) });
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [draftKey, initial.title, items]);
  const hasUnsavedChanges = saveResult?.saved ? saveResult.items !== items : initialItems !== items;

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const persist = () => saveDraft(draftKey, { title: initial.title, items });
    const warn = (event: BeforeUnloadEvent) => {
      if (persist()) return;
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
      if (
        !persist() &&
        !window.confirm("아직 저장하지 못한 내용이 있습니다. 페이지를 이동할까요?")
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
  }, [draftKey, hasUnsavedChanges, initial.title, items]);

  const [activeIndex, setActiveIndex] = useState(0);
  const active = items[activeIndex];
  const answeredCount = items.filter((item) => item.answer.trim()).length;

  const updateActive = (patch: Partial<CoverLetterItem>) =>
    setItems((prev) => prev.map((item, i) => (i === activeIndex ? { ...item, ...patch } : item)));

  const addItem = () => {
    const ids = new Set(items.map((item) => item.id));
    let index = items.length;
    while (ids.has(createEmptyItem(index).id)) index += 1;
    setItems([...items, createEmptyItem(index)]);
    setActiveIndex(items.length);
  };

  const removeActive = () => {
    if (items.length === 1) return;
    if (
      (active.question.trim() || active.answer.trim()) &&
      !window.confirm("이 문항과 작성한 답변을 삭제할까요?")
    )
      return;
    setItems((prev) => prev.filter((_, i) => i !== activeIndex));
    setActiveIndex(Math.min(activeIndex, items.length - 2));
  };

  return (
    <div className="flex flex-1 flex-col bg-[#f6f8fb]">
      {/* 도구 모음 */}
      <div className="flex min-h-[60px] items-center gap-2 border-b border-[#e1e7ed] bg-white px-4 md:px-6">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <div className="flex shrink-0">
            <ToolButton icon={List} label="자소서 목록" href={ROUTES.coverLetters} />
          </div>
          <span aria-hidden className="h-8 w-px shrink-0 bg-[#ddd]" />
          <button
            type="button"
            aria-expanded={showFormCheck}
            aria-controls="cover-letter-form-check"
            onClick={() => {
              setFormCheckOpened(true);
              setShowFormCheck((visible) => !visible);
            }}
            className="flex h-8 shrink-0 items-center gap-1 rounded-full border border-primary/30 bg-accent px-3 text-xs text-primary"
          >
            <ChevronDown aria-hidden className={cn("size-4", showFormCheck && "rotate-180")} />
            지원 문항 확인
          </button>
        </div>
      </div>

      <div
        id="cover-letter-form-check"
        hidden={!showFormCheck}
        className="mx-auto w-full max-w-[820px] px-4"
      >
        {showFormCheck || formCheckOpened ? (
          <FormCheckPanel applicationUrl={applicationUrl} purpose="prepare_draft" />
        ) : null}
      </div>
      {/* 편집 영역 */}
      <div className="flex flex-1 justify-center px-2 py-4 md:px-4 md:py-8">
        <div className="flex w-full max-w-[820px] flex-col gap-4 md:flex-row md:items-start">
          <div
            className="flex items-center justify-between gap-2 rounded-lg border bg-white p-2 md:hidden"
            aria-label="문항 이동"
          >
            <button
              type="button"
              disabled={activeIndex === 0}
              onClick={() => setActiveIndex(activeIndex - 1)}
              className="min-h-11 rounded-lg px-3 text-sm text-primary disabled:opacity-40"
            >
              이전
            </button>
            <span role="status" className="text-sm font-semibold">
              {items.length ? activeIndex + 1 : 0} / {items.length}번 문항
            </span>
            <button
              type="button"
              disabled={activeIndex >= items.length - 1}
              onClick={() => setActiveIndex(activeIndex + 1)}
              className="min-h-11 rounded-lg px-3 text-sm text-primary disabled:opacity-40"
            >
              다음
            </button>
          </div>
          {/* 문항 번호 탭: PC는 세로, 모바일은 가로 */}
          <div className="flex shrink-0 flex-wrap gap-1 md:mt-[34px] md:flex-col">
            {items.map((item, index) => (
              <button
                key={item.id}
                type="button"
                aria-label={`${index + 1}번 문항 · ${item.answer.trim() ? "답변 있음" : "답변 없음"}`}
                aria-pressed={index === activeIndex}
                onClick={() => setActiveIndex(index)}
                className={cn(
                  "relative size-10 rounded-lg border border-[#d8e2eb] bg-white text-sm font-semibold text-[#475467] hover:border-primary",
                  index === activeIndex && "border-primary bg-primary text-white",
                )}
              >
                {index + 1}
                {!!item.answer.trim() && (
                  <span
                    aria-hidden
                    className="absolute top-1 right-1 size-1.5 rounded-full bg-emerald-500 ring-1 ring-white"
                  />
                )}
              </button>
            ))}
            <button
              type="button"
              aria-label="문항 추가"
              onClick={addItem}
              className="flex size-10 items-center justify-center rounded-lg border border-[#d8e2eb] bg-white text-[#526273] hover:border-primary"
            >
              <Plus aria-hidden className="size-4" />
            </button>
            <button
              type="button"
              aria-label="현재 문항 삭제"
              onClick={removeActive}
              disabled={items.length === 1}
              className="flex size-10 items-center justify-center rounded-lg border border-[#d8e2eb] bg-white text-[#526273] hover:border-primary disabled:opacity-40"
            >
              <Minus aria-hidden className="size-4" />
            </button>
          </div>

          <div className="flex min-h-[480px] min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[#e1e7ed] bg-white shadow-sm">
            <div className="flex flex-wrap items-center gap-2 border-b border-[#e1e7ed] bg-[#f8fafc] px-4 py-4 md:px-6">
              <span className="basis-full text-xl font-bold break-words text-navy">
                {initial.title}
              </span>
              <span className="rounded-full bg-accent px-2.5 py-1 text-xs font-medium text-primary">
                답변 작성 {answeredCount}/{items.length}
              </span>
              <span role="status" className="text-xs text-[#667085]">
                {saveResult?.items !== items
                  ? "저장 대기 중"
                  : saveResult.saved
                    ? "이 브라우저에 저장됨"
                    : "저장하지 못했어요. 페이지를 닫기 전에 내용을 복사해 주세요."}
              </span>
              <Link
                href={ROUTES.jobs}
                className="ml-auto rounded-lg px-2 py-1 text-xs font-medium text-primary hover:bg-accent"
              >
                공고 목록
              </Link>
            </div>

            <div className="flex flex-1 flex-col gap-3 px-4 py-5 md:px-6">
              <span className="text-sm font-semibold text-[#344054]">지원 문항</span>
              <textarea
                aria-label="질문"
                value={active.question}
                onChange={(event) => updateActive({ question: event.target.value })}
                placeholder="질문을 입력하세요."
                rows={3}
                className="resize-y rounded-xl border border-[#d8e2eb] bg-[#f8fafc] p-3 text-base leading-6 font-medium text-[#344054] outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
              />
              <span className="mt-2 text-sm font-semibold text-[#344054]">내 답변</span>
              <textarea
                aria-label="답변"
                value={active.answer}
                onChange={(event) => updateActive({ answer: event.target.value })}
                placeholder="답변을 입력하세요"
                className="min-h-64 flex-1 resize-y rounded-xl border border-[#d8e2eb] px-4 py-3 text-base leading-7 text-[#344054] outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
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
}: {
  icon: LucideIcon;
  label: string;
  href?: string;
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
    <button type="button" className={className}>
      {content}
    </button>
  );
}

/** 글자 수 (공백 포함 / 공백 제외). maxLength 0은 제한이 정해지지 않은 문항 */
function CharacterCount({ text, maxLength }: { text: string; maxLength: number }) {
  const length = text.length;
  const withoutSpaces = text.replace(/s/g, "").length;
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
