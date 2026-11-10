"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Crown } from "lucide-react";

import { Container } from "@/components/common/Container";
import { Button } from "@/components/ui/button";
import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/features/auth/components/AuthProvider";
import {
  createMembershipOrder,
  fetchMembership,
  fetchMembershipPlans,
  type Membership,
  type MembershipOrderCreated,
  type MembershipPlans,
} from "@/features/membership/api";
import { TestPaymentNotice } from "@/features/membership/components/TestPaymentNotice";
import { TossCheckout } from "@/features/membership/components/TossCheckout";
import { KST_DATE_TIME, WON } from "@/features/membership/format";

const CARD = "rounded-2xl border border-[#e1e7ed] bg-white px-5 py-6 shadow-sm md:px-8 md:py-8";

/** 등급 비교와 PLUS 이용권 테스트 결제 (SC-41, WF-MEM-02). 등급 비교는 로그인 없이 본다. */
export function MembershipPage() {
  const { status, user } = useAuth();
  const [plans, setPlans] = useState<MembershipPlans | null>(null);
  const [plansError, setPlansError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [membership, setMembership] = useState<{ memberId: number; value: Membership } | null>(
    null,
  );
  const [order, setOrder] = useState<MembershipOrderCreated | null>(null);
  const [ordering, setOrdering] = useState(false);
  const [orderError, setOrderError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetchMembershipPlans(controller.signal)
      .then((value) => {
        setPlans(value);
        setPlansError("");
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setPlansError(error instanceof Error ? error.message : "등급 정보를 불러오지 못했습니다.");
      });
    return () => controller.abort();
  }, [reloadKey]);

  const memberId = status === "authenticated" ? user?.id : undefined;
  useEffect(() => {
    if (memberId === undefined) return;
    const controller = new AbortController();
    fetchMembership(controller.signal)
      .then((value) => setMembership({ memberId, value }))
      .catch(() => undefined);
    return () => controller.abort();
  }, [memberId]);

  const current = membership?.memberId === memberId ? membership?.value : undefined;
  const plus = plans?.plans.find((plan) => plan.plan === "PLUS");
  const free = plans?.plans.find((plan) => plan.plan === "FREE");

  async function startOrder() {
    if (ordering) return;
    setOrdering(true);
    setOrderError("");
    try {
      setOrder(await createMembershipOrder("PLUS"));
    } catch (error) {
      setOrderError(error instanceof Error ? error.message : "주문을 만들지 못했습니다.");
    } finally {
      setOrdering(false);
    }
  }

  return (
    <div className="flex flex-1 bg-[#fafafa] py-10 md:py-14">
      <Container size="content" className="max-w-[760px]">
        <h1 className="text-2xl font-bold text-[#222] md:text-3xl">멤버십</h1>
        <p className="mt-2 text-sm text-[#555]">
          등급에 따라 하루에 쓸 수 있는 AI 초안·첨삭 횟수가 달라집니다. 사용량은 한국 시간 0시에
          초기화됩니다.
        </p>
        <TestPaymentNotice className="mt-5" />

        {plansError && (
          <div className="mt-6 flex items-center justify-between gap-3 rounded-lg bg-red-50 px-4 py-3">
            <p className="text-sm text-red-700" role="alert">
              {plansError}
            </p>
            <Button variant="outline" size="sm" onClick={() => setReloadKey((key) => key + 1)}>
              다시 시도
            </Button>
          </div>
        )}
        {!plans && !plansError && (
          <p role="status" className="mt-6 text-sm text-[#777]">
            등급 정보를 불러오는 중입니다.
          </p>
        )}

        {free && plus && (
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            <section aria-labelledby="plan-free" className={CARD}>
              <h2 id="plan-free" className="text-lg font-bold text-[#222]">
                FREE
              </h2>
              <p className="mt-1 text-2xl font-bold text-[#222]">무료</p>
              <ul className="mt-4 space-y-2 text-sm text-[#444]">
                <LimitItem label="AI 초안" value={free.dailyLimits.DRAFT} />
                <LimitItem label="AI 첨삭" value={free.dailyLimits.REVISION} />
              </ul>
            </section>
            <section aria-labelledby="plan-plus" className={`${CARD} border-primary/40`}>
              <h2 id="plan-plus" className="flex items-center gap-1 text-lg font-bold text-primary">
                <Crown aria-hidden className="size-5" />
                PLUS
              </h2>
              <p className="mt-1 text-2xl font-bold text-[#222]">
                {WON.format(plus.price)}원
                <span className="ml-1 text-sm font-medium text-[#777]">/ {plus.periodDays}일</span>
              </p>
              <ul className="mt-4 space-y-2 text-sm text-[#444]">
                <LimitItem label="AI 초안" value={plus.dailyLimits.DRAFT} />
                <LimitItem label="AI 첨삭" value={plus.dailyLimits.REVISION} />
              </ul>
              <p className="mt-4 text-xs leading-5 text-[#777]">
                자동으로 다시 결제되지 않는 {plus.periodDays}일 이용권입니다. 이미 PLUS면 남은 기간
                뒤에 이어 붙습니다.
              </p>
            </section>
          </div>
        )}

        {plans && plus && (
          <section aria-label="PLUS 이용권 구매" className={`${CARD} mt-6`}>
            {current?.plan === "PLUS" && current.plusEndsAt && (
              <p className="mb-4 text-sm text-[#555]">
                지금 PLUS를 이용 중입니다. {KST_DATE_TIME.format(new Date(current.plusEndsAt))}까지
                이용할 수 있습니다.
              </p>
            )}
            {status === "loading" && (
              <p role="status" className="text-sm text-[#777]">
                로그인 상태를 확인하는 중입니다.
              </p>
            )}
            {(status === "guest" || status === "unavailable") && (
              <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-[#555]">
                  로그인하면 PLUS 이용권을 테스트 결제할 수 있습니다.
                </p>
                <Button asChild>
                  <Link href={ROUTES.auth}>로그인</Link>
                </Button>
              </div>
            )}
            {status === "authenticated" && !plans.paymentAvailable && (
              <p className="text-sm text-[#555]">지금은 테스트 결제를 사용할 수 없습니다.</p>
            )}
            {status === "authenticated" && plans.paymentAvailable && !order && (
              <>
                {orderError && (
                  <p
                    role="alert"
                    className="mb-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700"
                  >
                    {orderError}
                  </p>
                )}
                <Button onClick={startOrder} disabled={ordering} className="h-12 w-full text-base">
                  {ordering
                    ? "주문을 만드는 중..."
                    : current?.plan === "PLUS"
                      ? `PLUS ${plus.periodDays}일 연장하기`
                      : `PLUS ${plus.periodDays}일 이용권 구매`}
                </Button>
              </>
            )}
            {status === "authenticated" && order && <TossCheckout order={order} />}
          </section>
        )}

        <p className="mt-6 text-sm text-[#777]">
          결제 내역은{" "}
          <Link
            href={ROUTES.account}
            className="font-semibold text-primary underline-offset-4 hover:underline"
          >
            내 계정
          </Link>
          에서 확인할 수 있습니다.
        </p>
      </Container>
    </div>
  );
}

function LimitItem({ label, value }: { label: string; value: number }) {
  return (
    <li className="flex items-center gap-2">
      <Check aria-hidden className="size-4 text-primary" />
      {label} 하루 {value}회
    </li>
  );
}
