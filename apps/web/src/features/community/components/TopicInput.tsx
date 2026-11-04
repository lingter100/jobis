"use client";

import { useEffect, useId, useState } from "react";
import { X } from "lucide-react";

import { Input } from "@/components/ui/input";
import { communityApi } from "@/features/community/api";
import { COMMUNITY_LIMITS } from "@/features/community/constants";
import type { CommunityTopicSummary } from "@/features/community/types";
import { cn } from "@/lib/utils";

/** 서버와 같은 주제 이름 규칙: 글자·숫자·공백과 · & - + . */
const TOPIC_PATTERN = /^[\p{L}\p{N} ·&+.\-]+$/u;
const DEBOUNCE_MS = 300;

/** 앞뒤 공백을 지우고 연속 공백을 한 칸으로 정리한다. */
export function cleanTopicName(raw: string) {
  return raw.trim().replace(/\s+/g, " ");
}

/** 같은 주제 판단용 이름: 공백을 빼고 소문자로 바꾼다. */
function normalize(name: string) {
  return name.replace(/\s/g, "").toLowerCase();
}

/** 주제 이름이 규칙에 맞지 않으면 안내 문구를, 맞으면 null을 돌려준다. */
export function validateTopicName(name: string) {
  if ([...name].length > COMMUNITY_LIMITS.topicNameMax) {
    return `주제는 ${COMMUNITY_LIMITS.topicNameMax}자 이하로 입력해 주세요.`;
  }
  if (!TOPIC_PATTERN.test(name)) return "주제에는 글자·숫자·공백과 · & - + . 만 쓸 수 있어요.";
  return null;
}

type Option = { kind: "existing"; topic: CommunityTopicSummary } | { kind: "new"; name: string };

/**
 * 글쓰기의 주제(선택) 입력. 입력하면 300ms 뒤 기존 주제를 보여 주고, ↑↓·Enter로 고른다.
 * 목록에 같은 주제가 없으면 마지막에 "새 주제로 만들기"를 둔다. 고르면 칩으로 표시하고 ×로 해제한다.
 */
export function TopicInput({
  value,
  onChange,
  error,
}: {
  /** 고른 주제 이름. 없으면 null */
  value: string | null;
  onChange: (name: string | null) => void;
  error?: string;
}) {
  const id = useId();
  const listId = `${id}-list`;
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{ query: string; items: CommunityTopicSummary[] } | null>(
    null,
  );
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [localError, setLocalError] = useState<string | null>(null);

  const cleaned = cleanTopicName(query);

  useEffect(() => {
    if (!cleaned || validateTopicName(cleaned)) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      communityApi.searchTopics(cleaned).then(
        (items) => {
          if (alive) setResult({ query: cleaned, items });
        },
        () => {
          if (alive) setResult({ query: cleaned, items: [] });
        },
      );
    }, DEBOUNCE_MS);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [cleaned]);

  const suggestions = result && result.query === cleaned ? result.items : [];
  const hasSame = suggestions.some((topic) => normalize(topic.name) === normalize(cleaned));
  const options: Option[] = [
    ...suggestions.map((topic) => ({ kind: "existing" as const, topic })),
    ...(cleaned && !hasSame ? [{ kind: "new" as const, name: cleaned }] : []),
  ];
  const showList = open && options.length > 0;

  function choose(option: Option) {
    const name = option.kind === "existing" ? option.topic.name : option.name;
    const problem = validateTopicName(name);
    if (problem) {
      setLocalError(problem);
      return;
    }
    setLocalError(null);
    setQuery("");
    setOpen(false);
    onChange(name);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (options.length === 0) return;
      event.preventDefault();
      setOpen(true);
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((prev) => (prev + step + options.length) % options.length);
    } else if (event.key === "Enter") {
      // 주제 입력 중 Enter로 글이 등록되지 않게 막는다.
      event.preventDefault();
      if (showList) choose(options[Math.min(active, options.length - 1)]);
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  }

  const message = localError ?? error;

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium text-[#333]">
        주제 <span className="font-normal text-[#999]">(선택)</span>
      </label>

      {value ? (
        <div className="flex">
          <span className="inline-flex h-9 items-center gap-1 rounded-full border border-primary/40 bg-accent pr-1 pl-3.5 text-sm font-semibold text-primary">
            {value}
            <button
              type="button"
              aria-label={`주제 ${value} 해제`}
              onClick={() => onChange(null)}
              className="grid size-7 place-items-center rounded-full hover:bg-primary/10"
            >
              <X aria-hidden className="size-3.5" />
            </button>
          </span>
        </div>
      ) : (
        <div className="relative">
          <Input
            id={id}
            role="combobox"
            aria-expanded={showList}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={showList ? `${listId}-${active}` : undefined}
            aria-invalid={Boolean(message)}
            aria-describedby={message ? `${id}-error` : undefined}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
              setOpen(true);
              setLocalError(null);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onKeyDown={handleKeyDown}
            maxLength={COMMUNITY_LIMITS.topicNameMax}
            placeholder="기업·직무·면접 등 (예: 삼성전자)"
            autoComplete="off"
            className="h-11"
          />
          {showList && (
            <ul
              id={listId}
              role="listbox"
              aria-label="주제 추천"
              className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-md border border-[#e5e5e5] bg-white p-1 shadow-md"
            >
              {options.map((option, index) => (
                <li
                  key={option.kind === "existing" ? option.topic.id : `new-${option.name}`}
                  id={`${listId}-${index}`}
                  role="option"
                  aria-selected={index === active}
                  // 입력창 blur보다 먼저 선택되도록 mousedown에서 처리한다.
                  onMouseDown={(event) => {
                    event.preventDefault();
                    choose(option);
                  }}
                  onMouseEnter={() => setActive(index)}
                  className={cn(
                    "flex h-9 cursor-pointer items-center justify-between gap-3 rounded px-3 text-sm",
                    index === active ? "bg-[#f5f5f5]" : "",
                  )}
                >
                  {option.kind === "existing" ? (
                    <>
                      <span className="truncate text-[#333]">{option.topic.name}</span>
                      <span className="shrink-0 text-xs text-[#999]">
                        글 {option.topic.postCount.toLocaleString("ko-KR")}
                      </span>
                    </>
                  ) : (
                    <span className="truncate text-primary">
                      + &apos;{option.name}&apos; 새 주제로 만들기
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {message && (
        <p id={`${id}-error`} role="alert" className="text-sm text-red-600">
          {message}
        </p>
      )}
    </div>
  );
}
