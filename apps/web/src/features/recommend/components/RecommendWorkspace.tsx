"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, Bot, Check, ChevronDown, CircleAlert, CircleCheck, X } from "lucide-react";

import { experienceApi, type Experience } from "@/features/experience/api";
import { JobPostingListItem } from "@/features/job-posting/components/JobPostingListItem";
import { COMPANY_TYPES, EMPLOYMENT_TYPES, JOB_CATEGORIES } from "@/features/job-posting/constants";
import {
  fetchRecommendations,
  parseRecommendQuery,
  REGIONS,
  rerankRecommendations,
  rerankScores,
  rerankExplanations,
  applyRerankExplanations,
  applyRerankScores,
  RERANK_POOL_COUNT,
  EXPLAIN_FIRST_COUNT,
  SHOWN_COUNT,
  type RecommendConditions,
  type RecommendedPosting,
  type RecommendProfile,
  type RecommendResult,
} from "@/features/recommend/api";
import { useAuth } from "@/features/auth/components/AuthProvider";

/** 희망 조건·기술은 이 브라우저에만 저장한다 (서버 저장은 개인 자료 표 구현 뒤, ADR-0063) */
const STORAGE_KEY = "jobis.recommend.v1";
/** 고른 조건은 계정마다 따로 둔다. 같은 브라우저에서 다른 계정으로 로그인해도 앞사람의 조건이 보이지 않는다. */
const GUEST = "guest";
const storageKey = (owner: string) => (owner === GUEST ? STORAGE_KEY : `${STORAGE_KEY}:${owner}`);
const EMPTY: RecommendConditions = {
  categories: [],
  employmentTypes: [],
  companyTypes: [],
  regions: [],
};

type Saved = { conditions: RecommendConditions; skills: string[]; useExperiences: boolean };

function loadSaved(owner: string): Saved | null {
  try {
    const raw = window.localStorage.getItem(storageKey(owner));
    return raw ? (JSON.parse(raw) as Saved) : null;
  } catch {
    return null;
  }
}

function save(owner: string, value: Saved) {
  try {
    window.localStorage.setItem(storageKey(owner), JSON.stringify(value));
  } catch {
    // 저장소를 쓸 수 없어도 추천은 동작한다
  }
}

function toggle(list: string[], value: string) {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

function experienceText(e: Experience) {
  return [e.title, e.role, e.action, e.result, e.content.slice(0, 1500)].filter(Boolean).join(" ");
}

type ChipGroupProps = {
  label: string;
  options: readonly string[];
  value: string[];
  onChange: (v: string[]) => void;
};

/** 조건 한 묶음의 선택지 */
function Chips({ label, options, value, onChange }: ChipGroupProps) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((option) => {
        const on = value.includes(option);
        return (
          <button
            key={option}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(toggle(value, option))}
            className={`inline-flex h-[30px] items-center gap-1 rounded-full border px-3 text-[13px] font-medium ${
              on
                ? "border-[#1c1d22] bg-[#1c1d22] text-white"
                : "border-[#d8d8d4] bg-white text-[#3c3e47] hover:bg-[#f6f6f4]"
            }`}
          >
            {on && <Check aria-hidden className="size-3.5" />}
            {option}
          </button>
        );
      })}
    </div>
  );
}

const GROUPS = [
  { key: "categories", label: "직무", options: JOB_CATEGORIES },
  { key: "employmentTypes", label: "고용 형태", options: EMPLOYMENT_TYPES },
  { key: "regions", label: "지역", options: REGIONS },
  { key: "companyTypes", label: "기업 형태", options: COMPANY_TYPES },
] as const;

const pill =
  "inline-flex h-8 max-w-[220px] items-center gap-1 rounded-full border px-3 text-[13px] font-medium transition-colors";
const pillOff = "border-[#e2e2de] bg-white text-[#3c3e47] hover:bg-[#f6f6f4]";
const pillOn = "border-[#1c1d22] bg-[#1c1d22] text-white";

/** 후보 중 화면에 보여 줄 만큼만 남긴 결과 */
function shown(result: RecommendResult, items: RecommendedPosting[]): RecommendResult {
  const visible = items.slice(0, SHOWN_COUNT);
  return {
    ...result,
    items: visible,
    total: visible.length,
    counts: { ...result.counts, returned: visible.length },
  };
}

