package com.jobis.api.community.service;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * 한글 검색 보조 (S15P31B103-288). 두벌식 자판 기준으로 영문 자판 입력을 한글로 조합하고(tkrhk → 사과), 한글 자판으로 친 영문을 자판
 * 글자로 되돌린다(ㅓㅁㅍㅁ → java). 자모 단위 편집 거리도 계산한다. 사전 없이 규칙으로만 동작한다.
 */
final class HangulText {

  private static final int SYLLABLE_BASE = 0xAC00;
  private static final int SYLLABLE_LAST = 0xD7A3;
  private static final String INITIALS = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
  private static final String MEDIALS = "ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ";
  /** 0번은 받침 없음 */
  private static final String FINALS = " ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ";

  private static final String LOWER_KEYS = "qwertyuiopasdfghjklzxcvbnm";
  private static final String LOWER_JAMO = "ㅂㅈㄷㄱㅅㅛㅕㅑㅐㅔㅁㄴㅇㄹㅎㅗㅓㅏㅣㅋㅌㅊㅍㅠㅜㅡ";
  private static final String SHIFT_KEYS = "QWERTOP";
  private static final String SHIFT_JAMO = "ㅃㅉㄸㄲㅆㅒㅖ";

  /** 두 낱자를 이어 친 겹모음·겹받침. 키 = 앞 낱자 + 뒤 낱자 */
  private static final Map<String, Character> COMPOUND_VOWELS =
      Map.of("ㅗㅏ", 'ㅘ', "ㅗㅐ", 'ㅙ', "ㅗㅣ", 'ㅚ', "ㅜㅓ", 'ㅝ', "ㅜㅔ", 'ㅞ', "ㅜㅣ", 'ㅟ', "ㅡㅣ", 'ㅢ');

  private static final Map<String, Character> COMPOUND_FINALS = new HashMap<>();

  /** 낱자 → 자판 글자. 겹모음·겹받침은 두 글자다. */
  private static final Map<Character, String> KEYS_BY_JAMO = new HashMap<>();

  static {
    String[][] finals = {
      {"ㄱㅅ", "ㄳ"}, {"ㄴㅈ", "ㄵ"}, {"ㄴㅎ", "ㄶ"}, {"ㄹㄱ", "ㄺ"}, {"ㄹㅁ", "ㄻ"}, {"ㄹㅂ", "ㄼ"},
      {"ㄹㅅ", "ㄽ"}, {"ㄹㅌ", "ㄾ"}, {"ㄹㅍ", "ㄿ"}, {"ㄹㅎ", "ㅀ"}, {"ㅂㅅ", "ㅄ"}
    };
    for (String[] pair : finals) {
      COMPOUND_FINALS.put(pair[0], pair[1].charAt(0));
    }
    for (int i = 0; i < LOWER_KEYS.length(); i++) {
      KEYS_BY_JAMO.put(LOWER_JAMO.charAt(i), String.valueOf(LOWER_KEYS.charAt(i)));
    }
    for (int i = 0; i < SHIFT_KEYS.length(); i++) {
      KEYS_BY_JAMO.put(SHIFT_JAMO.charAt(i), String.valueOf(SHIFT_KEYS.charAt(i)));
    }
    COMPOUND_VOWELS.forEach(
        (parts, jamo) -> KEYS_BY_JAMO.put(jamo, keysOf(parts.charAt(0)) + keysOf(parts.charAt(1))));
    COMPOUND_FINALS.forEach(
        (parts, jamo) -> KEYS_BY_JAMO.put(jamo, keysOf(parts.charAt(0)) + keysOf(parts.charAt(1))));
  }

  private HangulText() {}

  /**
   * 영문 자판으로 친 글자를 두벌식 한글로 조합한다. 영문자·공백 밖의 글자가 있거나 조합 결과에 완성되지 않은 낱자가 남으면 한글을 의도한 입력이
   * 아니라고 보고 null을 준다(예: test → ㅅㄷㄴㅅ는 null).
   */
  static String toHangul(String input) {
    List<Character> jamo = new ArrayList<>();
    for (char ch : input.toCharArray()) {
      if (ch == ' ') {
        jamo.add(' ');
        continue;
      }
      int shift = SHIFT_KEYS.indexOf(ch);
      if (shift >= 0) {
        jamo.add(SHIFT_JAMO.charAt(shift));
        continue;
      }
      int key = LOWER_KEYS.indexOf(Character.toLowerCase(ch));
      if (key < 0 || ch > 'z') {
        return null;
      }
      jamo.add(LOWER_JAMO.charAt(key));
    }
    String composed = compose(jamo);
    for (char ch : composed.toCharArray()) {
      if (ch != ' ' && !isSyllable(ch)) {
        return null;
      }
    }
    return composed;
  }

  /** 한글 낱자(ㄱ~ㅣ)가 하나라도 있으면 true. 한글 자판으로 영문을 친 입력의 표시로 쓴다. */
  static boolean containsLooseJamo(String input) {
    return input.chars().anyMatch(ch -> ch >= 'ㄱ' && ch <= 'ㅣ');
  }

