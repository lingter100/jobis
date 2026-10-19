"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";

import { PC_NAV_MENUS, type NavMenu } from "@/constants/navigation";
import { ROUTES } from "@/constants/routes";
import { cn } from "@/lib/utils";

/**
 * PC 헤더 메뉴 목록. 현재 경로에 해당하는 메뉴를 강조하기 위해 클라이언트에서 그린다.
 * (메뉴 아이콘은 컴포넌트라 서버에서 props로 넘길 수 없어 이 파일에서 직접 불러온다)
 */
export function PcNavList() {
  return (
    <nav aria-label="주 메뉴" className="h-full">
      <ul className="flex h-full items-center gap-2.5 lg:gap-4">
        {PC_NAV_MENUS.map((menu) => (
          <PcNavItem key={menu.label} menu={menu} />
        ))}
      </ul>
    </nav>
  );
}

/** 현재 경로의 첫 구간이 메뉴(또는 하위 항목) 경로의 첫 구간과 같으면 활성으로 본다. */
function isMenuActive(menu: NavMenu, pathname: string) {
  const current = pathname.split("/")[1];
  return [menu.href, ...(menu.items ?? []).map((item) => item.href)]
    .filter((href) => href !== ROUTES.comingSoon && href !== ROUTES.home)
    .some((href) => href.split("/")[1] === current);
}

function PcNavItem({ menu }: { menu: NavMenu }) {
  const pathname = usePathname();
  const hasItems = Boolean(menu.items?.length);
  const isActive = isMenuActive(menu, pathname);

  return (
    <li className="group relative flex h-full items-center">
      <Link
        href={menu.href}
        className={cn(
          "flex items-center gap-0.5 text-[15px] leading-[22px] font-semibold whitespace-nowrap text-[#777] group-hover:text-foreground lg:text-base",
          isActive && "text-primary group-hover:text-primary",
        )}
      >
        {menu.label}
        {hasItems && (
          <ChevronDown
            aria-hidden
            className="size-4 text-[#999] transition-transform group-focus-within:rotate-180 group-hover:rotate-180"
          />
        )}
      </Link>

      {hasItems && (
        // 참고 사이트와 같이 마우스를 올리면 열리는 드롭다운 (키보드 포커스로도 열림)
        <div className="invisible absolute top-full left-[-20px] pt-0.5 opacity-0 transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
          <ul className="flex w-[274px] flex-col gap-2 rounded-lg bg-white p-3 shadow-[0_4px_8px_rgba(0,0,0,0.16)]">
            {menu.items?.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.label}>
                  <Link
                    href={item.href}
                    className="flex items-start gap-3 rounded-lg p-3 hover:bg-ivory"
                  >
                    <Icon aria-hidden className="mt-[15px] size-5 shrink-0 text-[#555]" />
                    <span className="flex flex-col gap-1">
                      <span className="flex items-center gap-1 text-lg leading-[25px] font-semibold text-foreground">
                        {item.label}
                        {item.badge && (
                          <span className="rounded-full bg-primary px-1.5 text-[11px] leading-4 font-bold text-white">
                            {item.badge}
                          </span>
                        )}
                      </span>
                      <span className="text-sm leading-[21px] text-[#555]">{item.description}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </li>
  );
}
