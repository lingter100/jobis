package com.jobis.api.applicationprofile;

import com.jobis.api.common.privacy.PersonalDataCipher;
import java.net.URI;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

@Service
@Transactional
public class ApplicationProfileService {
  private final JdbcTemplate jdbc;
  private final ObjectMapper json;
  private final Clock clock;
  // 이력 전체(JSON)는 DB에 암호문으로 저장한다. 저장 직전에 잠그고 읽은 직후에 푼다 (ADR-0163).
  private final PersonalDataCipher cipher;
  public ApplicationProfileService(JdbcTemplate jdbc,ObjectMapper json,Clock clock,PersonalDataCipher cipher) {
    this.jdbc=jdbc;this.json=json;this.clock=clock;this.cipher=cipher;
  }
  public static final class Failure extends RuntimeException {
    public final int status;public final String code;
    public Failure(int status,String code,String message) { super(message);this.status=status;this.code=code; }
  }
  private static void require(boolean ok,int status,String code,String message) { if(!ok)throw new Failure(status,code,message); }
  private void owner(long owner,String expected,boolean lock) {
    require(String.valueOf(owner).equals(expected),409,"ACCOUNT_CHANGED","로그인 계정이 변경됐습니다. 다시 확인해 주세요.");
    require(!jdbc.queryForList("SELECT id FROM app_member WHERE id=? AND status='ACTIVE'"+(lock?" FOR UPDATE":""),owner).isEmpty(),401,"AUTHENTICATION_REQUIRED","다시 로그인해 주세요.");
  }
  private ApplicationProfileView read(long owner) {
    var rows=jdbc.query("SELECT revision,rows_enc,updated_at FROM application_profile WHERE member_id=?",
        (r,n)->new ApplicationProfileView(String.valueOf(owner),r.getLong("revision"),
            json.readValue(cipher.decrypt(r.getString("rows_enc")),new TypeReference<List<ApplicationProfileInput.Row>>(){}),r.getTimestamp("updated_at").toInstant()),owner);
    return rows.isEmpty()?new ApplicationProfileView(String.valueOf(owner),0,List.of(),null):rows.getFirst();
  }
  @Transactional(readOnly=true)
  public ApplicationProfileView get(long owner,String expected) { owner(owner,expected,false);return read(owner); }

  private void validate(ApplicationProfileInput input) {
    require(input.rows().stream().map(ApplicationProfileInput.Row::id).distinct().count()==input.rows().size(),400,"DUPLICATE_PROFILE_ROW","이력 행 ID가 중복됐습니다.");
    require(json.writeValueAsBytes(input.rows()).length<=250000,413,"PROFILE_TOO_LARGE","이력 전체 분량이 너무 큽니다.");
    for(var section:ApplicationProfileSchema.SECTIONS)
      require(input.rows().stream().filter(r->r.kind()==section.kind()).count()<=section.maxRows(),400,"PROFILE_ROW_LIMIT","같은 종류의 이력이 너무 많습니다.");
    for(var row:input.rows()) {
      var section=ApplicationProfileSchema.section(row.kind());
      for(var entry:row.values().entrySet()) {
        var field=section.fields().stream().filter(f->f.key().equals(entry.getKey())).findFirst()
            .orElseThrow(()->new Failure(400,"UNKNOWN_PROFILE_FIELD","이 이력 종류에서 지원하지 않는 항목입니다."));
        String value=entry.getValue();
        require(value.length()<=field.maxLength(),400,"PROFILE_VALUE_TOO_LONG",field.label()+" 분량이 너무 깁니다.");
        if(value.isEmpty())continue;
        try {
          if(field.type().equals("date")) { require(value.matches("\\d{4}-\\d{2}-\\d{2}"),400,"PROFILE_DATE_INVALID","날짜 형식을 확인해 주세요.");LocalDate.parse(value); }
          if(field.type().equals("month")) { require(value.matches("\\d{4}-\\d{2}"),400,"PROFILE_DATE_INVALID","연월 형식을 확인해 주세요.");YearMonth.parse(value); }
          if(field.type().equals("url")) {var uri=URI.create(value);require(uri.getScheme()!=null && Set.of("http","https").contains(uri.getScheme()) && uri.getHost()!=null && uri.getUserInfo()==null,400,"PROFILE_URL_INVALID","올바른 웹 주소를 입력해 주세요.");}
        } catch(DateTimeException | IllegalArgumentException e) { throw new Failure(400,"PROFILE_VALUE_INVALID",field.label()+" 형식을 확인해 주세요."); }
      }
      String start=row.values().get("startMonth"),end=row.values().get("endMonth");
      require(start==null || start.isEmpty() || end==null || end.isEmpty() || start.compareTo(end)<=0,400,"PROFILE_PERIOD_INVALID","종료 연월은 시작 연월보다 빠를 수 없습니다.");
      String startDate=row.values().get("startDate"),endDate=row.values().get("endDate");
      require(startDate==null || startDate.isEmpty() || endDate==null || endDate.isEmpty() || startDate.compareTo(endDate)<=0,400,"PROFILE_PERIOD_INVALID","종료일은 시작일보다 빠를 수 없습니다.");
      require(startDate==null || startDate.isEmpty() || start==null || start.isEmpty() || startDate.startsWith(start+"-"),400,"PROFILE_PERIOD_INVALID","시작일과 시작 연월이 다릅니다.");
      require(endDate==null || endDate.isEmpty() || end==null || end.isEmpty() || endDate.startsWith(end+"-"),400,"PROFILE_PERIOD_INVALID","종료일과 종료 연월이 다릅니다.");
      String enlistment=row.values().get("militaryStartDate"),discharge=row.values().get("militaryEndDate");
      require(enlistment==null || enlistment.isEmpty() || discharge==null || discharge.isEmpty() || enlistment.compareTo(discharge)<=0,
          400,"PROFILE_PERIOD_INVALID","전역일은 입대일보다 빠를 수 없습니다.");
    }
  }
  public ApplicationProfileView save(long owner,ApplicationProfileInput input) {
    owner(owner,input.expectedOwnerId(),true);validate(input);
    var before=read(owner);
    require(before.revision()==input.revision(),409,"PROFILE_REVISION_CONFLICT","다른 창에서 변경됐습니다. 작성 내용을 보관하고 최신 저장본을 확인해 주세요.");
    if(before.rows().equals(input.rows()))return before;
    var now=Timestamp.from(clock.instant());String payload=cipher.encrypt(json.writeValueAsString(input.rows()));
    if(before.revision()==0) jdbc.update("INSERT INTO application_profile(member_id,revision,rows_enc,updated_at) VALUES(?,1,?,?)",owner,payload,now);
    else jdbc.update("UPDATE application_profile SET rows_enc=?,revision=revision+1,updated_at=? WHERE member_id=?",payload,now,owner);
    return read(owner);
  }
}
