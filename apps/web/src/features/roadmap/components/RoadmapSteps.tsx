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
            "rounded-2xl border-2 bg-white/80 px-4 py-4 md:px-6",
            tone,
            comingSoon && "bg-white/50",
          )}
        >
          <p className="flex flex-wrap items-center gap-1.5 text-sm md:text-base">
            <Icon aria-hidden className="size-5" />
            <span>Step {step}</span>
            <span className={cn("font-bold", comingSoon ? "text-[#bbb]" : "text-[#333]")}>
              {title}
            </span>
            {comingSoon && (
              <span className="rounded border border-[#eee] px-1.5 text-xs text-[#999]">
                준비 중
              </span>
            )}
          </p>
          <p
            className={cn(
              "mt-3 text-[13px] whitespace-pre-line md:text-[15px]",
              comingSoon ? "text-[#bbb]" : "text-[#777]",
            )}
          >
            {description}
          </p>
        </li>
      ))}
    </ol>
  );
}
