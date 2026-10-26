package com.jobis.api.formobservation;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** HTTP 요청은 예약만 하고, 서버 작업자가 임대를 얻어 공개 양식을 확인한다. */
@Service
public class FormCheckService {
  private static final Pattern URL = Pattern.compile(
      "https://job-boards\\.greenhouse\\.io/([A-Za-z0-9_-]{1,80})/jobs/([1-9][0-9]{0,19})");
  private static final Set<String> RETRY = Set.of("SOURCE_UNAVAILABLE", "SOURCE_HTTP_UNAVAILABLE");
  private static final Set<String> ERRORS = Set.of("SOURCE_UNAVAILABLE", "SOURCE_HTTP_UNAVAILABLE",
      "SOURCE_AUTH_REQUIRED", "ROBOTS_DISALLOWED_OR_UNAVAILABLE", "RESPONSE_TOO_LARGE",
      "SOURCE_INVALID_JSON", "FORM_TOO_LARGE", "UNSUPPORTED_QUESTION_SCHEMA", "UNSUPPORTED_CONTROL_SCHEMA",
      "APPLICATION_FORM_NOT_FOUND", "APPLICATION_QUESTIONS_MISSING", "DUPLICATE_PAGE_CONTROL",
      "SOURCE_TARGET_MISMATCH", "OBSERVATION_INVALID", "WORKER_FAILED");
  private final JdbcTemplate jdbc;
  private final FormObservationStore observations;
  private final Clock clock;
  private final boolean enabled;

  public FormCheckService(JdbcTemplate jdbc, FormObservationStore observations, Clock clock,
      @Value("${FORM_CHECK_ENABLED:false}") boolean enabled) {
    this.jdbc = jdbc; this.observations = observations; this.clock = clock; this.enabled = enabled;
  }

  public static class Failure extends RuntimeException {
    final int status; final String code;
    Failure(int status, String code) { super(code); this.status = status; this.code = code; }
  }
  private void enabled() { if (!enabled) throw new Failure(503, "FORM_CHECK_NOT_CONFIGURED"); }
  private record Job(String id, String source, String url, String state, int attempts, String lease,
      Instant until, Instant started, Instant available, String observation, String error, Instant updated) {}
  private static Instant instant(ResultSet rs, String name) throws SQLException {
    Timestamp value = rs.getTimestamp(name); return value == null ? null : value.toInstant();
  }
  private static Job row(ResultSet r, int n) throws SQLException {
    return new Job(r.getString("job_id"), r.getString("source_key"), r.getString("application_url"),
        r.getString("state"), r.getInt("attempts"), r.getString("lease_token"), instant(r,"lease_until"),
        instant(r,"started_at"), instant(r,"available_at"), r.getString("observation_id"),
        r.getString("error_code"), instant(r,"updated_at"));
  }
  private Job lock(String id) {
    var jobs = jdbc.query("SELECT * FROM application_form_check_job WHERE job_id=? FOR UPDATE", FormCheckService::row, id);
    if (jobs.isEmpty()) throw new Failure(404,"FORM_CHECK_NOT_FOUND");
    return jobs.getFirst();
  }
  private static Timestamp ts(Instant value) { return Timestamp.from(value); }

  @Transactional
  public Map<String,Object> request(long member, String url, String purpose) {
    enabled();
    var match = URL.matcher(url == null ? "" : url);
    if (!match.matches()) throw new Failure(422,"FORM_PLATFORM_NOT_SUPPORTED");
    if (purpose == null || !Set.of("check","prepare_draft").contains(purpose))
      throw new Failure(400,"FORM_CHECK_PURPOSE_INVALID");
    // 동일 회원의 신규 요청·한도 검사를 직렬화한다. 회원 행 자체는 변경하지 않는다.
    if (jdbc.queryForList("SELECT id FROM app_member WHERE id=? AND status='ACTIVE' FOR UPDATE", member).isEmpty())
      throw new Failure(401,"FORM_CHECK_AUTH_REQUIRED");
    Instant now = clock.instant();
    String id = FormObservationValidator.hash(url);
    String source = "greenhouse:"+match.group(1)+":"+match.group(2);
    var prior = jdbc.queryForList("SELECT request_id FROM application_form_check_request WHERE member_id=? AND job_id=? AND purpose=?",
        String.class, member,id,purpose);
    if (prior.isEmpty() && jdbc.queryForObject(
        "SELECT COUNT(*) FROM application_form_check_request WHERE member_id=? AND requested_at>?", Integer.class,
        member,ts(now.minusSeconds(3600))) >= 10) throw new Failure(429,"FORM_CHECK_RATE_LIMITED");
    try {
      jdbc.update("""
          INSERT INTO application_form_check_job
          (job_id,source_key,application_url,state,attempts,available_at,updated_at) VALUES (?,?,?,'queued',0,?,?)
          """,id,source,url,ts(now),ts(now));
    } catch (DuplicateKeyException existing) { /* 공개 출처별 작업 하나를 재사용 */ }
    Job job = lock(id);
    if ((job.state.equals("ready") && !job.available.isAfter(now))
        || (job.state.equals("failed") && !job.available.isAfter(now))) {
      jdbc.update("""
          UPDATE application_form_check_job SET state='queued',attempts=0,lease_token=NULL,lease_until=NULL,
          observation_id=NULL,error_code=NULL,available_at=?,updated_at=? WHERE job_id=?
          """,ts(now),ts(now),id);
    }
    String requestId = prior.isEmpty() ? UUID.randomUUID().toString() : prior.getFirst();
    if (prior.isEmpty()) jdbc.update("""
        INSERT INTO application_form_check_request(request_id,member_id,job_id,purpose,requested_at) VALUES (?,?,?,?,?)
        """,requestId,member,id,purpose,ts(now));
    else jdbc.update("UPDATE application_form_check_request SET requested_at=? WHERE request_id=?",ts(now),requestId);
    return get(member,requestId);
  }

