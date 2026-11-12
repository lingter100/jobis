import { Building2, ClipboardList, Network, SquarePen, type LucideIcon } from "lucide-react";

export type RoadmapStep = {
  step: number;
  title: string;
  description: string;
  icon: LucideIcon;
  /** 아직 제공하지 않는 단계 */
  comingSoon?: boolean;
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
  {
    step: 3,
    title: "기업노트",
    description: "기업 분석으로 합격률 상승\n지원 전략 세우기",
    icon: Building2,
    comingSoon: true,
    tone: "border-[#ececea] text-[#b5b6bb]",
  },
  {
    step: 4,
    title: "지원 준비",
    description: "내 경험과 역량으로\n지원할 수 있는 기업 준비",
    icon: SquarePen,
    comingSoon: true,
    tone: "border-[#ececea] text-[#b5b6bb]",
  },
];
