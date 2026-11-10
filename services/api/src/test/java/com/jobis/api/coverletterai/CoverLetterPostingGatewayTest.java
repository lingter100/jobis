package com.jobis.api.coverletterai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

class CoverLetterPostingGatewayTest {
  private HttpServer server;
  private int status;
  private String response;

  @BeforeEach
  void setup() throws Exception {
    status = 200;
    response =
        """
        {"id":"posting-1","companyName":"검증기업","title":"백엔드 채용",
         "tags":["회사 채용 사이트"],"positions":[
          {"id":"posting-1-1","name":"백엔드 개발","category":"IT·인터넷",
           "employmentTypes":["신입","정규직"],"contentStatus":"ok",
           "content":"<section><h2>주요 업무</h2><p>API를 개발합니다.</p><script>무시</script></section>"}]}
        """;
    server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/api/v1/job-postings/posting-1",
        exchange -> {
          byte[] bytes = response.getBytes(StandardCharsets.UTF_8);
          exchange.sendResponseHeaders(status, bytes.length);
          exchange.getResponseBody().write(bytes);
          exchange.close();
        });
    server.start();
  }

  @AfterEach
  void stop() {
    server.stop(0);
  }

  @Test
  void loadsExactPositionAndConvertsStoredHtmlToBoundedText() {
    var gateway =
        new CoverLetterPostingGateway(
            "http://127.0.0.1:" + server.getAddress().getPort(), new ObjectMapper());

    var posting = gateway.load("posting-1", "posting-1-1");

    assertThat(posting.postingId()).isEqualTo("posting-1");
    assertThat(posting.positionId()).isEqualTo("posting-1-1");
    assertThat(posting.companyName()).isEqualTo("검증기업");
    assertThat(posting.description()).contains("주요 업무", "API를 개발합니다.");
    assertThat(posting.description()).doesNotContain("<", "무시");
    assertThat(posting.keywords()).contains("회사 채용 사이트", "IT·인터넷", "신입", "정규직");
  }

  @Test
  void rejectsPositionThatDoesNotBelongToPosting() {
    var gateway =
        new CoverLetterPostingGateway(
            "http://127.0.0.1:" + server.getAddress().getPort(), new ObjectMapper());

    assertThatThrownBy(() -> gateway.load("posting-1", "other-position"))
        .isInstanceOf(CoverLetterAiException.class)
        .satisfies(
            error ->
                assertThat(((CoverLetterAiException) error).code())
                    .isEqualTo("COVER_LETTER_AI_POSITION_NOT_FOUND"));
  }

  @Test
  void mapsMissingAndUnavailablePostingWithoutReturningProviderBody() {
    var gateway =
        new CoverLetterPostingGateway(
            "http://127.0.0.1:" + server.getAddress().getPort(), new ObjectMapper());
    status = 404;
    response = "private-provider-body";
    assertThatThrownBy(() -> gateway.load("posting-1", "posting-1-1"))
        .isInstanceOf(CoverLetterAiException.class)
        .satisfies(
            error ->
                assertThat(((CoverLetterAiException) error).code())
                    .isEqualTo("COVER_LETTER_AI_POSTING_NOT_FOUND"));

    status = 500;
    assertThatThrownBy(() -> gateway.load("posting-1", "posting-1-1"))
        .isInstanceOf(CoverLetterAiException.class)
        .satisfies(
            error ->
                assertThat(((CoverLetterAiException) error).code())
                    .isEqualTo("COVER_LETTER_AI_POSTING_UNAVAILABLE"));
  }
}
