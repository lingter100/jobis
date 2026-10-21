import Link from "next/link";

import { ROUTES } from "@/constants/routes";
import { SectionHeader } from "@/features/home/components/SectionHeader";
import { MOCK_MISSIONS } from "@/features/home/mocks/home";
import { cn } from "@/lib/utils";

export function MissionSection() {
  return (
    <section aria-label="취준 미션">
      <SectionHeader title="취준 미션을 수행해 보세요 🚩" />
      <p className="mt-6 text-base font-semibold text-[#333]">진행 중인 미션 ⚡️</p>

      <div className="mt-3">
        <ul className="grid grid-cols-2 gap-6 lg:max-w-[560px]">
          {MOCK_MISSIONS.map((mission) => (
            <li
              key={mission.id}
              className="flex h-[224px] flex-col rounded-lg border border-[#ddd] p-5"
            >
              <p className="text-lg font-semibold text-[#333]">{mission.title}</p>
              <p className="mt-2 flex-1 text-[15px] text-[#555]">{mission.description}</p>
              <Link
                href={ROUTES.comingSoon}
                className={cn(
                  "flex h-11 items-center justify-center rounded-md text-sm font-semibold",
                  mission.primary
                    ? "bg-primary text-white"
                    : "border border-primary/30 bg-accent text-primary",
                )}
              >
                {mission.actionLabel}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
