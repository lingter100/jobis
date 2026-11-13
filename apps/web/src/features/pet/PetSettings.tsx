"use client";

import type { ReactNode } from "react";

import { Switch } from "@/components/ui/switch";
import { usePetPrefs, writePetPrefs } from "@/features/pet/pet-prefs";
import { usePetWindow } from "@/features/pet/pet-window";

const VIEWS = [
  { mode: "full", label: "전체" },
  { mode: "mini", label: "작게" },
] as const;

function Row({
  title,
  note,
  htmlFor,
  children,
}: {
  title: string;
  note: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <div className="min-w-0">
        {htmlFor ? (
          <label htmlFor={htmlFor} className="text-sm font-semibold text-[#1c1d22]">
            {title}
          </label>
        ) : (
          <h3 className="text-sm font-semibold text-[#1c1d22]">{title}</h3>
        )}
        <p className="mt-0.5 text-[13px] leading-5 text-[#5c5e68]">{note}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

/** 바탕화면 다람쥐 창 설정. 다람쥐 창이 있는 PC 앱에서만 보인다. */
export function PetSettings({ className }: { className?: string }) {
  const pet = usePetWindow();
  const prefs = usePetPrefs();
  if (!pet.state) return null;
  const { mode, shown } = pet.state;
  const on = mode !== "hidden";

  return (
    <section aria-labelledby="pet-settings-heading" className={className}>
      <h2 id="pet-settings-heading" className="text-[15px] font-semibold text-[#1c1d22]">
        비스람쥐
      </h2>
      <p className="mt-1 text-[13px] leading-6 text-[#5c5e68]">
        바탕화면 구석에서 자동 입력 진행 상황을 알려 주는 작은 창입니다.
      </p>
      <div className="mt-2 divide-y divide-[#ececea]">
        <Row
          title="비스람쥐 보이기"
          note="꺼 두어도 알림 영역의 Jobis 아이콘에서 다시 켤 수 있습니다."
          htmlFor="pet-enabled"
        >
          <Switch
            id="pet-enabled"
            checked={on}
            onCheckedChange={(checked) => pet.setMode(checked ? shown : "hidden")}
          />
        </Row>
        <Row title="보기 방식" note="작게 두면 도토리와 상태 점만 보이고, 누르면 펴집니다.">
          <div
            role="group"
            aria-label="보기 방식"
            className="inline-flex overflow-hidden rounded-md border border-[#d8d8d4]"
          >
            {VIEWS.map((view) => (
              <button
                key={view.mode}
                type="button"
                disabled={!on}
                aria-pressed={shown === view.mode}
                onClick={() => pet.setMode(view.mode)}
                className="h-8 px-3 text-[13px] font-semibold text-[#5c5e68] hover:bg-[#f6f6f4] disabled:cursor-not-allowed disabled:opacity-50 aria-pressed:bg-[#1c1d22] aria-pressed:text-white"
              >
                {view.label}
              </button>
            ))}
          </div>
        </Row>
        <Row
          title="말풍선 보이기"
          note="전체 보기에서 지금 하는 일을 글로 보여 줍니다."
          htmlFor="pet-bubble"
        >
          <Switch
            id="pet-bubble"
            checked={prefs.bubble}
            onCheckedChange={(bubble) => writePetPrefs({ bubble })}
          />
        </Row>
        <Row
          title="필요할 때 자동으로 펴기"
          note="작게 보는 중에 확인할 일이 생기거나 입력이 끝나면 전체 보기로 바꿉니다."
          htmlFor="pet-auto-expand"
        >
          <Switch
            id="pet-auto-expand"
            checked={prefs.autoExpand}
            onCheckedChange={(autoExpand) => writePetPrefs({ autoExpand })}
          />
        </Row>
        <Row title="자리 되돌리기" note="끌어 옮긴 비스람쥐를 화면 오른쪽 아래로 되돌립니다.">
          <button
            type="button"
            onClick={pet.resetPosition}
            className="inline-flex h-9 items-center justify-center rounded-md border border-[#d8d8d4] px-3 text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4]"
          >
            되돌리기
          </button>
        </Row>
      </div>
    </section>
  );
}
