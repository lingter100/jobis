"use client";

import { useId, useState, type FormEvent } from "react";
import { Search, X } from "lucide-react";

import { Input } from "@/components/ui/input";
import {
  COMMUNITY_SEARCH_MAX_LENGTH,
  COMMUNITY_SEARCH_MIN_LENGTH,
  cleanSearchQuery,
} from "@/features/community/constants";

/**
 * 커뮤니티 글 검색창 (S15P31B103-288). 검색어 정리·길이 확인만 하고, 검색 실행은 부모가 주소(?q=)를 바꿔서 한다. 비로그인 처리도
 * 부모가 정한다. 주소의 검색어가 바뀌면 부모가 key로 다시 만들어 입력값을 맞춘다.
 */
export function PostSearchBox({
  query,
  onSearch,
  onClear,
}: {
  /** 지금 검색 중인 검색어. 없으면 빈 문자열 */
  query: string;
  onSearch: (query: string) => void;
  onClear: () => void;
}) {
  const id = useId();
  const [value, setValue] = useState(query);
  const [message, setMessage] = useState<string | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = cleanSearchQuery(value);
    if (cleaned === "") {
      setMessage(null);
      onClear();
      return;
    }
    if (Array.from(cleaned).length < COMMUNITY_SEARCH_MIN_LENGTH) {
      setMessage("두 글자 이상 입력해 주세요.");
      return;
    }
    setMessage(null);
    onSearch(cleaned);
  }

  return (
    <form role="search" onSubmit={submit} className="mb-4">
      <label htmlFor={id} className="sr-only">
        커뮤니티 글 검색
      </label>
      <div className="relative">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#999]"
        />
        <Input
          id={id}
          type="search"
          value={value}
          maxLength={COMMUNITY_SEARCH_MAX_LENGTH}
          placeholder="제목·본문·주제로 글 검색"
          aria-invalid={Boolean(message)}
          aria-describedby={message ? `${id}-error` : undefined}
          onChange={(event) => {
            setValue(event.target.value);
            if (message) setMessage(null);
          }}
          className="h-11 rounded-lg pr-11 pl-9 [&::-webkit-search-cancel-button]:hidden"
        />
        {(value !== "" || query !== "") && (
          <button
            type="button"
            aria-label="검색 지우기"
            onClick={() => {
              setValue("");
              setMessage(null);
              onClear();
            }}
            className="absolute top-1/2 right-1 grid size-9 -translate-y-1/2 place-items-center rounded text-[#777] hover:text-[#333]"
          >
            <X aria-hidden className="size-4" />
          </button>
        )}
      </div>
      {message && (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-sm text-red-600">
          {message}
        </p>
      )}
    </form>
  );
}
