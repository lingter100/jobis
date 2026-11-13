import type { ReactNode } from "react";

export function PasswordResetCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-1 items-start bg-white px-5 py-12 sm:py-16">
      <section className="mx-auto w-full max-w-[380px]">
        <h1 className="text-[20px] font-semibold tracking-[-0.01em] text-[#1c1d22]">{title}</h1>
        {children}
      </section>
    </div>
  );
}
