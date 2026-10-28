import Link from "next/link";

import { ROUTES } from "@/constants/routes";

export function AccountActionNotice({
  title,
  description,
  nextStep,
}: {
  title: string;
  description: string;
  nextStep: string;
}) {
  return (
    <div className="flex flex-1 items-center justify-center bg-[#fafafa] px-4 py-20">
      <section className="w-full max-w-[600px] rounded-lg border border-[#ddd] bg-white px-5 py-10 text-center shadow-sm md:px-8">
        <h1 className="text-xl font-bold text-[#222]">{title}</h1>
        <p className="mt-4 leading-relaxed text-[#555]">{description}</p>
        <p className="mt-3 rounded-md bg-[#f5f8ff] px-4 py-3 text-sm text-[#555]">{nextStep}</p>
        <Link
          href={ROUTES.account}
          className="mt-6 inline-flex h-11 items-center justify-center rounded-md bg-primary px-6 font-semibold text-white"
        >
          내 계정으로 돌아가기
        </Link>
      </section>
    </div>
  );
}
