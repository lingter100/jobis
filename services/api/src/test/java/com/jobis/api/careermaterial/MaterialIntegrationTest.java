package com.jobis.api.careermaterial;

import static org.assertj.core.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.jobis.api.auth.web.AuthenticatedMember;
import com.jobis.api.common.privacy.PersonalDataCipher;
import java.awt.image.BufferedImage;
import java.io.*;
import java.nio.file.*;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import javax.imageio.ImageIO;
import org.apache.pdfbox.pdmodel.*;
import org.apache.pdfbox.pdmodel.interactive.action.PDActionJavaScript;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.*;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.transaction.PlatformTransactionManager;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest(
    properties = {
      "spring.datasource.url=jdbc:h2:mem:career-material;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
      "spring.jpa.hibernate.ddl-auto=none",
      "spring.sql.init.mode=always",
      "spring.sql.init.schema-locations=classpath:experience-test-schema.sql,classpath:career-material-test-schema.sql"
    })
@AutoConfigureMockMvc
class MaterialIntegrationTest {
  static final Path ROOT;

  static {
    try {
      ROOT = Files.createTempDirectory("jobis-career-test-");
    } catch (IOException e) {
      throw new ExceptionInInitializerError(e);
    }
  }

  static final String KEY = Base64.getEncoder().encodeToString(new byte[32]);

  @DynamicPropertySource
  static void properties(DynamicPropertyRegistry r) {
    r.add("CAREER_STORAGE_ROOT", () -> ROOT.toString());
    r.add("CAREER_STORAGE_ENCRYPTION_KEY", () -> KEY);
  }

  @Autowired MockMvc mvc;
  @Autowired JdbcTemplate jdbc;
  @Autowired PersonalDataCipher cipher;
  @Autowired ObjectMapper mapper;
  @Autowired MaterialPurgeService purge;
  @Autowired PlatformTransactionManager transactionManager;

  @BeforeEach
  void setup() throws Exception {
    jdbc.update("DELETE FROM experience_skill");
    jdbc.update("DELETE FROM experience");
    jdbc.update("DELETE FROM career_material_file");
    jdbc.update("DELETE FROM career_material");
    jdbc.update("DELETE FROM attachment_file");
    jdbc.update("DELETE FROM app_member");
    try (var files = Files.walk(ROOT)) {
      for (Path p : files.filter(Files::isRegularFile).toList()) Files.delete(p);
    }
    for (long id : new long[] {1, 2})
      jdbc.update(
          """
          INSERT INTO app_member(id,email,nickname,role,status,terms_agreed_at,privacy_agreed_at,created_at,updated_at)
          VALUES(?,?,?,'USER','ACTIVE',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
          """,
          id,
          id + "@example.test",
          "회원" + id);
  }

  @AfterAll
  static void cleanup() throws Exception {
    try (var files = Files.walk(ROOT)) {
      for (Path p : files.sorted(Comparator.reverseOrder()).toList()) Files.delete(p);
    }
  }

  RequestPostProcessor owner(long id) {
    return authentication(
        new UsernamePasswordAuthenticationToken(
            new AuthenticatedMember(id, id + "@example.test", "회원" + id, "USER"), null, List.of()));
  }

  Map<String, Object> metadata(String id, String category, long revision) {
    var data = new LinkedHashMap<String, Object>();
    data.put("id", id);
    data.put("category", category);
    data.put("title", "검증 자료");
    data.put("issuer", "발급 기관");
    data.put("occurredOn", "2026-10-01");
    data.put("expiresOn", "2027-10-01");
    data.put("credentialNumber", "CERT-123");
    data.put("description", "한글 줄바꿈\n검증");
    data.put("linkUrl", "https://example.com/portfolio");
    data.put("isPrimary", false);
    data.put("revision", revision);
    return data;
  }

  MockMultipartFile part(Object data) {
    return new MockMultipartFile(
        "metadata", "", "application/json", mapper.writeValueAsBytes(data));
  }

  MockMultipartFile image(String name) throws IOException {
    var out = new ByteArrayOutputStream();
    ImageIO.write(
        new BufferedImage(4, 5, BufferedImage.TYPE_INT_RGB),
        name.endsWith("png") ? "png" : "jpg",
        out);
    return new MockMultipartFile(
        "file", name, name.endsWith("png") ? "image/png" : "image/jpeg", out.toByteArray());
  }

  MockMultipartFile pdf(boolean active) throws IOException {
    try (var document = new PDDocument();
        var out = new ByteArrayOutputStream()) {
      document.addPage(new PDPage());
      if (active)
        document.getDocumentCatalog().setOpenAction(new PDActionJavaScript("app.alert('test')"));
      document.save(out);
      return new MockMultipartFile("file", "검증.pdf", "application/pdf", out.toByteArray());
    }
  }

