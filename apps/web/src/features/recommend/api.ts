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
    /** 문장 핵심어(예: 병원) 중 이 공고에 있는 것. EXP-0168 */
    matchedKeywords?: string[];
    keywordMatched?: boolean;
    /** AI 정밀 추천 판정 (S15P31B103-348). 판단 문장·근거는 근거가 공고 요약에 그대로 있을 때만 온다 */
    ai?: { score: number | null; baseRank: number; reason: string | null; evidence: string | null };
  };
};

export type RecommendResult = {
  items: RecommendedPosting[];
  total: number;
  personalized: boolean;
  counts: {
    positions: number;
    passed: number;
    needsConfirmation: number;
    returned: number;
    keywords?: string[];
    keywordMatched?: number;
    keywordRestricted?: boolean;
  };
  notice: string;
  /** AI 정밀 추천 결과. model이면 GPU 모델이 순위를 다시 정했고, none이면 기존 순서 그대로다 */
  rerank?: {
    source: "model" | "none";
    candidates?: number;
    seconds?: number;
    fallbackReason?: string;
  };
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

/**
 * AI 정밀 추천: 같은 조건의 추천 상위 30개를 GPU 모델이 다시 판정해 순위를 바꾼다 (S15P31B103-348).
 * 서버는 자료를 저장하지 않고, 모델을 쓸 수 없으면 기존 순서를 그대로 돌려준다(rerank.source = "none").
 */
export async function rerankRecommendations(
  conditions: RecommendConditions,
  profile: RecommendProfile,
  limit = 20,
): Promise<RecommendResult> {
  const response = await fetch(`${AI_API_URL}/api/v1/job-postings/recommendations/rerank`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conditions, profile, limit }),
  });
  if (!response.ok) {
    throw new Error(`AI 정밀 추천 서버 응답 오류 (${response.status})`);
  }
  return response.json() as Promise<RecommendResult>;
}

export type ParsedQuery = {
  conditions: RecommendConditions;
  profile: RecommendProfile;
  /** model: GPU 모델이 해석, rule: 규칙으로 해석(모델 작업자가 없거나 늦을 때) */
  source: "model" | "rule";
  fallbackReason?: string;
};

/** 문장을 추천 조건·기술로 바꾼다. 서버는 문장을 저장하지 않는다 (S15P31B103-331). */
export async function parseRecommendQuery(text: string): Promise<ParsedQuery> {
  const response = await fetch(`${AI_API_URL}/api/v1/job-postings/recommendations/parse`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  if (!response.ok) {
    throw new Error(`문장 해석 서버 응답 오류 (${response.status})`);
  }
  return response.json() as Promise<ParsedQuery>;
}
