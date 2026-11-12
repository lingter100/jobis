package com.jobis.api.community.service;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** 두벌식 자판 변환과 자모 편집 거리 (S15P31B103-288, EXP-0178) */
class HangulTextTest {

  @Test
  void latinKeysAreComposedIntoHangul() {
    assertThat(HangulText.toHangul("tkrhk")).isEqualTo("사과");
    assertThat(HangulText.toHangul("auswjq")).isEqualTo("면접");
    assertThat(HangulText.toHangul("vhxmvhffldh")).isEqualTo("포트폴리오");
    // 받침이 다음 음절 초성으로 넘어가는 경우
    assertThat(HangulText.toHangul("dkssudgktpdy")).isEqualTo("안녕하세요");
    // 겹받침과 겹받침의 뒤 낱자가 넘어가는 경우
    assertThat(HangulText.toHangul("ekfr")).isEqualTo("닭");
    assertThat(HangulText.toHangul("dlfrdj")).isEqualTo("읽어");
    // Shift 쌍자음, 대문자, 띄어쓰기
    assertThat(HangulText.toHangul("Rkcl")).isEqualTo("까치");
    assertThat(HangulText.toHangul("Tkdwk")).isEqualTo("쌍자"); // T = ㅆ
    assertThat(HangulText.toHangul("dkdlTm")).isEqualTo("아이쓰");
    assertThat(HangulText.toHangul("qkqh dkso")).isEqualTo("바보 아내");
  }

  @Test
  void inputThatIsNotKoreanTypedInLatinIsNotConverted() {
    assertThat(HangulText.toHangul("test")).isNull(); // ㅅㄷㄴㅅ: 낱자만 남는다
    assertThat(HangulText.toHangul("java")).isNull();
    assertThat(HangulText.toHangul("java8")).isNull();
    assertThat(HangulText.toHangul("면접")).isNull();
  }

  @Test
  void hangulIsTurnedBackIntoLatinKeys() {
    assertThat(HangulText.toLatin("ㅓㅁㅍㅁ")).isEqualTo("java");
    assertThat(HangulText.toLatin("ㄱㄷㅁㅊㅅ")).isEqualTo("react");
    assertThat(HangulText.toLatin("네갸ㅜㅎ")).isEqualTo("spring");
    assertThat(HangulText.toLatin("닭 ㅘ")).isEqualTo("ekfr hk");
    assertThat(HangulText.containsLooseJamo("ㅓㅁㅍㅁ")).isTrue();
    assertThat(HangulText.containsLooseJamo("사과")).isFalse();
  }

  @Test
  void jamoDistanceCountsSingleJamoTypos() {
    assertThat(HangulText.jamoDistance("삼성잔자", "삼성전자")).isEqualTo(1);
    assertThat(HangulText.jamoDistance("코딩태스트", "코딩테스트")).isEqualTo(1);
    assertThat(HangulText.jamoDistance("카카오", "카카오")).isZero();
    assertThat(HangulText.decompose("삼성전자")).hasSize(11);
  }

  @Test
  void searchAlternateQueryNeedsAtLeastTwoCharacters() {
    assertThat(CommunitySearchService.alternateQuery("tkrhk")).isEqualTo("사과");
    assertThat(CommunitySearchService.alternateQuery("ㅓㅁㅍㅁ")).isEqualTo("java");
    assertThat(CommunitySearchService.alternateQuery("rk")).isNull(); // 가: 한 글자
    assertThat(CommunitySearchService.alternateQuery("면접")).isNull();
    assertThat(CommunitySearchService.likePattern("면접 100%_!")).isEqualTo("%면접100!%!_!!%");
  }
}
