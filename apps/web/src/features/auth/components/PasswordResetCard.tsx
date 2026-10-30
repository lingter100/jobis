import type { ReactNode } from "react";

export function PasswordResetCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-1 items-center bg-ivory px-4 py-12 sm:py-20">
      <section className="mx-auto w-full max-w-[460px] rounded-2xl border border-[#e5e5e5] bg-white p-6 shadow-sm sm:p-8">
        <h1 className="text-2xl font-semibold text-navy">{title}</h1>
        {children}
      </section>
    </div>
  );
}
