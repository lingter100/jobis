import { cn } from "@/lib/utils";

type ContainerProps = {
  /** page: 1200px (홈 등), content: 1040px (목록·상세) */
  size?: "page" | "content";
  className?: string;
  children: React.ReactNode;
};

/** 본문 가로 폭을 맞추는 공통 래퍼. 좁은 화면에서는 좌우 여백을 둔다. */
export function Container({ size = "page", className, children }: ContainerProps) {
  return (
    <div
      className={cn(
        "mx-auto w-full px-4 md:px-6",
        size === "page"
          ? "max-w-[calc(var(--container-page)+3rem)]"
          : "max-w-[calc(var(--container-content)+3rem)]",
        className,
      )}
    >
      {children}
    </div>
  );
}