  @Transactional(readOnly=true)
  public Map<String,Object> get(long member, String requestId) {
    var rows = jdbc.queryForList("SELECT job_id,purpose FROM application_form_check_request WHERE request_id=? AND member_id=?",
        requestId, member);
    if (rows.isEmpty()) throw new Failure(404,"FORM_CHECK_NOT_FOUND");
    Job job = jdbc.queryForObject("SELECT * FROM application_form_check_job WHERE job_id=?",FormCheckService::row,rows.getFirst().get("job_id"));
    Map<String,Object> result = new LinkedHashMap<>();
    result.put("requestId",requestId); result.put("purpose",rows.getFirst().get("purpose"));
    result.put("status",job.state); result.put("applicationUrl",job.url); result.put("attempts",job.attempts);
    result.put("errorCode",job.error); result.put("updatedAt",job.updated.toString());
    result.put("refreshAfter",job.available.toString());
    result.put("fresh",job.state.equals("ready") && job.available.isAfter(clock.instant()));
    result.put("draftingAuthorized",false); result.put("submissionAuthorized",false);
    result.put("observation",job.state.equals("ready") ? observations.get(job.observation).get("observation") : null);
    return result;
  }

  @Transactional
  public Map<String,Object> claim() {
    enabled(); Instant now=clock.instant();
    jdbc.update("""
        UPDATE application_form_check_job SET state='failed',error_code='WORKER_RETRY_EXHAUSTED',available_at=?,updated_at=?
        WHERE state='running' AND lease_until<=? AND attempts>=3
        """,ts(now.plusSeconds(60)),ts(now),ts(now));
    var jobs=jdbc.query("""
        SELECT * FROM application_form_check_job WHERE
        (state='queued' AND available_at<=?) OR (state='running' AND lease_until<=? AND attempts<3)
        ORDER BY available_at,job_id LIMIT 1 FOR UPDATE SKIP LOCKED
        """,FormCheckService::row,ts(now),ts(now));
    if(jobs.isEmpty()) return Map.of("status","idle");
    Job job=jobs.getFirst(); String lease=UUID.randomUUID().toString();
    jdbc.update("""
        UPDATE application_form_check_job SET state='running',attempts=attempts+1,lease_token=?,lease_until=?,
        started_at=?,updated_at=? WHERE job_id=?
        """,lease,ts(now.plusSeconds(180)),ts(now),ts(now),job.id);
    return Map.of("status","claimed","jobId",job.id,"leaseToken",lease,"applicationUrl",job.url,"attempt",job.attempts+1);
  }
  private void leased(Job job, String lease) {
    if(!job.state.equals("running") || lease==null || !lease.equals(job.lease) || !job.until.isAfter(clock.instant()))
      throw new Failure(409,"FORM_CHECK_LEASE_EXPIRED");
  }
  @Transactional
  public Map<String,Object> complete(String id, String lease, byte[] body, String digest) {
    Job job=lock(id); Instant now=clock.instant();
    // 응답 소실 시 같은 출력을 재전송한다. 이전 시도가 새 시도를 덮어쓰지 않는다.
    if(job.state.equals("ready") && lease!=null && lease.equals(job.lease) && digest!=null && digest.equals(job.observation))
      return observations.save(body,digest);
    leased(job,lease);
    var value=FormObservationValidator.validate(body,digest,now);
    if(!value.source().equals(job.source) || !value.value().get("application_url").equals(job.url)
        || value.observedAt().isBefore(job.started.minusSeconds(5)) || value.observedAt().isAfter(now.plusSeconds(5)))
      throw new Failure(400,"FORM_CHECK_TARGET_MISMATCH");
    var receipt=observations.save(body,digest);
    jdbc.update("""
        UPDATE application_form_check_job SET state='ready',observation_id=?,error_code=NULL,available_at=?,updated_at=? WHERE job_id=?
        """,value.id(),ts(value.observedAt().plusSeconds(300)),ts(now),id);
    return receipt;
  }
  @Transactional
  public Map<String,Object> fail(String id, String lease, String code) {
    Job job=lock(id); leased(job,lease); Instant now=clock.instant();
    String safe=ERRORS.contains(code==null?"":code) ? code : "WORKER_FAILED";
    boolean retry=RETRY.contains(safe) && job.attempts<3;
    jdbc.update("""
        UPDATE application_form_check_job SET state=?,error_code=?,available_at=?,updated_at=? WHERE job_id=?
        """,retry?"queued":"failed",safe,ts(now.plusSeconds(retry?10L*job.attempts:60)),ts(now),id);
    return Map.of("status",retry?"queued":"failed","errorCode",safe);
  }
}
