import { Check, ChevronDown, MessageCircleQuestion, Star } from "lucide-react";

import { TutorCtaButtons } from "@/features/tutor/components/TutorCtaButtons";
import {
  TUTOR_COMPARISON,
  TUTOR_FAIL_REASONS,
  TUTOR_FAQS,
  TUTOR_JOIN_STEPS,
  TUTOR_PACKAGES,
  TUTOR_PASSED_COMPANIES,
  TUTOR_PROGRAM_STEPS,
  TUTOR_REVIEWS,
  TUTOR_STATS,
} from "@/features/tutor/constants";
import { cn } from "@/lib/utils";

const SECTION_TITLE = "text-[28px] leading-[1.3] font-bold text-[#111] md:text-[48px]";
const SECTION_DESC = "text-lg text-[#777] md:text-2xl";

/** 합격이 안 되는 이유 */
export function TutorFailReasons() {
  return (
    <section className="bg-white px-4 py-20 md:px-8 md:py-32">
      <div className="mx-auto flex max-w-[1064px] flex-col items-center gap-10 md:gap-16">
        <div className="text-center">
          <h2 className="mb-4 text-[28px] leading-[1.4] font-bold text-[#111] md:text-[40px]">
            합격이 안 되는 이유
            <br />잘 아시나요?
          </h2>
          <p className={SECTION_DESC}>많은 분들이 겪는 실제 사례를 확인해 보세요</p>
        </div>
        <ul className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
          {TUTOR_FAIL_REASONS.map((reason) => (
            <li
              key={reason.title}
              className="flex min-h-32 flex-col justify-between gap-4 rounded-[20px] bg-zinc-800 p-4 text-white md:min-h-40 md:p-6"
            >
              <span className="flex items-center gap-2 font-bold md:text-xl">
                <MessageCircleQuestion aria-hidden className="size-5 text-mint" />
                {reason.title}
              </span>
              <p className="leading-7 whitespace-pre-line md:text-xl md:leading-8">
                {reason.quote}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** 프로그램 단계(01~04) + 비교표 */
export function TutorProgram() {
  return (
    <>
      <section className="bg-[#f6f7f9] px-4 pt-20 pb-20 md:pt-24">
        <div className="mx-auto flex max-w-[1056px] flex-col gap-8">
          <div className="flex flex-col gap-4">
            <h2 className={SECTION_TITLE}>스펙 부족? 경험부재?</h2>
            <p className={SECTION_DESC}>아닙니다. 그 회사와 그 직무에 대한 이해도 때문이에요</p>
          </div>
          <ol className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {TUTOR_PROGRAM_STEPS.map((step, index) => (
              <li
                key={step.title}
                className="flex gap-3 rounded-2xl bg-white px-6 py-7 md:px-9 md:py-8"
              >
                <span className="text-xl font-bold text-[#999] md:text-2xl">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <div className="flex min-w-0 flex-col gap-2">
                  <p className="text-xl font-bold text-[#222] md:text-2xl">{step.title}</p>
                  <p className="leading-normal whitespace-pre-line text-[#666]">
                    {step.description}
                  </p>
                </div>
              </li>
            ))}
          </ol>
          <TutorCtaButtons className="mx-auto max-w-[480px]" />
        </div>
      </section>

      <section className="bg-white px-4 py-20 md:py-32">
        <div className="mx-auto flex max-w-[1056px] flex-col gap-4">
          <h2 className={SECTION_TITLE}>취준 1년이면 연봉만큼의 비용</h2>
          <p className={SECTION_DESC}>1년 이상을 아껴줄 수 있는 이유</p>
          <div className="mt-8 overflow-x-auto rounded-2xl border border-[#e5e5e5]">
            <table className="w-full min-w-[560px] text-center text-sm md:text-base">
              <thead>
                <tr className="bg-[#f6f7f9]">
                  <th scope="col" className="w-[20%] py-4" />
                  {TUTOR_COMPARISON.columns.map((column, index) => (
                    <th
                      key={column}
                      scope="col"
                      className={cn("py-4 font-bold", index === 0 && "bg-primary text-white")}
                    >
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {TUTOR_COMPARISON.rows.map((row) => (
                  <tr key={row.label} className="border-t border-[#eee]">
                    <th scope="row" className="py-4 font-semibold text-[#555]">
                      {row.label}
                    </th>
                    {row.values.map((value, index) => (
                      <td
                        key={TUTOR_COMPARISON.columns[index]}
                        className={cn("py-4", index === 0 && "bg-accent font-bold text-primary")}
                      >
                        {value}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </>
  );
}

/** 합격까지 4단계 + 수강 후기 + 지표 */
export function TutorJoinSteps() {
  return (
    <section className="bg-[#f3f4f6] px-4 py-20 md:py-24">
      <div className="mx-auto flex max-w-[1056px] flex-col gap-10">
        <div className="flex flex-col gap-4">
          <h2 className={cn(SECTION_TITLE, "whitespace-pre-line")}>
            {"합격까지\n4단계로 함께해요"}
          </h2>
          <p className={SECTION_DESC}>무료 상담부터 합격까지 체계적으로 지원해요</p>
        </div>
        <ol className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
          {TUTOR_JOIN_STEPS.map((step, index) => (
            <li key={step.title} className="flex flex-col gap-2 rounded-2xl bg-white p-5">
              <span aria-hidden className="text-3xl">
                {step.icon}
              </span>
              <span className="text-xs font-bold text-primary">
                STEP {String(index + 1).padStart(2, "0")}
              </span>
              <p className="font-bold text-[#222] md:text-lg">{step.title}</p>
              <p className="text-sm text-[#777]">{step.description}</p>
            </li>
          ))}
        </ol>

        <h3 className="text-xl font-bold text-[#111] md:text-[26px]">실제 수강생 합격 후기</h3>
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {TUTOR_REVIEWS.map((review) => (
            <li key={review.result} className="flex flex-col gap-3 rounded-2xl bg-white p-6">
              <span aria-label="별점 5점" className="flex text-[#f5b301]">
                {Array.from({ length: 5 }, (_, i) => (
                  <Star key={i} aria-hidden className="size-4 fill-current" />
                ))}
              </span>
              <p className="flex-1 leading-normal text-[#333]">&ldquo;{review.quote}&rdquo;</p>
              <p className="text-sm">
                <span className="font-bold text-primary">{review.result}</span>
                <span className="ml-2 text-[#999]">{review.period}</span>
              </p>
            </li>
          ))}
        </ul>

        <div className="flex flex-col gap-6 rounded-2xl bg-white px-6 py-7 md:px-12">
          <dl className="grid grid-cols-3 gap-4 text-center md:gap-8">
            {TUTOR_STATS.map((stat) => (
              <div key={stat.label}>
                <dt className="text-sm text-[#777]">{stat.label.replace(" 멘토", "")}</dt>
                <dd className="text-xl font-bold text-[#111] md:text-[32px]">{stat.value}</dd>
              </div>
            ))}
          </dl>
          <TutorCtaButtons className="mx-auto max-w-[480px]" />
        </div>
      </div>
    </section>
  );
}

/** 가격 안내 + 자주 묻는 질문 */
export function TutorPricing() {
  return (
    <section className="bg-white px-4 py-20 md:py-32">
      <div className="mx-auto flex max-w-[1056px] flex-col gap-10">
        <div className="flex flex-col gap-3 text-center">
          <span className="mx-auto rounded-full bg-accent px-3 py-1 text-sm font-bold text-primary">
            가격 안내
          </span>
          <h2 className={SECTION_TITLE}>
            내게 맞는 패키지를
            <br />
            선택하세요
          </h2>
          <p className={SECTION_DESC}>3~12개월 무이자 · 언제든 변경 가능</p>
        </div>

        <ul className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {TUTOR_PACKAGES.map((item) => (
            <li
              key={item.count}
              className={cn(
                "flex flex-col gap-5 rounded-[20px] border bg-white p-6",
                item.recommended ? "border-2 border-primary shadow-lg" : "border-[#e5e5e5]",
              )}
            >
              <div className="flex items-start justify-between">
                <p className="text-sm whitespace-pre-line text-[#777]">{item.target}</p>
                <span
                  className={cn(
                    "rounded px-2 py-0.5 text-xs font-bold",
                    item.recommended ? "bg-primary text-white" : "bg-[#f3f4f6] text-[#555]",
                  )}
                >
                  {item.recommended ? "추천" : item.badge}
                </span>
              </div>
              <div>
                <p className="text-[32px] font-bold text-[#111]">
                  {item.count} <span className="text-lg font-semibold">수업</span>
                </p>
                <p className="text-sm text-[#555]">{item.summary}</p>
              </div>
              <div>
                <p className="text-sm text-[#777]">
                  회당 <span className="text-2xl font-bold text-[#111]">{item.pricePerLesson}</span>
                </p>
                <p className="text-sm font-bold text-primary">{item.discount}</p>
              </div>
              <ul className="flex flex-1 flex-col gap-2 border-t border-[#eee] pt-4 text-sm text-[#444]">
                {item.features.map((feature) => (
                  <li key={feature} className="flex items-center gap-2">
                    <Check aria-hidden className="size-4 shrink-0 text-primary" />
                    {feature}
                  </li>
                ))}
              </ul>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  className="h-12 rounded bg-primary font-bold text-white hover:bg-primary/90"
                >
                  바로 결제하기 →
                </button>
                <button
                  type="button"
                  className="h-12 rounded border border-[#ddd] font-bold text-[#555] hover:bg-[#f8f8f8]"
                >
                  무료 상담
                </button>
              </div>
            </li>
          ))}
        </ul>
        <p className="text-center text-sm text-[#999]">
          선생님과 학생의 실력, 직군에 따라 커리큘럼은 맞춤형으로 변경됩니다.
        </p>

        <div className="flex flex-col gap-4">
          <h3 className="text-xl font-bold text-[#111] md:text-2xl">자주 묻는 질문</h3>
          <ul className="flex flex-col gap-2">
            {TUTOR_FAQS.map((faq, index) => (
              <li key={faq.question}>
                <details className="group rounded-xl bg-[#f6f7f9] px-5 py-4">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold text-[#222]">
                    {String(index + 1).padStart(2, "0")}. {faq.question}
                    <ChevronDown
                      aria-hidden
                      className="size-5 shrink-0 text-[#999] transition-transform group-open:rotate-180"
                    />
                  </summary>
                  <p className="mt-3 text-sm leading-relaxed text-[#666]">{faq.answer}</p>
                </details>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/** 하단 마무리 CTA + 합격 기업 띠 */
export function TutorClosing() {
  return (
    <section className="bg-[#111] px-4 py-20 text-white md:py-32">
      <div className="mx-auto flex max-w-[640px] flex-col items-center gap-8 text-center">
        <h2 className="text-[32px] leading-[1.3] font-bold md:text-[56px]">
          혼자서 왜 떨어지는지
          <br />
          막막하셨죠?
        </h2>
        <div>
          <p className="text-lg md:text-xl">지금 시작해도 늦지 않았어요!</p>
          <p className="text-sm text-white/50">매달 선착순 마감 · 현직자 매칭 임박</p>
        </div>
        <TutorCtaButtons inverse className="max-w-[480px] flex-row-reverse" />
      </div>
      <ul className="mx-auto mt-14 flex max-w-[1056px] flex-wrap justify-center gap-2">
        {TUTOR_PASSED_COMPANIES.map((company) => (
          <li key={company} className="rounded-full bg-white/10 px-4 py-2 text-sm text-white/80">
            {company}
          </li>
        ))}
      </ul>
    </section>
  );
}
