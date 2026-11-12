package com.jobis.api.applicationprofile;

import static org.assertj.core.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import com.jobis.api.auth.web.AuthenticatedMember;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.web.servlet.*;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest(properties={"spring.datasource.url=jdbc:h2:mem:application-profile;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
    "spring.jpa.hibernate.ddl-auto=none","spring.sql.init.mode=always",
    "spring.sql.init.schema-locations=classpath:experience-test-schema.sql,classpath:application-profile-test-schema.sql"})
@AutoConfigureMockMvc
class ApplicationProfileIntegrationTest {
  @Autowired MockMvc mvc;@Autowired JdbcTemplate jdbc;@Autowired ObjectMapper json;
  // 이력은 DB에 암호문으로 저장한다 (ADR-0159).
  @Autowired com.jobis.api.common.privacy.PersonalDataCipher cipher;
  @BeforeEach void setup() {
    jdbc.update("DELETE FROM application_profile");jdbc.update("DELETE FROM app_member");
    for(long id:new long[]{1,2})jdbc.update("INSERT INTO app_member(id,email,nickname,role,status,terms_agreed_at,privacy_agreed_at,created_at,updated_at) VALUES(?,?,?,'USER','ACTIVE',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",id,id+"@example.test","합성"+id);
  }
  RequestPostProcessor owner(long id) {return authentication(new UsernamePasswordAuthenticationToken(new AuthenticatedMember(id,id+"@example.test","합성","USER"),null,List.of()));}
  Map<String,Object> row(String kind,Map<String,String> values) {return Map.of("id",UUID.randomUUID().toString(),"kind",kind,"title","검증 이력","values",values);}
  Map<String,Object> input(List<?> rows) {return new HashMap<>(Map.of("expectedOwnerId","1","revision",0,"rows",rows));}
  ResultActions save(Map<String,Object> input,long member) throws Exception {return mvc.perform(put("/api/v1/application-profile").with(owner(member)).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(input)));}
  ResultActions read(long member) throws Exception {return mvc.perform(get("/api/v1/application-profile?expectedOwnerId="+member).with(owner(member)));}

  @Test void preservesRepeatedRowsAndExactTextAcrossFreshReadAndReorder() throws Exception {
    var first=row("EDUCATION",Map.of("school","  합성학교 😀  ","major","전공 A"));
    var second=row("EDUCATION",Map.of("school","합성학교 2","major","전공 B"));
    var work=row("EMPLOYMENT",Map.of("company","합성기업","duties","  줄1\r\n줄2\t  "));
    var rows=List.of(first,second,work);var m=input(rows);
    save(m,1).andExpect(status().isOk()).andExpect(jsonPath("$.revision").value(1));
    var fetched=json.readTree(read(1).andExpect(status().isOk()).andExpect(header().string("Cache-Control","private, no-store")).andReturn().getResponse().getContentAsByteArray());
    assertThat(fetched.get("rows")).isEqualTo(json.valueToTree(rows));
    m.put("revision",1);m.put("rows",List.of(second,first,work));
    save(m,1).andExpect(status().isOk()).andExpect(jsonPath("$.rows[0].id").value(second.get("id"))).andExpect(jsonPath("$.revision").value(2));
  }
  @Test void storedProfileIsEncryptedAndReencryptedOnEveryChange() throws Exception {
    var rows=List.of(row("PERSONAL",Map.of("fullName","합성비밀이름","birthDate","1999-01-02","address","합성비밀주소")));
    var m=input(rows);save(m,1).andExpect(status().isOk()).andExpect(jsonPath("$.revision").value(1));
    String first=jdbc.queryForObject("SELECT rows_enc FROM application_profile WHERE member_id=1",String.class);
    assertThat(first).startsWith("v1:").doesNotContain("합성비밀이름").doesNotContain("1999-01-02").doesNotContain("합성비밀주소").doesNotContain("PERSONAL");
    assertThat(json.readTree(cipher.decrypt(first))).isEqualTo(json.valueToTree(rows));
    assertThat(json.readTree(read(1).andReturn().getResponse().getContentAsByteArray()).get("rows")).isEqualTo(json.valueToTree(rows));
    var changed=List.of(row("PERSONAL",Map.of("fullName","합성비밀이름","address","바뀐주소")));
    m.put("revision",1);m.put("rows",changed);save(m,1).andExpect(status().isOk()).andExpect(jsonPath("$.revision").value(2));
    String second=jdbc.queryForObject("SELECT rows_enc FROM application_profile WHERE member_id=1",String.class);
    assertThat(second).startsWith("v1:").isNotEqualTo(first).doesNotContain("바뀐주소");
    assertThat(json.readTree(cipher.decrypt(second))).isEqualTo(json.valueToTree(changed));
  }
  @Test void preferredLocationIsDistinctFromHomeAddressAndKeepsOriginalText() throws Exception {
    var rows=List.of(row("PERSONAL",Map.of("address","합성 거주지","preferredLocation","  대전 또는 부산  ")));
    save(input(rows),1).andExpect(status().isOk());
    assertThat(json.readTree(read(1).andReturn().getResponse().getContentAsByteArray()).get("rows")).isEqualTo(json.valueToTree(rows));
    mvc.perform(get("/api/v1/application-profile/schema").with(owner(1))).andExpect(status().isOk())
        .andExpect(jsonPath("$[0].fields[?(@.key=='preferredLocation')].label").value("희망 근무지"));
  }
  @Test void additionalPersonalFactsPreserveAllExistingRowsAndRequireExplicitValues() throws Exception {
    var personal=new LinkedHashMap<>(row("PERSONAL",Map.of("fullName","  합성 사용자  ","address","기존 주소")));
    var rows=new ArrayList<Map<String,Object>>();rows.add(personal);
    for(int i=0;i<10;i++)rows.add(row("EDUCATION",Map.of("school","기존 학교 "+i)));
    var request=input(rows);save(request,1).andExpect(status().isOk());
    var before=json.readTree(read(1).andReturn().getResponse().getContentAsByteArray());
    assertThat(before.path("rows").get(0).path("values").has("gender")).isFalse();
    var values=new LinkedHashMap<String,String>();
    values.put("fullName","  합성 사용자  ");values.put("address","기존 주소");
    for(var field:ApplicationProfileSchema.section(ApplicationProfileSchema.Kind.PERSONAL).fields())
      values.putIfAbsent(field.key(),field.type().equals("date")?"2026-01-01":"합성 "+field.key());
    values.put("militaryStartDate","2020-03-02");values.put("militaryEndDate","2021-09-01");
    values.put("expectedSalary","  3500  ");personal.put("values",values);request.put("revision",1);
    save(request,1).andExpect(status().isOk()).andExpect(jsonPath("$.revision").value(2));
    var after=json.readTree(read(1).andReturn().getResponse().getContentAsByteArray());
    assertThat(after.path("rows")).isEqualTo(json.valueToTree(rows));
    assertThat(after.path("rows").size()).isEqualTo(11);
    for(int i=1;i<11;i++)assertThat(after.path("rows").get(i)).isEqualTo(before.path("rows").get(i));
    assertThat(after.path("rows").get(0).path("id")).isEqualTo(before.path("rows").get(0).path("id"));
    mvc.perform(get("/api/v1/application-profile/schema").with(owner(1))).andExpect(status().isOk())
        .andExpect(jsonPath("$[0].fields[?(@.key=='militaryRole')].label").value("병과"));
    assertThat(after.path("rows").get(0).path("values").path("militaryRole").asText()).isEqualTo("합성 militaryRole");
    request.put("revision",2);save(request,1).andExpect(status().isOk()).andExpect(jsonPath("$.revision").value(2));
    for(var invalid:List.of(Map.of("militaryStartDate","2025-02-29"),Map.of("availableDate","내일부터"),
        Map.of("militaryStartDate","2026-01-02","militaryEndDate","2026-01-01"),Map.of("arbitraryPrivateKey","허용하지 않음"))){
      var bad=input(List.of(row("PERSONAL",invalid)));bad.put("revision",2);save(bad,1).andExpect(status().isBadRequest());
    }
    assertThat(json.readTree(read(1).andReturn().getResponse().getContentAsByteArray())).isEqualTo(after);
  }
  @Test void preservesSchoolChoicesAndExactCareerDatesWithoutInventingDay() throws Exception {
    var rows=List.of(row("EDUCATION",Map.of("schoolLocation","대전","campusType","본교","entranceType","입학","startMonth","2020-03")),
      row("EMPLOYMENT",Map.of("workingStatus","퇴사","startDate","2024-03-15","endDate","2025-02-28","retirementReason","합성 기록")));
    save(input(rows),1).andExpect(status().isOk());
    var fetched=json.readTree(read(1).andReturn().getResponse().getContentAsByteArray());
    assertThat(fetched.get("rows")).isEqualTo(json.valueToTree(rows));
    save(input(List.of(row("EMPLOYMENT",Map.of("startDate","2024-03")))),1).andExpect(status().isBadRequest());
    save(input(List.of(row("EMPLOYMENT",Map.of("startDate","2024-03-15","endDate","2024-03-14")))),1).andExpect(status().isBadRequest());
    save(input(List.of(row("EMPLOYMENT",Map.of("startDate","2024-03-15","startMonth","2024-02")))),1).andExpect(status().isBadRequest());
  }
  @Test void ownerAndSessionChangesCannotReadOrWriteOtherProfile() throws Exception {
    var m=input(List.of(row("PERSONAL",Map.of("fullName","합성 사용자"))));save(m,1).andExpect(status().isOk());
    read(2).andExpect(status().isOk()).andExpect(jsonPath("$.rows.length()").value(0));
    save(m,2).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("ACCOUNT_CHANGED"));
    mvc.perform(get("/api/v1/application-profile?expectedOwnerId=2").with(owner(1))).andExpect(status().isConflict());
    mvc.perform(get("/api/v1/application-profile?expectedOwnerId=1")).andExpect(status().isUnauthorized());
    mvc.perform(put("/api/v1/application-profile").with(owner(1)).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(m))).andExpect(status().isForbidden());
  }
  @Test void preservesAcademicDetailsWithoutReplacingRepeatedEducation() throws Exception {
    var rows=List.of(row("EDUCATION",Map.of("school","첫 학교","major","컴퓨터","dayOrNight","주간","majorType","주전공","majorCategory","공학계열","majorGpa","3.80","majorGpaScale","4.5","majorRank","3","majorClassSize","80")),
      row("EDUCATION",Map.of("school","두번째 학교","gpa","3.9","gpaScale","4.3")));
    save(input(rows),1).andExpect(status().isOk());
    assertThat(json.readTree(read(1).andReturn().getResponse().getContentAsByteArray()).get("rows")).isEqualTo(json.valueToTree(rows));
  }
  @Test void academicDatesAreOptionalExactAndConsistentWithMonths() throws Exception {
    var rows=List.of(row("EDUCATION",Map.of("school","연월만 아는 학교","startMonth","2020-03")),
      row("EDUCATION",Map.of("school","날짜를 아는 학교","startMonth","2020-03","startDate","2020-03-02","endMonth","2024-02","endDate","2024-02-29")));
    save(input(rows),1).andExpect(status().isOk());
    assertThat(json.readTree(read(1).andReturn().getResponse().getContentAsByteArray()).get("rows")).isEqualTo(json.valueToTree(rows));
    for(var values:List.of(Map.of("startDate","2020-03"),Map.of("startDate","2025-02-29"),Map.of("startDate","2024-03-02","endDate","2024-03-01"),Map.of("startDate","2020-03-02","startMonth","2020-04"),Map.of("endDate","2024-02-29","endMonth","2024-03"))){
      var request=input(List.of(row("EDUCATION",values)));request.put("revision",1);save(request,1).andExpect(status().isBadRequest());
    }
    assertThat(json.readTree(read(1).andReturn().getResponse().getContentAsByteArray()).get("rows")).isEqualTo(json.valueToTree(rows));
  }
  @Test void graduateAdvisorAndLaboratoryKeepTheirOwnExactValues() throws Exception {
    var rows=List.of(row("EDUCATION",Map.of("degree","석사","major","연구 전공","advisor","  연구용 지도교수  ","laboratory","연구용 분석실")),row("EDUCATION",Map.of("degree","학사","major","기존 전공")));
    save(input(rows),1).andExpect(status().isOk());
    assertThat(json.readTree(read(1).andReturn().getResponse().getContentAsByteArray()).get("rows")).isEqualTo(json.valueToTree(rows));
    var unchanged=input(rows);unchanged.put("revision",1);save(unchanged,1).andExpect(jsonPath("$.revision").value(1));
  }
  @Test void noChangePreservesVersionAndStaleSaveCannotResurrectRemovedRows() throws Exception {
    var m=input(List.of(row("PERSONAL",Map.of("fullName","합성"))));save(m,1);m.put("revision",1);
    save(m,1).andExpect(jsonPath("$.revision").value(1));
    var empty=input(List.of());empty.put("revision",1);save(empty,1).andExpect(jsonPath("$.revision").value(2));
    save(m,1).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("PROFILE_REVISION_CONFLICT"));
    assertThat(cipher.decrypt(jdbc.queryForObject("SELECT rows_enc FROM application_profile WHERE member_id=1",String.class))).isEqualTo("[]");
  }
  @Test void concurrentFirstWritesHaveOneWinner() throws Exception {
    var a=input(List.of(row("PERSONAL",Map.of("fullName","창1"))));
    var b=input(List.of(row("PERSONAL",Map.of("fullName","창2"))));
    try(var pool=Executors.newVirtualThreadPerTaskExecutor()) {
      var start=new CountDownLatch(1);
      var x=pool.submit(()->{start.await();return save(a,1).andReturn().getResponse().getStatus();});
      var y=pool.submit(()->{start.await();return save(b,1).andReturn().getResponse().getStatus();});
      start.countDown();assertThat(List.of(x.get(10,TimeUnit.SECONDS),y.get(10,TimeUnit.SECONDS))).containsExactlyInAnyOrder(200,409);
    }
  }
  @Test void rejectsUnknownFieldsAndWrongKindsWithoutKeepingThem() throws Exception {
    for(var m:List.of(input(List.of(row("PERSONAL",Map.of("password","never-store")))),input(List.of(row("EDUCATION",Map.of("company","wrong-kind")))),input(List.of(row("UNSUPPORTED",Map.of())))))save(m,1).andExpect(status().isBadRequest());
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM application_profile",Integer.class)).isZero();
  }
  @Test void validatesDuplicatesSinglePersonalRowNullsAndLimits() throws Exception {
    var r=row("EDUCATION",Map.of());save(input(List.of(r,r)),1).andExpect(status().isBadRequest());
    save(input(List.of(row("PERSONAL",Map.of()),row("PERSONAL",Map.of()))),1).andExpect(status().isBadRequest());
    save(input(Arrays.asList((Object)null)),1).andExpect(status().isBadRequest());
    save(input(List.of(row("EDUCATION",Map.of("school","a".repeat(301))))),1).andExpect(status().isBadRequest());
    var nullValue=new HashMap<String,String>();nullValue.put("fullName",null);
    save(input(List.of(row("PERSONAL",nullValue))),1).andExpect(status().isBadRequest());
  }
  @Test void validatesDatesPeriodsAndLinksButAllowsIncompleteDraft() throws Exception {
    for(var r:List.of(row("PERSONAL",Map.of("birthDate","2025-02-29")),row("EMPLOYMENT",Map.of("startMonth","2026-13")),
        row("EMPLOYMENT",Map.of("startMonth","2026-02","endMonth","2025-01")),row("LINK",Map.of("url","javascript:alert(1)")),row("LINK",Map.of("url","relative/path")),row("LINK",Map.of("url","https://user:pass@example.test"))))
      save(input(List.of(r)),1).andExpect(status().isBadRequest());
    save(input(List.of(row("EDUCATION",Map.of("school","","endMonth","")))) ,1).andExpect(status().isOk());
  }
  @Test void schemaOnlyExposesSupportedKeysAndInactiveOwnerCannotSave() throws Exception {
    mvc.perform(get("/api/v1/application-profile/schema").with(owner(1))).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(9));
    jdbc.update("UPDATE app_member SET status='WITHDRAWN' WHERE id=1");
    save(input(List.of()),1).andExpect(status().isUnauthorized());read(1).andExpect(status().isUnauthorized());
  }
}
