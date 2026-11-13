package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import com.jobis.api.auth.web.AuthenticatedMember;
import java.util.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.*;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest(properties={"spring.datasource.url=jdbc:h2:mem:material-preview;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
    "spring.jpa.hibernate.ddl-auto=none","spring.sql.init.mode=always",
    "spring.sql.init.schema-locations=classpath:experience-test-schema.sql,classpath:career-material-test-schema.sql,classpath:cover-letter-test-schema.sql,classpath:application-profile-test-schema.sql"})
@AutoConfigureMockMvc
class MaterialPreviewIntegrationTest {
  @Autowired MockMvc mvc; @Autowired JdbcTemplate jdbc; @Autowired ObjectMapper json;
  // 이력은 DB에 암호문으로 저장한다 (ADR-0159). 테스트가 직접 넣을 때도 같은 방식으로 잠근다.
  @Autowired com.jobis.api.common.privacy.PersonalDataCipher cipher;
  @MockitoBean FormWorkspaceGateway gateway;
  String document,answer,material,file;
  @BeforeEach void setup() {
    for(String table:List.of("career_material_file","career_material","attachment_file","cover_letter","application_profile","app_member")) jdbc.update("DELETE FROM "+table);
    for(long id:new long[]{1,2}) jdbc.update("INSERT INTO app_member(id,email,nickname,role,status,terms_agreed_at,privacy_agreed_at,created_at,updated_at) VALUES(?,?,?,'USER','ACTIVE',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",id,id+"@example.test","검증"+id);
    document=UUID.randomUUID().toString();answer=UUID.randomUUID().toString();material=UUID.randomUUID().toString();file=UUID.randomUUID().toString();
    var items=List.of(Map.of("id",answer,"question","질문","answer","  한글\r\n원문 😀  ","maxLength",0));
    jdbc.update("INSERT INTO cover_letter(id,member_id,title,posting_ref,position_ref,items_enc,item_count,revision,created_at,updated_at) VALUES(?,1,'초안','p','j',?,1,2,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",document,cipher.encrypt(json.writeValueAsString(items)));
    jdbc.update("INSERT INTO attachment_file(id,member_id,file_type,display_name,storage_key,mime_type,size_bytes,content_hash,created_at,updated_at,revision,upload_status) VALUES(?,1,'PROOF','proof.pdf','not-returned','application/pdf',3,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,0,'READY')",file,"a".repeat(64));
    jdbc.update("INSERT INTO career_material(id,member_id,category,title,is_primary,current_file_id,revision,created_at,updated_at) VALUES(?,1,'TRANSCRIPT','성적증명서',false,?,3,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",material,file);
    jdbc.update("INSERT INTO career_material_file(member_id,material_id,file_id,version_number) VALUES(1,?,?,1)",material,file);
    when(gateway.materialTarget("p","j")).thenReturn(Map.of("sourcePosting","p","sourcePosition","j","applicationUrl","https://careers.example.com/apply","title","공고","positionName","직무"));
  }
  RequestPostProcessor owner(long id) { return authentication(new UsernamePasswordAuthenticationToken(new AuthenticatedMember(id,id+"@example.test","검증","USER"),null,List.of())); }
  Map<String,Object> input() { return Map.of("expectedOwnerId","1","postingId","p","positionId","j","answers",List.of(Map.of("documentId",document,"itemId",answer,"revision",2)),"files",List.of(Map.of("materialId",material,"fileId",file,"revision",3))); }
  ResultActions preview(Map<String,Object> input,long owner) throws Exception { return mvc.perform(post("/api/v1/automation-material-previews").with(owner(owner)).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(input))); }
  @Test void resolvesCentralOriginalsAndNeverClaimsInputPermission() throws Exception {
    var response=preview(input(),1).andExpect(status().isOk()).andExpect(jsonPath("$.inputAuthorized").value(false)).andExpect(jsonPath("$.submissionAuthorized").value(false))
        .andExpect(jsonPath("$.materials[0].text").value("  한글\r\n원문 😀  ")).andExpect(jsonPath("$.materials[1].purpose").value("TRANSCRIPT"))
        .andExpect(jsonPath("$.materials[1].file.sha256").value("a".repeat(64))).andReturn().getResponse().getContentAsString();
    assertThat(response).doesNotContain("storage_key","not-returned","credential");
    assertThat(json.readTree(response).path("previewHash").asText()).hasSize(64);
  }
  @Test void staleAnswerFileRevisionAndDeletionInvalidateSelection() throws Exception {
    jdbc.update("UPDATE cover_letter SET revision=3 WHERE id=?",document);
    preview(input(),1).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("MATERIAL_REVISION_CHANGED"));
    jdbc.update("UPDATE cover_letter SET revision=2 WHERE id=?",document);jdbc.update("UPDATE career_material SET revision=4 WHERE id=?",material);
    preview(input(),1).andExpect(status().isConflict());
    jdbc.update("UPDATE career_material SET revision=3,deleted_at=CURRENT_TIMESTAMP WHERE id=?",material);
    preview(input(),1).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("MATERIAL_DELETED"));
  }
  @Test void anotherCompanyOrPositionAnswerCannotBeReusedSilently() throws Exception {
    jdbc.update("UPDATE cover_letter SET position_ref='another-job' WHERE id=?",document);
    preview(input(),1).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.code").value("ANSWER_TARGET_MISMATCH"));
  }
  @Test void ownerAndAccountChangeAreCheckedAgain() throws Exception {
    preview(input(),2).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("ACCOUNT_CHANGED"));
    var m=new HashMap<>(input());m.put("expectedOwnerId","2"); preview(m,2).andExpect(status().isNotFound());
  }
  @Test void unspecifiedPurposeRequiresReviewDespiteCorrectPdfMetadata() throws Exception {
    jdbc.update("UPDATE career_material SET category='OTHER' WHERE id=?",material);
    preview(input(),1).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("needs_review")).andExpect(jsonPath("$.issues[0].code").value("FILE_PURPOSE_UNCONFIRMED"));
  }
  @Test void explicitLanguagePurposeReachesPreviewWithoutGuessingFromTitle() throws Exception {
    jdbc.update("UPDATE career_material SET category='LANGUAGE_TEST',title='합성 증빙' WHERE id=?",material);
    preview(input(),1).andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("ready_for_field_review"))
        .andExpect(jsonPath("$.issues").isEmpty())
        .andExpect(jsonPath("$.materials[1].purpose").value("LANGUAGE_TEST"))
        .andExpect(jsonPath("$.materials[1].file.id").value(file))
        .andExpect(jsonPath("$.materials[1].file.sha256").value("a".repeat(64)))
        .andExpect(jsonPath("$.inputAuthorized").value(false));
    jdbc.update("UPDATE career_material SET category='OTHER',title='어학 성적표' WHERE id=?",material);
    preview(input(),1).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("needs_review"))
        .andExpect(jsonPath("$.issues[0].code").value("FILE_PURPOSE_UNCONFIRMED"));
  }
  @Test void catalogHasNoAnswerBodyAndChecksExpectedAccount() throws Exception {
    mvc.perform(get("/api/v1/automation-material-previews/catalog?expectedOwnerId=1").with(owner(1)))
        .andExpect(status().isOk()).andExpect(jsonPath("$.documents[0].items").doesNotExist())
        .andExpect(jsonPath("$.files[0].title").value("성적증명서"));
    mvc.perform(get("/api/v1/automation-material-previews/catalog?expectedOwnerId=2").with(owner(1)))
        .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("ACCOUNT_CHANGED"));
  }
  @Test void newPersonalFactsResolveFromStoredRevisionWithoutChangingFiles() throws Exception {
    String row=UUID.randomUUID().toString();
    var rows=List.of(Map.of("id",row,"kind","PERSONAL","title","합성 기본정보","values",Map.of("gender","남","expectedSalary","  3500  ")));
    jdbc.update("INSERT INTO application_profile(member_id,revision,rows_enc,updated_at) VALUES(1,7,?,CURRENT_TIMESTAMP)",cipher.encrypt(json.writeValueAsString(rows)));
    var request=new HashMap<>(input());request.put("profile",List.of(Map.of("rowId",row,"fieldKey","gender","revision",7),Map.of("rowId",row,"fieldKey","expectedSalary","revision",7)));
    preview(request,1).andExpect(status().isOk()).andExpect(jsonPath("$.materials[0].text").value("남"))
        .andExpect(jsonPath("$.materials[1].text").value("  3500  ")).andExpect(jsonPath("$.materials[1].label").value("기본정보 · 합성 기본정보 · 희망연봉 (만원)"))
        .andExpect(jsonPath("$.materials[3].file.id").value(file)).andExpect(jsonPath("$.materials[3].file.sha256").value("a".repeat(64)));
    assertThat(jdbc.queryForObject("SELECT revision FROM application_profile WHERE member_id=1",Long.class)).isEqualTo(7L);
    jdbc.update("UPDATE application_profile SET revision=8 WHERE member_id=1");
    preview(request,1).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("MATERIAL_REVISION_CHANGED"));
  }
  @Test void selectionUsesOneCombinedTextBudgetAndNeverDropsExcessReferences() throws Exception {
    var rows=new ArrayList<Map<String,Object>>();var refs=new ArrayList<Map<String,Object>>();
    // 최대 20개 학력 행에서 서로 다른 8개 항목씩: 160개 후보 계약의 경계.
    var keys=List.of("school","major","degree","graduationStatus","gpa","gpaScale","advisor","laboratory");
    for(int i=0;i<20;i++){
      String id=UUID.randomUUID().toString();var values=new LinkedHashMap<String,String>();
      for(String key:keys){values.put(key,"합성 "+i+" "+key);refs.add(Map.of("rowId",id,"fieldKey",key,"revision",1));}
      rows.add(Map.of("id",id,"kind","EDUCATION","title","합성 학교 "+i,"values",values));
    }
    jdbc.update("INSERT INTO application_profile(member_id,revision,rows_enc,updated_at) VALUES(1,1,?,CURRENT_TIMESTAMP)",cipher.encrypt(json.writeValueAsString(rows)));
    var request=new HashMap<>(input());request.put("answers",List.of());request.put("profile",refs);
    preview(request,1).andExpect(status().isOk()).andExpect(jsonPath("$.materials.length()").value(161)); // 첨부 1개는 별도 한도
    request.put("answers",input().get("answers"));
    preview(request,1).andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("MATERIAL_SELECTION_LIMIT"));
    request.put("profile",refs.subList(0,159));
    preview(request,1).andExpect(status().isOk()).andExpect(jsonPath("$.materials.length()").value(161));
  }
}
