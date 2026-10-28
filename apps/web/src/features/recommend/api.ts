"use client";

import { AI_API_URL } from "@/features/job-posting/api";
import type { JobPosting } from "@/features/job-posting/types";

/** 시·도 이름 (AI 서버 recommend.REGIONS와 같은 값) */
export const REGIONS = [
  "서울",
  "경기",
  "인천",
  "부산",
  "대구",
  "광주",
  "대전",
  "울산",
  "세종",
  "강원",
  "충북",
  "충남",
  "전북",
  "전남",
  "경북",
  "경남",
  "제주",
  "재택",
  "해외",
] as const;

export type RecommendConditions = {
  categories: string[];
  employmentTypes: string[];
  companyTypes: string[];
  regions: string[];
};

export type RecommendProfile = { skills: string[]; keywords: string[]; experiences: string[] };

export type CheckState = "matched" | "unknown";

export type RecommendedPosition = {
  id: string;
  name: string;
  category: string;
  location: string | null;
  regions: string[];
  careerLevels: string[];
  checks: Partial<Record<"category" | "employmentType" | "companyType" | "region", CheckState>>;
  matchedSkills: { skill: string; evidence: string; kind: "requirement" | "preferred" }[];
  /** 공고 분석 결과가 있는 직무인지 (없으면 근무지·요건을 모른다) */
  analyzed: boolean;
};

export type RecommendedPosting = JobPosting & {
  recommendation: {
    positions: RecommendedPosition[];
    matchedConditions: string[];
    needsConfirmation: string[];
    matchedSkills: string[];
  };
};

export type RecommendResult = {
  items: RecommendedPosting[];
  total: number;
  personalized: boolean;
  counts: { positions: number; passed: number; needsConfirmation: number; returned: number };
  notice: string;
};

/** 조건·기술·경험을 보내 추천을 받는다. 서버는 이 자료를 저장하지 않는다 (ADR-0063). */
export async function fetchRecommendations(
  conditions: RecommendConditions,
  profile: RecommendProfile,
  limit = 20,
): Promise<RecommendResult> {
  const response = await fetch(`${AI_API_URL}/api/v1/job-postings/recommendations`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conditions, profile, limit }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(
      typeof body?.detail === "string" ? body.detail : `추천 서버 응답 오류 (${response.status})`,
    );
  }
  return response.json() as Promise<RecommendResult>;
}
