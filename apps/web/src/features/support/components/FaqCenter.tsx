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
      <section className="mx-auto max-w-[1040px] border-b border-[#e1e7ed] px-4 pt-6 pb-5 text-[#243746] md:pt-8">
        <p className="mb-2 text-sm font-medium text-primary">잡이스 고객센터</p>
        <h1 className="text-2xl font-bold tracking-tight">자주 묻는 질문</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">이용 중 궁금한 내용을 검색하거나 문의를 남겨 주세요.</p>
        <InquiryDialog
          trigger={
            <button
              type="button"
              className="mt-4 min-h-11 rounded-lg border border-[#d8e2eb] bg-white px-4 text-sm font-semibold text-[#344054] hover:bg-accent"
            >
              문의 등록
            </button>
          }
        />
      </section>

      <div className="mx-auto max-w-[1040px] px-4 py-6 md:py-8">
        <label className="mb-6 flex min-h-12 items-center gap-3 rounded-xl border border-[#d8e2eb] px-4 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/10">
          <Search aria-hidden className="size-5 text-[#82909f]" />
          <input
            type="search"
            aria-label="자주 묻는 질문 검색"
            placeholder="궁금한 내용을 검색하세요"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="min-w-0 flex-1 text-base outline-none"
          />
        </label>
        <h2 className="mb-3 text-sm font-semibold text-[#475467]">주제별로 찾기</h2>
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {FAQ_CATEGORIES.map((name) => {
            const Icon = CATEGORY_ICON[name];
            return (
              <li key={name}>
                <button
                  type="button"
                  aria-pressed={category === name}
                  onClick={() => setCategory(category === name ? null : name)}
                  className={cn(
                    "flex h-20 w-full flex-col items-center justify-center gap-2 rounded-xl border text-sm text-[#344054] focus-visible:outline-2 focus-visible:outline-primary md:h-24",
                    category === name
                      ? "border-primary bg-accent font-semibold"
                      : "border-[#e5e5e5] hover:bg-[#fafafa]",
                  )}
                >
                  <Icon aria-hidden className="size-6 text-primary" />
                  {FAQ_CATEGORY_LABEL[name]}
                </button>
              </li>
            );
          })}
        </ul>

        <h2 className="mt-8 mb-5 text-xl font-bold text-[#222]">
          자주 묻는 질문
          {category && (
            <span className="ml-2 text-base font-normal text-[#777]">
              {FAQ_CATEGORY_LABEL[category]}
            </span>
          )}
        </h2>
        {state === "loading" && (
          <p className="border-t border-[#e5e5e5] py-10 text-center text-sm text-[#777]">
            불러오는 중...
          </p>
        )}
        {state === "error" && (
          <div
            role="alert"
            className="rounded-xl border border-[#e1e7ed] bg-[#f8fafc] px-4 py-8 text-center text-sm text-[#667085]"
          >
            <p>FAQ를 불러오지 못했어요.</p>
            <button
              type="button"
              onClick={() => {
                setState("loading");
                setRevision((value) => value + 1);
              }}
              className="mt-3 min-h-11 rounded-lg border border-primary/30 bg-white px-4 font-semibold text-primary"
            >
              다시 불러오기
            </button>
          </div>
        )}
        {state === "ready" && visible.length === 0 && (
          <p className="border-t border-[#e5e5e5] py-10 text-center text-sm text-[#777]">
            {keyword || category
              ? "조건에 맞는 질문이 없습니다. 검색어나 카테고리를 바꿔 보세요."
              : "등록된 FAQ가 없습니다. 궁금한 점은 문의 등록으로 보내 주세요."}
          </p>
        )}
        <ul className={cn(visible.length > 0 && "border-t border-[#e5e5e5]")}>
          {visible.map((faq) => (
            <li key={faq.id} className="border-b border-[#e5e5e5]">
              <details className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5">
                  <span>
                    <span className="block text-xs text-[#667085]">
                      {FAQ_CATEGORY_LABEL[faq.category]}
                    </span>
                    <span className="mt-1 block font-semibold text-[#222]">{faq.question}</span>
                  </span>
                  <ChevronDown
                    aria-hidden
                    className="size-5 shrink-0 text-[#999] transition-transform group-open:rotate-180"
                  />
                </summary>
                <p className="mb-5 rounded-lg bg-[#fafafa] px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap text-[#555]">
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
