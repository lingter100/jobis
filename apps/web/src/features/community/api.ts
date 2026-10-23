import { COMMUNITY_FEED_PAGE_SIZE } from "@/features/community/constants";
import type {
  CommunityFeedPage,
  CommunityPopularPost,
  CommunityPostSort,
  CreateCommunityPostPayload,
} from "@/features/community/types";

type ApiErrorBody = {
  code?: string;
  message?: string;
  details?: Record<string, string>;
};

const API_BASE_URL = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8080").replace(
  /\/+$/,
  "",
);

export class CommunityApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
    /** 입력값 오류일 때 필드별 사유 (title, body, options 등) */
    readonly details: Record<string, string> = {},
  ) {
    super(message);
    this.name = "CommunityApiError";
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
    throw new CommunityApiError(
      body.message || "요청을 처리하지 못했습니다.",
      body.code || "COMMUNITY_REQUEST_FAILED",
      response.status,
      body.details,
    );
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

async function csrfHeaders(): Promise<Record<string, string>> {
  const csrf = await request<{ token: string; headerName: string }>("/api/v1/auth/csrf");
  return { [csrf.headerName]: csrf.token };
}

export const communityApi = {
  /** 비로그인이어도 호출할 수 있다. 이때는 상위 4개만 온다(limited). */
  getFeed({
    sort,
    page,
    size = COMMUNITY_FEED_PAGE_SIZE,
  }: {
    sort: CommunityPostSort;
    page: number;
    size?: number;
  }) {
    const query = new URLSearchParams({ sort, page: String(page), size: String(size) });
    return request<CommunityFeedPage>(`/api/v1/community/posts?${query}`);
  },

  /** 로그인 필요. 작성 후 수정·삭제는 없다. */
  async createPost(payload: CreateCommunityPostPayload) {
    return request<{ id: number }>("/api/v1/community/posts", {
      method: "POST",
      headers: await csrfHeaders(),
      body: JSON.stringify(payload),
    });
  },

  /** 사이드바 "지금 인기 있는 글": 최근 48시간 작성 글 중 상위 10개 */
  getPopular() {
    return request<{ items: CommunityPopularPost[] }>("/api/v1/community/posts/popular");
  },
};
