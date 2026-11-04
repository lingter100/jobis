package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.*;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;

class WebActionGatewayTest {
  @Test void privateGatewaySendsOnlyOriginAndInternalCredentialAndChecksResponseHeader() throws Exception {
    var seen=new AtomicReference<Map<String,Object>>();var origin=new AtomicReference<String>();var auth=new AtomicReference<String>();
    var server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
    server.createContext("/internal/web-action/suggest",exchange->{
      seen.set(FormObservationValidator.read(new String(exchange.getRequestBody().readAllBytes(),StandardCharsets.UTF_8)));
      origin.set(exchange.getRequestHeaders().getFirst("X-Jobis-Page-Origin"));auth.set(exchange.getRequestHeaders().getFirst("Authorization"));
      byte[] body="{\"action\":\"needs_user_input\",\"element_ref\":null}".getBytes(StandardCharsets.UTF_8);
      exchange.getResponseHeaders().set("X-Web-Action-Model-Ref","synthetic-model");exchange.sendResponseHeaders(200,body.length);
      exchange.getResponseBody().write(body);exchange.close();
    });
    server.start();
    try {
      String token="synthetic-service-token-12345678901234567890";
      var gateway=new FormWorkspaceGateway("http://127.0.0.1:"+server.getAddress().getPort(),"unused","unused",token);
      var request=Map.<String,Object>of("goal","synthetic","history",List.of(),"elements",List.of());
      var response=gateway.suggestAction(request,"https://careers.example.test");
      assertThat(seen.get()).isEqualTo(request);assertThat(origin.get()).isEqualTo("https://careers.example.test");
      assertThat(auth.get()).isEqualTo("Bearer "+token);assertThat(response.modelRef()).isEqualTo("synthetic-model");
      assertThat(response.suggestion().get("element_ref")).isNull();
      assertThatThrownBy(()->gateway.suggestAction(request,"https://user:private-marker@careers.example.test"))
          .isInstanceOf(FormWorkspaceService.Failure.class).hasMessage("WEB_ACTION_ORIGIN_INVALID");
    } finally {server.stop(0);}
  }
}
