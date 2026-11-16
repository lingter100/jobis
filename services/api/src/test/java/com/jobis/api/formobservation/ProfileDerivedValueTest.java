package com.jobis.api.formobservation;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.jobis.api.applicationprofile.ApplicationProfileSchema.Kind;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class ProfileDerivedValueTest {
  @Test void 자격명에_적힌_등급만_읽는다() {
    assertEquals("1급",ProfileDerivedValue.grade("리눅스마스터 1급"));
    assertEquals("기사",ProfileDerivedValue.grade("정보보안기사"));
    assertEquals("산업기사",ProfileDerivedValue.grade("정보처리산업기사"));
    assertEquals("2급",ProfileDerivedValue.grade("컴퓨터활용능력 2 급"));
    assertNull(ProfileDerivedValue.grade("SQLD"));
    assertNull(ProfileDerivedValue.grade(""));
  }
  @Test void 시험_제도로_정해진_만점만_넣는다() {
    assertEquals("990",ProfileDerivedValue.maxScore("TOEIC"));
    assertEquals("990",ProfileDerivedValue.maxScore(" 토익 "));
    assertEquals("200",ProfileDerivedValue.maxScore("TOEIC Speaking"));
    assertNull(ProfileDerivedValue.maxScore("OPIc"));
    assertNull(ProfileDerivedValue.maxScore("사내 영어시험"));
  }
  @Test void 구분에_맞는_항목만_만든다() {
    assertEquals(List.of(new ProfileDerivedValue.Derived("name","grade","1급")),
        ProfileDerivedValue.of(Kind.CERTIFICATION,Map.of("name","리눅스마스터 1급")));
    assertEquals(List.of(new ProfileDerivedValue.Derived("testName","maxScore","990")),
        ProfileDerivedValue.of(Kind.LANGUAGE,Map.of("testName","TOEIC","score","870")));
    assertTrue(ProfileDerivedValue.of(Kind.AWARD,Map.of("name","1급 표창")).isEmpty());
  }
}
