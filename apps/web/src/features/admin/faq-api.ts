import { adminRequest } from "@/features/admin/api";
import type { FaqCategory } from "@/features/support/faq-api";

export type AdminFaqItem = {
  id: number;
  category: FaqCategory;
  question: string;
  answer: string;
  sortOrder: number;
  published: boolean;
  updatedAt: string;
};

export type FaqInput = {
  category: FaqCategory;
  question: string;
  answer: string;
  published: boolean;
};

export const adminFaqApi = {
  list: () => adminRequest<AdminFaqItem[]>("/admin/faqs"),
  create: (input: FaqInput) =>
    adminRequest<AdminFaqItem>("/admin/faqs", { method: "POST", body: input }),
  update: (id: number, input: FaqInput) =>
    adminRequest<AdminFaqItem>(`/admin/faqs/${id}`, { method: "PUT", body: input }),
  /** 분류에 속한 FAQ id 전체를 보여 줄 순서대로 보낸다. */
  reorder: (category: FaqCategory, ids: number[]) =>
    adminRequest<AdminFaqItem[]>("/admin/faqs/order", {
      method: "PUT",
      body: { category, ids },
    }),
};
