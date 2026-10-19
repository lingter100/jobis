import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type TutorCtaButtonsProps = {
  /** 어두운 배경 위에 놓일 때 */
  inverse?: boolean;
  className?: string;
};

/** [무료 상담] [지금 바로 시작하기 →] 버튼 묶음. 상담·결제 연동 시 동작을 붙인다. */
export function TutorCtaButtons({ inverse, className }: TutorCtaButtonsProps) {
  return (
    <div className={cn("flex w-full gap-2.5", className)}>
      <Button
        variant="outline"
        className={cn(
          "h-12 flex-1 text-base font-bold text-[#333]",
          inverse && "border-white/20 bg-[#2c2c2c] text-white hover:bg-[#3a3a3a] hover:text-white",
        )}
      >
        무료 상담
      </Button>
      <Button className="h-12 flex-1 text-base font-bold">지금 바로 시작하기 →</Button>
    </div>
  );
}
