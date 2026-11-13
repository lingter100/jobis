"use client";

import { useEffect } from "react";

/** 화면 단위 전환을 쓰는 화면 크기. DownloadLanding.module.css의 조건과 같다. */
const PAGED_QUERY = "(min-width: 900px) and (min-height: 640px)";
/** 한 번 넘어간 뒤 다음 입력을 받기까지의 시간(ms). 휠 관성으로 여러 장이 넘어가지 않게 한다. */
const LOCK_MS = 750;
const HEADER_HEIGHT = 64;

/**
 * 휠이나 방향키를 한 번만 움직여도 다음 구역으로 화면이 넘어가게 한다.
 * 터치 스크롤과 작은 화면은 브라우저 기본 동작(스크롤 맞춤)에 맡긴다.
 */
export function SectionPager() {
  useEffect(() => {
    const paged = window.matchMedia(PAGED_QUERY);
    let lockedUntil = 0;

    const stops = () => {
      const sections = Array.from(document.querySelectorAll<HTMLElement>("main > section"));
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const positions = sections.map((section) =>
        Math.min(
          Math.round(section.getBoundingClientRect().top + window.scrollY) - HEADER_HEIGHT,
          max,
        ),
      );
      // 마지막 구역 아래에 남은 부분(바닥글)까지 내려갈 수 있게 맨 끝도 멈추는 자리로 둔다.
      if (max > (positions.at(-1) ?? 0) + 4) positions.push(max);
      return positions;
    };

    const move = (direction: 1 | -1) => {
      const now = Date.now();
      if (now < lockedUntil) return;
      const positions = stops();
      const y = window.scrollY;
      const target =
        direction === 1
          ? positions.find((position) => position > y + 4)
          : [...positions].reverse().find((position) => position < y - 4);
      if (target === undefined) return;
      lockedUntil = now + LOCK_MS;
      window.scrollTo({ top: target, behavior: "smooth" });
    };

    const onWheel = (event: WheelEvent) => {
      if (!paged.matches || event.ctrlKey || Math.abs(event.deltaY) < 4) return;
      event.preventDefault();
      move(event.deltaY > 0 ? 1 : -1);
    };

    const onKey = (event: KeyboardEvent) => {
      if (!paged.matches || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      const forward =
        ["ArrowDown", "PageDown"].includes(event.key) || (event.key === " " && !event.shiftKey);
      const backward =
        ["ArrowUp", "PageUp"].includes(event.key) || (event.key === " " && event.shiftKey);
      if (!forward && !backward) return;
      // 버튼·링크 위에서 누른 스페이스는 그 버튼의 동작이다.
      if (event.key === " " && target?.closest("a, button")) return;
      event.preventDefault();
      move(forward ? 1 : -1);
    };

    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  return null;
}
