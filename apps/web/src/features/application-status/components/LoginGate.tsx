import Link from "next/link";

import { ROUTES } from "@/constants/routes";
import { PageHead } from "@/components/layout/PageHead";
import { DEMO, demoHref } from "@/features/application-status/demo";

type LoginGateProps = {
  title: string;
  /** 로그인하면 무엇을 할 수 있는지 한 문장 */
  children: React.ReactNode;
  /** 예시 자료로 볼 수 있는 화면 (예시 빌드에서만 보인다) */
  demo?: string;
};

/** 로그인해야 쓸 수 있는 화면의 빈 상태. 화면 틀은 그대로 두고 가운데에 안내와 로그인 단추만 둔다. */
export function LoginGate({ title, children, demo }: LoginGateProps) {
  return (
    <div className="flex min-h-dvh flex-1 flex-col bg-white">
      <PageHead title={title} />
      <div className="flex flex-1 flex-col items-center justify-center gap-2 px-5 pb-24 text-center">
        <h2 className="text-[20px] font-semibold tracking-[-0.01em] text-[#1c1d22]">
          로그인하고 시작하세요
        </h2>
        <p className="max-w-[420px] text-sm leading-6 text-[#5c5e68]">{children}</p>
        <div className="mt-4 flex items-center gap-2">
          <Link
            href={ROUTES.auth}
            className="inline-flex h-9 items-center rounded-md bg-[#1c1d22] px-4 text-[13px] font-semibold text-white hover:bg-[#33353d]"
          >
            로그인
          </Link>
          {DEMO && demo && (
            <Link
              href={demoHref(demo)}
              className="inline-flex h-9 items-center rounded-md border border-[#d8d8d4] px-4 text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4]"
            >
              예시 화면 보기
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
