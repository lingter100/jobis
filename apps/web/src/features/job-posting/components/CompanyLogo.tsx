import { cn } from "@/lib/utils";

type CompanyLogoProps = {
  companyName: string;
  className?: string;
};

/** 기업 로고 자리. 로고 이미지 연동 전까지 기업명 첫 글자로 표시한다. */
export function CompanyLogo({ companyName, className }: CompanyLogoProps) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center rounded-md bg-ivory font-bold text-navy",
        className,
      )}
    >
      {companyName.slice(0, 1)}
    </span>
  );
}
