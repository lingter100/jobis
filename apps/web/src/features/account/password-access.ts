import type { AccountLoginMethod } from "@/features/account/api";

export type PasswordChangeAccess = "local-only" | "linked" | "google-only" | "unavailable";

/** 로그인 방식 조합에 따라 비밀번호 변경 화면의 접근 정책을 결정한다. */
export function resolvePasswordChangeAccess(
  loginMethods: AccountLoginMethod[],
): PasswordChangeAccess {
  const hasLocalPassword = loginMethods.includes("LOCAL");
  const hasGoogleLogin = loginMethods.includes("GOOGLE");

  if (hasLocalPassword) return hasGoogleLogin ? "linked" : "local-only";
  if (hasGoogleLogin) return "google-only";
  return "unavailable";
}
