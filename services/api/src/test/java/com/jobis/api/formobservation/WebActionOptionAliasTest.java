package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class WebActionOptionAliasTest {
  @Test void sameMeaningLabelsMatchOnlyWithinOneGroup() {
    assertThat(WebActionOptionAlias.equivalent("남성","남")).isTrue();
    assertThat(WebActionOptionAlias.equivalent("남성","여")).isFalse();
    assertThat(WebActionOptionAlias.equivalent("어머니","모")).isTrue();
    assertThat(WebActionOptionAlias.equivalent("대한민국","한국")).isTrue();
    assertThat(WebActionOptionAlias.equivalent("군필","군필")).isTrue();
    // '부모'는 대응표에 없어 '부'·'모' 어느 쪽과도 같다고 보지 않는다.
    assertThat(WebActionOptionAlias.equivalent("부모","부")).isFalse();
    assertThat(WebActionOptionAlias.equivalent("","남")).isFalse();
  }
}
