"use client";

import { useEffect, useState } from "react";
import { Container } from "@/components/common/Container";
import { cn } from "@/lib/utils";

const sections = [
  { id: "description", label: "상세 요강" },
  { id: "cover-letter", label: "모집 직무·자소서" },
  { id: "company", label: "기업 정보" },
];

/** 현재 읽고 있는 구역을 표시하고 기본 앵커 이동·주소 공유를 유지한다. */
export function PostingSectionNav() {
  const [active, setActive] = useState("description");
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const atBottom =
        window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
      const reached = [...sections].reverse().find(({ id }) => {
        const element = document.getElementById(id);
        return element && element.getBoundingClientRect().top <= 130;
      });
      if (atBottom) setActive("company");
      else setActive(reached?.id ?? "description");
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <nav
      aria-label="공고 상세 메뉴"
      className="sticky top-0 z-30 border-b border-[#ececea] bg-white"
    >
      <Container size="content">
        <ul className="grid grid-cols-3">
          {sections.map(({ id, label }) => (
            <li key={id}>
              <a
                href={`#${id}`}
                aria-current={active === id ? "location" : undefined}
                onClick={() => setActive(id)}
                className={cn(
                  "-mb-px block border-b-2 px-1 py-3 text-center text-[13px] focus-visible:outline-2 focus-visible:outline-[#1c1d22]",
                  active === id
                    ? "border-[#1c1d22] font-semibold text-[#1c1d22]"
                    : "border-transparent text-[#5c5e68] hover:text-[#1c1d22]",
                )}
              >
                {label}
              </a>
            </li>
          ))}
        </ul>
      </Container>
    </nav>
  );
}
