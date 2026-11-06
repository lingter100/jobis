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
  @Test void materialBudgetFailuresRemainExplicitWithoutProviderDetailsOrOversizeTransmission() throws Exception {
    var status=new java.util.concurrent.atomic.AtomicInteger(422);var detail=new AtomicReference<>("MATERIAL_MODEL_CONTEXT_EXCEEDED");
    var calls=new java.util.concurrent.atomic.AtomicInteger();
    var server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
    server.createContext("/internal/material-match/suggest",exchange->{calls.incrementAndGet();exchange.getRequestBody().readAllBytes();byte[] body=("{\"detail\":\""+detail.get()+"\"}").getBytes(StandardCharsets.UTF_8);exchange.getResponseHeaders().set("X-Material-Model-Ref","original-text-checkpoint");exchange.getResponseHeaders().set("X-Web-Action-Model-Ref","original-action-checkpoint");exchange.sendResponseHeaders(status.get(),body.length);exchange.getResponseBody().write(body);exchange.close();});server.start();
    try {
      var gateway=new FormWorkspaceGateway("http://127.0.0.1:"+server.getAddress().getPort(),"unused","unused","synthetic-token-123456789012345678901234567890");
      assertThatThrownBy(()->gateway.suggestMaterials(Map.of())).hasMessage("MATERIAL_MODEL_CONTEXT_EXCEEDED").isInstanceOfSatisfying(FormWorkspaceGateway.ModelFailure.class,e->assertThat(e.modelRef).isEqualTo("original-text-checkpoint"));
      status.set(503);detail.set("MATERIAL_TOKENIZER_UNAVAILABLE");assertThatThrownBy(()->gateway.suggestMaterials(Map.of())).hasMessage("MATERIAL_TOKENIZER_UNAVAILABLE");
      status.set(413);detail.set("MATERIAL_REQUEST_TOO_LARGE");assertThatThrownBy(()->gateway.suggestMaterials(Map.of())).hasMessage("MATERIAL_REQUEST_TOO_LARGE");
      status.set(503);detail.set("private-provider-body");assertThatThrownBy(()->gateway.suggestMaterials(Map.of())).hasMessage("FORM_PROVIDER_UNAVAILABLE");
      int before=calls.get();
      assertThatThrownBy(()->gateway.suggestMaterials(Map.of("label","가".repeat(100001)))).hasMessage("MATERIAL_REQUEST_TOO_LARGE");
      assertThat(calls.get()).isEqualTo(before);
    }finally{server.stop(0);}
  }
  @Test void knownContextFailuresAreDistinctWhileProviderBodyNeverLeaks() throws Exception {
    var status=new java.util.concurrent.atomic.AtomicInteger(422);var detail=new AtomicReference<>("WEB_ACTION_MODEL_CONTEXT_EXCEEDED");
    var server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);server.createContext("/internal/web-action/suggest",exchange->{exchange.getRequestBody().readAllBytes();byte[] body=("{\"detail\":\""+detail.get()+"\"}").getBytes(StandardCharsets.UTF_8);exchange.getResponseHeaders().set("X-Material-Model-Ref","original-text-checkpoint");exchange.getResponseHeaders().set("X-Web-Action-Model-Ref","original-action-checkpoint");exchange.sendResponseHeaders(status.get(),body.length);exchange.getResponseBody().write(body);exchange.close();});server.start();
    try {
      var gateway=new FormWorkspaceGateway("http://127.0.0.1:"+server.getAddress().getPort(),"unused","unused","synthetic-token-123456789012345678901234567890");
      assertThatThrownBy(()->gateway.suggestAction(Map.of(),"https://careers.example.test")).hasMessage("WEB_ACTION_MODEL_CONTEXT_EXCEEDED").isInstanceOfSatisfying(FormWorkspaceGateway.ModelFailure.class,e->assertThat(e.modelRef).isEqualTo("original-action-checkpoint"));
      status.set(503);detail.set("WEB_ACTION_TOKENIZER_UNAVAILABLE");assertThatThrownBy(()->gateway.suggestAction(Map.of(),"https://careers.example.test")).hasMessage("WEB_ACTION_TOKENIZER_UNAVAILABLE");
      detail.set("private-provider-body");assertThatThrownBy(()->gateway.suggestAction(Map.of(),"https://careers.example.test")).hasMessage("WEB_ACTION_PROVIDER_UNAVAILABLE");
    }finally{server.stop(0);}
  }
  @Test void publicCompanyMetadataDoesNotChangeExistingTargetHashShape() throws Exception {
    var server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
    server.createContext("/api/v1/job-postings/p",exchange->{
      byte[] body="{\"title\":\"Posting\",\"companyName\":\"Synthetic Company\",\"applyUrl\":\"https://careers.example.test/apply\",\"positions\":[{\"id\":\"j\",\"name\":\"Engineer\"}]}".getBytes(StandardCharsets.UTF_8);
      exchange.sendResponseHeaders(200,body.length);exchange.getResponseBody().write(body);exchange.close();
    });server.start();
    try {
      var gateway=new FormWorkspaceGateway("http://127.0.0.1:"+server.getAddress().getPort(),"unused","unused","unused");
      var prior=gateway.materialTarget("p","j");var current=gateway.actionTarget("p","j");
      assertThat(current.target()).isEqualTo(prior);assertThat(prior.keySet()).containsExactlyInAnyOrder("sourcePosting","sourcePosition","applicationUrl","title","positionName");
      assertThat(current.metadata()).isEqualTo(Map.of("company","Synthetic Company","posting","Posting","position","Engineer"));
    } finally {server.stop(0);}
  }
  @Test void privateGatewaySendsOnlyOriginAndInternalCredentialAndChecksResponseHeader() throws Exception {
    var seen=new AtomicReference<Map<String,Object>>();var origin=new AtomicReference<String>();var auth=new AtomicReference<String>();
    var upgrade=new AtomicReference<String>();var http2Settings=new AtomicReference<String>();
    var server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
    server.createContext("/internal/web-action/suggest",exchange->{
      seen.set(FormObservationValidator.read(new String(exchange.getRequestBody().readAllBytes(),StandardCharsets.UTF_8)));
      origin.set(exchange.getRequestHeaders().getFirst("X-Jobis-Page-Origin"));auth.set(exchange.getRequestHeaders().getFirst("Authorization"));
      upgrade.set(exchange.getRequestHeaders().getFirst("Upgrade"));http2Settings.set(exchange.getRequestHeaders().getFirst("HTTP2-Settings"));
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
      assertThat(upgrade.get()).isNull();assertThat(http2Settings.get()).isNull();
      assertThat(response.suggestion().get("element_ref")).isNull();
      assertThatThrownBy(()->gateway.suggestAction(request,"https://user:private-marker@careers.example.test"))
          .isInstanceOf(FormWorkspaceService.Failure.class).hasMessage("WEB_ACTION_ORIGIN_INVALID");
    } finally {server.stop(0);}
  }
}
