"use client";

import { useEffect, useState } from "react";
import {
  ChevronDown,
  Search,
  LifeBuoy,
  type LucideIcon,
  Sparkles,
  UserCog,
  Wrench,
} from "lucide-react";

import { InquiryDialog } from "@/features/support/components/InquiryDialog";
import {
  FAQ_CATEGORIES,
  FAQ_CATEGORY_LABEL,
  type FaqCategory,
  type FaqItem,
  fetchFaqs,
} from "@/features/support/faq-api";
import { cn } from "@/lib/utils";

const CATEGORY_ICON: Record<FaqCategory, LucideIcon> = {
  NEW_FEATURE: Sparkles,
  TROUBLESHOOTING: Wrench,
  CUSTOM_USE: UserCog,
  SELF_SERVICE: LifeBuoy,
};

/** 고객센터: 카테고리 + 자주 묻는 질문 + 문의 등록 */
export function FaqCenter() {
  const [category, setCategory] = useState<FaqCategory | null>(null);
  const [query, setQuery] = useState("");
  const [revision, setRevision] = useState(0);
  const [faqs, setFaqs] = useState<FaqItem[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  // FAQ는 관리자가 편집하므로 화면을 열 때마다 서버에서 받는다 (WF-ADM-10).
  useEffect(() => {
    let active = true;
    fetchFaqs().then(
      (items) => {
        if (!active) return;
        setFaqs(items);
        setState("ready");
      },
      () => active && setState("error"),
    );
    return () => {
      active = false;
    };
  }, [revision]);

  const keyword = query.trim().toLocaleLowerCase("ko-KR");
  const visible = faqs.filter(
    (faq) =>
      (!category || faq.category === category) &&
      `${faq.question} ${faq.answer}`.toLocaleLowerCase("ko-KR").includes(keyword),
  );

  return (
    <div className="flex-1 bg-white">
      <section className="w-full max-w-[768px] border-b border-[#ececea] px-5 pt-5 pb-5 text-[#1c1d22]">
        <p className="mb-1 text-xs font-medium text-[#8a8c95]">잡이스 고객센터</p>
        <h2 className="text-[15px] font-semibold">자주 묻는 질문</h2>
        <p className="mt-1 text-[13px] leading-6 text-[#5c5e68]">
          이용 중 궁금한 내용을 검색하거나 문의를 남겨 주세요.
        </p>
        <InquiryDialog
          trigger={
            <button
              type="button"
              className="mt-3 h-9 rounded-md border border-[#d8d8d4] bg-white px-3 text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4]"
            >
              문의 등록
            </button>
          }
        />
      </section>

      <div className="w-full max-w-[768px] px-5 pt-5 pb-20">
        <label className="mb-5 flex h-9 items-center gap-2 rounded-md border border-[#e2e2de] px-3 focus-within:border-[#1c1d22] hover:border-[#c9c9c4]">
          <Search aria-hidden className="size-4 text-[#8a8c95]" />
          <input
            type="search"
            aria-label="자주 묻는 질문 검색"
            placeholder="궁금한 내용을 검색하세요"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="min-w-0 flex-1 text-[13px] text-[#1c1d22] outline-none placeholder:text-[#8a8c95]"
          />
        </label>
        <h3 className="mb-2 text-[13px] font-semibold text-[#5c5e68]">주제별로 찾기</h3>
        <ul className="flex flex-wrap gap-1.5">
          {FAQ_CATEGORIES.map((name) => {
            const Icon = CATEGORY_ICON[name];
            return (
              <li key={name}>
                <button
                  type="button"
                  aria-pressed={category === name}
                  onClick={() => setCategory(category === name ? null : name)}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] focus-visible:outline-2 focus-visible:outline-primary",
                    category === name
                      ? "border-[#1c1d22] bg-[#1c1d22] font-semibold text-white"
                      : "border-[#e2e2de] text-[#5c5e68] hover:border-[#c9c9c4] hover:bg-[#f6f6f4]",
                  )}
                >
                  <Icon aria-hidden className="size-3.5" />
                  {FAQ_CATEGORY_LABEL[name]}
                </button>
              </li>
            );
          })}
        </ul>

        <h3 className="mt-7 mb-2 text-[13px] font-semibold text-[#5c5e68]">
          자주 묻는 질문
          {category && (
            <span className="ml-2 font-normal text-[#8a8c95]">{FAQ_CATEGORY_LABEL[category]}</span>
          )}
        </h3>
        {state === "loading" && (
          <p className="border-t border-[#ececea] py-10 text-center text-sm text-[#5c5e68]">
            불러오는 중...
          </p>
        )}
        {state === "error" && (
          <div
            role="alert"
            className="border-t border-[#ececea] py-10 text-center text-[13px] text-[#5c5e68]"
          >
            <p>FAQ를 불러오지 못했어요.</p>
            <button
              type="button"
              onClick={() => {
                setState("loading");
                setRevision((value) => value + 1);
              }}
              className="mt-3 h-9 rounded-md border border-[#d8d8d4] bg-white px-3 text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4]"
            >
              다시 불러오기
            </button>
          </div>
        )}
        {state === "ready" && visible.length === 0 && (
          <p className="border-t border-[#ececea] py-10 text-center text-sm text-[#5c5e68]">
            {keyword || category
              ? "조건에 맞는 질문이 없습니다. 검색어나 카테고리를 바꿔 보세요."
              : "등록된 FAQ가 없습니다. 궁금한 점은 문의 등록으로 보내 주세요."}
          </p>
        )}
        <ul className={cn(visible.length > 0 && "border-t border-[#ececea]")}>
          {visible.map((faq) => (
            <li key={faq.id} className="border-b border-[#f0f0ee]">
              <details className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-3.5">
                  <span>
                    <span className="block text-xs text-[#8a8c95]">
                      {FAQ_CATEGORY_LABEL[faq.category]}
                    </span>
                    <span className="mt-0.5 block text-sm font-semibold text-[#1c1d22]">
                      {faq.question}
                    </span>
                  </span>
                  <ChevronDown
                    aria-hidden
                    className="size-4 shrink-0 text-[#8a8c95] transition-transform group-open:rotate-180"
                  />
                </summary>
                <p className="mb-4 border-l-2 border-[#ececea] pl-3.5 text-[13px] leading-6 whitespace-pre-wrap text-[#5c5e68]">
                  {faq.answer}
                </p>
              </details>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
