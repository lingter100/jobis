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
    <div className="mx-auto flex max-w-page flex-col items-center px-4 py-12 text-center md:py-16">
      <Icon aria-hidden className="size-12 text-mint" />
      <h1 className="mt-5 text-xl font-bold text-navy md:text-2xl">{title}</h1>
      {description && (
        <p className="mt-2 text-sm text-muted-foreground md:text-base">{description}</p>
      )}
      {(action || children) && (
        <div className="mt-5 flex flex-wrap justify-center gap-2">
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
