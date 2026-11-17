package com.jobis.api.formobservation;

import com.jobis.api.applicationprofile.ApplicationProfileSchema;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * 저장하지 않았지만 저장한 항목에서 정해지는 값(2026-11-16 사용자 지시).
 * 자격명 '리눅스마스터 1급' → 등급 '1급', '정보보안기사' → '기사'. 시험명 'TOEIC' → 만점 '990'.
 * 이름에 적힌 글자와 시험 제도로 정해진 값만 쓴다. 알 수 없으면 만들지 않는다.
 */
final class ProfileDerivedValue {
  private ProfileDerivedValue() {}
  record Derived(String sourceKey,String fieldKey,String value) {}

  private static final Pattern LEVEL=Pattern.compile("([1-9]\\s*급|[1-9]\\s*종\\s*(?:보통|대형|소형|특수)?|[IVX]{1,4}\\s*급)");
  // 긴 이름부터 본다('산업기사'가 '기사'보다 먼저).
  private static final List<String> TITLES=List.of("산업기사","기능사","기술사","기능장","기사");
  // 시험 제도로 정해진 만점. 등급제 시험(OPIc·TOEIC Speaking 등급 표기·JLPT 급수)은 넣지 않는다.
  private static final Map<String,String> MAX_SCORES=Map.ofEntries(
      Map.entry("toeic","990"),Map.entry("토익","990"),Map.entry("toeicspeaking","200"),Map.entry("토익스피킹","200"),
      Map.entry("toeicwriting","200"),Map.entry("toefl","120"),Map.entry("toeflibt","120"),Map.entry("토플","120"),
      Map.entry("teps","600"),Map.entry("newteps","600"),Map.entry("텝스","600"),Map.entry("ielts","9.0"),Map.entry("아이엘츠","9.0"),
      Map.entry("gtelp","100"),Map.entry("지텔프","100"),Map.entry("hsk","300"),Map.entry("jpt","990"),Map.entry("toss","200"));

  static List<Derived> of(ApplicationProfileSchema.Kind kind,Map<String,String> values) {
    var result=new ArrayList<Derived>();
    if(kind==ApplicationProfileSchema.Kind.CERTIFICATION) {
      String grade=grade(values.getOrDefault("name",""));
      if(grade!=null)result.add(new Derived("name","grade",grade));
    } else if(kind==ApplicationProfileSchema.Kind.LANGUAGE) {
      String max=maxScore(values.getOrDefault("testName",""));
      if(max!=null)result.add(new Derived("testName","maxScore",max));
    }
    return result;
  }

  static String grade(String name) {
    String text=name==null?"":name.strip();
    var level=LEVEL.matcher(text);
    if(level.find())return level.group(1).replaceAll("\\s+","");
    for(String title:TITLES)if(text.endsWith(title))return title;
    return null;
  }

  static String maxScore(String testName) {
    String key=testName==null?"":testName.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9가-힣]","");
    return key.isEmpty()?null:MAX_SCORES.get(key);
  }
}
