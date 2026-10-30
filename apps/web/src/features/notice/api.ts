export type NoticeSummary = {
  id: number;
  title: string;
  pinned: boolean;
  publishedAt: string;
};

export type NoticeDetail = NoticeSummary & { body: string };

export type NoticePage = {
  items: NoticeSummary[];
  page: number;
  size: number;
  hasNext: boolean;
};

const API_BASE_URL = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8080").replace(
  /\/+$/,
  "",
);

export class NoticeApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "NoticeApiError";
  }
}

/** 게시된 공지는 로그인 없이 조회한다. */
async function request<T>(path: string): Promise<T> {
  const response = await fetch(`${API_BASE_URL}/api/v1${path}`, { cache: "no-store" });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { message?: string };
    throw new NoticeApiError(body.message || "공지를 불러오지 못했어요.", response.status);
  }
  return (await response.json()) as T;
}

export const NOTICE_PAGE_SIZE = 20;

export const noticeApi = {
  list: (page: number) => request<NoticePage>(`/notices?page=${page}&size=${NOTICE_PAGE_SIZE}`),
  get: (id: number) => request<NoticeDetail>(`/notices/${id}`),
};
