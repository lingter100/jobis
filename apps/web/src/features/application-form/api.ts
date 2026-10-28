export type FormQuestion = {
  question_ref: string;
  label: string;
  description: string;
  kind: string;
  required: boolean;
  controls: { page_match: string; html_maxlength: number | null }[];
};
export type FormCheck = {
  requestId: string;
  status: "queued" | "running" | "ready" | "failed";
  purpose: "check" | "prepare_draft";
  errorCode: string | null;
  fresh: boolean;
  applicationUrl: string;
  observation: {
    observed_at: string;
    application_url: string;
    form_revision: string;
    coverage: string;
    unread_reasons: string[];
    questions: FormQuestion[];
  } | null;
};
const base = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8080").replace(/\/+$/, "");
const messages: Record<string, string> = {
  AUTHENTICATION_REQUIRED: "로그인 후 실제 지원 문항을 확인할 수 있습니다.",
  FORM_PLATFORM_NOT_SUPPORTED:
    "이 지원 사이트의 자동 확인은 아직 지원하지 않습니다. 원래 지원 페이지에서 확인해 주세요.",
  FORM_CHECK_RATE_LIMITED: "문항 확인 요청이 많습니다. 잠시 후 다시 시도해 주세요.",
  FORM_CHECK_NOT_CONFIGURED: "문항 자동 확인을 준비 중입니다.",
  SOURCE_AUTH_REQUIRED:
    "지원 사이트에 로그인이 필요합니다. 공개 화면만으로 문항을 확인할 수 없습니다.",
  ROBOTS_DISALLOWED_OR_UNAVAILABLE: "지원 사이트의 자동 접근을 확인할 수 없어 수집을 멈췄습니다.",
  APPLICATION_BRANCH_UNSUPPORTED:
    "이 공고는 다른 지원 양식이나 선택 단계로 연결됩니다. 현재 자동 확인 범위를 벗어나 문항을 확정하지 않았습니다.",
  APPLICATION_FORM_NOT_FOUND: "실제 지원 양식을 찾지 못했습니다. 문항이 없다는 뜻은 아닙니다.",
  UNSUPPORTED_CONTROL_SCHEMA: "지원 양식의 구조가 달라 확인을 마치지 못했습니다.",
  SOURCE_TARGET_MISMATCH: "공고와 지원 페이지가 일치하지 않아 결과를 저장하지 않았습니다.",
};
export function formCheckMessage(code: string | null) {
  return (
    messages[code || ""] ||
    "문항을 확인하지 못했습니다. 잠시 후 다시 시도하거나 지원 페이지에서 확인해 주세요."
  );
}
async function request<T>(path: string, signal: AbortSignal, init?: RequestInit): Promise<T> {
  const response = await fetch(base + path, {
    ...init,
    signal,
    credentials: "include",
    cache: "no-store",
    headers: { ...(init?.body ? { "Content-Type": "application/json" } : {}), ...init?.headers },
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(formCheckMessage(error.code));
  }
  return response.json() as Promise<T>;
}
export async function startFormCheck(
  applicationUrl: string,
  purpose: FormCheck["purpose"],
  signal: AbortSignal,
) {
  const csrf = await request<{ headerName: string; token: string }>("/api/v1/auth/csrf", signal);
  return request<FormCheck>("/api/v1/application-form-checks", signal, {
    method: "POST",
    headers: { [csrf.headerName]: csrf.token },
    body: JSON.stringify({ applicationUrl, purpose }),
  });
}
export function readFormCheck(id: string, signal: AbortSignal) {
  return request<FormCheck>(`/api/v1/application-form-checks/${encodeURIComponent(id)}`, signal);
}
