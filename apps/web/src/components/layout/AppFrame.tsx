"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ArrowLeft, ArrowRight, PanelLeftClose, PanelLeftOpen } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { useApplicationStatus } from "@/features/application-status/status";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { rememberReturnPath } from "@/features/auth/return-path";
import { NotificationMenu } from "@/features/notification/components/NotificationMenu";
import { useIsDesktop } from "@/lib/desktop";
import { cn } from "@/lib/utils";

type Item = {
  label: string;
  href: string;
  paths: string[];
  sub?: { label: string; href: string; path: string }[];
};

/** 시안 1번(조용한 업무 도구)의 왼쪽 메뉴. 기존 화면 경로를 다섯 묶음으로 나눈다. */
const MENU: Item[] = [
  {
    label: "오늘 할 일",
    href: ROUTES.inProgress,
    paths: ["/today", "/auto-apply", "/application-forms", "/pc-connect", "/demo", "/apply-run"],
    sub: [
      { label: "지원중", href: ROUTES.inProgress, path: ROUTES.inProgress },
      { label: "할 일", href: ROUTES.today, path: "/today" },
      { label: "자동 입력", href: ROUTES.autoApply, path: "/auto-apply" },
      { label: "문항 확인", href: "/application-forms", path: "/application-forms" },
      { label: "PC 연결", href: "/pc-connect", path: "/pc-connect" },
    ],
  },
  {
    label: "공고 담기",
    href: ROUTES.jobs,
    paths: ["/jobs", "/calendar", "/recommend", "/favorites"],
    sub: [
      { label: "목록", href: ROUTES.jobs, path: "/jobs" },
      { label: "추천", href: ROUTES.recommend, path: "/recommend" },
      { label: "달력", href: ROUTES.calendar, path: "/calendar" },
      { label: "관심 공고", href: ROUTES.favorites, path: "/favorites" },
    ],
  },
  {
    label: "내 자료",
    href: ROUTES.coverLetters,
    paths: ["/cover-letters", "/career-profile", "/account/career"],
    sub: [
      { label: "자기소개서", href: ROUTES.coverLetters, path: "/cover-letters" },
      { label: "내 경험", href: ROUTES.experiences, path: "/cover-letters/new" },
      { label: "이력 · 첨부", href: ROUTES.careerProfile, path: "/career-profile" },
      { label: "관심 직무 · 기업", href: ROUTES.accountCareer, path: "/account/career" },
    ],
  },
  { label: "지원 현황", href: ROUTES.status, paths: ["/status"] },
  {
    label: "더보기",
    href: ROUTES.companies,
    paths: [
      "/companies",
      "/community",
      "/support",
      "/notices",
      "/faq",
      "/membership",
      "/account",
      "/pc-connect",
    ],
    sub: [
      { label: "기업정보", href: ROUTES.companies, path: "/companies" },
      { label: "커뮤니티", href: ROUTES.community, path: "/community" },
      { label: "고객센터", href: ROUTES.support(), path: "/support" },
      { label: "멤버십", href: ROUTES.membership, path: "/membership" },
      { label: "내 계정", href: ROUTES.account, path: "/account" },
    ],
  },
];

/** 메뉴를 접었는지. null이면 화면 폭을 따른다: 넓으면 펼치고 좁으면 접는다. */
type SidebarMode = "open" | "closed" | null;
const SIDEBAR_KEY = "jobis:sidebar";
const WIDE = "(min-width: 768px)";
const subscribeWide = (notify: () => void) => {
  const media = window.matchMedia(WIDE);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
};
const isWide = () => window.matchMedia(WIDE).matches;
// 넓은 화면에서 고른 상태는 브라우저에 남긴다. 저장소를 쓸 수 없으면 이 탭에서만 기억한다.
const savedListeners = new Set<() => void>();
let savedInTab: SidebarMode = null;
const subscribeSaved = (notify: () => void) => {
  savedListeners.add(notify);
  return () => void savedListeners.delete(notify);
};
const readSaved = (): SidebarMode => {
  if (savedInTab) return savedInTab;
  try {
    const value = window.localStorage.getItem(SIDEBAR_KEY);
    return value === "open" || value === "closed" ? value : null;
  } catch {
    return null;
  }
};
const writeSaved = (value: "open" | "closed") => {
  savedInTab = value;
  try {
    window.localStorage.setItem(SIDEBAR_KEY, value);
  } catch {
    // 저장하지 못해도 이 탭에서는 savedInTab으로 유지한다.
  }
  savedListeners.forEach((notify) => notify());
};

/**
 * 메뉴 접기. 넓은 화면은 고른 상태를 기억하고, 좁은 화면은 늘 접힌 채로 시작해 다른 화면으로 가면 다시 접는다.
 * 처음 그릴 때(mode가 null)는 CSS가 화면 폭에 맞춰 보이므로 좁은 화면에서 메뉴가 잠깐 펼쳐졌다 접히지 않는다.
 */
