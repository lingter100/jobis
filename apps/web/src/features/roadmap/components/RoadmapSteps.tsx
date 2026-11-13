import { ROADMAP_STEPS } from "@/features/roadmap/constants";
import { cn } from "@/lib/utils";

/** 로드맵 단계. 제공하는 단계만 보여준다. */
export function RoadmapSteps() {
  return (
    <ol className="grid grid-cols-2 gap-2">
      {ROADMAP_STEPS.map(({ step, title, description, icon: Icon, tone }) => (
        <li key={step} className={cn("rounded-md border bg-white px-4 py-3.5", tone)}>
          <p className="flex flex-wrap items-center gap-1.5 text-[13px]">
            <Icon aria-hidden className="size-4" />
            <span>Step {step}</span>
            <span className="font-semibold text-[#1c1d22]">{title}</span>
          </p>
          <p className="mt-2 text-[13px] leading-6 whitespace-pre-line text-[#5c5e68]">
            {description}
          </p>
        </li>
      ))}
    </ol>
  );
}
