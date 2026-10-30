"use client";

import { useEffect, useState } from "react";
import { ChevronDown, LifeBuoy, type LucideIcon, Sparkles, UserCog, Wrench } from "lucide-react";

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
  }, []);

  const visible = category ? faqs.filter((faq) => faq.category === category) : faqs;

  return (
    <div className="flex-1 bg-white">
      <section className="bg-navy px-4 py-14 text-center text-white md:py-20">
        <p className="mb-2 text-sm text-white/70">잡이스 고객센터</p>
        <h1 className="text-2xl font-bold md:text-4xl">궁금한 점이 있으신가요?</h1>
        <InquiryDialog
          trigger={
            <button
              type="button"
              className="mt-6 rounded-full border border-white/60 px-5 py-2 text-sm hover:bg-white/10"
            >
              문의 등록
            </button>
          }
        />
      </section>

      <div className="mx-auto max-w-[1040px] px-4 py-12 md:py-16">
        <h2 className="mb-5 text-xl font-bold text-[#222]">카테고리</h2>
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
                    "flex h-28 w-full flex-col items-center justify-center gap-2 rounded-lg border text-[#333] md:h-32",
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

        <h2 className="mt-14 mb-5 text-xl font-bold text-[#222]">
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
          <p
            role="alert"
            className="border-t border-[#e5e5e5] py-10 text-center text-sm text-red-700"
          >
            FAQ를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.
          </p>
        )}
        {state === "ready" && visible.length === 0 && (
          <p className="border-t border-[#e5e5e5] py-10 text-center text-sm text-[#777]">
            등록된 FAQ가 없어요. 궁금한 점은 위의 문의 등록으로 보내 주세요.
          </p>
        )}
        <ul className={cn(visible.length > 0 && "border-t border-[#e5e5e5]")}>
          {visible.map((faq) => (
            <li key={faq.id} className="border-b border-[#e5e5e5]">
              <details className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5">
                  <span>
                    <span className="block text-xs text-[#999]">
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