  JsonNode created(String category) throws Exception {
    return create(UUID.randomUUID().toString(), category, image("증빙.png"));
  }

  JsonNode create(String id, String category, MockMultipartFile file) throws Exception {
    return json(
        mvc.perform(
                multipart("/api/v1/career-materials")
                    .file(part(metadata(id, category, 0)))
                    .file(file)
                    .with(owner(1))
                    .with(csrf()))
            .andExpect(status().isCreated())
            .andReturn());
  }

  JsonNode json(MvcResult result) {
    return mapper.readTree(result.getResponse().getContentAsByteArray());
  }

  String fileUrl(JsonNode material, String fileId) {
    return "/api/v1/career-materials/" + material.get("id").asText() + "/files/" + fileId;
  }

  String fileUrl(JsonNode material) {
    return fileUrl(material, material.get("currentFile").get("id").asText());
  }

  long diskFiles() throws IOException {
    try (var files = Files.walk(ROOT)) {
      return files.filter(p -> p.toString().endsWith(".bin")).count();
    }
  }

  @Test
  void storesAllCategoriesEncryptedAndDownloadsOriginalBytes() throws Exception {
    for (var value : MaterialInput.Category.values()) {
      String category = value.name();
      var uploaded = category.equals("PHOTO") ? image("사진.jpg") : pdf(false);
      var row = create(UUID.randomUUID().toString(), category, uploaded);
      assertThat(row.get("category").asText()).isEqualTo(category);
      if (value == MaterialInput.Category.RESUME || value == MaterialInput.Category.CAREER_STATEMENT
          || value == MaterialInput.Category.COVER_LETTER) {
        assertThat(jdbc.queryForObject("SELECT file_type FROM attachment_file WHERE id=?",
            String.class, row.get("currentFile").get("id").asText()))
            .isEqualTo(value == MaterialInput.Category.RESUME ? "RESUME" : "OTHER");
      }
      assertThat(row.get("description").asText()).contains("\n");
      String key =
          jdbc.queryForObject(
              "SELECT storage_key FROM attachment_file WHERE id=?",
              String.class,
              row.get("currentFile").get("id").asText());
      byte[] cipher = Files.readAllBytes(ROOT.resolve(key));
      assertThat(new String(cipher, 0, 8, java.nio.charset.StandardCharsets.US_ASCII))
          .isEqualTo("JOBISCM1");
      assertThat(cipher).isNotEqualTo(uploaded.getBytes());
      assertThat(row.toString()).doesNotContain("storageKey", ROOT.toString());
      mvc.perform(get(fileUrl(row)).with(owner(1)))
          .andExpect(status().isOk())
          .andExpect(header().string("Cache-Control", "private, no-store"))
          .andExpect(header().string("X-Content-Type-Options", "nosniff"))
          .andExpect(content().bytes(uploaded.getBytes()));
      mvc.perform(get(fileUrl(row) + "?inline=true").with(owner(1)))
          .andExpect(status().isOk())
          .andExpect(
              header()
                  .string(
                      "Content-Security-Policy",
                      "sandbox; default-src 'none'; frame-ancestors 'self'"));
    }
    mvc.perform(get("/api/v1/career-materials").with(owner(1)))
        .andExpect(jsonPath("$.length()").value(MaterialInput.Category.values().length));
    assertThat(diskFiles()).isEqualTo(MaterialInput.Category.values().length);
  }

  @Test
  void enforcesOwnerAuthenticationAndCsrfOnEveryMutation() throws Exception {
    var row = created("CERTIFICATE");
    String id = row.get("id").asText();
    mvc.perform(get("/api/v1/career-materials")).andExpect(status().isUnauthorized());
    mvc.perform(get(fileUrl(row))).andExpect(status().isUnauthorized());
    mvc.perform(get("/api/v1/career-materials").with(owner(2)))
        .andExpect(jsonPath("$.length()").value(0));
    mvc.perform(get(fileUrl(row)).with(owner(2))).andExpect(status().isNotFound());
    mvc.perform(get("/api/v1/career-materials/" + id + "/versions").with(owner(2)))
        .andExpect(status().isNotFound());
    mvc.perform(
            patch("/api/v1/career-materials/" + id)
                .with(owner(2))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(mapper.writeValueAsBytes(metadata(id, "CERTIFICATE", 0))))
        .andExpect(status().isNotFound());
    mvc.perform(
            delete("/api/v1/career-materials/" + id + "?revision=0").with(owner(2)).with(csrf()))
        .andExpect(status().isNotFound());
    mvc.perform(
            multipart("/api/v1/career-materials")
                .file(part(metadata(UUID.randomUUID().toString(), "PHOTO", 0)))
                .file(image("a.png"))
                .with(owner(1)))
        .andExpect(status().isForbidden());
    mvc.perform(
            multipart("/api/v1/career-materials/" + id + "/files")
                .file(part(Map.of("id", UUID.randomUUID(), "revision", 0)))
                .file(image("a.png"))
                .with(owner(1)))
        .andExpect(status().isForbidden());
    mvc.perform(delete("/api/v1/career-materials/" + id + "?revision=0").with(owner(1)))
        .andExpect(status().isForbidden());
    mvc.perform(post("/api/v1/career-materials/" + id + "/restore?revision=0").with(owner(1)))
        .andExpect(status().isForbidden());
  }

