package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.*;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.junit.jupiter.api.Test;

/** 로컬 HTTP 대역으로 실제 gateway의 내부 헤더·제한 응답 계약을 검증한다. */
class QuestionGatewayTest {
  @Test void forwardsOnlyModelObservationAndValidatedOrigin()throws Exception{
    var server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);var seen=new ArrayList<String>();
    server.createContext("/internal/question-selection/suggest",exchange->{
      seen.add(exchange.getRequestHeaders().getFirst("X-Jobis-Page-Origin"));
      seen.add(exchange.getRequestHeaders().getFirst("Authorization"));
      seen.add(new String(exchange.getRequestBody().readAllBytes(),StandardCharsets.UTF_8));
      exchange.getResponseHeaders().add("X-Question-Model-Ref","synthetic-model");
      byte[] response="{\"question_refs\":[],\"next_action\":{\"action\":\"done\",\"element_ref\":null},\"model_ref\":\"synthetic-model\"}".getBytes(StandardCharsets.UTF_8);
      exchange.sendResponseHeaders(200,response.length);exchange.getResponseBody().write(response);exchange.close();
    });server.start();
    try{
      var gateway=new FormWorkspaceGateway("http://127.0.0.1:"+server.getAddress().getPort(),"","","x".repeat(32));
      var data=Map.<String,Object>of("schema_version","generic-question-model-observation.v1","history",List.of(),"elements",List.of());
      var response=gateway.suggestQuestions(data,"https://careers.example.test");
      assertThat(response.modelRef()).isEqualTo("synthetic-model");assertThat(response.suggestion()).containsOnlyKeys("question_refs","next_action");
      assertThat(seen).containsExactly("https://careers.example.test","Bearer "+"x".repeat(32),FormObservationValidator.canonical(data));
      assertThatThrownBy(()->gateway.suggestQuestions(data,"https://careers.example.test/path")).hasMessage("WEB_ACTION_ORIGIN_INVALID");
      assertThat(seen).hasSize(3);
    }finally{server.stop(0);}
  }
}
