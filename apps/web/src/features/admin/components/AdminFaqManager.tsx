"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { adminErrorMessage } from "@/features/admin/api";
import { adminFaqApi, type AdminFaqItem, type FaqInput } from "@/features/admin/faq-api";
import { FAQ_CATEGORIES, FAQ_CATEGORY_LABEL } from "@/features/support/faq-api";
import { cn } from "@/lib/utils";

const EMPTY_FORM: FaqInput = {
  category: "NEW_FEATURE",
  question: "",
  answer: "",
  published: false,
};

/** SC-31 FAQ 편집. 삭제 대신 숨김으로 내리고, 분류 안 순서는 ↑↓로 바꾼다. */
export function AdminFaqManager() {
  const [items, setItems] = useState<AdminFaqItem[]>([]);
  const [listError, setListError] = useState("");
  /** null이면 아무것도 고르지 않은 상태, "new"면 새 FAQ 작성 중 */
  const [selected, setSelected] = useState<AdminFaqItem | "new" | null>(null);
  const [form, setForm] = useState<FaqInput>(EMPTY_FORM);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    adminFaqApi.list().then(
      (result) => active && setItems(result),
      (caught: unknown) => active && setListError(adminErrorMessage(caught)),
    );
    return () => {
      active = false;
    };
  }, []);

  const reload = async () => {
    try {
      setItems(await adminFaqApi.list());
      setListError("");
    } catch (caught) {
      setListError(adminErrorMessage(caught));
    }
  };

  const select = (item: AdminFaqItem | "new") => {
    setSelected(item);
    setForm(
      item === "new"
        ? EMPTY_FORM
        : {
            category: item.category,
            question: item.question,
            answer: item.answer,
            published: item.published,
          },
    );
    setMessage("");
    setError("");
  };

  const saved = selected !== null && selected !== "new" ? selected : null;

  const save = async () => {
    setPending(true);
    setMessage("");
    setError("");
    try {
      const result = saved
        ? await adminFaqApi.update(saved.id, form)
        : await adminFaqApi.create(form);
      setSelected(result);
      setMessage("저장했어요.");
      await reload();
    } catch (caught) {
      setError(adminErrorMessage(caught));
    } finally {
      setPending(false);
    }
  };

  /** 같은 분류 안에서 한 칸 옮긴 전체 순서를 보낸다. */
  const move = async (item: AdminFaqItem, offset: -1 | 1) => {
    const ids = items.filter((faq) => faq.category === item.category).map((faq) => faq.id);
    const from = ids.indexOf(item.id);
    const to = from + offset;
    if (to < 0 || to >= ids.length) return;
    [ids[from], ids[to]] = [ids[to], ids[from]];
    setPending(true);
    setListError("");
    try {
      await adminFaqApi.reorder(item.category, ids);
      await reload();
    } catch (caught) {
      setListError(adminErrorMessage(caught));
    } finally {
      setPending(false);
    }
  };

  return (
    <section className="px-6 py-8">
      <h1 className="text-[15px] font-semibold text-navy">FAQ 관리</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        게시한 FAQ만 사용자 화면에 보여요. 필요 없는 FAQ는 게시를 끄면 사용자 화면에서 사라져요.
      </p>

      <div className="mt-6 grid gap-6 lg:grid-cols-[380px_1fr]">
        <div className="rounded border border-[#ececea] bg-white">
          <div className="flex items-center justify-between border-b border-[#ececea] px-4 py-3">
            <span className="text-sm font-semibold text-[#1c1d22]">전체 FAQ</span>
            <Button size="sm" onClick={() => select("new")}>
              <Plus aria-hidden />새 FAQ
            </Button>
          </div>
          {listError && (
            <p role="alert" className="px-4 py-3 text-sm text-[#b0452f]">
              {listError}
            </p>
          )}
          {FAQ_CATEGORIES.map((category) => {
            const group = items.filter((faq) => faq.category === category);
            return (
              <div key={category} className="border-b border-[#f0f0ee] last:border-b-0">
                <p className="bg-[#f6f6f4] px-4 py-2 text-xs font-semibold text-[#5c5e68]">
                  {FAQ_CATEGORY_LABEL[category]} ({group.length})
                </p>
                <ul>
                  {group.map((item, index) => (
                    <li
                      key={item.id}
                      className={cn(
                        "flex items-center gap-1 px-2 hover:bg-[#f6f6f4]",
                        saved?.id === item.id && "bg-[#f6f6f4]",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => select(item)}
                        className="min-w-0 flex-1 px-2 py-2.5 text-left"
                      >
                        <span className="block truncate text-sm text-[#1c1d22]">
                          {item.question}
                        </span>
                        {!item.published && (
                          <span className="mt-0.5 inline-block rounded bg-[#f1f1ee] px-1.5 text-xs text-[#5c5e68]">
                            숨김
                          </span>
                        )}
                      </button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="위로"
                        disabled={pending || index === 0}
                        onClick={() => void move(item, -1)}
                      >
                        <ArrowUp aria-hidden />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="아래로"
                        disabled={pending || index === group.length - 1}
                        onClick={() => void move(item, 1)}
                      >
                        <ArrowDown aria-hidden />
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>

        <div className="rounded border border-[#ececea] bg-white p-5">
          {selected === null ? (
            <p className="py-16 text-center text-sm text-[#5c5e68]">
              목록에서 FAQ를 고르거나 새 FAQ를 작성해 주세요.
            </p>
          ) : (
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                void save();
              }}
            >
              <label className="block text-sm font-medium text-[#1c1d22]">
                분류
                <NativeSelect
                  value={form.category}
                  onChange={(event) =>
                    setForm({ ...form, category: event.target.value as FaqInput["category"] })
                  }
                  className="mt-2"
                >
                  {FAQ_CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {FAQ_CATEGORY_LABEL[category]}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              <label className="block text-sm font-medium text-[#1c1d22]">
                질문
                <Input
                  value={form.question}
                  onChange={(event) => setForm({ ...form, question: event.target.value })}
                  maxLength={300}
                  required
                  className="mt-2"
                />
              </label>
              <label className="block text-sm font-medium text-[#1c1d22]">
                답변 <span className="font-normal text-[#8a8c95]">(일반 텍스트, 줄바꿈 유지)</span>
                <Textarea
                  value={form.answer}
                  onChange={(event) => setForm({ ...form, answer: event.target.value })}
                  maxLength={5000}
                  required
                  rows={10}
                  className="mt-2 min-h-48"
                />
              </label>
              <label className="flex items-center gap-2 text-sm text-[#1c1d22]">
                <input
                  type="checkbox"
                  checked={form.published}
                  onChange={(event) => setForm({ ...form, published: event.target.checked })}
                />
                사용자 화면에 게시
              </label>
              {saved && form.category !== saved.category && (
                <p className="text-xs text-[#8a8c95]">분류를 바꾸면 새 분류의 맨 뒤로 옮겨져요.</p>
              )}

              {error && (
                <p role="alert" className="rounded bg-[#fbeeea] px-3 py-2 text-sm text-[#b0452f]">
                  {error}
                </p>
              )}
              {message && (
                <p role="status" className="rounded bg-[#eaf5f1] px-3 py-2 text-sm text-navy">
                  {message}
                </p>
              )}
              <div className="border-t border-[#f0f0ee] pt-4">
                <Button type="submit" disabled={pending}>
                  저장
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