  @Test
  void retriesCreateWithoutDuplicatingFilesAndRejectsChangedPayload() throws Exception {
    String id = UUID.randomUUID().toString();
    var upload = image("a.png");
    var first = create(id, "AWARD", upload);
    var again = create(id, "AWARD", upload);
    assertThat(first).isEqualTo(again);
    assertThat(diskFiles()).isEqualTo(1);
    var changed = metadata(id, "AWARD", 0);
    changed.put("title", "변경");
    mvc.perform(
            multipart("/api/v1/career-materials")
                .file(part(changed))
                .file(upload)
                .with(owner(1))
                .with(csrf()))
        .andExpect(status().isConflict());
    assertThat(diskFiles()).isEqualTo(1);
  }

  @Test
  void updatesMetadataAndRejectsStaleRevisionAndInvalidFields() throws Exception {
    var row = created("CERTIFICATE");
    String id = row.get("id").asText();
    var change = metadata(id, "CERTIFICATE", 0);
    change.put("title", "수정");
    mvc.perform(
            patch("/api/v1/career-materials/" + id)
                .with(owner(1))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(mapper.writeValueAsBytes(change)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.revision").value(1))
        .andExpect(jsonPath("$.title").value("수정"));
    mvc.perform(
            patch("/api/v1/career-materials/" + id)
                .with(owner(1))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(mapper.writeValueAsBytes(change)))
        .andExpect(status().isConflict());
    for (var bad :
        List.of(
            Map.of("expiresOn", "2020-01-01"),
            Map.of("linkUrl", "javascript:alert(1)"),
            Map.of("isPrimary", true),
            Map.of("title", " "))) {
      var input = metadata(id, "CERTIFICATE", 1);
      input.putAll(bad);
      mvc.perform(
              patch("/api/v1/career-materials/" + id)
                  .with(owner(1))
                  .with(csrf())
                  .contentType(MediaType.APPLICATION_JSON)
                  .content(mapper.writeValueAsBytes(input)))
          .andExpect(status().isBadRequest());
    }
    var wrongCategory = metadata(id, "PHOTO", 1);
    mvc.perform(
            patch("/api/v1/career-materials/" + id)
                .with(owner(1))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(mapper.writeValueAsBytes(wrongCategory)))
        .andExpect(status().isConflict());
  }

  @Test
  void confirmsLanguagePurposeWithoutReplacingFileAndKeepsOwnerRevisionGuards() throws Exception {
    var upload = pdf(false);
    var row = create(UUID.randomUUID().toString(), "OTHER", upload);
    String id = row.get("id").asText();
    var change = metadata(id, "LANGUAGE_TEST", 0);
    var fileBefore = jdbc.queryForMap("SELECT * FROM attachment_file WHERE id=?", row.path("currentFile").path("id").asText());
    mvc.perform(patch("/api/v1/career-materials/" + id).with(owner(2)).with(csrf())
        .contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(change)))
        .andExpect(status().isNotFound());
    mvc.perform(patch("/api/v1/career-materials/" + id).with(owner(1)).with(csrf())
        .contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(metadata(id, "CERTIFICATE", 0))))
        .andExpect(status().isConflict());
    var updated = json(mvc.perform(patch("/api/v1/career-materials/" + id).with(owner(1)).with(csrf())
        .contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(change)))
        .andExpect(status().isOk()).andExpect(jsonPath("$.category").value("LANGUAGE_TEST"))
        .andExpect(jsonPath("$.revision").value(1)).andExpect(jsonPath("$.versionCount").value(1)).andReturn());
    assertThat(updated.get("currentFile")).isEqualTo(row.get("currentFile"));
    assertThat(jdbc.queryForMap("SELECT * FROM attachment_file WHERE id=?", row.path("currentFile").path("id").asText()))
        .isEqualTo(fileBefore);
    assertThat(diskFiles()).isEqualTo(1);
    mvc.perform(get(fileUrl(updated)).with(owner(1))).andExpect(status().isOk())
        .andExpect(content().bytes(upload.getBytes()));
    mvc.perform(patch("/api/v1/career-materials/" + id).with(owner(1)).with(csrf())
        .contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(change)))
        .andExpect(status().isConflict());
  }

  @Test
  void retainsImmutableVersionsAndRetriesReplacementWithoutDuplicates() throws Exception {
    var row = created("PORTFOLIO");
    String id = row.get("id").asText();
    String newId = UUID.randomUUID().toString();
    var upload = pdf(false);
    var request = Map.of("id", newId, "revision", 0);
    for (int repeat = 0; repeat < 2; repeat++)
      mvc.perform(
              multipart("/api/v1/career-materials/" + id + "/files")
                  .file(part(request))
                  .file(upload)
                  .with(owner(1))
                  .with(csrf()))
          .andExpect(status().isOk())
          .andExpect(jsonPath("$.revision").value(1))
          .andExpect(jsonPath("$.versionCount").value(2));
    mvc.perform(get(fileUrl(row, newId)).with(owner(1)))
        .andExpect(content().bytes(upload.getBytes()));
    mvc.perform(get(fileUrl(row)).with(owner(1)))
        .andExpect(content().bytes(image("증빙.png").getBytes()));
    mvc.perform(get("/api/v1/career-materials/" + id + "/versions").with(owner(1)))
        .andExpect(jsonPath("$.length()").value(2));
    mvc.perform(
            multipart("/api/v1/career-materials/" + id + "/files")
                .file(part(Map.of("id", UUID.randomUUID(), "revision", 0)))
                .file(upload)
                .with(owner(1))
                .with(csrf()))
        .andExpect(status().isConflict());
    assertThat(diskFiles()).isEqualTo(2);
  }

  @Test
  void rejectsCorruptDisguisedActiveOversizedAndUnsafeFilenameUploads() throws Exception {
    var fake =
        new MockMultipartFile("file", "bad.pdf", "application/pdf", "%PDF-fake\n%%EOF".getBytes());
    var disguised = new MockMultipartFile("file", "bad.png", "image/png", pdf(false).getBytes());
    for (var upload :
        List.of(
            fake,
            disguised,
            pdf(true),
            new MockMultipartFile("file", "../test.png", "image/png", image("a.png").getBytes()))) {
      mvc.perform(
              multipart("/api/v1/career-materials")
                  .file(part(metadata(UUID.randomUUID().toString(), "CERTIFICATE", 0)))
                  .file(upload)
                  .with(owner(1))
                  .with(csrf()))
          .andExpect(status().isBadRequest());
    }
    mvc.perform(
            multipart("/api/v1/career-materials")
                .file(part(metadata(UUID.randomUUID().toString(), "PHOTO", 0)))
                .file(pdf(false))
                .with(owner(1))
                .with(csrf()))
        .andExpect(status().isBadRequest());
    mvc.perform(
            multipart("/api/v1/career-materials")
                .file(part(metadata(UUID.randomUUID().toString(), "PHOTO", 0)))
                .file(
                    new MockMultipartFile(
                        "file",
                        "large.png",
                        "image/png",
                        new byte[(int) MaterialStorage.MAX_BYTES + 1]))
                .with(owner(1))
                .with(csrf()))
        .andExpect(status().isPayloadTooLarge());
    assertThat(diskFiles()).isZero();
  }

  @Test
  void rejectsCiphertextTamperingAndMissingFilesWithoutReturningPartialPlaintext()
      throws Exception {
    var row = created("PHOTO");
    String key =
        jdbc.queryForObject(
            "SELECT storage_key FROM attachment_file WHERE id=?",
            String.class,
            row.get("currentFile").get("id").asText());
    Path path = ROOT.resolve(key);
    byte[] blob = Files.readAllBytes(path);
    blob[blob.length - 1] ^= 1;
    Files.write(path, blob);
    mvc.perform(get(fileUrl(row)).with(owner(1)))
        .andExpect(status().isServiceUnavailable())
        .andExpect(jsonPath("$.code").value("STORAGE_UNAVAILABLE"));
    Files.delete(path);
    mvc.perform(get(fileUrl(row)).with(owner(1))).andExpect(status().isServiceUnavailable());
  }

  @Test
  void cleansPublishedFileWhenDatabaseInsertFails() throws Exception {
    var first = created("AWARD");
    var second = created("AWARD");
    String secondId = second.get("id").asText();
    var metadata = Map.of("id", first.get("currentFile").get("id").asText(), "revision", 0);
    mvc.perform(
            multipart("/api/v1/career-materials/" + secondId + "/files")
                .file(part(metadata))
                .file(pdf(false))
                .with(owner(1))
                .with(csrf()))
        .andExpect(status().isConflict());
    assertThat(diskFiles()).isEqualTo(2);
    mvc.perform(get(fileUrl(second)).with(owner(1))).andExpect(status().isOk());
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM attachment_file", Long.class))
        .isEqualTo(2);
  }

  @Test
  void softDeleteBlocksFilesAndRestoresWithinSevenDays() throws Exception {
    var row = created("PHOTO");
    String id = row.get("id").asText();
    for (int retry = 0; retry < 2; retry++)
      mvc.perform(
              delete("/api/v1/career-materials/" + id + "?revision=0").with(owner(1)).with(csrf()))
          .andExpect(status().isNoContent());
    mvc.perform(get("/api/v1/career-materials").with(owner(1)))
        .andExpect(jsonPath("$.length()").value(0));
    mvc.perform(get("/api/v1/career-materials?deleted=true").with(owner(1)))
        .andExpect(jsonPath("$.length()").value(1));
    mvc.perform(get(fileUrl(row)).with(owner(1))).andExpect(status().isNotFound());
    mvc.perform(get("/api/v1/career-materials/" + id + "/versions").with(owner(1)))
        .andExpect(status().isNotFound());
    mvc.perform(
            post("/api/v1/career-materials/" + id + "/restore?revision=1")
                .with(owner(1))
                .with(csrf()))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.revision").value(2));
    mvc.perform(get(fileUrl(row)).with(owner(1))).andExpect(status().isOk());
    jdbc.update(
        "UPDATE career_material SET deleted_at=? WHERE id=?",
        Timestamp.from(Instant.now().minus(Duration.ofDays(8))),
        id);
    mvc.perform(
            post("/api/v1/career-materials/" + id + "/restore?revision=2")
                .with(owner(1))
                .with(csrf()))
        .andExpect(status().isGone());
  }

  @Test
  void quotaCountsTrashAndHistoricalVersions() throws Exception {
    var row = created("PORTFOLIO");
    String id = row.get("id").asText();
    jdbc.update("UPDATE attachment_file SET size_bytes=536870912 WHERE member_id=1");
    mvc.perform(
            delete("/api/v1/career-materials/" + id + "?revision=0").with(owner(1)).with(csrf()))
        .andExpect(status().isNoContent());
    mvc.perform(
            multipart("/api/v1/career-materials")
                .file(part(metadata(UUID.randomUUID().toString(), "PHOTO", 0)))
                .file(image("a.png"))
                .with(owner(1))
                .with(csrf()))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("STORAGE_QUOTA_EXCEEDED"));
    assertThat(diskFiles()).isEqualTo(1);
  }

  @Test
  void onlyOnePhotoCanBePrimaryAndPreviousMetadataRevisionChanges() throws Exception {
    var first = created("PHOTO");
    var second = created("PHOTO");
    for (var row : List.of(first, second)) {
      String id = row.get("id").asText();
      var input = metadata(id, "PHOTO", 0);
      input.put("isPrimary", true);
      mvc.perform(
              patch("/api/v1/career-materials/" + id)
                  .with(owner(1))
                  .with(csrf())
                  .contentType(MediaType.APPLICATION_JSON)
                  .content(mapper.writeValueAsBytes(input)))
          .andExpect(status().isOk());
    }
    assertThat(
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM career_material WHERE is_primary=TRUE", Long.class))
        .isEqualTo(1);
    mvc.perform(get("/api/v1/career-materials/" + first.get("id").asText()).with(owner(1)))
        .andExpect(jsonPath("$.revision").value(2))
        .andExpect(jsonPath("$.isPrimary").value(false));
  }

  @Test
  void purgesExpiredUnreferencedCiphertextButPreservesExperienceSource() throws Exception {
    var removed = created("CERTIFICATE");
    var kept = created("PORTFOLIO");
    String keptFile = kept.get("currentFile").get("id").asText();
    jdbc.update(
        "INSERT INTO"
            + " experience(id,member_id,title,content_enc,source,source_file_id,source_file_hash,created_at,updated_at,revision)"
            + " VALUES(?,1,'출처',?,'EXTRACTED',?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,0)",
        UUID.randomUUID().toString(),
        cipher.encrypt("원문"),
        keptFile,
        kept.get("currentFile").get("sha256").asText());
    jdbc.update(
        "UPDATE career_material SET deleted_at=?",
        Timestamp.from(Instant.now().minus(Duration.ofDays(8))));
    assertThat(purge.purgeExpired()).isEqualTo(2);
    assertThat(purge.purgeExpired()).isZero();
    assertThat(diskFiles()).isEqualTo(1);
    assertThat(
            jdbc.queryForObject(
                "SELECT upload_status FROM attachment_file WHERE id=?", String.class, keptFile))
        .isEqualTo("READY");
    assertThat(
            jdbc.queryForObject(
                "SELECT upload_status FROM attachment_file WHERE id=?",
                String.class,
                removed.get("currentFile").get("id").asText()))
        .isEqualTo("PURGED");
    assertThat(cipher.decrypt(jdbc.queryForObject("SELECT content_enc FROM experience", String.class)))
        .isEqualTo("원문");
    mvc.perform(get("/api/v1/career-materials?deleted=true").with(owner(1)))
        .andExpect(jsonPath("$.length()").value(0));
  }

  @Test
  void concurrentRestoreAndPermanentDeletionCannotRestoreRemovedFiles() throws Exception {
    var row = created("EDUCATION");
    String url = "/api/v1/career-materials/" + row.get("id").asText();
    mvc.perform(delete(url + "?revision=0").with(owner(1)).with(csrf()))
        .andExpect(status().isNoContent());
    try (var executor = Executors.newFixedThreadPool(2)) {
      var start = new CountDownLatch(1);
      var restore =
          executor.submit(
              () -> {
                start.await();
                return mvc.perform(post(url + "/restore?revision=1").with(owner(1)).with(csrf()))
                    .andReturn()
                    .getResponse()
                    .getStatus();
              });
      var remove =
          executor.submit(
              () -> {
                start.await();
                return mvc.perform(
                        delete(url + "/permanent?revision=1").with(owner(1)).with(csrf()))
                    .andReturn()
                    .getResponse()
                    .getStatus();
              });
      start.countDown();
      int restored = restore.get(10, TimeUnit.SECONDS);
      int removed = remove.get(10, TimeUnit.SECONDS);
      if (restored == 200) {
        assertThat(removed).isEqualTo(409);
        assertThat(diskFiles()).isEqualTo(1);
        mvc.perform(get(fileUrl(row)).with(owner(1))).andExpect(status().isOk());
      } else {
        assertThat(restored).isEqualTo(404);
        assertThat(removed).isEqualTo(204);
        assertThat(diskFiles()).isZero();
        mvc.perform(get(fileUrl(row)).with(owner(1))).andExpect(status().isNotFound());
      }
    }
  }

  @Test
  void permanentlyDeletesAllVersionsAndRejectsRestoreAndReuse() throws Exception {
    var row = created("TRANSCRIPT");
    String id = row.get("id").asText();
    mvc.perform(
            multipart("/api/v1/career-materials/" + id + "/files")
                .file(part(Map.of("id", UUID.randomUUID(), "revision", 0)))
                .file(image("new.png"))
                .with(owner(1))
                .with(csrf()))
        .andExpect(status().isOk());
    assertThat(diskFiles()).isEqualTo(2);
    mvc.perform(
            delete("/api/v1/career-materials/" + id + "?revision=1").with(owner(1)).with(csrf()))
        .andExpect(status().isNoContent());
    for (int attempt = 0; attempt < 2; attempt++) {
      mvc.perform(
              delete("/api/v1/career-materials/" + id + "/permanent?revision=2")
                  .with(owner(1))
                  .with(csrf()))
          .andExpect(status().isNoContent());
    }
    assertThat(diskFiles()).isZero();
    assertThat(
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM attachment_file WHERE upload_status='PURGED'", Integer.class))
        .isEqualTo(2);
    assertThat(
            jdbc.queryForObject("SELECT title FROM career_material WHERE id=?", String.class, id))
        .isEmpty();
    assertThat(
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM career_material WHERE id=? AND purge_completed_at IS NOT"
                    + " NULL",
                Integer.class,
                id))
        .isEqualTo(1);
    mvc.perform(get("/api/v1/career-materials?deleted=true").with(owner(1)))
        .andExpect(jsonPath("$.length()").value(0));
    mvc.perform(get(fileUrl(row)).with(owner(1))).andExpect(status().isNotFound());
    mvc.perform(
            post("/api/v1/career-materials/" + id + "/restore?revision=3")
                .with(owner(1))
                .with(csrf()))
        .andExpect(status().isNotFound());
    mvc.perform(
            multipart("/api/v1/career-materials")
                .file(part(metadata(id, "TRANSCRIPT", 0)))
                .file(image("again.png"))
                .with(owner(1))
                .with(csrf()))
        .andExpect(status().isNotFound());
    assertThat(diskFiles()).isZero();
  }

  @Test
  void permanentDeletionRequiresOwnerCsrfTrashAndCurrentRevision() throws Exception {
    var row = created("MILITARY");
    String url = "/api/v1/career-materials/" + row.get("id").asText();
    mvc.perform(delete(url + "/permanent?revision=0").with(csrf()))
        .andExpect(status().isUnauthorized());
    mvc.perform(delete(url + "/permanent?revision=0").with(owner(1)))
        .andExpect(status().isForbidden());
    mvc.perform(delete(url + "/permanent?revision=0").with(owner(2)).with(csrf()))
        .andExpect(status().isNotFound());
    mvc.perform(delete(url + "/permanent?revision=0").with(owner(1)).with(csrf()))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("MATERIAL_NOT_IN_TRASH"));
    mvc.perform(delete(url + "?revision=0").with(owner(1)).with(csrf()))
        .andExpect(status().isNoContent());
    mvc.perform(delete(url + "/permanent?revision=0").with(owner(1)).with(csrf()))
        .andExpect(status().isConflict());
    mvc.perform(delete(url + "/permanent?revision=-1").with(owner(1)).with(csrf()))
        .andExpect(status().isConflict());
    assertThat(diskFiles()).isEqualTo(1);
    mvc.perform(post(url + "/restore?revision=1").with(owner(1)).with(csrf()))
        .andExpect(status().isOk());
  }

  @Test
  void permanentDeletionPreservesEveryVersionWhenExperienceReferencesAFile() throws Exception {
    var row = created("PORTFOLIO");
    String id = row.get("id").asText();
    var next =
        json(
            mvc.perform(
                    multipart("/api/v1/career-materials/" + id + "/files")
                        .file(part(Map.of("id", UUID.randomUUID(), "revision", 0)))
                        .file(image("next.png"))
                        .with(owner(1))
                        .with(csrf()))
                .andExpect(status().isOk())
                .andReturn());
    jdbc.update(
        "INSERT INTO"
            + " experience(id,member_id,title,content_enc,source,source_file_id,source_file_hash,created_at,updated_at,revision)"
            + " VALUES(?,1,'출처',?,'EXTRACTED',?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,0)",
        UUID.randomUUID().toString(),
        cipher.encrypt("원문"),
        next.get("currentFile").get("id").asText(),
        next.get("currentFile").get("sha256").asText());
    mvc.perform(
            delete("/api/v1/career-materials/" + id + "?revision=1").with(owner(1)).with(csrf()))
        .andExpect(status().isNoContent());
    mvc.perform(
            delete("/api/v1/career-materials/" + id + "/permanent?revision=2")
                .with(owner(1))
                .with(csrf()))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("MATERIAL_IN_USE"));
    assertThat(diskFiles()).isEqualTo(2);
    assertThat(
            jdbc.queryForObject(
                "SELECT COUNT(*) FROM attachment_file WHERE upload_status='READY'", Integer.class))
        .isEqualTo(2);
    mvc.perform(get("/api/v1/career-materials/" + id).with(owner(1)))
        .andExpect(jsonPath("$.title").value("검증 자료"))
        .andExpect(jsonPath("$.revision").value(2));
  }

  @Test
  void failedPermanentFileRemovalCanBeRetriedImmediatelyOrByScheduledCleanup() throws Exception {
    var failingStorage =
        new MaterialStorage(ROOT.toString(), KEY) {
          @Override
          public void remove(String key) {
            throw MaterialStorage.unavailable();
          }
        };
    var failingPurge =
        new MaterialPurgeService(jdbc, failingStorage, Clock.systemUTC(), transactionManager);
    for (boolean background : List.of(false, true)) {
      var row = created("EDUCATION");
      UUID id = UUID.fromString(row.get("id").asText());
      mvc.perform(
              delete("/api/v1/career-materials/" + id + "?revision=0").with(owner(1)).with(csrf()))
          .andExpect(status().isNoContent());
      assertThatThrownBy(() -> failingPurge.deletePermanently(1, id, 1))
          .isInstanceOf(MaterialException.class);
      assertThat(diskFiles()).isEqualTo(1);
      mvc.perform(get("/api/v1/career-materials/" + id).with(owner(1)))
          .andExpect(status().isNotFound());
      mvc.perform(
              post("/api/v1/career-materials/" + id + "/restore?revision=2")
                  .with(owner(1))
                  .with(csrf()))
          .andExpect(status().isNotFound());
      if (background) assertThat(purge.purgeExpired()).isEqualTo(1);
      else purge.deletePermanently(1, id, 1);
      assertThat(diskFiles()).isZero();
      assertThat(purge.purgeExpired()).isZero();
    }
  }

  @Test
  void rejectsIndirectPdfActionNames() throws Exception {
    for (String action : List.of("Launch", "SubmitForm", "ImportData", "GoToR")) {
      String[] objects = {
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Annots [4 0 R] >>",
        "<< /Type /Annot /Subtype /Link /Rect [0 0 50 50] /A 5 0 R >>",
        "<< /S 6 0 R /F (external-target) >>",
        "/" + action
      };
      var pdf = new StringBuilder("%PDF-1.7\n");
      var offsets = new ArrayList<Integer>();
      for (int index = 0; index < objects.length; index++) {
        offsets.add(pdf.length());
        pdf.append(index + 1).append(" 0 obj\n").append(objects[index]).append("\nendobj\n");
      }
      int xref = pdf.length();
      pdf.append("xref\n0 7\n0000000000 65535 f \n");
      for (int offset : offsets) pdf.append("%010d 00000 n \n".formatted(offset));
      pdf.append("trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n")
          .append(xref)
          .append("\n%%EOF\n");
      var upload =
          new MockMultipartFile(
              "file",
              "indirect.pdf",
              "application/pdf",
              pdf.toString().getBytes(java.nio.charset.StandardCharsets.US_ASCII));
      mvc.perform(
              multipart("/api/v1/career-materials")
                  .file(part(metadata(UUID.randomUUID().toString(), "PORTFOLIO", 0)))
                  .file(upload)
                  .with(owner(1))
                  .with(csrf()))
          .andExpect(status().isBadRequest());
    }
    assertThat(diskFiles()).isZero();
  }

  @Test
  void rejectsMissingEncryptionKeyAndPathTraversal() throws Exception {
    var noKey = new MaterialStorage(ROOT.toString(), "");
    assertThatThrownBy(() -> noKey.validate(image("a.png"), MaterialInput.Category.PHOTO))
        .isInstanceOf(MaterialException.class)
        .hasMessageContaining("저장소");
    var storage = new MaterialStorage(ROOT.toString(), KEY);
    assertThatThrownBy(() -> storage.read("../outside", 10, "abc"))
        .isInstanceOf(MaterialException.class);
    var wrongKey =
        new MaterialStorage(ROOT.toString(), Base64.getEncoder().encodeToString(new byte[16]));
    assertThatThrownBy(() -> wrongKey.validate(image("a.png"), MaterialInput.Category.PHOTO))
        .isInstanceOf(MaterialException.class);
  }

  @Test
  void concurrentSameIdRequestsProduceOneEncryptedFile() throws Exception {
    String id = UUID.randomUUID().toString();
    var upload = image("a.png");
    try (var executor = Executors.newFixedThreadPool(2)) {
      var start = new CountDownLatch(1);
      Callable<Integer> request =
          () -> {
            start.await();
            return mvc.perform(
                    multipart("/api/v1/career-materials")
                        .file(part(metadata(id, "PHOTO", 0)))
                        .file(upload)
                        .with(owner(1))
                        .with(csrf()))
                .andReturn()
                .getResponse()
                .getStatus();
          };
      var first = executor.submit(request);
      var second = executor.submit(request);
      start.countDown();
      assertThat(first.get(10, TimeUnit.SECONDS)).isEqualTo(201);
      assertThat(second.get(10, TimeUnit.SECONDS)).isEqualTo(201);
    }
    assertThat(diskFiles()).isEqualTo(1);
    assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM career_material", Long.class))
        .isEqualTo(1);
  }

  @Test
  void missingDiskDirectoryRecoversAndFailedStageDoesNotPersistMetadata() throws Exception {
    Path ownerDirectory = ROOT.resolve("1");
    Files.deleteIfExists(ownerDirectory);
    Files.writeString(ownerDirectory, "blocked directory");
    try {
      mvc.perform(
              multipart("/api/v1/career-materials")
                  .file(part(metadata(UUID.randomUUID().toString(), "PHOTO", 0)))
                  .file(image("a.png"))
                  .with(owner(1))
                  .with(csrf()))
          .andExpect(status().isServiceUnavailable());
      assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM career_material", Long.class)).isZero();
    } finally {
      Files.delete(ownerDirectory);
    }
    created("PHOTO");
    assertThat(diskFiles()).isEqualTo(1);
  }
}
