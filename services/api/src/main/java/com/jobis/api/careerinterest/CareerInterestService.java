package com.jobis.api.careerinterest;

import java.sql.Timestamp;
import java.time.Clock;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 경력 구분·총 경력·관심 직무·관심 기업을 회원별로 저장한다. 회원 ID는 세션으로 정하고 요청의 expectedOwnerId는 세션과 같은지만
 * 확인한다. 저장은 회원 행 잠금으로 순서를 맞추고 revision이 다르면 거부한다.
 */
@Service
@Transactional
public class CareerInterestService {

  /** 화면의 JOB_CATEGORIES(apps/web/src/features/job-posting/constants.ts)와 같은 순서·이름이다. */
  static final List<String> JOB_CATEGORIES =
      List.of(
          "경영·사무",
          "마케팅·광고·홍보",
          "무역·유통",
          "IT·인터넷",
          "생산·제조",
          "영업·고객상담",
          "건설",
          "금융",
          "연구개발·설계",
          "디자인",
          "미디어",
          "전문·특수직");

  static final Set<String> CAREER_TYPES = Set.of("NEW", "EXPERIENCED", "BOTH");
  static final int MAX_COMPANIES = 20;
  static final int MAX_COMPANY_NAME_LENGTH = 100;

  private final JdbcTemplate jdbc;
  private final Clock clock;

  public CareerInterestService(JdbcTemplate jdbc, Clock clock) {
    this.jdbc = jdbc;
    this.clock = clock;
  }

  public static final class Failure extends RuntimeException {
    public final int status;
    public final String code;

    public Failure(int status, String code, String message) {
      super(message);
      this.status = status;
      this.code = code;
    }
  }

  private static void require(boolean ok, int status, String code, String message) {
    if (!ok) throw new Failure(status, code, message);
  }

  private static Failure invalid(String message) {
    return new Failure(400, "CAREER_INTEREST_INVALID", message);
  }

  @Transactional(readOnly = true)
  public CareerInterestView get(long owner) {
    requireActive(owner, false);
    return read(owner);
  }

  public CareerInterestView save(long owner, CareerInterestInput input) {
    require(
        String.valueOf(owner).equals(input.expectedOwnerId()),
        409,
        "ACCOUNT_CHANGED",
        "로그인 계정이 변경됐습니다. 다시 확인해 주세요.");
    requireActive(owner, true);
    Normalized next = normalize(input);

    CareerInterestView before = read(owner);
    require(
        before.revision() == input.revision(),
        409,
        "CAREER_INTEREST_CONFLICT",
        "다른 창에서 먼저 저장됐습니다. 입력 내용을 확인한 뒤 최신 내용을 불러와 주세요.");
    if (before.revision() > 0
        && Objects.equals(before.careerType(), next.careerType())
        && Objects.equals(before.totalCareerYears(), next.totalCareerYears())
        && before.jobCategories().equals(next.jobCategories())
        && before.companies().equals(next.companies())) {
      return before;
    }

    Timestamp now = Timestamp.from(clock.instant());
    if (before.revision() == 0) {
      jdbc.update(
          "INSERT INTO career_interest(member_id,career_type,total_career_years,revision,updated_at) "
              + "VALUES(?,?,?,1,?)",
          owner,
          next.careerType(),
          next.totalCareerYears(),
          now);
    } else {
      jdbc.update(
          "UPDATE career_interest SET career_type=?,total_career_years=?,revision=revision+1,"
              + "updated_at=? WHERE member_id=?",
          next.careerType(),
          next.totalCareerYears(),
          now,
          owner);
    }
    jdbc.update("DELETE FROM interest_job_category WHERE member_id=?", owner);
    jdbc.update("DELETE FROM interest_company WHERE member_id=?", owner);
    for (String category : next.jobCategories()) {
      jdbc.update(
          "INSERT INTO interest_job_category(member_id,job_category_name,created_at) VALUES(?,?,?)",
          owner,
          category,
          now);
    }
    try {
      for (int i = 0; i < next.companies().size(); i++) {
        jdbc.update(
            "INSERT INTO interest_company(id,member_id,company_name,sort_order,created_at) "
                + "VALUES(?,?,?,?,?)",
            UUID.randomUUID().toString(),
            owner,
            next.companies().get(i),
            i,
            now);
      }
    } catch (DuplicateKeyException duplicate) {
      // 화면 검사와 DB 정렬 규칙(악센트 등)이 다르게 같다고 보는 경우다. 트랜잭션은 되돌린다.
      throw new Failure(400, "INTEREST_COMPANY_DUPLICATE", "이미 추가한 관심 기업이 있습니다.");
    }
    return read(owner);
  }

