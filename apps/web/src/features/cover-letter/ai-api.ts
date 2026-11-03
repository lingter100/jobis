export type CoverLetterAiMode = "draft" | "revise";

export type CoverLetterAiSuggestion = {
  model: string;
  answer: string;
  characterCount: number;
  maxLength: number;
  reasons: string[];
  evidence: { experienceId: string; title: string; usedFacts: string[] }[];
  missingInformation: string[];
  safetyTrimmed: boolean;
};

export type CoverLetterAiInput = {
  question: string;
  jobContext: string;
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
  COVER_LETTER_AI_INVALID_OUTPUT: "AI 응답을 안전하게 적용할 수 없습니다. 다시 생성해 주세요.",
};

export class CoverLetterAiApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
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
  const body = (await response.json().catch(() => ({}))) as { code?: string; message?: string };
  const code = body.code || "REQUEST_FAILED";
  return new CoverLetterAiApiError(
    messages[code] || body.message || "AI 요청을 처리하지 못했습니다.",
    response.status,
    code,
  );
}