function useSidebar() {
  const pathname = usePathname();
  const wide = useSyncExternalStore(subscribeWide, isWide, () => true);
  const saved = useSyncExternalStore(subscribeSaved, readSaved, () => null);
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const mode: SidebarMode = wide ? saved : openedOn === pathname ? "open" : null;
  const open = mode ? mode === "open" : wide;
  const toggle = () => {
    if (wide) writeSaved(open ? "closed" : "open");
    else setOpenedOn(open ? null : pathname);
  };
  return { mode, open, toggle };
}

const under = (pathname: string, path: string) =>
  pathname === path || pathname.startsWith(`${path}/`);

function Sidebar({
  mode,
  open,
  onToggle,
}: {
  mode: SidebarMode;
  open: boolean;
  onToggle: () => void;
}) {
  const pathname = usePathname();
  const auth = useAuth();
  const desktop = useIsDesktop();
  const status = useApplicationStatus();
  const need =
    status.status === "ready" ? status.rows.filter((row) => row.ring === "warn").length : 0;
  // "내 계정"의 이력 화면은 내 자료에 속한다. 더 구체적인 묶음을 먼저 찾는다.
  const active =
    MENU.find((item) => item.paths.some((path) => path !== "/account" && under(pathname, path))) ??
    MENU.find((item) => item.paths.some((path) => under(pathname, path)));

  return (
    <aside
      className={cn(
        "flex w-full shrink-0 flex-col border-b border-[#ececea] bg-[#f6f6f4] px-3",
        // 접으면 로고·알림·이동 단추만 남은 한 줄이 된다.
        mode === "closed" ? "py-2.5" : mode === "open" ? "py-[18px]" : "py-2.5 md:py-[18px]",
        mode !== "closed" && "md:sticky md:top-0 md:h-dvh md:w-[216px] md:border-r md:border-b-0",
      )}
    >
      <div
        className={cn(
          "ml-2 flex items-center justify-start gap-5",
          mode !== "closed" && "md:justify-between md:gap-0",
          mode === "open" ? "mb-[22px]" : mode === null && "md:mb-[22px]",
        )}
      >
        <Link href={ROUTES.home} aria-label="잡이스 홈">
          <Image
            src="/brand/jobis-logo.png"
            alt="Jobis"
            width={66}
            height={20}
            priority
            className="h-5 w-auto"
          />
        </Link>
        <div className="flex items-center gap-0.5">
          {/* 담은 공고 마감·문의 답변·댓글 알림. 옛 상단 머리글에 있던 것을 새 틀로 옮겼다. */}
          <NotificationMenu sidebar />
          <HistoryButtons />
          <button
            type="button"
            aria-label={open ? "메뉴 접기" : "메뉴 펼치기"}
            title={open ? "메뉴 접기" : "메뉴 펼치기"}
            aria-expanded={open}
            aria-controls="app-sidebar-menu"
            onClick={onToggle}
            className={historyButton}
          >
            {open ? (
              <PanelLeftClose aria-hidden className="size-4" />
            ) : (
              <PanelLeftOpen aria-hidden className="size-4" />
            )}
          </button>
        </div>
      </div>
      <div
        id="app-sidebar-menu"
        className={cn(
          "min-h-0 flex-1 flex-col",
          mode === "open" ? "flex" : mode === "closed" ? "hidden" : "hidden md:flex",
        )}
      >
        <nav aria-label="주 메뉴" className="flex flex-col gap-0.5">
          {MENU.map((item) => {
            const on = item === active;
            return (
              <div key={item.label}>
                <Link
                  href={item.href}
                  aria-current={on ? "page" : undefined}
                  className={cn(
                    "flex justify-between rounded-[5px] px-2 py-1.5 text-[#5c5e68] hover:bg-[#eeeeeb]",
                    on && "bg-[#e9e9e6] font-semibold text-[#1c1d22] hover:bg-[#e9e9e6]",
                  )}
                >
                  {item.label}
                  {item.label === "오늘 할 일" && need > 0 && <span>{need}</span>}
                </Link>
                {on && item.sub && (
                  <div className="mt-0.5 grid gap-px pl-3">
                    {item.sub.map((sub) => {
                      // 가장 길게 맞는 하위 경로 하나만 켠다 (/cover-letters와 /cover-letters/new 구분).
                      const best = item
                        .sub!.filter((s) => under(pathname, s.path))
                        .sort((a, b) => b.path.length - a.path.length)[0];
                      return (
                        <Link
                          key={sub.label}
                          href={sub.href}
                          aria-current={sub === best ? "page" : undefined}
                          className={cn(
                            "rounded-[5px] px-2 py-1 text-[#5c5e68] hover:bg-[#eeeeeb]",
                            sub === best && "font-semibold text-[#1c1d22]",
                          )}
                        >
                          {sub.label}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
        <div className="mt-4 flex items-center gap-[7px] px-2 text-[13px] text-[#5c5e68] md:mt-auto">
          <i
            aria-hidden
            className={cn("size-[7px] rounded-full", desktop ? "bg-[#2c9d82]" : "bg-[#b5b6bb]")}
          />
          {desktop ? "PC 앱에서 실행 중" : "웹 브라우저"}
        </div>
        <div className="mx-2 mt-2.5 flex justify-between border-t border-[#e4e4e0] pt-2.5 text-[13px] text-[#5c5e68]">
          {auth.status === "authenticated" && auth.user ? (
            <>
              <Link href={ROUTES.account} className="truncate hover:text-[#1c1d22]">
                {auth.user.nickname}
              </Link>
              {auth.user.role === "ADMIN" && (
                <Link href={ROUTES.admin} className="shrink-0 px-1.5 hover:text-[#1c1d22]">
                  관리자
                </Link>
              )}
              <button
                type="button"
                onClick={() => void auth.logout()}
                className="shrink-0 hover:text-[#1c1d22]"
              >
                로그아웃
              </button>
            </>
          ) : auth.status === "loading" ? (
            <span>확인 중</span>
          ) : (
            <Link href={ROUTES.auth} className="font-semibold text-[#1c1d22]">
              로그인
            </Link>
          )}
        </div>
      </div>
    </aside>
  );
}

/** 왼쪽 메뉴 + 본문. 기존 상단 헤더·푸터를 대신한다. */
export function AppFrame({ children }: { children: React.ReactNode }) {
  const sidebar = useSidebar();
  return (
    <div
      className={cn(
        "flex min-h-dvh flex-1 flex-col bg-white text-[14px] leading-[1.55] text-[#1c1d22]",
        sidebar.mode !== "closed" && "md:flex-row",
      )}
    >
      <ReturnPathTracker />
      <Sidebar mode={sidebar.mode} open={sidebar.open} onToggle={sidebar.toggle} />
      <main className="flex min-w-0 flex-1 flex-col">{children}</main>
    </div>
  );
}

/** 로그인 화면으로 가기 직전의 화면을 기억해 둔다. 로그인 링크가 여러 화면에 흩어져 있어 틀에서 한 번에 처리한다. */
function ReturnPathTracker() {
  const pathname = usePathname();
  useEffect(() => {
    // 화면이 바뀔 때마다 기억한다. 코드로 로그인 화면에 보내는 경우(router.push)를 받는다.
    rememberReturnPath(window.location.pathname + window.location.search);
  }, [pathname]);
  useEffect(() => {
    // 로그인 링크를 누르는 순간의 주소를 다시 기억한다. 검색어·쪽 번호처럼 화면 이동 없이 바뀐 주소까지 담는다.
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.("a[href]");
      const href = link?.getAttribute("href") ?? "";
      if (/^\/auth(\/|\?|$)/.test(href)) {
        rememberReturnPath(window.location.pathname + window.location.search);
      }
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  return null;
}

/** 로고 옆 단추(뒤로·앞으로·메뉴 접기). 메뉴 접기가 들어갈 자리를 내려고 28px에서 24px로 줄였다. */
const historyButton =
  "grid size-6 place-items-center rounded-[5px] text-[#5c5e68] hover:bg-[#ebebe8] hover:text-[#1c1d22] disabled:text-[#c4c5cb] disabled:hover:bg-transparent";

/** 브라우저의 이동 기록(Navigation API). 없는 환경에서는 단추를 늘 켜 둔다. */
type NavigationLike = {
  canGoBack: boolean;
  canGoForward: boolean;
  addEventListener: (type: "currententrychange", listener: () => void) => void;
  removeEventListener: (type: "currententrychange", listener: () => void) => void;
};

/** 어느 화면에서나 쓰는 뒤로·앞으로. PC 앱에는 주소 표시줄이 없어 틀에 둔다. */
function HistoryButtons() {
  const pathname = usePathname();
  const [can, setCan] = useState({ back: true, forward: true });
  useEffect(() => {
    const navigation = (window as unknown as { navigation?: NavigationLike }).navigation;
    if (!navigation) return;
    let active = true;
    const sync = () => setCan({ back: navigation.canGoBack, forward: navigation.canGoForward });
    // Next.js는 주소를 바꾸는 history 호출을 React의 useInsertionEffect 안에서 하고, 이 이벤트는 그 호출 도중에
    // 바로 온다. 그 자리에서 상태를 바꾸면 React가 오류로 알리므로 호출이 끝난 뒤에 반영한다.
    const syncLater = () =>
      queueMicrotask(() => {
        if (active) sync();
      });
    sync();
    navigation.addEventListener("currententrychange", syncLater);
    return () => {
      active = false;
      navigation.removeEventListener("currententrychange", syncLater);
    };
  }, [pathname]);
  return (
    <div className="flex items-center gap-0.5">
      <button
        type="button"
        aria-label="뒤로"
        title="뒤로 (Alt+←)"
        disabled={!can.back}
        onClick={() => window.history.back()}
        className={historyButton}
      >
        <ArrowLeft aria-hidden className="size-4" />
      </button>
      <button
        type="button"
        aria-label="앞으로"
        title="앞으로 (Alt+→)"
        disabled={!can.forward}
        onClick={() => window.history.forward()}
        className={historyButton}
      >
        <ArrowRight aria-hidden className="size-4" />
      </button>
    </div>
  );
}
