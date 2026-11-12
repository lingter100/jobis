import { ROADMAP_STEPS } from "@/features/roadmap/constants";
import { cn } from "@/lib/utils";

/** 로드맵 4단계. PC는 한 줄, 모바일은 2열로 보여준다. */
export function RoadmapSteps() {
  return (
    <ol className="grid grid-cols-2 gap-2 md:grid-cols-4">
      {ROADMAP_STEPS.map(({ step, title, description, icon: Icon, comingSoon, tone }) => (
        <li
          key={step}
          className={cn(
            "rounded-md border bg-white px-4 py-3.5",
            tone,
            comingSoon && "bg-[#f6f6f4]",
          )}
        >
          <p className="flex flex-wrap items-center gap-1.5 text-[13px]">
            <Icon aria-hidden className="size-4" />
            <span>Step {step}</span>
            <span className={cn("font-semibold", comingSoon ? "text-[#b5b6bb]" : "text-[#1c1d22]")}>
              {title}
            </span>
            {comingSoon && (
              <span className="rounded-full border border-[#ececea] px-1.5 text-xs text-[#8a8c95]">
                준비 중
              </span>
            )}
          </p>
          <p
            className={cn(
              "mt-2 text-[13px] leading-6 whitespace-pre-line",
              comingSoon ? "text-[#b5b6bb]" : "text-[#5c5e68]",
            )}
          >
            {description}
          </p>
        </li>
      ))}
    </ol>
  );
}
