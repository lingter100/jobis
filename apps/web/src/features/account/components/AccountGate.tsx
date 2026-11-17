"use client";

import { ShieldAlert } from "lucide-react";

import { EmptyState } from "@/components/common/EmptyState";
import { ROUTES } from "@/constants/routes";
import { AccountSettings } from "@/features/account/components/AccountSettings";
import { useAuth } from "@/features/auth/components/AuthProvider";

/**
 * 관리자 계정은 사용자용 계정 기능(닉네임·이름·휴대폰 번호·이메일 인증·비밀번호 변경·탈퇴)을 서버가 받지 않는다.
 * 눌러도 거절되는 화면 대신 관리자 내 계정으로 안내한다.
 */
export function AccountGate() {
  const { user } = useAuth();
  if (user?.role === "ADMIN") {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="관리자 계정은 사용할 수 없어요"
        description="비밀번호와 프로필은 관리자 화면의 내 계정에서 바꿔 주세요."
        action={{ label: "관리자 내 계정으로", href: ROUTES.adminMe }}
      />
    );
  }
  return <AccountSettings />;
}
