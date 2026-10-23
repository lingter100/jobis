export type ExperienceInput = {
  id: string;
  title: string;
  content: string;
  startYm: string | null;
  endYm: string | null;
  role: string;
  action: string;
  result: string;
  skills: string[];
  revision: number;
};

export type Experience = ExperienceInput & { createdAt: string; updatedAt: string };
const base = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8080").replace(/\/+$/, "");

export class ExperienceApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${base}/api/v1${path}`, {
    ...init,
    credentials: "include",
    cache: "no-store",
    headers: { ...(init?.body ? { "Content-Type": "application/json" } : {}), ...init?.headers },
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new ExperienceApiError(
      error.message || "요청을 처리하지 못했습니다.",
      response.status,
      error.code || "REQUEST_FAILED",
    );
  }
  return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
}

async function mutate<T>(path: string, method: string, body?: unknown) {
  const csrf = await request<{ token: string; headerName: string }>("/auth/csrf");
  return request<T>(path, {
    method,
    headers: { [csrf.headerName]: csrf.token },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export const experienceApi = {
  list: () => request<Experience[]>("/experiences"),
  get: (id: string) => request<Experience>(`/experiences/${encodeURIComponent(id)}`),
  save: (input: ExperienceInput, exists: boolean) =>
    mutate<Experience>(
      exists ? `/experiences/${input.id}` : "/experiences",
      exists ? "PATCH" : "POST",
      input,
    ),
  remove: (id: string, revision: number) =>
    mutate<void>(`/experiences/${id}?revision=${revision}`, "DELETE"),
};
