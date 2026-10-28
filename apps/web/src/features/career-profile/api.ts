import type { CareerMaterial, MaterialFile, MaterialInput } from "./types";

const base = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8080").replace(/\/+$/, "");
const root = "/career-materials";

export class MaterialApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
  }
}

/** 계정이 바뀌면 CSRF 조회 이후 실제 업로드도 취소한다. FormData 경계는 브라우저가 만든다. */
export async function materialRequest<T>(
  path: string,
  signal: AbortSignal,
  method = "GET",
  body?: BodyInit,
  binary = false,
): Promise<T> {
  signal.throwIfAborted();
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), 120000);
  const combined = AbortSignal.any([signal, timeout.signal]);
  try {
    const headers: Record<string, string> = {};
    if (typeof body === "string") headers["Content-Type"] = "application/json";
    if (method !== "GET") {
      const csrf = await materialRequest<{ token: string; headerName: string }>(
        "/auth/csrf",
        combined,
      );
      combined.throwIfAborted();
      headers[csrf.headerName] = csrf.token;
    }
    const response = await fetch(`${base}/api/v1${path}`, {
      method,
      signal: combined,
      credentials: "include",
      cache: "no-store",
      headers,
      body,
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new MaterialApiError(
        error.message || "자료 요청을 처리하지 못했습니다.",
        response.status,
        error.code || "REQUEST_FAILED",
      );
    }
    if (response.status === 204) return undefined as T;
    const result = binary ? await response.blob() : await response.json();
    combined.throwIfAborted();
    return result as T;
  } catch (error) {
    if (signal.aborted) throw error;
    if (timeout.signal.aborted)
      throw new MaterialApiError(
        "응답이 늦어 요청을 중단했습니다. 입력은 유지됩니다. 목록에서 저장 여부를 확인한 뒤 다시 시도해 주세요.",
        0,
        "REQUEST_TIMEOUT",
      );
    if (error instanceof TypeError)
      throw new MaterialApiError(
        "서버에 연결하지 못했습니다. 입력은 유지됩니다. 연결 후 다시 시도해 주세요.",
        0,
        "NETWORK_ERROR",
      );
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function multipart(metadata: unknown, file: File) {
  const data = new FormData();
  data.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
  data.append("file", file);
  return data;
}
const path = (id: string) => `${root}/${encodeURIComponent(id)}`;

export const materialApi = {
  list: (signal: AbortSignal, deleted = false) =>
    materialRequest<CareerMaterial[]>(`${root}?deleted=${deleted}`, signal),
  get: (id: string, signal: AbortSignal) => materialRequest<CareerMaterial>(path(id), signal),
  create: (input: MaterialInput, file: File, signal: AbortSignal) =>
    materialRequest<CareerMaterial>(root, signal, "POST", multipart(input, file)),
  update: (input: MaterialInput, signal: AbortSignal) =>
    materialRequest<CareerMaterial>(path(input.id), signal, "PATCH", JSON.stringify(input)),
  replace: (id: string, fileId: string, revision: number, file: File, signal: AbortSignal) =>
    materialRequest<CareerMaterial>(
      `${path(id)}/files`,
      signal,
      "POST",
      multipart({ id: fileId, revision }, file),
    ),
  versions: (id: string, signal: AbortSignal) =>
    materialRequest<MaterialFile[]>(`${path(id)}/versions`, signal),
  file: (id: string, fileId: string, signal: AbortSignal, inline = false) =>
    materialRequest<Blob>(
      `${path(id)}/files/${encodeURIComponent(fileId)}?inline=${inline}`,
      signal,
      "GET",
      undefined,
      true,
    ),
  remove: (id: string, revision: number, signal: AbortSignal) =>
    materialRequest<void>(`${path(id)}?revision=${revision}`, signal, "DELETE"),
  restore: (id: string, revision: number, signal: AbortSignal) =>
    materialRequest<CareerMaterial>(`${path(id)}/restore?revision=${revision}`, signal, "POST"),
  purge: (id: string, revision: number, signal: AbortSignal) =>
    materialRequest<void>(`${path(id)}/permanent?revision=${revision}`, signal, "DELETE"),
};