export function RecommendWorkspace() {
  const auth = useAuth();
  // 누구의 조건을 불러올지 정해진 뒤에 그린다. 계정이 바뀌면 화면 상태도 새로 시작한다.
  if (auth.status === "loading") return <div className="flex-1" aria-busy="true" />;
  const owner = auth.status === "authenticated" && auth.user ? String(auth.user.id) : GUEST;
  return <Workspace key={owner} owner={owner} />;
}

function Workspace({ owner }: { owner: string }) {
  const [saved] = useState(() => loadSaved(owner));
  const [conditions, setConditions] = useState<RecommendConditions>({
    ...EMPTY,
    ...saved?.conditions,
  });
  const [skills, setSkills] = useState<string[]>(saved?.skills ?? []);
  const [skillInput, setSkillInput] = useState("");
  const [experiences, setExperiences] = useState<Experience[] | null>(null);
  const [useExperiences, setUseExperiences] = useState(saved?.useExperiences ?? true);
  const [result, setResult] = useState<RecommendResult | null>(null);
  // AI 정밀 추천이 다시 읽을 후보(화면에 보이는 것보다 많다). 화면이 가진 후보를 그대로 보내 서버가 다시 계산하지 않게 한다.
  const [pool, setPool] = useState<RecommendedPosting[]>([]);
  // 순위를 먼저 보여 주고 판단·근거는 뒤에 채운다. 그 사이 다른 결과로 바뀌면 늦게 온 설명은 버린다.
  const [explaining, setExplaining] = useState(false);
  const resultVersion = useRef(0);
  // 직전 문장에서 읽어 낸 기술. 새 문장을 넣으면 이 기술만 바꾸고, 직접 고른 기술은 남긴다.
  const sentenceSkills = useRef<string[]>([]);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [parsedBy, setParsedBy] = useState<"model" | "rule" | null>(null);
  // 마지막 문장의 핵심어. 조건을 고쳐 다시 추천받아도 같은 핵심어로 관련 공고를 고른다(문장을 지우면 비운다).
  const [queryKeywords, setQueryKeywords] = useState<string[]>([]);
  // 지금 보이는 결과를 만든 요청. AI 정밀 추천은 화면의 조건이 아니라 이 요청으로 다시 정렬한다.
  const [lastRequest, setLastRequest] = useState<{
    conditions: RecommendConditions;
    profile: RecommendProfile;
  } | null>(null);
  const [rerankState, setRerankState] = useState<
    "idle" | "loading" | "done" | "unavailable" | "busy"
  >("idle");

  useEffect(() => {
    // 로그인한 회원이면 저장한 경험을 추천에 쓴다. 로그인하지 않았으면 조건·기술만 쓴다.
    experienceApi
      .list()
      .then(setExperiences)
      .catch(() => setExperiences([]));
  }, []);

  function addSkills(text: string) {
    const next = text
      .split(/[,\n]/)
      .map((s) => s.trim())
      .filter((s) => s && s.length <= 100);
    if (next.length) setSkills((prev) => Array.from(new Set([...prev, ...next])).slice(0, 50));
    setSkillInput("");
  }

  async function submit(
    nextConditions: RecommendConditions = conditions,
    nextSkills: string[] = skills,
    extraExperiences: string[] = [],
    keywords: string[] = queryKeywords,
  ) {
    setState("loading");
    setError("");
    save(owner, { conditions: nextConditions, skills: nextSkills, useExperiences });
    const chosen = useExperiences && experiences ? experiences : [];
    const profile = {
      skills: Array.from(new Set([...nextSkills, ...chosen.flatMap((e) => e.skills)])).slice(0, 50),
      // 분야 이름은 조건으로 이미 거르므로 키워드로 보내지 않는다. 문장에서 뽑은 핵심어(예: 병원)만 보낸다.
      keywords: keywords.slice(0, 20),
      experiences: [...extraExperiences, ...chosen.map(experienceText)].slice(0, 30),
    };
    try {
      const full = await fetchRecommendations(nextConditions, profile, RERANK_POOL_COUNT);
      resultVersion.current += 1;
      setExplaining(false);
      setPool(full.items);
      setResult(shown(full, full.items));
      setLastRequest({ conditions: nextConditions, profile });
      setRerankState("idle");
      setState("idle");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "추천을 불러오지 못했습니다.");
      setState("error");
    }
  }

  async function rerankNow() {
    if (!lastRequest) return;
    setRerankState("loading");
    try {
      const scores = await rerankScores(lastRequest.conditions, lastRequest.profile, pool);
      // 가벼운 경로가 없는 서버에는 이전처럼 추천 전체를 다시 받는다
      const next = scores
        ? result && scores.rerank.source === "model"
          ? { ...shown(result, applyRerankScores(pool, scores.items)), rerank: scores.rerank }
          : { rerank: scores.rerank }
        : await rerankRecommendations(lastRequest.conditions, lastRequest.profile);
      if (next.rerank?.source === "model" && "items" in next) {
        setResult(next);
        setRerankState("done");
        if (scores) {
          // 순위는 바로 보여 주고, 판단·근거는 준비되는 대로 같은 공고에 채운다
          const version = (resultVersion.current += 1);
          const { conditions: asked, profile } = lastRequest;
          setExplaining(true);
          // 위쪽 공고부터 받는다. 사람이 많을 때 모두의 위쪽 설명이 먼저 채워지고, 아래쪽은 그 뒤에 온다.
          const fill = async (part: RecommendedPosting[]) => {
            if (!part.length || resultVersion.current !== version) return;
            const explanations = await rerankExplanations(asked, profile, part);
            if (resultVersion.current !== version) return;
            setResult((current) =>
              current
                ? { ...current, items: applyRerankExplanations(current.items, explanations) }
                : current,
            );
          };
          fill(next.items.slice(0, EXPLAIN_FIRST_COUNT))
            .then(() => fill(next.items.slice(EXPLAIN_FIRST_COUNT)))
            .catch(() => undefined)
            .finally(() => {
              if (resultVersion.current === version) setExplaining(false);
            });
        }
      } else {
        // 모델을 쓸 수 없으면 지금 결과를 그대로 둔다. 요청이 몰린 경우는 다시 눌러 볼 수 있게 따로 알린다.
        setRerankState(next.rerank?.fallbackReason === "busy" ? "busy" : "unavailable");
      }
    } catch {
      setRerankState("unavailable");
    }
  }

  async function submitQuery() {
    const text = query.trim();
    if (!text) return;
    setState("loading");
    setError("");
    try {
      const parsed = await parseRecommendQuery(text);
      // 이전 문장의 기술이 다음 문장에 섞이지 않게 한다("Java 개발" 다음 "병원에서 일하고 싶어요"에 Java가 남던 문제)
      const kept = skills.filter((skill) => !sentenceSkills.current.includes(skill));
      const nextSkills = Array.from(new Set([...parsed.profile.skills, ...kept])).slice(0, 50);
      sentenceSkills.current = parsed.profile.skills;
      setConditions(parsed.conditions);
      setSkills(nextSkills);
      setParsedBy(parsed.source);
      setQueryKeywords(parsed.profile.keywords);
      await submit(
        parsed.conditions,
        nextSkills,
        parsed.profile.experiences,
        parsed.profile.keywords,
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "문장을 해석하지 못했습니다.");
      setState("error");
    }
  }

  const set = (key: keyof RecommendConditions) => (value: string[]) =>
    setConditions((c) => ({ ...c, [key]: value }));

  const [panel, setPanel] = useState<string | null>(null);
  const chosen = skills.length > 0 || GROUPS.some((group) => conditions[group.key].length > 0);
  const send = () => {
    setPanel(null);
    void (query.trim() ? submitQuery() : submit());
  };
  const reset = () => {
    setConditions(EMPTY);
    setSkills([]);
    setSkillInput("");
    setQuery("");
    setQueryKeywords([]);
    setParsedBy(null);
    setResult(null);
    setPool([]);
    resultVersion.current += 1;
    setExplaining(false);
    setLastRequest(null);
    setRerankState("idle");
    setState("idle");
    setError("");
    setPanel(null);
    save(owner, { conditions: EMPTY, skills: [], useExperiences });
  };
  const open = GROUPS.find((group) => group.key === panel);

  return (
    <div className="flex min-h-[calc(100dvh-58px)] flex-1 flex-col">
      <div className="mx-auto flex w-full max-w-[860px] flex-1 flex-col px-5">
        {result ? (
          <section className="flex flex-col gap-4">
            <p className="text-sm text-[#555]">
              진행 중 직무 {result.counts.positions.toLocaleString()}개 중 조건을 통과한{" "}
              {result.counts.passed.toLocaleString()}개에서{" "}
              {result.personalized ? "기술·경험과 가까운 순서로" : "조건이 모두 확인된 공고부터"}{" "}
              {result.total}건을 골랐어요.
            </p>
            {(result.counts.keywords?.length ?? 0) > 0 && (
              <p className="text-sm text-[#555]">
                {(result.counts.keywordMatched ?? 0) > 0
                  ? `'${result.counts.keywords?.join("', '")}'이(가) 들어간 공고 ${result.counts.keywordMatched}건을 먼저 보여 드려요.`
                  : `'${result.counts.keywords?.join("', '")}'이(가) 들어간 진행 중 공고가 없어 조건에 맞는 공고를 보여 드려요.`}
              </p>
            )}
            {result.items.length > 1 && (
              <div className="flex flex-wrap items-center gap-3 rounded-md border border-primary/30 bg-[#f5fafd] px-4 py-3">
                <button
                  type="button"
                  onClick={() => void rerankNow()}
                  disabled={
                    rerankState === "loading" || rerankState === "done" || state === "loading"
                  }
                  className="flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
                >
                  <Bot aria-hidden className="size-4" />
                  {rerankState === "loading" ? "AI가 공고를 읽는 중…" : "AI 정밀 추천"}
                </button>
                <span className="text-xs text-[#555]">
                  {rerankState === "done"
                    ? `AI가 공고 ${result.rerank?.candidates ?? result.total}개를 읽고 순위를 다시 정했어요 (${result.rerank?.seconds ?? "-"}초).${explaining ? " 추천 이유를 쓰는 중이에요…" : ""}`
                    : rerankState === "busy"
                      ? "지금 AI 정밀 추천 요청이 많아 기본 순서를 그대로 보여 드려요. 잠시 뒤 다시 눌러 주세요."
                      : rerankState === "unavailable"
                        ? "지금은 AI 정밀 추천을 쓸 수 없어 기본 순서를 그대로 보여 드려요."
                        : "AI가 상위 공고 30개를 하나씩 읽고 조건·기술·경험에 맞는 순서로 다시 정리해요. 몇 초 걸려요."}
                </span>
              </div>
            )}
            {result.items.length === 0 && (
              <p className="rounded-lg border border-dashed border-[#ddd] p-8 text-center text-sm text-[#666]">
                조건에 맞는 진행 중 공고가 없어요. 조건을 줄여 보세요.
              </p>
            )}
            <ul className="flex flex-col gap-3">
              {result.items.map((posting, index) => {
                const rec = posting.recommendation;
                const top = rec.positions[0];
                const previous = result.items[index - 1]?.recommendation;
                // 핵심어 공고 뒤에 이어지는, 핵심어는 없고 조건만 맞는 공고 앞에 구분선을 둔다
                const divider = rec.keywordMatched === false && previous?.keywordMatched === true;
                return (
                  <li key={posting.id} className="flex flex-col gap-2">
                    {divider && (
                      <p className="mt-2 border-t border-dashed border-[#ddd] pt-3 text-xs text-[#888]">
                        아래는 &apos;{result.counts.keywords?.join("', '")}&apos;이(가) 없는, 조건만
                        맞는 공고예요.
                      </p>
                    )}
                    <JobPostingListItem posting={posting} />
                    <div className="flex flex-col gap-1.5 rounded-md bg-[#f8f9fb] px-4 py-3 text-[13px] text-[#444]">
                      {rec.ai && rec.ai.score !== null && (
                        <p className="flex flex-wrap items-center gap-1.5">
                          <Bot aria-hidden className="size-4 text-primary" />
                          <span className="font-semibold text-primary">
                            AI 적합도 {Math.round(rec.ai.score * 10) / 10}/10
                          </span>
                          <span className="text-[#888]">(기본 순서 {rec.ai.baseRank}위)</span>
                          {rec.ai.reason && <span>· {rec.ai.reason}</span>}
                        </p>
                      )}
                      {rec.ai?.evidence && (
                        <p className="truncate text-[#777]">
                          AI 근거: &ldquo;{rec.ai.evidence}&rdquo;
                        </p>
                      )}
                      <p className="font-semibold text-[#333]">
                        추천 직무: {rec.positions.map((p) => p.name).join(", ")}
                        {top.location && (
                          <span className="ml-2 font-normal text-[#777]">· {top.location}</span>
                        )}
                      </p>
                      {rec.matchedConditions.length > 0 && (
                        <p className="flex items-center gap-1.5">
                          <CircleCheck aria-hidden className="size-4 text-primary" />
                          맞는 조건: {rec.matchedConditions.join(", ")}
                        </p>
                      )}
                      {(rec.matchedKeywords?.length ?? 0) > 0 && (
                        <p className="flex items-center gap-1.5">
                          <CircleCheck aria-hidden className="size-4 text-primary" />
                          문장 핵심어: {rec.matchedKeywords?.join(", ")}
                        </p>
                      )}
                      {rec.needsConfirmation.length > 0 && (
                        <p className="flex items-center gap-1.5 text-[#b26a00]">
                          <CircleAlert aria-hidden className="size-4" />
                          확인 필요: {rec.needsConfirmation.join(", ")}
                          {!top.analyzed && " (공고 분석 전)"}
                        </p>
                      )}
                      {top.matchedSkills.map((m) => (
                        <p key={m.skill} className="truncate">
                          <span className="font-semibold">{m.skill}</span>
                          <span className="text-[#777]">
                            {" "}
                            · {m.kind === "requirement" ? "자격요건" : "우대사항"}:{" "}
                          </span>
                          {m.evidence}
                        </p>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="text-xs text-[#999]">
              근무지·자격요건은 AI가 공고에서 읽은 값으로, 검수 전이라 틀릴 수 있어요. 지원 전
              원문을 확인하세요.
              {rerankState === "done" &&
                " AI 적합도는 AI가 공고 요약만 읽고 매긴 참고 점수로, 합격 가능성이 아니에요."}
            </p>
          </section>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 py-10 text-center">
            <h2 className="text-[26px] font-semibold tracking-[-0.02em] text-[#1c1d22]">
              {state === "loading" ? "공고를 찾고 있어요…" : "어떤 일자리를 찾고 있나요?"}
            </h2>
            <p className="text-sm text-[#5c5e68]">
              원하는 일자리를 문장으로 적거나, 입력창 위의 조건을 골라 보세요.
            </p>
          </div>
        )}
      </div>

      <div className="sticky bottom-0 z-10 bg-gradient-to-t from-white from-70% to-white/0 px-5 pt-8 pb-4">
        <div className="relative mx-auto w-full max-w-[760px]">
          {panel && (
            <div className="absolute inset-x-0 bottom-full mb-2 rounded-2xl border border-[#e2e2de] bg-white p-4 shadow-[0_8px_28px_rgba(28,29,34,0.12)]">
              <div className="mb-3 flex items-center justify-between">
                <p className="text-[13px] font-semibold text-[#1c1d22]">
                  {open ? open.label : "보유 기술·키워드"}
                </p>
                <button
                  type="button"
                  aria-label="닫기"
                  onClick={() => setPanel(null)}
                  className="grid size-6 place-items-center rounded-full text-[#8a8c95] hover:bg-[#f4f4f2]"
                >
                  <X aria-hidden className="size-4" />
                </button>
              </div>
              {open ? (
                <Chips
                  label={open.label}
                  options={open.options}
                  value={conditions[open.key]}
                  onChange={set(open.key)}
                />
              ) : (
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#e2e2de] px-3 py-2 focus-within:border-[#1c1d22]">
                    {skills.map((skill) => (
                      <span
                        key={skill}
                        className="flex items-center gap-1 rounded-full bg-[#f1f1ee] px-2.5 py-1 text-[13px] text-[#1c1d22]"
                      >
                        {skill}
                        <button
                          type="button"
                          aria-label={`${skill} 빼기`}
                          onClick={() => setSkills(skills.filter((s) => s !== skill))}
                        >
                          <X aria-hidden className="size-3.5 text-[#8a8c95]" />
                        </button>
                      </span>
                    ))}
                    <input
                      id="recommend-skill"
                      aria-label="보유 기술·키워드"
                      value={skillInput}
                      onChange={(e) => setSkillInput(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.key === "Enter" || e.key === ",") && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          addSkills(skillInput);
                        }
                      }}
                      onBlur={() => skillInput && addSkills(skillInput)}
                      placeholder="기술 또는 경험 키워드 입력 후 Enter"
                      className="min-w-[160px] flex-1 text-sm outline-none"
                    />
                  </div>
                  {experiences && experiences.length > 0 && (
                    <label className="flex items-center gap-2 text-[13px] text-[#3c3e47]">
                      <input
                        type="checkbox"
                        checked={useExperiences}
                        onChange={(e) => setUseExperiences(e.target.checked)}
                      />
                      저장한 경험 {experiences.length}개의 내용과 기술을 추천에 사용
                    </label>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            {GROUPS.map((group) => {
              const value = conditions[group.key];
              return (
                <button
                  key={group.key}
                  type="button"
                  aria-expanded={panel === group.key}
                  onClick={() => setPanel(panel === group.key ? null : group.key)}
                  className={`${pill} ${value.length ? pillOn : pillOff}`}
                >
                  <span className="truncate">
                    {value.length === 0
                      ? group.label
                      : value.length === 1
                        ? value[0]
                        : `${value[0]} 외 ${value.length - 1}`}
                  </span>
                  <ChevronDown aria-hidden className="size-3.5 shrink-0 opacity-60" />
                </button>
              );
            })}
            <button
              type="button"
              aria-expanded={panel === "skills"}
              onClick={() => setPanel(panel === "skills" ? null : "skills")}
              className={`${pill} ${skills.length ? pillOn : pillOff}`}
            >
              <span className="truncate">
                {skills.length === 0
                  ? "기술·키워드"
                  : skills.length === 1
                    ? skills[0]
                    : `${skills[0]} 외 ${skills.length - 1}`}
              </span>
              <ChevronDown aria-hidden className="size-3.5 shrink-0 opacity-60" />
            </button>
            {(chosen || result) && (
              <button
                type="button"
                disabled={state === "loading" || rerankState === "loading"}
                onClick={reset}
                className="ml-auto h-8 px-2 text-[13px] text-[#5c5e68] hover:text-[#1c1d22] disabled:opacity-50"
              >
                초기화
              </button>
            )}
          </div>

          <div className="rounded-[26px] border border-[#d8d8d4] bg-white shadow-[0_2px_12px_rgba(28,29,34,0.08)] transition-shadow focus-within:border-[#1c1d22] focus-within:shadow-[0_4px_18px_rgba(28,29,34,0.12)]">
            <div className="flex items-end gap-2 py-2 pr-2 pl-5">
              <textarea
                id="recommend-query"
                aria-label="문장으로 조건 채우기"
                value={query}
                maxLength={1000}
                rows={1}
                onChange={(e) => {
                  setQuery(e.target.value);
                  if (!e.target.value.trim()) setQueryKeywords([]);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    send();
                  }
                }}
                placeholder="예: 서울에서 Python 경험을 살릴 수 있는 신입 개발 공고를 찾고 있어요"
                className="field-sizing-content max-h-40 min-h-9 w-full resize-none bg-transparent py-1.5 text-[15px] leading-6 outline-none placeholder:text-[#8a8c95]"
              />
              <button
                type="button"
                onClick={send}
                disabled={state === "loading" || (!query.trim() && !chosen)}
                aria-label={state === "loading" ? "찾는 중" : "추천 받기"}
                className="grid size-9 shrink-0 place-items-center rounded-full bg-[#1c1d22] text-white transition-colors hover:bg-[#33353d] disabled:bg-[#e4e4e0] disabled:text-[#8a8c95]"
              >
                <ArrowUp aria-hidden className="size-[18px]" />
              </button>
            </div>
          </div>

          <p
            role={state === "error" ? "alert" : undefined}
            className={`mt-2 text-center text-xs ${state === "error" ? "text-red-700" : "text-[#8a8c95]"}`}
          >
            {state === "error"
              ? error
              : parsedBy
                ? "문장에서 읽은 조건을 위에 골라 두었어요. 고쳐서 다시 보낼 수 있어요."
                : "공고에 없는 정보는 ‘확인 필요’로 표시해요. 지원 전 원문을 확인하세요."}
          </p>
        </div>
      </div>
    </div>
  );
}
