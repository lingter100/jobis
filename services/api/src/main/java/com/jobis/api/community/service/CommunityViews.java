package com.jobis.api.community.service;

import com.jobis.api.auth.domain.Member;
import com.jobis.api.auth.domain.MemberStatus;
import com.jobis.api.community.domain.CommunityComment;
import com.jobis.api.community.domain.CommunityPost;
import com.jobis.api.community.domain.CommunityTopic;
import com.jobis.api.community.domain.PostType;
import java.time.Instant;
import java.util.List;

/**
 * 커뮤니티 응답. 작성자는 회원 ID와 닉네임(가명)만 내보내고 이메일 등 개인 정보는 담지 않는다. 탈퇴한 회원의 글·댓글은 남기고 작성자만
 * "탈퇴한 사용자"로 바꿔 회원 ID를 내보내지 않는다.
 */
public final class CommunityViews {

  static final int BODY_PREVIEW_LENGTH = 300;

  private CommunityViews() {}

  /** withdrawn = true면 탈퇴한 회원이다. 이때 memberId는 null이고 nickname은 "탈퇴한 사용자"다. */
  public record Author(Long memberId, String nickname, boolean withdrawn) {

    static final String WITHDRAWN_NICKNAME = "탈퇴한 사용자";

    static Author of(Member member) {
      if (member.getStatus() == MemberStatus.WITHDRAWN) {
        return new Author(null, WITHDRAWN_NICKNAME, true);
      }
      return new Author(member.getId(), member.getNickname(), false);
    }

    static Author of(CommunityPost post) {
      return of(post.getAuthor());
    }

    static Author of(CommunityComment comment) {
      return of(comment.getAuthor());
    }
  }

  /** 글에 붙은 주제. 주제가 없으면 응답의 topic은 null이다. */
  public record TopicRef(Long id, String name) {

    static TopicRef of(CommunityTopic topic) {
      return topic == null ? null : new TopicRef(topic.getId(), topic.getName());
    }
  }

  /** 주제 정보와 보이는 글 수. 자동완성 항목과 주제 화면 머리에 쓴다. */
  public record TopicSummary(Long id, String name, long postCount) {}

  public record PostSummary(
      Long id,
      PostType type,
      String title,
      String bodyPreview,
      Author author,
      TopicRef topic,
      int likeCount,
      int commentCount,
      int viewCount,
      Instant createdAt,
      boolean likedByMe) {

    static PostSummary of(CommunityPost post, boolean likedByMe) {
      return new PostSummary(
          post.getId(),
          post.getType(),
          post.getTitle(),
          preview(post.getBody()),
          Author.of(post),
          TopicRef.of(post.getTopic()),
          post.getLikeCount(),
          post.getCommentCount(),
          post.getViewCount(),
          post.getCreatedAt(),
          likedByMe);
    }
  }

  /** limited = true면 비로그인 미리보기라 다음 페이지가 없다. */
  public record FeedPage(
      List<PostSummary> items, int page, int size, boolean hasNext, boolean limited) {}

  /**
   * 글 검색 결과. 피드와 같은 항목에 더해, 자판을 바꿔 함께 찾은 검색어(없으면 null)와 결과가 없을 때 이름이 비슷한 주제 제안(최대 3개)을 담는다.
   * limited는 피드와 형식을 맞추려고 두며 항상 false다.
   */
  public record SearchPage(
      List<PostSummary> items,
      int page,
      int size,
      boolean hasNext,
      boolean limited,
      String alternateQuery,
      List<TopicRef> suggestions) {}

  /**
   * 사용자별 작성 글. 회원 정보는 ID와 가명만 담는다. 조회자가 차단한 회원이면 blocked = true이고 글 목록은 비운다.
   */
  public record MemberPosts(
      Author member,
      List<PostSummary> items,
      int page,
      int size,
      boolean hasNext,
      boolean blocked) {}

  public record PopularPost(
      Long id,
      PostType type,
      String title,
      Author author,
      TopicRef topic,
      int likeCount,
      int commentCount,
      int viewCount) {

    static PopularPost of(CommunityPost post) {
      return new PopularPost(
          post.getId(),
          post.getType(),
          post.getTitle(),
          Author.of(post),
          TopicRef.of(post.getTopic()),
          post.getLikeCount(),
          post.getCommentCount(),
          post.getViewCount());
    }
  }

  public record PopularPosts(List<PopularPost> items) {}

  /** 글 상세. poll은 투표 글일 때만 있다. */
  public record PostDetail(
      Long id,
      PostType type,
      String title,
      String body,
      Author author,
      TopicRef topic,
      int likeCount,
      int commentCount,
      int viewCount,
      Instant createdAt,
      boolean likedByMe,
      PollView poll) {

    static PostDetail of(CommunityPost post, boolean likedByMe, PollView poll) {
      return new PostDetail(
          post.getId(),
          post.getType(),
          post.getTitle(),
          post.getBody(),
          Author.of(post),
          TopicRef.of(post.getTopic()),
          post.getLikeCount(),
          post.getCommentCount(),
          post.getViewCount(),
          post.getCreatedAt(),
          likedByMe,
          poll);
    }
  }

  /**
   * 투표 현황. 결과(voteCount, totalVotes)는 투표한 사용자에게만 채우고, 투표 전에는 null이다(요구사항 5.14.1절).
   */
  public record PollView(List<PollOptionView> options, Long myOptionId, Long totalVotes) {}

  public record PollOptionView(Long id, String label, Long voteCount) {}

  public record CommentView(Long id, String body, Author author, Instant createdAt) {

    static CommentView of(CommunityComment comment) {
      return new CommentView(
          comment.getId(), comment.getBody(), Author.of(comment), comment.getCreatedAt());
    }
  }

  public record CommentPage(List<CommentView> items, int page, int size, boolean hasNext) {}

  /** 원글 요약: 내 댓글 목록에서 어느 글의 댓글인지 보여 준다. */
  public record PostRef(Long id, PostType type, String title) {}

  /** 내 댓글 항목. 본문은 앞 300자다. */
  public record MyComment(Long id, String body, Instant createdAt, PostRef post) {

    static MyComment of(CommunityComment comment) {
      CommunityPost post = comment.getPost();
      return new MyComment(
          comment.getId(),
          preview(comment.getBody()),
          comment.getCreatedAt(),
          new PostRef(post.getId(), post.getType(), post.getTitle()));
    }
  }

  public record MyCommentPage(List<MyComment> items, int page, int size, boolean hasNext) {}

  public record LikeState(boolean liked, int likeCount) {}

  public record BlockedMember(Long memberId, String nickname, Instant blockedAt) {}

  public record BlockList(List<BlockedMember> items) {}

  /** 이모지 등 서로게이트 쌍이 잘리지 않도록 코드 포인트 단위로 자른다. */
  static String preview(String body) {
    int codePoints = body.codePointCount(0, body.length());
    if (codePoints <= BODY_PREVIEW_LENGTH) {
      return body;
    }
    return body.substring(0, body.offsetByCodePoints(0, BODY_PREVIEW_LENGTH));
  }
}
