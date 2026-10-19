import { BellDot, Bot, ChevronDown, Search } from "lucide-react";

import { CAREER_PROFILE_STEPS } from "@/features/career-profile/constants";

/** 기능 소개 카드 3장. 하단은 각 기능을 보여주는 간단한 화면 모형이다. */
export function CareerProfileSteps() {
  const [importStep, aiStep, offerStep] = CAREER_PROFILE_STEPS;

  return (
    <ol className="mt-6 mb-8 grid gap-3 md:grid-cols-3 md:gap-4">
      <StepCard title={importStep.title}>
        <span className="flex h-11 items-center justify-center gap-1.5 rounded border border-[#ddd] bg-white text-sm text-[#333]">
          <Search aria-hidden className="size-4 text-primary" />한 번에 내 경력 찾기
        </span>
        <span className="mt-3 flex h-10 items-center gap-2 rounded border border-[#eee] bg-white px-3">
          <span className="h-2 w-12 rounded bg-[#eee]" />
          <span className="h-2 w-16 rounded bg-accent" />
          <ChevronDown aria-hidden className="ml-auto size-4 text-[#999]" />
        </span>
      </StepCard>
      <StepCard title={aiStep.title}>
        <span className="flex flex-col gap-2 rounded border border-[#eee] bg-white p-3">
          <span className="text-[11px] text-[#999]">자기소개</span>
          <span className="h-2 rounded bg-[#eee]" />
          <span className="h-2 w-4/5 rounded bg-[#eee]" />
          <span className="flex items-center gap-1 rounded bg-accent px-2 py-1 text-[11px] text-primary">
            <Bot aria-hidden className="size-3.5 shrink-0" />
            <span className="truncate">직무 전문성이 강조된 자기소개가 완성됐어요.</span>
          </span>
        </span>
      </StepCard>
      <StepCard title={offerStep.title}>
        <span className="flex flex-col gap-2 rounded border border-[#eee] bg-white p-3">
          <span className="text-[11px] text-[#999]">입사 제안</span>
          <span className="flex items-center gap-1 rounded bg-[#f4f4f4] px-2 py-1.5 text-[11px] text-[#555]">
            <BellDot aria-hidden className="size-3.5" />
            새로운 입사 제안이 3건 있어요.
          </span>
          <span className="h-2 w-1/2 rounded bg-[#eee]" />
        </span>
      </StepCard>
    </ol>
  );
}

function StepCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <li className="flex h-[162px] flex-col overflow-hidden rounded-2xl border border-[#d5e9f0] bg-white/70 px-6 pt-5 shadow-sm md:h-[180px]">
      <p className="mb-4 text-sm whitespace-pre-line text-[#333]">{title}</p>
      <div aria-hidden className="flex flex-col">
        {children}
      </div>
    </li>
  );
}