  private void requireActive(long owner, boolean lock) {
    require(
        !jdbc.queryForList(
                "SELECT id FROM app_member WHERE id=? AND status='ACTIVE' AND deleted_at IS NULL"
                    + (lock ? " FOR UPDATE" : ""),
                owner)
            .isEmpty(),
        401,
        "AUTHENTICATION_REQUIRED",
        "다시 로그인해 주세요.");
  }

  private record Normalized(
      String careerType, Integer totalCareerYears, List<String> jobCategories, List<String> companies) {}

  private static Normalized normalize(CareerInterestInput input) {
    String careerType = input.careerType();
    if (careerType != null && !CAREER_TYPES.contains(careerType)) {
      throw invalid("경력 구분을 다시 선택해 주세요.");
    }
    Integer years = input.totalCareerYears();
    if (years != null) {
      if (!"EXPERIENCED".equals(careerType) && !"BOTH".equals(careerType)) {
        throw invalid("총 경력은 경력 또는 경력·신입 병행을 선택했을 때만 저장할 수 있습니다.");
      }
      if (years < 1 || years > 20) throw invalid("총 경력은 1년부터 20년 이상까지 선택할 수 있습니다.");
    }

    Set<String> chosen = new HashSet<>();
    for (String category : input.jobCategories()) {
      if (!JOB_CATEGORIES.contains(category)) throw invalid("목록에 없는 직무입니다.");
      if (!chosen.add(category)) throw invalid("같은 직무가 두 번 선택됐습니다.");
    }
    List<String> categories = JOB_CATEGORIES.stream().filter(chosen::contains).toList();

    require(
        input.companies().size() <= MAX_COMPANIES,
        400,
        "INTEREST_COMPANY_LIMIT",
        "관심 기업은 " + MAX_COMPANIES + "개까지 저장할 수 있습니다.");
    List<String> companies = new ArrayList<>();
    Set<String> keys = new HashSet<>();
    for (String raw : input.companies()) {
      String name = raw.strip().replaceAll("\\s+", " ");
      if (name.isEmpty() || name.length() > MAX_COMPANY_NAME_LENGTH) {
        throw invalid("기업명은 1~" + MAX_COMPANY_NAME_LENGTH + "자로 입력해 주세요.");
      }
      require(
          keys.add(name.toLowerCase(Locale.ROOT)),
          400,
          "INTEREST_COMPANY_DUPLICATE",
          "이미 추가한 관심 기업이 있습니다.");
      companies.add(name);
    }
    return new Normalized(careerType, years, List.copyOf(categories), List.copyOf(companies));
  }

  private CareerInterestView read(long owner) {
    List<CareerInterestView> rows =
        jdbc.query(
            "SELECT career_type,total_career_years,revision,updated_at FROM career_interest "
                + "WHERE member_id=?",
            (r, n) ->
                new CareerInterestView(
                    String.valueOf(owner),
                    r.getLong("revision"),
                    r.getString("career_type"),
                    (Integer) r.getObject("total_career_years", Integer.class),
                    List.of(),
                    List.of(),
                    r.getTimestamp("updated_at").toInstant()),
            owner);
    if (rows.isEmpty()) {
      return new CareerInterestView(String.valueOf(owner), 0, null, null, List.of(), List.of(), null);
    }
    Set<String> saved =
        new HashSet<>(
            jdbc.queryForList(
                "SELECT job_category_name FROM interest_job_category WHERE member_id=?",
                String.class,
                owner));
    List<String> categories = JOB_CATEGORIES.stream().filter(saved::contains).toList();
    List<String> companies =
        jdbc.queryForList(
            "SELECT company_name FROM interest_company WHERE member_id=? ORDER BY sort_order",
            String.class,
            owner);
    CareerInterestView base = rows.getFirst();
    return new CareerInterestView(
        base.ownerId(),
        base.revision(),
        base.careerType(),
        base.totalCareerYears(),
        categories,
        List.copyOf(companies),
        base.updatedAt());
  }
}
