"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import styles from "./DownloadLanding.module.css";

type RevealProps = {
  as?: "div" | "li" | "section";
  /** 같은 묶음 안에서 차례로 나타나게 할 순서 */
  order?: number;
  className?: string;
  children: React.ReactNode;
};

/**
 * 화면에 들어올 때 아래에서 떠오르게 한다.
 * 처음부터 보이는 위치에 있거나 스크립트가 돌지 않으면 그대로 보인다.
 */
export function Reveal({ as: Tag = "div", order = 0, className, children }: RevealProps) {
  const ref = useRef<HTMLElement>(null);
  const [state, setState] = useState<"idle" | "waiting" | "shown">("idle");

  useEffect(() => {
    const el = ref.current;
    if (!el || !("IntersectionObserver" in window)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (el.getBoundingClientRect().top < window.innerHeight) return;
    setState("waiting");
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setState("shown");
        observer.disconnect();
      },
      { rootMargin: "0px 0px -10% 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <Tag
      ref={ref as never}
      className={cn(
        state === "waiting" && styles.revealWaiting,
        state === "shown" && styles.revealShown,
        className,
      )}
      style={{ "--order": order } as React.CSSProperties}
    >
      {children}
    </Tag>
  );
}
