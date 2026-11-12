import {
  COMMUNITY_COMMENT_PAGE_SIZE,
  COMMUNITY_FEED_PAGE_SIZE,
} from "@/features/community/constants";
import type {
  CommunityBlockedMember,
  CommunityComment,
  CommunityCommentPage,
  CommunityFeedPage,
  CommunityLikeState,
  CommunityMemberPosts,
  CommunityMyCommentPage,
  CommunityPoll,
  CommunityPostDetail,
  CommunityPopularPost,
  CommunityPostSort,
  CommunityReportPayload,
  CommunitySearchPage,
  CommunityTopicSummary,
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

  /** 로그인 필요. 제목·본문·주제 이름 검색, 최신순 (S15P31B103-288) */
  searchPosts(
    q: string,
    { page, size = COMMUNITY_FEED_PAGE_SIZE }: { page: number; size?: number },
  ) {
    const query = new URLSearchParams({ q, page: String(page), size: String(size) });
    return request<CommunitySearchPage>(`/api/v1/community/posts/search?${query}`);
  },

  /** 로그인 필요. 주제 자동완성: 검색어를 포함하는 주제를 보이는 글이 많은 순으로 최대 10개 */
  searchTopics(query: string, limit = 10) {
    const params = new URLSearchParams({ q: query, limit: String(limit) });
    return request<CommunityTopicSummary[]>(`/api/v1/community/topics?${params}`);
  },

  /** 로그인 필요. 없는 주제는 404 TOPIC_NOT_FOUND */
  getTopic(topicId: number) {
    return request<CommunityTopicSummary>(`/api/v1/community/topics/${topicId}`);
  },

  /** 로그인 필요. 주제별 글. 피드와 같은 형식·정렬 */
  getTopicPosts(
    topicId: number,
    {
      sort,
      page,
      size = COMMUNITY_FEED_PAGE_SIZE,
    }: { sort: CommunityPostSort; page: number; size?: number },
  ) {
    const query = new URLSearchParams({ sort, page: String(page), size: String(size) });
    return request<CommunityFeedPage>(`/api/v1/community/topics/${topicId}/posts?${query}`);
  },

  /** 로그인 필요. 글 수정은 없고 본인 글은 삭제(숨김)할 수 있다. */
  async createPost(payload: CreateCommunityPostPayload) {
    return request<{ id: number }>("/api/v1/community/posts", {
      method: "POST",
      headers: await csrfHeaders(),
      body: JSON.stringify(payload),
    });
  },

  /** 로그인 필요. 부를 때마다 조회 수가 1 오른다. */
  getPost(postId: number) {
    return request<CommunityPostDetail>(`/api/v1/community/posts/${postId}`);
  },

  /** 오래된 댓글부터 */
  getComments(postId: number, page: number, size = COMMUNITY_COMMENT_PAGE_SIZE) {
    const query = new URLSearchParams({ page: String(page), size: String(size) });
    return request<CommunityCommentPage>(`/api/v1/community/posts/${postId}/comments?${query}`);
  },

  async createComment(postId: number, body: string) {
    return request<CommunityComment>(`/api/v1/community/posts/${postId}/comments`, {
      method: "POST",
      headers: await csrfHeaders(),
      body: JSON.stringify({ body }),
    });
  },

  getPoll(postId: number) {
    return request<CommunityPoll>(`/api/v1/community/posts/${postId}/poll`);
  },

  /** 1인 1표. 이미 투표했으면 409 ALREADY_VOTED */
  async vote(postId: number, optionId: number) {
    return request<CommunityPoll>(`/api/v1/community/posts/${postId}/votes`, {
      method: "POST",
      headers: await csrfHeaders(),
      body: JSON.stringify({ optionId }),
    });
  },

  async setLiked(postId: number, liked: boolean) {
    return request<CommunityLikeState>(`/api/v1/community/posts/${postId}/likes`, {
      method: liked ? "POST" : "DELETE",
      headers: await csrfHeaders(),
    });
  },

  /** 로그인 필요. 한 사용자가 쓴 글, 최신순 */
  getMemberPosts(memberId: number, page: number, size = COMMUNITY_FEED_PAGE_SIZE) {
    const query = new URLSearchParams({ page: String(page), size: String(size) });
    return request<CommunityMemberPosts>(`/api/v1/community/members/${memberId}/posts?${query}`);
  },

  /** 로그인 필요. 내 댓글, 최신순. 원글이 보이지 않는 댓글은 빠진다 (S15P31B103-288) */
  getMyComments(page: number, size = COMMUNITY_FEED_PAGE_SIZE) {
    const query = new URLSearchParams({ page: String(page), size: String(size) });
    return request<CommunityMyCommentPage>(`/api/v1/community/me/comments?${query}`);
  },

  /** 로그인 필요. 좋아요한 글, 좋아요를 누른 순 (S15P31B103-288) */
  getMyLikes(page: number, size = COMMUNITY_FEED_PAGE_SIZE) {
    const query = new URLSearchParams({ page: String(page), size: String(size) });
    return request<CommunityFeedPage>(`/api/v1/community/me/likes?${query}`);
  },

  /** 본인 글 삭제(숨김). 남의 글이면 403 NOT_POST_AUTHOR, 이미 삭제한 글은 오류 없이 끝난다. */
  async deletePost(postId: number) {
    return request<void>(`/api/v1/community/posts/${postId}`, {
      method: "DELETE",
      headers: await csrfHeaders(),
    });
  },

  /** 내가 차단한 사용자 목록 (최근 차단순) */
  getBlocks() {
    return request<{ items: CommunityBlockedMember[] }>("/api/v1/community/blocks");
  },

  /** 이미 차단했으면 기존 차단을 그대로 돌려준다. */
  async block(memberId: number) {
    return request<CommunityBlockedMember>("/api/v1/community/blocks", {
      method: "POST",
      headers: await csrfHeaders(),
      body: JSON.stringify({ memberId }),
    });
  },

  async unblock(memberId: number) {
    return request<void>(`/api/v1/community/blocks/${memberId}`, {
      method: "DELETE",
      headers: await csrfHeaders(),
    });
  },

  /** 같은 대상을 다시 신고하면 409 ALREADY_REPORTED */
  async report(payload: CommunityReportPayload) {
    return request<{ id: number }>("/api/v1/community/reports", {
      method: "POST",
      headers: await csrfHeaders(),
      body: JSON.stringify(payload),
    });
  },

  /** 사이드바 "지금 인기 있는 글": 최근 48시간 작성 글 중 상위 10개 */
  /** topicId를 주면 그 주제의 인기글이다. */
  getPopular(topicId?: number) {
    const query = topicId === undefined ? "" : `?topicId=${topicId}`;
    return request<{ items: CommunityPopularPost[] }>(`/api/v1/community/posts/popular${query}`);
  },
};
