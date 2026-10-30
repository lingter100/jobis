export type FaqCategory = "NEW_FEATURE" | "TROUBLESHOOTING" | "CUSTOM_USE" | "SELF_SERVICE";

export type FaqItem = {
  id: number;
  category: FaqCategory;
  question: string;
  answer: string;
};

/** 분류 표시 순서와 이름. 서버의 분류 순서와 같다. */
export const FAQ_CATEGORY_LABEL: Record<FaqCategory, string> = {
  NEW_FEATURE: "신규 기능 가이드",
  TROUBLESHOOTING: "문제 해결 가이드",
  CUSTOM_USE: "맞춤 이용 가이드",
  SELF_SERVICE: "셀프 이용 가이드",
};

export const FAQ_CATEGORIES = Object.keys(FAQ_CATEGORY_LABEL) as FaqCategory[];

const API_BASE_URL = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8080").replace(
  /\/+$/,
  "",
);

/** 게시된 FAQ는 로그인 없이 조회한다. */
export async function fetchFaqs(): Promise<FaqItem[]> {
  const response = await fetch(`${API_BASE_URL}/api/v1/faqs`, { cache: "no-store" });
  if (!response.ok) throw new Error("FAQ를 불러오지 못했어요.");
  return (await response.json()) as FaqItem[];
}