  /** 한글을 두벌식 자판 글자(소문자)로 되돌린다. 한글이 아닌 글자는 그대로 둔다. */
  static String toLatin(String input) {
    StringBuilder out = new StringBuilder();
    for (char ch : input.toCharArray()) {
      if (isSyllable(ch)) {
        int index = ch - SYLLABLE_BASE;
        out.append(keysOf(INITIALS.charAt(index / (21 * 28))));
        out.append(keysOf(MEDIALS.charAt(index % (21 * 28) / 28)));
        if (index % 28 > 0) {
          out.append(keysOf(FINALS.charAt(index % 28)));
        }
      } else {
        String keys = KEYS_BY_JAMO.get(ch);
        out.append(keys == null ? String.valueOf(ch) : keys);
      }
    }
    return out.toString().toLowerCase(Locale.ROOT);
  }

  /** 완성 음절을 초성·중성·종성 낱자로 나눈다. 한글이 아닌 글자는 그대로 둔다. 편집 거리 계산용이다. */
  static List<Character> decompose(String input) {
    List<Character> out = new ArrayList<>();
    for (char ch : input.toCharArray()) {
      if (isSyllable(ch)) {
        int index = ch - SYLLABLE_BASE;
        out.add(INITIALS.charAt(index / (21 * 28)));
        out.add(MEDIALS.charAt(index % (21 * 28) / 28));
        if (index % 28 > 0) {
          out.add(FINALS.charAt(index % 28));
        }
      } else {
        out.add(ch);
      }
    }
    return out;
  }

  /** 자모 단위 레벤슈타인 거리 (삼성잔자 ↔ 삼성전자 = 1) */
  static int jamoDistance(String left, String right) {
    List<Character> a = decompose(left);
    List<Character> b = decompose(right);
    int[] previous = new int[b.size() + 1];
    int[] current = new int[b.size() + 1];
    for (int j = 0; j <= b.size(); j++) {
      previous[j] = j;
    }
    for (int i = 1; i <= a.size(); i++) {
      current[0] = i;
      for (int j = 1; j <= b.size(); j++) {
        int cost = a.get(i - 1).equals(b.get(j - 1)) ? 0 : 1;
        current[j] =
            Math.min(Math.min(current[j - 1] + 1, previous[j] + 1), previous[j - 1] + cost);
      }
      int[] swap = previous;
      previous = current;
      current = swap;
    }
    return previous[b.size()];
  }

  private static String keysOf(char jamo) {
    String keys = KEYS_BY_JAMO.get(jamo);
    return keys == null ? String.valueOf(jamo) : keys;
  }

  private static boolean isSyllable(char ch) {
    return ch >= SYLLABLE_BASE && ch <= SYLLABLE_LAST;
  }

  private static boolean isVowel(char ch) {
    return MEDIALS.indexOf(ch) >= 0;
  }

  /** 두벌식 입력기처럼 낱자를 음절로 조합한다. 받침 뒤에 모음이 오면 받침(겹받침이면 뒤 낱자)을 다음 음절 초성으로 넘긴다. */
  private static String compose(List<Character> jamo) {
    StringBuilder out = new StringBuilder();
    Character initial = null;
    Character medial = null;
    Character fin = null;
    for (char ch : jamo) {
      if (ch == ' ') {
        flush(out, initial, medial, fin);
        initial = null;
        medial = null;
        fin = null;
        out.append(' ');
      } else if (isVowel(ch)) {
        if (fin != null) {
          // 받침이 다음 음절의 초성이 된다. 겹받침이면 뒤 낱자만 넘어간다.
          char moved = fin;
          Character kept = null;
          for (Map.Entry<String, Character> entry : COMPOUND_FINALS.entrySet()) {
            if (entry.getValue() == fin) {
              kept = entry.getKey().charAt(0);
              moved = entry.getKey().charAt(1);
            }
          }
          flush(out, initial, medial, kept);
          initial = moved;
          medial = ch;
          fin = null;
        } else if (medial != null) {
          Character compound = COMPOUND_VOWELS.get("" + medial + ch);
          if (compound != null) {
            medial = compound;
          } else {
            flush(out, initial, medial, null);
            initial = null;
            medial = ch;
          }
        } else if (initial != null) {
          medial = ch;
        } else {
          medial = ch;
        }
      } else {
        if (initial != null && medial != null && fin == null && FINALS.indexOf(ch) > 0) {
          fin = ch;
        } else if (fin != null && COMPOUND_FINALS.containsKey("" + fin + ch)) {
          fin = COMPOUND_FINALS.get("" + fin + ch);
        } else {
          flush(out, initial, medial, fin);
          initial = ch;
          medial = null;
          fin = null;
        }
      }
    }
    flush(out, initial, medial, fin);
    return out.toString();
  }

  private static void flush(StringBuilder out, Character initial, Character medial, Character fin) {
    if (initial != null && medial != null) {
      int code =
          SYLLABLE_BASE
              + (INITIALS.indexOf(initial) * 21 + MEDIALS.indexOf(medial)) * 28
              + (fin == null ? 0 : FINALS.indexOf(fin));
      out.append((char) code);
    } else if (initial != null) {
      out.append(initial.charValue());
    } else if (medial != null) {
      out.append(medial.charValue());
    }
  }
}
