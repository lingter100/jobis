"use client";

import { useState } from "react";
import { CalendarPlus } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";

import { addCustomSchedule } from "@/features/recruit-calendar/custom-schedules";

const FIELD =
  "h-10 w-full rounded-md border border-[#ddd] px-3 text-sm text-[#333] outline-none focus:border-primary";

/** 채용달력 "일정 추가": 수집되지 않은 공고를 내 일정으로 달력에 넣는다 */
export function AddScheduleDialog({ todayKey }: { todayKey: string }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    companyName: "",
    title: "",
    startDate: todayKey,
    endDate: todayKey,
    applyUrl: "",
  });
  const update = (patch: Partial<typeof form>) => setForm((prev) => ({ ...prev, ...patch }));
  const valid = form.companyName.trim() && form.title.trim() && form.startDate <= form.endDate;

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!valid) return;
    addCustomSchedule({ ...form, companyName: form.companyName.trim(), title: form.title.trim() });
    setForm({ companyName: "", title: "", startDate: todayKey, endDate: todayKey, applyUrl: "" });
    setOpen(false);
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger className="hidden h-10 shrink-0 items-center gap-1 rounded-full border border-[#eee] px-4 text-sm text-[#555] lg:flex">
        <CalendarPlus aria-hidden className="size-4 text-primary" />
        일정 추가
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed top-1/2 left-1/2 z-50 w-[min(440px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-xl bg-white p-6"
        >
          <DialogPrimitive.Title className="text-lg font-bold text-[#222]">
            나만의 일정 추가
          </DialogPrimitive.Title>
          <p className="mt-1 text-sm text-[#777]">달력에 없는 공고도 직접 넣어 관리하세요.</p>
          <form onSubmit={submit} className="mt-5 flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-sm text-[#555]">
              기업명
              <input
                required
                value={form.companyName}
                onChange={(event) => update({ companyName: event.target.value })}
                className={FIELD}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm text-[#555]">
              공고명
              <input
                required
                value={form.title}
                onChange={(event) => update({ title: event.target.value })}
                className={FIELD}
              />
            </label>
            <div className="flex gap-2">
              <label className="flex flex-1 flex-col gap-1 text-sm text-[#555]">
                시작일
                <input
                  type="date"
                  required
                  value={form.startDate}
                  onChange={(event) => update({ startDate: event.target.value })}
                  className={FIELD}
                />
              </label>
              <label className="flex flex-1 flex-col gap-1 text-sm text-[#555]">
                마감일
                <input
                  type="date"
                  required
                  min={form.startDate}
                  value={form.endDate}
                  onChange={(event) => update({ endDate: event.target.value })}
                  className={FIELD}
                />
              </label>
            </div>
            <label className="flex flex-col gap-1 text-sm text-[#555]">
              채용 사이트 주소 (선택)
              <input
                type="url"
                placeholder="https://"
                value={form.applyUrl}
                onChange={(event) => update({ applyUrl: event.target.value })}
                className={FIELD}
              />
            </label>
            <div className="mt-2 flex justify-end gap-2">
              <DialogPrimitive.Close className="h-10 rounded-md border border-[#ddd] px-4 text-sm text-[#555]">
                취소
              </DialogPrimitive.Close>
              <button
                type="submit"
                disabled={!valid}
                className="h-10 rounded-md bg-primary px-5 text-sm font-semibold text-white disabled:opacity-40"
              >
                추가
              </button>
            </div>
          </form>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
