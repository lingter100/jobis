import type { ReactNode } from "react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";

type EmptyStateProps = {
  icon: LucideIcon;
  children?: ReactNode;
  title: string;
  description?: string;
  action?: { label: string; href: string };
};

/** 준비 중·404·빈 목록 등 내용이 없는 화면의 공통 안내 */
export function EmptyState({ icon: Icon, title, description, action, children }: EmptyStateProps) {
  return (
    <div className="mx-auto flex max-w-page flex-col items-center px-5 py-24 text-center">
      <Icon aria-hidden className="size-6 text-[#8a8c95]" />
      <h1 className="mt-3 text-[20px] font-semibold tracking-[-0.01em] text-[#1c1d22]">{title}</h1>
      {description && <p className="mt-2 text-sm leading-6 text-[#5c5e68]">{description}</p>}
      {(action || children) && (
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          {action && (
            <Button asChild>
              <Link href={action.href}>{action.label}</Link>
            </Button>
          )}
          {children}
        </div>
      )}
    </div>
  );
}
