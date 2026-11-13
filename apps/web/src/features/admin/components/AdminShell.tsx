"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ShieldAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ROUTES } from "@/constants/routes";
import { adminMenuFor } from "@/features/admin/constants";
import type { AdminLevel } from "@/features/auth/api";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { cn } from "@/lib/utils";

/** 정적 export에서 trailingSlash가 붙은 경로도 같은 화면으로 본다. */
function normalize(path: string) {
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

/**
 * 관리자 영역의 공통 틀과 접근 가드 (ADR-0072).
 * 화면 가드는 이동 편의를 위한 것이며 권한 경계는 API의 관리자 역할 검사다.
 */
export function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = normalize(usePathname());
  const router = useRouter();
  const { status, user } = useAuth();

  const isLoginPage = pathname === ROUTES.adminLogin;
  const isPasswordPage = pathname === ROUTES.adminPassword;
  const isAdmin = status === "authenticated" && user?.role === "ADMIN";
  const mustChangePassword = isAdmin && user.passwordChangeRequired;

  // 이동할 곳: 비로그인 → 로그인, 초기 비밀번호 → 변경 화면, 변경 끝난 관리자가 로그인·변경 화면에 오면 홈
  let redirectTo: string | null = null;
  if (status === "guest" && !isLoginPage) redirectTo = ROUTES.adminLogin;
  else if (mustChangePassword && !isPasswordPage) redirectTo = ROUTES.adminPassword;
  else if (isAdmin && !mustChangePassword && (isLoginPage || isPasswordPage)) {
    redirectTo = ROUTES.admin;
  }

  useEffect(() => {
    if (redirectTo) router.replace(redirectTo);
  }, [redirectTo, router]);

  if (redirectTo || status === "loading") {
    return <AdminCentered>잠시만 기다려 주세요...</AdminCentered>;
  }

  if (isLoginPage) return <AdminCentered>{children}</AdminCentered>;

  if (status === "unavailable") {
    return (
      <AdminCentered>
        <p role="alert">인증 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.</p>
      </AdminCentered>
    );
  }

  if (!isAdmin) return <AdminDenied />;

  if (isPasswordPage) return <AdminCentered>{children}</AdminCentered>;

  return (
    <div className="flex min-h-dvh flex-col bg-[#f6f6f4] md:flex-row">
      <AdminSidebar pathname={pathname} level={user.adminLevel} />
      <div className="flex min-w-0 flex-1 flex-col">
        <AdminTopBar nickname={user.nickname} />
        <main className="flex-1">{children}</main>
      </div>
    </div>
  );
}

function AdminCentered({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#f6f6f4] px-4 py-12 text-sm text-muted-foreground">
      {children}
    </main>
  );
}

/** 로그인했지만 관리자가 아닌 계정. 관리자 로그인으로 다시 들어올 수 있게 안내한다. */
function AdminDenied() {
  return (
    <AdminCentered>
      <div className="flex max-w-sm flex-col items-center text-center">
        <ShieldAlert aria-hidden className="size-12 text-mint" />
        <h1 className="mt-5 text-[15px] font-semibold text-navy">관리자만 이용할 수 있어요</h1>
        <p className="mt-2">
          지금 로그인한 계정은 관리자 계정이 아니에요. 관리자 계정으로 다시 로그인해 주세요.
        </p>
        <div className="mt-8 flex gap-3">
          <Button asChild variant="outline">
            <Link href={ROUTES.home}>사용자 홈으로</Link>
          </Button>
          <Button asChild>
            <Link href={ROUTES.adminLogin}>관리자 로그인</Link>
          </Button>
        </div>
      </div>
    </AdminCentered>
  );
}

function AdminSidebar({
  pathname,
  level,
}: {
  pathname: string;
  level: AdminLevel | null | undefined;
}) {
  return (
    <aside className="border-b border-[#ececea] bg-navy text-white md:min-h-dvh md:w-56 md:shrink-0 md:border-b-0">
      <Link href={ROUTES.admin} className="block px-5 py-5 text-[15px] font-semibold">
        잡이스 관리자
      </Link>
      <nav aria-label="관리자 메뉴">
        <ul className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:overflow-visible">
          {adminMenuFor(level).map((item) => {
            const active = pathname === item.href;
            return (
              <li key={item.href} className="shrink-0">
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "block rounded px-3 py-2 text-sm text-white/80 hover:bg-white/10 hover:text-white",
                    active && "bg-white/15 font-semibold text-white",
                  )}
                >
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </aside>
  );
}

function AdminTopBar({ nickname }: { nickname: string }) {
  const router = useRouter();
  const { logout } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  return (
    <header className="flex items-center justify-end gap-4 border-b border-[#ececea] bg-white px-6 py-3 text-sm">
      {error && (
        <p role="alert" className="text-[#b0452f]">
          {error}
        </p>
      )}
      <Link
        href={ROUTES.adminMe}
        className="text-[#5c5e68] underline-offset-4 hover:underline"
        title="내 계정"
      >
        {nickname}
      </Link>
      <Link href={ROUTES.home} className="text-[#5c5e68] underline-offset-4 hover:underline">
        사용자 화면
      </Link>
      <button
        type="button"
        disabled={pending}
        onClick={async () => {
          setError("");
          setPending(true);
          try {
            await logout();
            router.replace(ROUTES.adminLogin);
          } catch {
            setError("로그아웃하지 못했어요. 다시 시도해 주세요.");
          } finally {
            setPending(false);
          }
        }}
        className="font-medium text-[#1c1d22] disabled:opacity-50"
      >
        {pending ? "로그아웃 중..." : "로그아웃"}
      </button>
    </header>
  );
}
