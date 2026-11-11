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
  /** 수집기 직무 행 번호. AI 정밀 추천이 서버의 분석 값을 찾는 데 쓴다 */
  rowId?: number;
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

/** 화면에 보여 주는 공고 수와, AI 정밀 추천이 다시 읽는 후보 수(서버 rerank.CANDIDATES와 같다) */
export const SHOWN_COUNT = 20;
export const RERANK_POOL_COUNT = 30;

type RerankInfo = NonNullable<RecommendResult["rerank"]>;
type AiJudgement = NonNullable<RecommendedPosting["recommendation"]["ai"]>;

export type RerankScores = {
  /** 다시 정한 순서의 공고 ID와 판정. 모델을 쓸 수 없으면 비어 있다 */
  items: { id: string; ai: AiJudgement | null }[];
  rerank: RerankInfo;
};

/** 서버가 공고 요약을 만드는 데 필요한 칸만 추린다 */
function rerankCandidates(pool: RecommendedPosting[]) {
  return pool.slice(0, RERANK_POOL_COUNT).map((item) => ({
    id: item.id,
    companyName: item.companyName,
    companyType: item.companyType,
    title: item.title,
    positions: item.positions.map((position) => ({
      id: position.id,
      employmentTypes: position.employmentTypes,
    })),
    recommendation: {
      positions: item.recommendation.positions.map((position) => ({
        id: position.id,
        rowId: position.rowId,
        name: position.name,
        category: position.category,
        location: position.location,
      })),
      keywordMatched: item.recommendation.keywordMatched === true,
      // 설명을 받을 때 화면에 보이는 점수를 알려 주어 문장이 점수와 어긋나지 않게 한다 (EXP-0177)
      ...(item.recommendation.ai ? { ai: { score: item.recommendation.ai.score } } : {}),
    },
  }));
}

/** 순위가 나온 뒤 먼저 설명을 받는 공고 수. 나머지는 그 뒤에 받아, 사람이 많아도 위쪽 공고의 설명이 먼저 온다 */
export const EXPLAIN_FIRST_COUNT = 10;

/**
 * AI 정밀 추천의 순위 (EXP-0176): 화면이 이미 받은 후보를 보내 다시 정한 순서와 점수만 받는다.
 * 서버가 추천을 다시 계산하지 않고 모델도 점수만 만들어, 여러 명이 함께 눌러도 순위가 늦어지지 않는다.
 * 판단·근거 문장은 순위를 보여 준 뒤 rerankExplanations로 따로 받는다. 서버는 자료를 저장하지 않는다.
 * 이 경로가 없는 서버(404)에는 이전 경로로 다시 요청한다.
 */
export async function rerankScores(
  conditions: RecommendConditions,
  profile: RecommendProfile,
  pool: RecommendedPosting[],
): Promise<RerankScores | null> {
  const response = await fetch(`${AI_API_URL}/api/v1/job-postings/recommendations/rerank-scores`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conditions, profile, candidates: rerankCandidates(pool) }),
  });
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`AI 정밀 추천 서버 응답 오류 (${response.status})`);
  }
  return response.json() as Promise<RerankScores>;
}

export type RerankExplanation = { id: string; reason: string | null; evidence: string };

/**
 * AI 정밀 추천의 판단·근거 (EXP-0176): 화면에 보이는 공고를 보내 공고별 판단 문장과 근거를 받는다.
 * 순위보다 뒤에 처리되므로 사람이 많으면 조금 늦게 온다. 근거가 공고에 그대로 있는 공고만 온다.
 */
export async function rerankExplanations(
  conditions: RecommendConditions,
  profile: RecommendProfile,
  shown: RecommendedPosting[],
): Promise<RerankExplanation[]> {
  const response = await fetch(`${AI_API_URL}/api/v1/job-postings/recommendations/rerank-explain`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conditions, profile, candidates: rerankCandidates(shown) }),
  });
  if (!response.ok) return [];
  const body = (await response.json()) as { items?: RerankExplanation[] };
  return body.items ?? [];
}

/** 받은 판단·근거를 같은 ID의 공고에 붙인다. 점수와 순서는 바꾸지 않는다. */
export function applyRerankExplanations(
  items: RecommendedPosting[],
  explanations: RerankExplanation[],
): RecommendedPosting[] {
  const byId = new Map(explanations.map((explanation) => [explanation.id, explanation]));
  return items.map((item) => {
    const found = byId.get(item.id);
    const ai = item.recommendation.ai;
    if (!found || !ai) return item;
    return {
      ...item,
      recommendation: {
        ...item.recommendation,
        ai: { ...ai, reason: found.reason, evidence: found.evidence },
      },
    };
  });
}

/** 받은 순서대로 후보를 다시 늘어놓고 판정을 붙인다. 응답에 없는 후보는 뒤에 그대로 둔다. */
export function applyRerankScores(
  pool: RecommendedPosting[],
  scores: RerankScores["items"],
): RecommendedPosting[] {
  const byId = new Map(pool.map((item) => [item.id, item]));
  const ordered: RecommendedPosting[] = [];
  for (const { id, ai } of scores) {
    const item = byId.get(id);
    if (!item) continue;
    byId.delete(id);
    ordered.push(ai ? { ...item, recommendation: { ...item.recommendation, ai } } : item);
  }
  return [...ordered, ...byId.values()];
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
