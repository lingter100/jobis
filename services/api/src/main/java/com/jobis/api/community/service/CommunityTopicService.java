package com.jobis.api.community.service;

import com.jobis.api.community.domain.CommunityTopic;
import com.jobis.api.community.exception.CommunityException;
import com.jobis.api.community.repository.CommunityPostRepository;
import com.jobis.api.community.repository.CommunityTopicRepository;
import com.jobis.api.community.service.CommunityViews.TopicSummary;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;
import org.springframework.data.domain.Limit;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * 커뮤니티 주제 (WF-CMT-07). 이름은 앞뒤 공백을 지우고 연속 공백을 한 칸으로 정리한 뒤 1~30자이며 글자·숫자·공백과 · & - + . 만 쓸 수
 * 있다. 공백을 뺀 소문자 이름이 같으면 같은 주제로 보고 처음 만든 이름을 표시한다. 글 수는 저장하지 않고 보이는 글만 센다.
 */
@Service
@Transactional(readOnly = true)
public class CommunityTopicService {

  static final int MAX_NAME_LENGTH = 30;
  static final int MAX_SUGGESTIONS = 10;

  private static final Pattern ALLOWED = Pattern.compile("[\\p{L}\\p{N} ·&+.\\-]+");
  private static final Pattern SPACES = Pattern.compile("\\s+");

  private final CommunityTopicRepository topicRepository;
  private final CommunityPostRepository postRepository;
  private final JdbcTemplate jdbc;
  private final CommunityRateLimiter rateLimiter;

  public CommunityTopicService(
      CommunityTopicRepository topicRepository,
      CommunityPostRepository postRepository,
      JdbcTemplate jdbc,
      CommunityRateLimiter rateLimiter) {
    this.topicRepository = topicRepository;
    this.postRepository = postRepository;
    this.jdbc = jdbc;
    this.rateLimiter = rateLimiter;
  }

  /** 자동완성. 검색어가 비었거나 주제에 쓸 수 없는 문자가 있으면 빈 목록이다. */
  public List<TopicSummary> search(String query, int limit) {
    String cleaned = clean(query);
    if (cleaned.isEmpty() || !ALLOWED.matcher(cleaned).matches()) {
      return List.of();
    }
    String pattern = "%" + normalize(cleaned) + "%";
    return topicRepository
        .search(pattern, Limit.of(Math.clamp(limit, 1, MAX_SUGGESTIONS)))
        .stream()
        .map(found -> new TopicSummary(found.id(), found.name(), found.postCount()))
        .toList();
  }

  public TopicSummary get(Long topicId) {
    CommunityTopic topic = find(topicId);
    return new TopicSummary(
        topic.getId(), topic.getName(), postRepository.countVisibleByTopic(topicId));
  }

  CommunityTopic find(Long topicId) {
    return topicRepository.findById(topicId).orElseThrow(CommunityException::topicNotFound);
  }

  /**
   * 글 작성에 쓸 주제. 같은 주제가 있으면 재사용하고 없으면 만든다. 이름이 비면 주제 없음(null)이다. 두 사람이 같은 주제를 동시에 만들어도
   * 오류 없이 하나로 합쳐지도록 중복이면 무시하는 INSERT 뒤 잠금 조회로 최신 행을 읽는다.
   */
  @Transactional(propagation = Propagation.MANDATORY)
  public CommunityTopic resolve(String rawName, Long creatorId, Instant now) {
    if (rawName == null || rawName.isBlank()) {
      return null;
    }
    String name = clean(rawName);
    if (name.codePointCount(0, name.length()) > MAX_NAME_LENGTH) {
      throw CommunityException.invalidField("topicName", "주제는 30자 이하로 입력해 주세요.");
    }
    if (!ALLOWED.matcher(name).matches()) {
      throw CommunityException.invalidField(
          "topicName", "주제에는 글자·숫자·공백과 · & - + . 만 쓸 수 있습니다.");
    }
    String key = normalize(name);
    return topicRepository
        .findByNormalizedName(key)
        .orElseGet(() -> create(name, key, creatorId, now));
  }

  private CommunityTopic create(String name, String key, Long creatorId, Instant now) {
    // 새 주제를 만들 때만 하루 생성 한도를 본다. 있는 주제를 고르는 것은 제한하지 않는다.
    rateLimiter.checkTopicCreation(creatorId, now);
    jdbc.update(
        "INSERT INTO community_topic (name, normalized_name, created_by, created_at)"
            + " VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE normalized_name = normalized_name",
        name,
        key,
        creatorId,
        Timestamp.from(now));
    Long id =
        jdbc.queryForObject(
            "SELECT id FROM community_topic WHERE normalized_name = ? FOR UPDATE", Long.class, key);
    return topicRepository.getReferenceById(id);
  }

  /** 앞뒤 공백을 지우고 연속 공백을 한 칸으로 정리한다. */
  static String clean(String raw) {
    return raw == null ? "" : SPACES.matcher(raw.strip()).replaceAll(" ");
  }

  /** 같은 주제 판단용 이름: 공백을 빼고 소문자로 바꾼다. */
  static String normalize(String cleaned) {
    return cleaned.replace(" ", "").toLowerCase(Locale.ROOT);
  }
}
