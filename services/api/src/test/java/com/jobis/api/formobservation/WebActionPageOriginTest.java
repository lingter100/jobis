package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.*;
import org.junit.jupiter.api.Test;

class WebActionPageOriginTest {
  @Test void currentPageFragmentDoesNotRelaxOriginOrNetworkRequestChecks() {
    assertThat(WebActionInput.pageOrigin("https://careers.example.com/apply?mode=draft#step=2"))
        .isEqualTo("https://careers.example.com");
    assertThat(WebActionInput.pageOrigin("https://CAREERS.example.com:443/apply#/education"))
        .isEqualTo("https://careers.example.com");
    for(String url:new String[]{"https://careers.example.com/apply#step=2","https://careers.example.com#step=2"}) {
      assertThatThrownBy(()->WebActionInput.origin(url,false)).hasMessage("WEB_ACTION_ORIGIN_INVALID");
      assertThatThrownBy(()->WebActionInput.origin(url,true)).hasMessage("WEB_ACTION_ORIGIN_INVALID");
    }
    for(String url:new String[]{"http://careers.example.com/apply#step=2","https://user:password@careers.example.com/#step=2",
        "https://careers.example.com:444/apply#step=2","https://127.0.0.1/apply#step=2","https://host.local/apply#step=2","//careers.example.com/#step=2"})
      assertThatThrownBy(()->WebActionInput.pageOrigin(url)).hasMessage("WEB_ACTION_ORIGIN_INVALID");
  }
}
