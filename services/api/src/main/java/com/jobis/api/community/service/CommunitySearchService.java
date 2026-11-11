package com.jobis.api.community.service;

import com.jobis.api.community.domain.CommunityPost;
import com.jobis.api.community.exception.CommunityException;
import com.jobis.api.community.repository.CommunityPostLikeRepository;
import com.jobis.api.community.repository.CommunityPostRepository;
import com.jobis.api.community.repository.CommunityTopicCount;
import com.jobis.api.community.repository.CommunityTopicRepository;
import com.jobis.api.community.service.CommunityViews.PostSummary;
import com.jobis.api.community.service.CommunityViews.SearchPage;
import com.jobis.api.community.service.CommunityViews.TopicRef;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.springframework.data.domain.Limit;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Slice;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 커뮤니티 글 검색 (S15P31B103-288, EXP-0175). 제목·본문·주제 이름을 띄어쓰기와 대소문자 없이 찾고, 자판을 잘못 두고 친 검색어(tkrhk →
 * 사과, ㅓㅁㅍㅁ → java)도 함께 찾는다. 결과가 없으면 이름이 비슷한 주제를 제안한다. 노출 조건은 피드와 같다. 로그인 필요.
 */
@Service
@Transactional(readOnly = true)
public class CommunitySearchService {

  static final int MIN_LENGTH = 2;
  static final int MAX_LENGTH = 50;
  static final int MAX_PAGE_SIZE = 50;
  static final int MAX_SUGGESTIONS = 3;
  /** 제안 후보로 읽는 주제 수. 보이는 글이 많은 순 상위만 비교한다. */
  static final int SUGGESTION_CANDIDATES = 500;

  private final CommunityPostRepository postRepository;
  private final CommunityPostLikeRepository likeRepository;
  private final CommunityTopicRepository topicRepository;

  public CommunitySearchService(
      CommunityPostRepository postRepository,
      CommunityPostLikeRepository likeRepository,
      CommunityTopicRepository topicRepository) {
    this.postRepository = postRepository;
    this.likeRepository = likeRepository;
    this.topicRepository = topicRepository;
  }

  /** 검색어는 앞뒤 공백을 지우고 연속 공백을 한 칸으로 정리한 뒤 2~50자여야 한다. 결과는 최신순이다. */
  public SearchPage search(Long viewerId, String rawQuery, int page, int size) {
    String query = CommunityTopicService.clean(rawQuery);
    int length = query.codePointCount(0, query.length());
    if (length < MIN_LENGTH || length > MAX_LENGTH) {
      throw CommunityException.invalidField("q", "검색어는 2자 이상 50자 이하로 입력해 주세요.");
    }
    String alternate = alternateQuery(query);
    String pattern = likePattern(query);
    Slice<CommunityPost> slice =
        postRepository.search(
            pattern,
            alternate == null ? pattern : likePattern(alternate),
            viewerId,
            PageRequest.of(Math.max(page, 0), Math.clamp(size, 1, MAX_PAGE_SIZE)));
    List<CommunityPost> posts = slice.getContent();
    Set<Long> liked =
        posts.isEmpty()
            ? Set.of()
            : new HashSet<>(
                likeRepository.findLikedPostIds(
                    viewerId, posts.stream().map(CommunityPost::getId).toList()));
    List<TopicRef> suggestions =
        posts.isEmpty() && slice.getNumber() == 0 ? suggestTopics(query) : List.of();
    return new SearchPage(
        posts.stream().map(post -> PostSummary.of(post, liked.contains(post.getId()))).toList(),
        slice.getNumber(),
        slice.getSize(),
        slice.hasNext(),
        false,
        alternate,
        suggestions);
  }

  /**
   * 자판을 바꿔 함께 찾을 검색어. 영문 자판 글자만 있고 두벌식으로 바꾸면 완성 음절만 나오면 한글로, 한글 낱자(ㄱ~ㅣ)가 섞여 있으면 자판 글자(영문
   * 소문자)로 바꾼다. 완성된 한글 단어(면접)는 바꾸지 않는다. 바꾼 결과가 공백을 빼고 2자 미만이거나 원래와 같으면 null이다.
   */
  static String alternateQuery(String query) {
    String converted = HangulText.toHangul(query);
    if (converted == null && HangulText.containsLooseJamo(query)) {
      converted = HangulText.toLatin(query);
    }
    if (converted == null) {
      return null;
    }
    String compact = withoutSpaces(converted);
    if (compact.codePointCount(0, compact.length()) < MIN_LENGTH
        || compact.equalsIgnoreCase(withoutSpaces(query))) {
      return null;
    }
    return converted;
  }

  /** 공백을 지운 소문자 부분 일치 패턴. LIKE 특수 문자는 {@code !}로 이스케이프한다. */
  static String likePattern(String query) {
    String escaped =
        withoutSpaces(query)
            .toLowerCase(Locale.ROOT)
            .replace("!", "!!")
            .replace("%", "!%")
            .replace("_", "!_");
    return "%" + escaped + "%";
  }

  /**
   * 이름이 비슷한 주제 최대 3개. 공백을 빼고 소문자로 맞춘 이름과 검색어의 자모 편집 거리가 max(1, 짧은 쪽 자모 수 / 5) 이하인 주제를 거리가 가까운
   * 순, 보이는 글이 많은 순으로 고른다. 같은 이름(거리 0)과 보이는 글이 없는 주제는 뺀다.
   */
  List<TopicRef> suggestTopics(String query) {
    String key = CommunityTopicService.normalize(query);
    int keyLength = HangulText.decompose(key).size();
    record Candidate(CommunityTopicCount topic, int distance) {}
    return topicRepository.search("%", Limit.of(SUGGESTION_CANDIDATES)).stream()
        .filter(topic -> topic.postCount() > 0)
        .map(
            topic -> {
              String name =
                  CommunityTopicService.normalize(CommunityTopicService.clean(topic.name()));
              int shorter = Math.min(keyLength, HangulText.decompose(name).size());
              int allowed = Math.max(1, shorter / 5);
              int distance = HangulText.jamoDistance(key, name);
              return distance > 0 && distance <= allowed ? new Candidate(topic, distance) : null;
            })
        .filter(candidate -> candidate != null)
        .sorted(
            Comparator.comparingInt(Candidate::distance)
                .thenComparing(
                    candidate -> candidate.topic().postCount(), Comparator.reverseOrder())
                .thenComparing(candidate -> candidate.topic().name()))
        .limit(MAX_SUGGESTIONS)
        .map(candidate -> new TopicRef(candidate.topic().id(), candidate.topic().name()))
        .toList();
  }

  private static String withoutSpaces(String value) {
    return value.replace(" ", "");
  }
}
