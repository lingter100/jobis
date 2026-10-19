import type { TrainingCost, TrainingFormat } from "@/features/training/types";

export const TRAINING_PERIODS = ["3개월 이하", "3~6개월", "6개월 이상"] as const;

export const TRAINING_COSTS: TrainingCost[] = ["국비지원", "무료", "유료"];

export const TRAINING_FORMATS: TrainingFormat[] = ["온라인", "오프라인", "온,오프라인"];

export const HIRING_LINK_OPTIONS = ["채용 연계", "채용 연계 없음"] as const;
