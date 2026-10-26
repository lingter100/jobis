"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

export function CompanyDetailScroll({ children }: { children: ReactNode }) {
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [hasMore, setHasMore] = useState(false);

  useEffect(() => {
    const element = viewport.current;
    const body = content.current;
    if (!element || !body) return;
    const update = () => {
      setHasMore(element.scrollHeight - element.clientHeight - element.scrollTop > 2);
    };
    // API 응답과 메모 펼치기로 내용 높이가 바뀌어도 안내를 맞춥니다.
    const observer = new ResizeObserver(update);
    observer.observe(element);
    observer.observe(body);
    element.addEventListener("scroll", update, { passive: true });
    update();
    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", update);
    };
  }, []);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <div
        ref={viewport}
        role="region"
        aria-label="기업 상세 내용"
        tabIndex={0}
        className="min-h-0 flex-1 [scrollbar-width:none] overflow-y-auto overscroll-contain focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary [&::-webkit-scrollbar]:hidden"
      >
        <div ref={content} className="flex flex-col gap-4 p-6 pt-4 md:p-8 md:pt-5">
          {children}
        </div>
      </div>
      {hasMore && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-background to-transparent"
        />
      )}
    </div>
  );
}
