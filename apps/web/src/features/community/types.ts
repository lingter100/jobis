/** 커뮤니티 API 응답 형식 (docs/contracts/api.md 커뮤니티 API) */

export type CommunityPostSort = "POPULAR" | "VIEWS" | "COMMENTS" | "LATEST";

export type CommunityPostType = "NORMAL" | "POLL";

/** 작성자는 회원 ID와 가명(닉네임)만 내려온다. */
export type CommunityAuthor = {
  memberId: number;
  nickname: string;
};

export type CommunityPostSummary = {
  id: number;
  type: CommunityPostType;
  title: string;
  bodyPreview: string;
  author: CommunityAuthor;
  likeCount: number;
  commentCount: number;
  viewCount: number;
  createdAt: string;
};

export type CommunityFeedPage = {
  items: CommunityPostSummary[];
  page: number;
  size: number;
  hasNext: boolean;
  /** 비로그인 미리보기. 서버가 상위 4개만 보내며 다음 페이지가 없다. */
  limited: boolean;
};

export type CreateCommunityPostPayload = {
  type: CommunityPostType;
  title: string;
  body: string;
  /** 투표 글만 보낸다. */
  options?: string[];
};

export type CommunityPopularPost = {
  id: number;
  type: CommunityPostType;
  title: string;
  author: CommunityAuthor;
  likeCount: number;
  commentCount: number;
  viewCount: number;
};
