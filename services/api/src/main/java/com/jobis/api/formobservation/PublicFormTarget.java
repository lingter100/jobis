package com.jobis.api.formobservation;

import java.util.regex.Pattern;

/** 공개 지원 주소의 제한된 정규화. 실제 링크의 일치는 외부 관찰기가 다시 확인한다. */
record PublicFormTarget(String platform, String source, String url) {
  private static final Pattern GREENHOUSE = Pattern.compile(
      "https://job-boards\\.greenhouse\\.io/([A-Za-z0-9_-]{1,80})/jobs/([1-9][0-9]{0,19})");
  private static final Pattern TOSS = Pattern.compile(
      "https://toss\\.im/career/(?:apply/basic/|job-detail\\?job_id=)([1-9][0-9]{0,19})");

  static PublicFormTarget parse(String url) {
    if (url == null || url.length() > 2048) throw new IllegalArgumentException("지원 주소 오류");
    var gh = GREENHOUSE.matcher(url);
    if (gh.matches()) return new PublicFormTarget("greenhouse", "greenhouse:"+gh.group(1)+":"+gh.group(2), url);
    var toss = TOSS.matcher(url);
    if (toss.matches()) return new PublicFormTarget("toss", "toss:"+toss.group(1),
        "https://toss.im/career/apply/basic/"+toss.group(1));
    throw new IllegalArgumentException("지원 플랫폼 미지원");
  }
}
