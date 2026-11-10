export type CoverLetterAiMode = "draft" | "revise";

export type CoverLetterAiSuggestion = {
  model: string;
  answer: string;
  characterCount: number;
  minimumLength: number;
  lengthRequirementMet: boolean;
  targetLength: number;
  maxLength: number;
  reasons: string[];
  evidence: { experienceId: string; title: string; usedFacts: string[] }[];
  usedExperienceIds: string[];
  matchedJobRequirementIds: string[];
  missingInformation: string[];
  safetyTrimmed: boolean;
  corrected: boolean;
};

export type CoverLetterAiInput = {
  question: string;
  jobContext?: string;
  postingId?: string;
  positionId?: string;
  maxLength: number;
  mode: CoverLetterAiMode;
  currentAnswer: string;
  questionConfirmed: true;
};

const base = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8080").replace(/\/+$/, "");

const messages: Record<string, string> = {
  AUTHENTICATION_REQUIRED: "로그인 후 AI 초안과 첨삭을 사용할 수 있습니다.",
  COVER_LETTER_AI_NOT_CONFIGURED: "AI 초안 기능에 서버 키가 아직 설정되지 않았습니다.",
  COVER_LETTER_AI_UNAVAILABLE: "AI 초안 서비스에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.",
  COVER_LETTER_AI_RATE_LIMITED: "AI 요청이 많습니다. 잠시 후 다시 시도해 주세요.",
  COVER_LETTER_AI_ALREADY_RUNNING: "이미 AI 자소서 요청을 처리하고 있습니다.",
  COVER_LETTER_AI_LENGTH_TARGET_NOT_MET:
    "AI 답변이 목표 분량에 미치지 못했습니다. 다시 생성해 주세요.",
  COVER_LETTER_AI_JOB_CONTEXT_NOT_MET:
    "AI 답변이 실제 공고와 저장 경험을 충분히 연결하지 못했습니다. 다시 생성해 주세요.",
  COVER_LETTER_AI_POSTING_NOT_FOUND: "선택한 채용 공고를 확인할 수 없습니다.",
  COVER_LETTER_AI_POSITION_NOT_FOUND: "선택한 공고에서 해당 직무를 확인할 수 없습니다.",
  COVER_LETTER_AI_POSTING_UNAVAILABLE:
    "채용 공고 내용을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.",
  COVER_LETTER_AI_OUTPUT_TRUNCATED: "AI 응답이 길이 제한으로 중단되었습니다. 다시 생성해 주세요.",
  COVER_LETTER_AI_SCHEMA_MISMATCH: "AI 응답 형식이 올바르지 않습니다. 다시 생성해 주세요.",
  COVER_LETTER_AI_CONTENT_FILTERED:
    "AI 안전 정책으로 생성이 중단되었습니다. 문항과 경험 내용을 확인해 주세요.",
  COVER_LETTER_AI_PROVIDER_REJECTED:
    "AI 제공자가 요청을 처리하지 못했습니다. 관리자에게 문의해 주세요.",
  COVER_LETTER_AI_INVALID_REQUEST: "AI 요청 데이터 검증에 실패했습니다. 관리자에게 문의해 주세요.",
  COVER_LETTER_AI_INTERNAL_ERROR:
    "AI 응답 처리 중 내부 오류가 발생했습니다. 관리자에게 문의해 주세요.",
  COVER_LETTER_AI_INVALID_OUTPUT: "AI 응답을 안전하게 적용할 수 없습니다. 다시 생성해 주세요.",
};

export class CoverLetterAiApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly requestId?: string,
  ) {
    super(message);
  }
}

export async function requestCoverLetterSuggestion(
  input: CoverLetterAiInput,
  signal: AbortSignal,
): Promise<CoverLetterAiSuggestion> {
  signal.throwIfAborted();
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), 90_000);
  const combined = AbortSignal.any([signal, timeout.signal]);
  try {
    const csrfResponse = await fetch(`${base}/api/v1/auth/csrf`, {
      signal: combined,
      credentials: "include",
      cache: "no-store",
    });
    if (!csrfResponse.ok) throw await apiError(csrfResponse);
    const csrf = (await csrfResponse.json()) as { token: string; headerName: string };
    combined.throwIfAborted();

    const response = await fetch(`${base}/api/v1/cover-letter-ai/suggestions`, {
      method: "POST",
      signal: combined,
      credentials: "include",
      cache: "no-store",
      headers: { "Content-Type": "application/json", [csrf.headerName]: csrf.token },
      body: JSON.stringify(input),
    });
    if (!response.ok) throw await apiError(response);
    return (await response.json()) as CoverLetterAiSuggestion;
  } catch (error) {
    if (signal.aborted) throw error;
    if (timeout.signal.aborted) {
      throw new CoverLetterAiApiError(
        "AI 응답이 늦어 요청을 중단했습니다. 현재 답변은 변경되지 않았습니다.",
        0,
        "REQUEST_TIMEOUT",
      );
    }
    if (error instanceof TypeError) {
      throw new CoverLetterAiApiError(
        "서버에 연결하지 못했습니다. 현재 답변은 변경되지 않았습니다.",
        0,
        "NETWORK_ERROR",
      );
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function apiError(response: Response) {
  const body = (await response.json().catch(() => ({}))) as {
    code?: string;
    message?: string;
    details?: { requestId?: string };
  };
  const code = body.code || "REQUEST_FAILED";
  const requestId = body.details?.requestId || response.headers?.get("X-Request-ID") || undefined;
  const message = messages[code] || body.message || "AI 요청을 처리하지 못했습니다.";
  return new CoverLetterAiApiError(
    requestId ? `${message} 오류 ID: ${requestId}` : message,
    response.status,
    code,
    requestId,
  );
}
