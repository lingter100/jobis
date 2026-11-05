"use client";

import { useEffect, useRef, useState } from "react";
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
import { findMockJobPosting } from "@/features/job-posting/mocks/job-postings";
import type { JobPosting } from "@/features/job-posting/types";
import { cn } from "@/lib/utils";
import {
  FormCheckPanel,
  type ConfirmedFormQuestion,
} from "@/features/application-form/FormCheckPanel";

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
  } catch {
    // 저장소를 쓸 수 없으면 화면을 연 동안만 유지한다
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
  const aiRequest = useRef<AbortController | null>(null);
  const [items, setItems] = useState<CoverLetterItem[]>(
    () => loadDraft(draftKey)?.items ?? initial.items,
  );
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [confirmedItems, setConfirmedItems] = useState<Set<string>>(() => new Set());
  const [aiBusy, setAiBusy] = useState(false);
  const [aiMessage, setAiMessage] = useState("");
  const [suggestion, setSuggestion] = useState<{
    result: CoverLetterAiSuggestion;
    snapshot: CoverLetterSuggestionSnapshot;
  } | null>(null);

  // 입력이 멈추고 1초 뒤 자동 저장
  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveDraft(draftKey, { title: initial.title, items });
      setSavedAt(new Date());
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [draftKey, initial.title, items]);
  useEffect(
    () => () => {
      aiRequest.current?.abort();
    },
    [],
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const active = items[activeIndex];

  const updateActive = (patch: Partial<CoverLetterItem>) =>
    setItems((prev) => prev.map((item, i) => (i === activeIndex ? { ...item, ...patch } : item)));

  const cancelAiRequest = () => {
    aiRequest.current?.abort();
    aiRequest.current = null;
    setAiBusy(false);
  };

  const addItem = () => {
    cancelAiRequest();
    setItems((prev) => [...prev, createEmptyItem(prev.length)]);
    setActiveIndex(items.length);
    setSuggestion(null);
    setAiMessage("");
  };

  const removeActive = () => {
    if (items.length === 1) return;
    cancelAiRequest();
    setItems((prev) => prev.filter((_, i) => i !== activeIndex));
    setConfirmedItems((prev) => {
      const next = new Set(prev);
      next.delete(active.id);
      return next;
    });
    setSuggestion(null);
    setActiveIndex(Math.max(0, activeIndex - 1));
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

  const useConfirmedQuestion = ({ question, maxLength }: ConfirmedFormQuestion) => {
    cancelAiRequest();
    updateActive({ question, maxLength: Math.min(10_000, maxLength) });
    setConfirmedItems((prev) => new Set(prev).add(active.id));
    setSuggestion(null);
    setAiMessage(
      maxLength > 10_000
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
          jobContext: initial.title,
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
    <div className="flex flex-1 flex-col bg-[#f1f1f1]">
      {/* 도구 모음 */}
      <div className="flex h-[60px] items-center gap-2 border-b border-[#ddd] bg-white px-2 md:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto">
          <div className="flex shrink-0">
            <ToolButton icon={List} label="자소서목록" href={ROUTES.coverLetters} />
            <ToolButton icon={FolderOpen} label="불러오기" />
            <ToolButton icon={FilePlus2} label="새자소서" href={ROUTES.coverLetterNew} />
            <ToolButton icon={Download} label="내보내기" />
          </div>
          <span aria-hidden className="h-8 w-px shrink-0 bg-[#ddd]" />
          <button
            type="button"
            onClick={() => void runAi("draft")}
            disabled={aiBusy}
            className="flex h-8 shrink-0 items-center gap-1 rounded-full border border-primary/30 bg-accent px-3 text-xs text-primary disabled:opacity-50"
          >
            <Sparkles aria-hidden className="size-3.5" />
            {aiBusy ? "AI 작성 중…" : "AI 초안 생성"}
          </button>
          <button
            type="button"
            onClick={() => void runAi("revise")}
            disabled={aiBusy || !active.answer.trim()}
            className="flex h-8 shrink-0 items-center gap-1 rounded-full border border-primary/30 px-3 text-xs text-primary disabled:opacity-50"
          >
            <Sparkles aria-hidden className="size-3.5" />
            AI 첨삭
          </button>
        </div>
        <button
          type="button"
          className="h-10 shrink-0 rounded-md bg-primary px-5 text-sm font-semibold text-white md:w-[120px]"
        >
          저장하기
        </button>
      </div>

      <div className="mx-auto w-full max-w-[820px] px-4">
        <FormCheckPanel
          applicationUrl={applicationUrl}
          purpose="prepare_draft"
          onUseQuestion={useConfirmedQuestion}
        />
        <AiSuggestionPanel
          busy={aiBusy}
          message={aiMessage}
          suggestion={suggestion?.result ?? null}
          onApply={applySuggestion}
          onClose={() => setSuggestion(null)}
        />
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
                onClick={() => {
                  cancelAiRequest();
                  setActiveIndex(index);
                  setSuggestion(null);
                  setAiMessage("");
                }}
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
              <span className="text-sm font-semibold text-primary">{initial.title}</span>
              {savedAt && (
                <span className="text-[11px] text-[#999]">
                  자동 저장됨 {savedAt.toTimeString().slice(0, 5)}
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
                onChange={(event) => changeQuestion(event.target.value)}
                placeholder="질문을 입력하세요."
                rows={3}
                className="resize-none border-b border-[#ddd] pb-3 text-[15px] leading-6 font-semibold text-[#333] outline-none placeholder:font-normal placeholder:text-[#bbb]"
              />
              <label className="mt-3 flex items-start gap-2 text-xs text-[#666]">
                <input
                  type="checkbox"
                  checked={confirmedItems.has(active.id)}
                  onChange={(event) => confirmQuestion(event.target.checked)}
                  className="mt-0.5"
                />
                실제 지원 페이지에서 이 문항과 글자 수를 확인했습니다.
              </label>
              <label className="mt-2 flex items-center gap-2 text-xs text-[#666]">
                글자 수 제한
                <input
                  type="number"
                  min={0}
                  max={10_000}
                  value={active.maxLength}
                  onChange={(event) => changeMaxLength(Number(event.target.value) || 0)}
                  className="w-24 rounded border border-[#ddd] px-2 py-1"
                />
                <span>0은 제한 미표기</span>
              </label>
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
      className="my-3 rounded-md border border-primary/20 bg-white p-4 text-sm"
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-semibold">AI 자소서 제안</h3>
        {suggestion && (
          <button type="button" onClick={onClose} className="text-xs text-[#777] underline">
            닫기
          </button>
        )}
      </div>
      <p role="status" aria-live="polite" className="mt-1 text-xs text-[#666]">
        {busy ? "저장된 경험을 확인해 제안을 작성하고 있습니다…" : message}
      </p>
      {suggestion && (
        <div className="mt-3 space-y-3">
          <div className="rounded border border-[#e4e4e4] bg-[#fafafa] p-3">
            <p className="leading-6 whitespace-pre-wrap text-[#333]">{suggestion.answer}</p>
            <p className="mt-2 text-xs text-[#777]">
              공백 포함 {suggestion.characterCount.toLocaleString()}자
              {suggestion.maxLength > 0
                ? ` / ${suggestion.maxLength.toLocaleString()}자`
                : " · 제한 미표기"}
              {` · ${suggestion.model}`}
            </p>
          </div>
          {suggestion.safetyTrimmed && (
            <p className="text-xs text-amber-700">
              모델 답변이 제한을 넘어 서버에서 안전하게 줄였습니다. 문장 연결을 확인해 주세요.
            </p>
          )}
          <div>
            <h4 className="text-xs font-semibold text-[#555]">작성·교정 이유</h4>
            <ul className="mt-1 list-inside list-disc text-xs text-[#666]">
              {suggestion.reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="text-xs font-semibold text-[#555]">사용한 경험 근거</h4>
            {suggestion.evidence.length ? (
              <ul className="mt-1 space-y-1 text-xs text-[#666]">
                {suggestion.evidence.map((evidence) => (
                  <li key={evidence.experienceId}>
                    <strong>{evidence.title}</strong>
                    {evidence.usedFacts.length ? ` · ${evidence.usedFacts.join(" · ")}` : ""}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-xs text-[#777]">답변에 연결한 저장 경험이 없습니다.</p>
            )}
          </div>
          {!!suggestion.missingInformation.length && (
            <div>
              <h4 className="text-xs font-semibold text-amber-700">추가 확인이 필요한 정보</h4>
              <ul className="mt-1 list-inside list-disc text-xs text-amber-700">
                {suggestion.missingInformation.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-xs text-[#777]">
            AI 제안은 자동 저장·제출되지 않습니다. 경험 사실과 기업 표현을 확인한 뒤 적용하세요.
          </p>
          <button
            type="button"
            onClick={onApply}
            className="rounded bg-primary px-4 py-2 text-xs font-semibold text-white"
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
  const length = text.length;
  const withoutSpaces = text.replace(/\s/g, "").length;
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
