export type PrivateObservation = {
  capture: {
    observed_at: string;
    selections: { key: string; value: string }[];
    stages: {
      fields: {
        control_ref: string;
        label: string;
        description: string;
        control_type: string;
        required: boolean | null;
        html_maxlength: number | null;
      }[];
      unread_reasons: string[];
    }[];
  };
};
export type Workspace = {
  applicationId: string;
  title: string;
  positionName: string;
  applicationUrl: string;
  state: string;
  hasSession: boolean;
  questionCache?: {
    scope: "member_position";
    previewReusable: boolean;
    authenticatedReusable: boolean;
    observedAt: string | null;
    refreshAfter: string | null;
    reason: string;
  };
  observation: PrivateObservation | LgQuestionObservation | GenericQuestionObservation | null;
};
export type GenericQuestionCollection = {
  contractVersion: "generic-question-collection.v1";
  requestId: string;
  applicationUrl: string;
  observedAt: string;
  durationMs: number;
  coverage: "observed_pages_only";
  pages: {
    pageUrl: string;
    pageHash: string;
    questions: {
      fieldRef: string;
      text: string;
      maxLength: number | null;
      lengthUnit: "UTF16" | "UTF8_BYTE" | "UNSUPPORTED_WORD" | null;
      required: boolean | null;
    }[];
  }[];
  unreadReasons: string[];
  modelRef: string;
};
export type GenericQuestionObservation = {
  contractVersion: "generic-question-observation.v1";
  collection: GenericQuestionCollection;
  coverageVerified: false;
};
export type LgQuestionCollection = {
  contractVersion: "lg-question-preview.v1" | "lg-question-collection.v2";
  requestId: string;
  noticeId: string;
  applicationUrl: string;
  observedAt: string;
  durationMs: number;
  coverage: "official_sector_previews_only" | "sector_previews_and_available_form_metadata";
  formMetadata?: LgFormMetadata;
  sectors: {
    id: string;
    organization: string;
    job: string;
    location: string;
    status: "observed" | "unparsed" | "unavailable" | "needs_auth" | "failed";
    reason: string | null;
    previewText: string;
    previewSha256: string;
    questions: { order: number; text: string; start: number; end: number }[];
  }[];
};
export type LgFormMetadata = {
  authentication: "authenticated" | "anonymous" | "unavailable";
  status: "observed" | "needs_auth" | "unavailable" | "failed";
  reason: string | null;
  lengthPolicy: "lg-textarea-utf16-lf.v1";
  sourceText: string;
  sourceSha256: string;
  questions: {
    noticeId: string;
    sectorId: string;
    sequence: number;
    title: string;
    text: string;
    guide: string;
    minLength: number | null;
    maxLength: number | null;
    required: null;
  }[];
};
export type LgQuestionObservation = {
  contractVersion: "private-lg-question-observation.v1";
  collection: LgQuestionCollection;
};
export type LocalQuestionRequest = {
  requestId: string;
  applicationId: string;
  applicationUrl: string;
  expiresAt: string;
};
declare global {
  interface Window {
    jobisQuestionCollector?: (request: {
      requestId: string;
      applicationUrl: string;
      includeAuthenticated?: boolean;
    }) => Promise<LgQuestionCollection>;
  }
}
export type BrowserSession = {
  sessionId: string;
  ownerId: string;
  publicKey: string;
  expiresAt: string;
};
export type BrowserScreen = { image: string; pageUrl: string; width: number; height: number };
const base = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8080").replace(/\/+$/, "");
const prefix = "/api/v1/application-form-workspaces";
const errors: Record<string, string> = {
  AUTHENTICATION_REQUIRED: "Jobis에 로그인한 뒤 이용해 주세요.",
  FORM_WORKSPACE_NOT_CONFIGURED: "로그인 지원 페이지 확인을 준비 중입니다.",
  FORM_PLATFORM_NOT_SUPPORTED: "아직 연결하지 않은 채용 사이트입니다.",
  FORM_WORKSPACE_CHANGED: "화면이나 직무가 변경됐습니다. 현재 화면에서 다시 확인해 주세요.",
  SOURCE_POSITION_CHANGED:
    "공고의 지원 주소 또는 직무 정보가 변경됐습니다. 공고에서 다시 시작해 주세요.",
  FORM_WORKSPACE_NOT_FOUND: "접근할 수 있는 문항 확인 기록이 없습니다.",
  FORM_WORKSPACE_RATE_LIMITED: "확인 요청이 많습니다. 잠시 후 다시 시도해 주세요.",
  SITE_SESSION_REQUIRED: "지원 페이지를 먼저 열어 주세요.",
  LOCAL_QUESTION_REQUEST_EXPIRED: "확인 시간이 지났습니다. 문항 확인을 다시 시작해 주세요.",
  LG_QUESTION_RESULT_INVALID: "조회 결과를 검증하지 못했습니다. 문항을 다시 확인해 주세요.",
  LOCAL_QUESTION_RESULT_CONFLICT: "다른 결과가 이미 저장됐습니다. 새 문항 확인을 시작해 주세요.",
  FORM_PROVIDER_UNAVAILABLE:
    "연결이 종료됐거나 페이지 동작을 지원하지 않습니다. 다시 열어 확인해 주세요.",
};
async function call<T>(path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) {
    const csrf = await fetch(base + "/api/v1/auth/csrf", {
      credentials: "include",
      cache: "no-store",
    }).then((r) => r.json());
    headers[csrf.headerName] = csrf.token;
    headers["Content-Type"] = "application/json";
  }
  const r = await fetch(base + prefix + path, {
    method: body === undefined ? "GET" : "POST",
    credentials: "include",
    cache: "no-store",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const value = await r.json().catch(() => ({}));
  if (!r.ok)
    throw new Error(
      errors[value.code] || "지원 페이지 확인에 실패했습니다. 잠시 후 다시 시도해 주세요.",
    );
  return value as T;
}
export const createWorkspace = (postingId: string, positionId: string) =>
  call<Workspace>("", { postingId, positionId });
export const readWorkspace = (id: string) => call<Workspace>(`/${encodeURIComponent(id)}`);
export const workspaceAction = <T>(id: string, action: string, body: unknown = {}) =>
  call<T>(`/${encodeURIComponent(id)}/${action}`, body);
const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const base64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b)));
/** 로그인 입력은 중앙 API가 해독할 수 없도록 runner 공개키로 감싼다. */
export async function encryptCommand(session: BrowserSession, command: object) {
  const publicKey = await crypto.subtle.importKey(
    "spki",
    bytes(session.publicKey),
    { name: "RSA-OAEP", hash: "SHA-256" },
    false,
    ["encrypt"],
  );
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
      additionalData: new TextEncoder().encode(session.ownerId + ":" + session.sessionId),
    },
    key,
    new TextEncoder().encode(
      JSON.stringify({ ...command, nonce: crypto.randomUUID(), at: Date.now() }),
    ),
  );
  const wrapped = await crypto.subtle.encrypt(
    { name: "RSA-OAEP" },
    publicKey,
    await crypto.subtle.exportKey("raw", key),
  );
  return { key: base64(wrapped), iv: base64(iv.buffer), data: base64(data) };
}
