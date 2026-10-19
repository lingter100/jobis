"use client";

import { useState } from "react";
import { ChevronDown, LifeBuoy, Sparkles, UserCog, Wrench } from "lucide-react";

import { InquiryDialog } from "@/features/support/components/InquiryDialog";
import { cn } from "@/lib/utils";

const FAQ_CATEGORIES = [
  { name: "신규 기능 가이드", icon: Sparkles },
  { name: "문제 해결 가이드", icon: Wrench },
  { name: "맞춤 이용 가이드", icon: UserCog },
  { name: "셀프 이용 가이드", icon: LifeBuoy },
];

/** 자주 묻는 질문. 도움말 관리 기능이 생기면 API 데이터로 바꾼다. */
const FAQS = [
  {
    category: "문제 해결 가이드",
    title: "아이디/비밀번호 분실",
    question: "아이디/비밀번호가 기억나지 않아요.",
    answer: "간편 가입 회원은 가입한 서비스(네이버·카카오 등)에서 계정을 확인해 주세요.",
  },
  {
    category: "문제 해결 가이드",
    title: "자기소개서 삭제 및 복원",
    question: "작성했던 자기소개서가 사라졌어요. 복구할 수 있나요?",
    answer: "삭제한 자기소개서는 일정 기간 보관됩니다. 문의를 남겨 주시면 확인해 드릴게요.",
  },
  {
    category: "신규 기능 가이드",
    title: "지원서 자동 입력",
    question: "지원서 자동 입력은 어떻게 사용하나요?",
    answer: "공고 상세의 [자동 지원] 버튼을 누르면 작성한 자소서로 지원서 입력을 도와드려요.",
  },
  {
    category: "셀프 이용 가이드",
    title: "지원 완료 후 수정/삭제",
    question: "지원을 마친 뒤 지원서를 수정하고 싶어요.",
    answer: "제출한 지원서는 해당 기업 채용 사이트에서 수정 가능 여부를 확인해 주세요.",
  },
  {
    category: "맞춤 이용 가이드",
    title: "맞춤 공고 알림",
    question: "맞춤 공고 알림은 어떤 기준으로 오나요?",
    answer: "이력 · 관심기업 관리에 입력한 학력·경력·관심 직무를 기준으로 추천해요.",
  },
];

/** 고객센터: 카테고리 + 자주 묻는 질문 + 문의 등록 */
export function FaqCenter() {
  const [category, setCategory] = useState<string | null>(null);
  const faqs = category ? FAQS.filter((faq) => faq.category === category) : FAQS;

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
          {FAQ_CATEGORIES.map(({ name, icon: Icon }) => (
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
                {name}
              </button>
            </li>
          ))}
        </ul>

        <h2 className="mt-14 mb-5 text-xl font-bold text-[#222]">
          자주 묻는 질문
          {category && <span className="ml-2 text-base font-normal text-[#777]">{category}</span>}
        </h2>
        <ul className="border-t border-[#e5e5e5]">
          {faqs.map((faq) => (
            <li key={faq.title} className="border-b border-[#e5e5e5]">
              <details className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5">
                  <span>
                    <span className="block font-semibold text-[#222]">{faq.title}</span>
                    <span className="mt-1 block text-sm text-[#777]">{faq.question}</span>
                  </span>
                  <ChevronDown
                    aria-hidden
                    className="size-5 shrink-0 text-[#999] transition-transform group-open:rotate-180"
                  />
                </summary>
                <p className="mb-5 rounded-lg bg-[#fafafa] px-4 py-3 text-sm leading-relaxed text-[#555]">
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
