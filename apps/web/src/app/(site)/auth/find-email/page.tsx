import type { Metadata } from "next";

import { FindEmailForm } from "@/features/auth/components/FindEmailForm";

export const metadata: Metadata = {
  title: "아이디 찾기",
};

export default function FindEmailPage() {
  return <FindEmailForm />;
}
