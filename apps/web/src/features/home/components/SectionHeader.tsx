import { RotateCw } from "lucide-react";

import { cn } from "@/lib/utils";

type SectionHeaderProps = {
  title: React.ReactNode;
  /** 오른쪽 영역 (새로 불러오기 등) */
  aside?: React.ReactNode;
  className?: string;
};

export function SectionHeader({ title, aside, className }: SectionHeaderProps) {
  return (
    <div className={cn("flex items-center justify-between", className)}>
      <h2 className="text-[15px] leading-[33px] font-semibold text-[#1c1d22]">{title}</h2>
      {aside}
    </div>
  );
}

export function ReloadButton() {
  return (
    <button type="button" className="flex items-center gap-1 text-sm text-[#5c5e68]">
      <RotateCw aria-hidden className="size-4" />
      새로 불러오기
    </button>
  );
}
