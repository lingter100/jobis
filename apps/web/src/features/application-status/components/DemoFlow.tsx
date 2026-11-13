"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import { ROUTES } from "@/constants/routes";
import { DEMO, demoHref } from "@/features/application-status/demo";
import { DEMO_SCREENS } from "@/features/application-status/demo-screens";
import "@/features/application-status/demo-flow.css";

/** 시안 화면 이름 → 이 앱의 경로. 여기 없는 이름은 시험용 흐름 화면으로 간다. */
const APP: Record<string, string> = {
  pc: ROUTES.today,
  today: ROUTES.today,
  "jobs-list": ROUTES.jobs,
  "jobs-calendar": ROUTES.calendar,
  materials: ROUTES.coverLetters,
  status: ROUTES.status,
};
/** 화면마다 [고르는 법, 시작 글자, 넘어갈 화면]. 시안에 화면이 없는 버튼은 연결하지 않는다. */
const RULES: Record<string, [string, string, string][]> = {
  "jobs-import": [
    [".btn", "담고 자동 입력 준비", "apply-ready"],
    [".btn", "나중에", "jobs-list"],
    [".ad", "글 고르기", "materials"],
    [".tabs a", "목록", "jobs-list"],
    [".tabs a", "달력", "jobs-calendar"],
  ],
  "apply-ready": [
    [".btn", "PC 앱에서 열기", "apply-running"],
    [".ad", "글 고르기", "materials"],
  ],
  "apply-running": [
    [".btn", "입력 멈추기", "today"],
    [".ad", "글 고르기", "materials"],
    [".cnt", "", "apply-check"],
    [".log li.cur", "", "apply-check"],
  ],
  "apply-check": [
    [".btn", "첨삭에서 고치기", "materials"],
    [".btn", "저장하고 다음", "review-site"],
  ],
  "review-site": [[".btn", "이 칸 확인함", "approve"]],
  approve: [
    [".ad", "읽기", "apply-check"],
    [".ad", "다시 열기", "review-site"],
    ["#submit", "", "status"],
    [".btn", "지원서 페이지에서 직접 제출", "review-site"],
    [".btn", "임시 저장만 하고 닫기", "today"],
  ],
};

/**
 * 로그인 없이 자동 입력 → 확인 → 제출 승인 흐름을 눌러 보는 시험 화면.
 * 디자인 시안의 화면을 그대로 보여 주고 버튼 이동만 연결한다. 실제 입력·제출은 하지 않는다.
 */
export function DemoFlow() {
  const screen = useSearchParams().get("screen") ?? "apply-ready";
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const html = DEMO ? DEMO_SCREENS[screen] : undefined;

  useEffect(() => {
    const root = box.current;
    if (!root || !html) return;
    (RULES[screen] ?? []).forEach(([selector, label, to]) =>
      root.querySelectorAll<HTMLElement>(selector).forEach((el) => {
        if (label && (el.textContent ?? "").replace(/\s+/g, " ").trim().indexOf(label) !== 0)
          return;
        el.dataset.to = to;
        if (el.tagName !== "BUTTON") {
          el.setAttribute("role", "button");
          el.tabIndex = 0;
        }
      }),
    );
    const agree = root.querySelector<HTMLInputElement>("#agree");
    const submit = root.querySelector<HTMLButtonElement>("#submit");
    const onAgree = () => {
      if (agree && submit) submit.disabled = !agree.checked;
    };
    agree?.addEventListener("change", onAgree);
    const go = (target: EventTarget | null) => {
      const el = (target as HTMLElement | null)?.closest<HTMLElement>("[data-to]");
      if (!el || (el as HTMLButtonElement).disabled) return false;
      router.push(APP[el.dataset.to!] ?? demoHref(el.dataset.to!));
      return true;
    };
    const onClick = (event: MouseEvent) => {
      if ((event.target as HTMLElement).closest("input, label")) return;
      if (go(event.target)) event.preventDefault();
    };
    const onKey = (event: KeyboardEvent) => {
      if (
        (event.key === "Enter" || event.key === " ") &&
        event.target === (event.target as HTMLElement).closest("[data-to]") &&
        go(event.target)
      )
        event.preventDefault();
    };
    root.addEventListener("click", onClick);
    root.addEventListener("keydown", onKey);
    return () => {
      agree?.removeEventListener("change", onAgree);
      root.removeEventListener("click", onClick);
      root.removeEventListener("keydown", onKey);
    };
  }, [html, screen, router]);

  if (!html)
    return (
      <div className="grid min-h-[420px] flex-1 place-items-center px-5 text-center text-[#6a6c76]">
        <div>
          <p>{DEMO ? "없는 화면입니다." : "이 화면은 시험 빌드에서만 열립니다."}</p>
          <Link
            href={ROUTES.today}
            className="mt-3 inline-flex h-9 items-center rounded-md bg-[#1c1d22] px-3.5 font-semibold text-white"
          >
            오늘 할 일로
          </Link>
        </div>
      </div>
    );
  // 시안 파일에서 꺼낸 고정 문자열만 넣는다(사용자 입력이나 서버 값이 아니다).
  return (
    <div
      ref={box}
      className="jf flex min-h-0 flex-1 flex-col"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
