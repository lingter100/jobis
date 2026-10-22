"use client";

import { useState } from "react";
import Link from "next/link";
import { CircleAlert } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { InquiryDialog } from "@/features/support/components/InquiryDialog";

const CARD =
  "w-full max-w-[600px] rounded-lg border border-[#ddd] bg-white px-5 py-8 shadow-sm md:px-8 md:py-10";

/** 내 계정: 현재 인증 회원 안내. 정보 수정·탈퇴 API는 후속 연결한다. */
export function AccountSettings() {
  const [adConsent, setAdConsent] = useState(false);
  const { status, user } = useAuth();

  if (status === "loading") {
    return <div className="m-auto h-32 w-full max-w-[600px] animate-pulse rounded-lg bg-[#eee]" />;
  }

  if (status !== "authenticated" || !user) {
    return (
      <div className="flex flex-1 items-center justify-center bg-[#fafafa] px-4 py-20">
        <section className={`${CARD} text-center`}>
          <h1 className="text-xl font-bold text-[#222]">로그인이 필요합니다</h1>
          <p className="mt-3 text-sm text-[#777]">내 계정 정보는 로그인 후 확인할 수 있습니다.</p>
          <Link
            href={ROUTES.auth}
            className="mt-6 inline-flex h-11 items-center justify-center rounded-md bg-primary px-6 font-semibold text-white"
          >
            회원가입/로그인
          </Link>
        </section>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col items-center gap-6 bg-[#fafafa] px-4 pt-6 pb-20">
      <section aria-labelledby="account-info-heading" className={CARD}>
        <h1 id="account-info-heading" className="mb-8 text-xl font-bold text-[#222]">
          계정 안내
        </h1>

        <h2 className="pb-3 font-semibold text-[#333]">이메일</h2>
        <p className="flex flex-wrap items-center gap-x-2">
          <span className="rounded-full bg-primary/10 px-2 py-1 text-xs font-semibold text-primary">
            이메일 가입
          </span>
          <span className="text-[#777]">({user.email})</span>
        </p>

        <h2 className="mt-6 mb-2 font-semibold text-[#333]">닉네임</h2>
        <p className="text-[#222]">{user.nickname}</p>

        <h2 className="mt-6 mb-2 font-semibold text-[#333]">
          <label htmlFor="account-phone">전화번호</label>
        </h2>
        {/* 전화번호 추가·인증 화면이 생기면 누를 때 그 화면으로 이동한다. */}
        <input
          id="account-phone"
          disabled
          placeholder="전화번호를 추가해 주세요"
          className="h-12 w-full rounded border border-[#ddd] bg-[#fafafa] px-4 text-[#222] placeholder:text-[#999]"
        />

        <fieldset className="mt-6">
          <legend className="mb-3">
            <a
              href={ROUTES.comingSoon}
              className="font-semibold text-[#333] underline underline-offset-2"
            >
              광고성 정보 수신 동의
            </a>
          </legend>
          <div className="flex items-center gap-4 text-sm text-[#222]">
            {[
              { label: "동의", value: true },
              { label: "미동의", value: false },
            ].map((option) => (
              <label key={option.label} className="flex cursor-pointer items-center gap-1">
                <input
                  type="radio"
                  name="ad-consent"
                  checked={adConsent === option.value}
                  onChange={() => setAdConsent(option.value)}
                  className="size-5 accent-primary"
                />
                {option.label}
              </label>
            ))}
          </div>
        </fieldset>
      </section>

      <section aria-labelledby="account-delete-heading" className={CARD}>
        <h2 id="account-delete-heading" className="mb-8 text-xl font-bold text-[#222]">
          탈퇴
        </h2>
        <p className="mb-3 leading-relaxed text-[#333]">
          회원 탈퇴를 요청하면 현재 계정
          <br />
          <span className="text-[#777]">({user.email})</span>
          <br />과 중앙 개인 자료에 미치는 영향을 확인한 뒤 처리합니다.
        </p>
        <p className="mt-2 flex items-center gap-1 rounded bg-[#fff4f0] px-3 py-2 text-xs text-[#555]">
          <CircleAlert aria-hidden className="size-4 text-[#e5484d]" />
          탈퇴 메일을 받지 못했나요?
          <InquiryDialog
            trigger={
              <button type="button" className="ml-1.5 text-[#777] underline">
                문의하기
              </button>
            }
          />
        </p>
        <button
          type="button"
          disabled
          className="mt-3 flex h-10 w-full items-center justify-center text-sm text-[#999] disabled:cursor-not-allowed"
        >
          탈퇴 기능 준비 중
        </button>
      </section>
    </div>
  );
}
