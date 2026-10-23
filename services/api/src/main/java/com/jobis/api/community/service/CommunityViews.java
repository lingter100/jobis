package com.jobis.api.community.service;

import com.jobis.api.community.domain.CommunityPost;
import com.jobis.api.community.domain.PostType;
import java.time.Instant;
import java.util.List;

/** 커뮤니티 응답. 작성자는 회원 ID와 닉네임(가명)만 내보내고 이메일 등 개인 정보는 담지 않는다. */
public final class CommunityViews {

  static final int BODY_PREVIEW_LENGTH = 300;

  private CommunityViews() {}

  public record Author(Long memberId, String nickname) {

    static Author of(CommunityPost post) {
      return new Author(post.getAuthor().getId(), post.getAuthor().getNickname());
    }
  }

  public record PostSummary(
      Long id,
      PostType type,
      String title,
      String bodyPreview,
      Author author,
      int likeCount,
      int commentCount,
      int viewCount,
      Instant createdAt) {

    static PostSummary of(CommunityPost post) {
      return new PostSummary(
          post.getId(),
          post.getType(),
          post.getTitle(),
          preview(post.getBody()),
          Author.of(post),
          post.getLikeCount(),
          post.getCommentCount(),
          post.getViewCount(),
          post.getCreatedAt());
    }
  }

  /** limited = true면 비로그인 미리보기라 다음 페이지가 없다. */
  public record FeedPage(
      List<PostSummary> items, int page, int size, boolean hasNext, boolean limited) {}

  public record PopularPost(
      Long id,
      PostType type,
      String title,
      Author author,
      int likeCount,
      int commentCount,
      int viewCount) {

    static PopularPost of(CommunityPost post) {
      return new PopularPost(
          post.getId(),
          post.getType(),
          post.getTitle(),
          Author.of(post),
          post.getLikeCount(),
          post.getCommentCount(),
          post.getViewCount());
    }
  }

  public record PopularPosts(List<PopularPost> items) {}

  /** 이모지 등 서로게이트 쌍이 잘리지 않도록 코드 포인트 단위로 자른다. */
  static String preview(String body) {
    int codePoints = body.codePointCount(0, body.length());
    if (codePoints <= BODY_PREVIEW_LENGTH) {
      return body;
    }
    return body.substring(0, body.offsetByCodePoints(0, BODY_PREVIEW_LENGTH));
  }
}
