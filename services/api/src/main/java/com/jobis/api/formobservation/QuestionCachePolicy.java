package com.jobis.api.formobservation;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 조회용 재사용 판정이다. 저장된 문항은 지원서 입력 승인이나 전체 문항 확인 증거가 아니다. */
final class QuestionCachePolicy {
  // 공개 FormCheck와 같은 보수적 초기 갱신 주기. 시간이 지나도 저장 원문은 삭제하지 않는다.
  static final long FRESH_SECONDS = 300;
  private QuestionCachePolicy() {}

  static Map<String,Object> describe(Map<String,Object> observation, boolean unchanged, Instant now) {
    var out = new LinkedHashMap<String,Object>();
    out.put("scope", "member_position");
    out.put("previewReusable", false); out.put("authenticatedReusable", false);
    out.put("observedAt", null); out.put("refreshAfter", null);
    out.put("reason", observation == null ? "NOT_COLLECTED" : "CONTEXT_RECHECK_REQUIRED");
    if (observation == null || !("private-lg-question-observation.v1".equals(observation.get("contractVersion"))||"generic-question-observation.v1".equals(observation.get("contractVersion")))
        || !(observation.get("collection") instanceof Map<?,?> collection)) return out;
    Instant observed;
    try { observed = Instant.parse((String)collection.get("observedAt")); }
    catch (RuntimeException invalid) { return out; }
    out.put("observedAt", observed.toString());
    out.put("refreshAfter", observed.plusSeconds(FRESH_SECONDS).toString());
    if (!unchanged) return out;
    if (observed.isAfter(now) || !now.isBefore(observed.plusSeconds(FRESH_SECONDS))) {
      out.put("reason", "REFRESH_REQUIRED"); return out;
    }
    if("generic-question-observation.v1".equals(observation.get("contractVersion"))){
      // 재표시는 부분 관찰 재사용일 뿐, 전체 양식이 확인됐다는 뜻이 아니다.
      boolean nonempty=collection.get("pages") instanceof List<?> pages&&pages.stream().anyMatch(p->p instanceof Map<?,?> page&&page.get("questions") instanceof List<?> qs&&!qs.isEmpty());
      if(!nonempty){out.put("reason","PARTIAL_RESULT");return out;}
      out.put("previewReusable",true);out.put("authenticatedReusable",Boolean.TRUE.equals(observation.get("includeAuthenticated")));
      out.put("reason","SAVED_PARTIAL_QUESTIONS");return out;
    }
    // 일부 분야의 실패·빈 결과를 전체 문항을 확인한 캐시로 취급하지 않는다.
    if (!(collection.get("sectors") instanceof List<?> sectors) || sectors.isEmpty()
        || !sectors.stream().allMatch(s -> s instanceof Map<?,?> sector
            && "observed".equals(sector.get("status"))
            && sector.get("questions") instanceof List<?> qs && !qs.isEmpty())) {
      out.put("reason", "PARTIAL_RESULT"); return out;
    }
    out.put("previewReusable", true); out.put("reason", "SAVED_PREVIEW");
    if (collection.get("formMetadata") instanceof Map<?,?> form
        && "authenticated".equals(form.get("authentication")) && "observed".equals(form.get("status"))
        && form.get("questions") instanceof List<?> questions
        && sectors.stream().allMatch(s -> {
          var sector = (Map<?,?>)s;
          var preview = (List<?>)sector.get("questions");
          var matched = questions.stream().filter(q -> q instanceof Map<?,?> item
              && sector.get("id").equals(item.get("sectorId"))).toList();
          if (matched.size() != preview.size()) return false;
          for (int i=0; i<preview.size(); i++) {
            var q=(Map<?,?>)preview.get(i); var item=(Map<?,?>)matched.get(i);
            if (!q.get("order").equals(item.get("sequence"))
                || !q.get("text").toString().trim().equals(item.get("text").toString().trim())) return false;
          }
          return true;
        })) {
      out.put("authenticatedReusable", true); out.put("reason", "SAVED_AUTHENTICATED_METADATA");
    }
    return out;
  }
}
