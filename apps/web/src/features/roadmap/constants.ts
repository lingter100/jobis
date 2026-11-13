import { ClipboardList, Network, type LucideIcon } from "lucide-react";

export type RoadmapStep = {
  step: number;
  title: string;
  description: string;
  icon: LucideIcon;
  /** 단계 강조 색 (Tailwind 클래스) */
  tone: string;
};

export const ROADMAP_STEPS: RoadmapStep[] = [
  {
    step: 1,
    title: "직무 찾기",
    description: "전략적인 취업준비를 위해\n직무 결정이 필요해요 🔍",
    icon: Network,
    tone: "border-[#ececea] text-[#0e7596]",
  },
  {
    step: 2,
    title: "경험노트",
    description: "평범한 경험을 면접관이\n주목하는 강점으로 💪",
    icon: ClipboardList,
    tone: "border-[#ececea] text-[#2c9d82]",
  },
];
