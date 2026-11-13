package com.jobis.api.coverletter;

import static org.assertj.core.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.common.privacy.PersonalDataCipher;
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
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:cover-letter;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
    "spring.jpa.hibernate.ddl-auto=none", "spring.sql.init.mode=always",
    "spring.sql.init.schema-locations=classpath:experience-test-schema.sql,classpath:cover-letter-test-schema.sql"
})
@AutoConfigureMockMvc
class CoverLetterIntegrationTest {
  @Autowired MockMvc mvc;
  @Autowired JdbcTemplate jdbc;
  @Autowired ObjectMapper json;
  @Autowired PersonalDataCipher cipher;
  @BeforeEach void setup() {
    jdbc.update("DELETE FROM cover_letter");
    jdbc.update("DELETE FROM app_member");
    for (long id : new long[]{1,2}) jdbc.update("INSERT INTO app_member(id,email,nickname,role,status,terms_agreed_at,privacy_agreed_at,created_at,updated_at) VALUES(?,?,?,'USER','ACTIVE',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)", id, id+"@example.test", "검증"+id);
  }
  RequestPostProcessor owner(long id) { return authentication(new UsernamePasswordAuthenticationToken(new AuthenticatedMember(id,id+"@example.test","검증"+id,"USER"),null,List.of())); }
  Map<String,Object> input() {
    var m = new LinkedHashMap<String,Object>();
    m.put("id",UUID.randomUUID().toString()); m.put("expectedOwnerId","1"); m.put("revision",0);
    m.put("title","원문 보존 시험"); m.put("jobPostingId","source:123"); m.put("positionId","job:2");
    m.put("items",List.of(Map.of("id",UUID.randomUUID().toString(),"question","문항 1","answer","  앞 공백\r\n한글 😀 é\t\n뒤 공백  ","maxLength",0)));
    return m;
  }
  ResultActions create(Map<String,Object> input, long owner) throws Exception { return mvc.perform(post("/api/v1/cover-letters").with(owner(owner)).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(input))); }
  ResultActions update(Map<String,Object> input, long owner) throws Exception { return mvc.perform(patch("/api/v1/cover-letters/"+input.get("id")).with(owner(owner)).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(input))); }
  JsonNode body(ResultActions r) throws Exception { return json.readTree(r.andReturn().getResponse().getContentAsByteArray()); }

  @Test void preservesExactAnswerAcrossSaveAndFreshRead() throws Exception {
    var m=input(); var saved=body(create(m,1).andExpect(status().isCreated()));
    var read=body(mvc.perform(get("/api/v1/cover-letters/"+m.get("id")).with(owner(1))).andExpect(status().isOk()).andExpect(header().string("Cache-Control","private, no-store")));
    assertThat(read.path("items")).isEqualTo(json.valueToTree(m.get("items")));
    assertThat(saved).isEqualTo(read);
    mvc.perform(get("/api/v1/cover-letters").with(owner(1))).andExpect(jsonPath("$[0].itemCount").value(1)).andExpect(jsonPath("$[0].items").doesNotExist());
  }
  @Test void createRetryIsIdempotentButNeverOverwrites() throws Exception {
    var m=input(); create(m,1).andExpect(status().isCreated()); create(m,1).andExpect(status().isCreated());
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM cover_letter",Integer.class)).isEqualTo(1);
    m.put("title","다른 요청"); create(m,1).andExpect(status().isConflict());
  }
  @Test void rejectsOtherOwnerAndDoesNotRevealContent() throws Exception {
    var m=input(); create(m,1).andExpect(status().isCreated());
    mvc.perform(get("/api/v1/cover-letters/"+m.get("id")).with(owner(2))).andExpect(status().isNotFound());
    mvc.perform(get("/api/v1/cover-letters").with(owner(2))).andExpect(content().json("[]"));
    m.put("expectedOwnerId","2"); update(m,2).andExpect(status().isNotFound()); create(m,2).andExpect(status().isNotFound());
  }
  @Test void accountChangeRejectsWritesBeforeCreatingRows() throws Exception {
    var m=input(); create(m,2).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("ACCOUNT_CHANGED"));
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM cover_letter",Integer.class)).isZero();
  }
  @Test void staleRevisionCannotOverwriteOrDelete() throws Exception {
    var m=input(); create(m,1); m.put("title","먼저 저장"); update(m,1).andExpect(jsonPath("$.revision").value(1));
    m.put("title","오래된 창"); update(m,1).andExpect(status().isConflict());
    mvc.perform(delete("/api/v1/cover-letters/"+m.get("id")+"?revision=0&expectedOwnerId=1").with(owner(1)).with(csrf())).andExpect(status().isConflict());
    mvc.perform(get("/api/v1/cover-letters/"+m.get("id")).with(owner(1))).andExpect(jsonPath("$.title").value("먼저 저장"));
  }
  @Test void concurrentUpdatesHaveOneWinner() throws Exception {
    var m=input(); create(m,1); var n=new LinkedHashMap<>(m); m.put("title","창1"); n.put("title","창2");
    try(var pool=Executors.newVirtualThreadPerTaskExecutor()) {
      var start=new CountDownLatch(1);
      var first=pool.submit(()->{start.await();return update(m,1).andReturn().getResponse().getStatus();});
      var second=pool.submit(()->{start.await();return update(n,1).andReturn().getResponse().getStatus();});
      start.countDown(); assertThat(List.of(first.get(10,TimeUnit.SECONDS),second.get(10,TimeUnit.SECONDS))).containsExactlyInAnyOrder(200,409);
    }
  }
  @Test void deletionHidesFromListAndCannotResurrectWithCreate() throws Exception {
    var m=input(); create(m,1);
    mvc.perform(delete("/api/v1/cover-letters/"+m.get("id")+"?revision=0&expectedOwnerId=1").with(owner(1)).with(csrf())).andExpect(status().isNoContent());
    mvc.perform(get("/api/v1/cover-letters").with(owner(1))).andExpect(content().json("[]"));
    create(m,1).andExpect(status().isNotFound()); update(m,1).andExpect(status().isNotFound());
    assertThat(cipher.decrypt(jdbc.queryForObject("SELECT items_enc FROM cover_letter WHERE id=?",String.class,m.get("id")))).isEqualTo("[]");
  }
  /** 문항·답변은 DB에 암호문으로만 남고, 수정하면 다시 잠근다 (ADR-0165). */
  @Test void storedItemsAreEncryptedAndReencryptedOnUpdate() throws Exception {
    var m=input(); create(m,1).andExpect(status().isCreated());
    String first=jdbc.queryForObject("SELECT items_enc FROM cover_letter WHERE id=?",String.class,m.get("id"));
    assertThat(first).startsWith(cipher.currentCipherPrefix()).doesNotContain("문항 1").doesNotContain("한글");
    assertThat(json.readTree(cipher.decrypt(first))).isEqualTo(json.valueToTree(m.get("items")));
    m.put("items",List.of(Map.of("id",UUID.randomUUID().toString(),"question","바꾼 문항","answer","바꾼 답변","maxLength",0)));
    update(m,1).andExpect(status().isOk());
    String second=jdbc.queryForObject("SELECT items_enc FROM cover_letter WHERE id=?",String.class,m.get("id"));
    assertThat(second).startsWith(cipher.currentCipherPrefix()).isNotEqualTo(first).doesNotContain("바꾼 답변");
    assertThat(json.readTree(cipher.decrypt(second))).isEqualTo(json.valueToTree(m.get("items")));
    mvc.perform(get("/api/v1/cover-letters/"+m.get("id")).with(owner(1))).andExpect(jsonPath("$.items[0].answer").value("바꾼 답변"));
  }
  @Test void validatesDuplicateIdsNullItemsAndOversize() throws Exception {
    var m=input(); var item=((List<?>)m.get("items")).getFirst(); m.put("items",List.of(item,item)); create(m,1).andExpect(status().isBadRequest());
    m.put("items",Arrays.asList((Object)null)); create(m,1).andExpect(status().isBadRequest());
    m.put("items",List.of(Map.of("id",UUID.randomUUID(),"question","q","answer","a".repeat(50001),"maxLength",0))); create(m,1).andExpect(status().isBadRequest());
    m=input(); m.put("jobPostingId",null); create(m,1).andExpect(status().isBadRequest());
  }
  @Test void blankDraftIsAllowedWithoutInventingAnAnswer() throws Exception {
    var m=input(); m.put("items",List.of(Map.of("id",UUID.randomUUID(),"question","","answer","","maxLength",0)));
    create(m,1).andExpect(status().isCreated()).andExpect(jsonPath("$.items[0].answer").value(""));
  }
  @Test void authenticationCsrfAndInactiveAccountAreRequired() throws Exception {
    mvc.perform(get("/api/v1/cover-letters")).andExpect(status().isUnauthorized());
    mvc.perform(post("/api/v1/cover-letters").with(owner(1)).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(input()))).andExpect(status().isForbidden());
    jdbc.update("UPDATE app_member SET status='WITHDRAWN' WHERE id=1");
    create(input(),1).andExpect(status().isUnauthorized());
  }
}
