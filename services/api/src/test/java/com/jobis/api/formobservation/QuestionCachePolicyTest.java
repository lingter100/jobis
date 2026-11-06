package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.assertThat;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;

class QuestionCachePolicyTest {
  final Instant now=Instant.parse("2026-11-06T02:00:00Z");
  Map<String,Object> observation(String time,String status){
    return Map.of("contractVersion","private-lg-question-observation.v1","collection",
      Map.of("observedAt",time,"sectors",List.of(Map.of("id","7","status",status,
        "questions",List.of(Map.of("order",1,"text","합성 문항"))))));
  }
  @Test void expiryBoundaryFutureAndChangedContextDoNotReuse(){
    assertThat(QuestionCachePolicy.describe(observation(now.minusSeconds(299).toString(),"observed"),true,now).get("previewReusable")).isEqualTo(true);
    for(Instant time:List.of(now.minusSeconds(300),now.plusSeconds(1)))
      assertThat(QuestionCachePolicy.describe(observation(time.toString(),"observed"),true,now).get("previewReusable")).isEqualTo(false);
    assertThat(QuestionCachePolicy.describe(observation(now.toString(),"observed"),false,now).get("previewReusable")).isEqualTo(false);
  }
  @Test void missingPartialFailedAndOtherContractsCannotMasqueradeAsReusable(){
    assertThat(QuestionCachePolicy.describe(null,true,now).get("reason")).isEqualTo("NOT_COLLECTED");
    for(String status:List.of("unparsed","unavailable","needs_auth","failed"))
      assertThat(QuestionCachePolicy.describe(observation(now.toString(),status),true,now).get("previewReusable")).isEqualTo(false);
    assertThat(QuestionCachePolicy.describe(Map.of("capture",Map.of("observedAt",now.toString())),true,now).get("previewReusable")).isEqualTo(false);
  }
  @Test void authenticatedMetadataMustMatchEveryPreviewSectorAndQuestion(){
    var value=new LinkedHashMap<>(observation(now.toString(),"observed"));
    var collection=new LinkedHashMap<>((Map<String,Object>)value.get("collection"));value.put("collection",collection);
    for(String sector:List.of("7","9")){
      collection.put("formMetadata",Map.of("status","observed","authentication","authenticated",
        "questions",List.of(Map.of("sectorId",sector,"sequence",1,"text","합성 문항"))));
      assertThat(QuestionCachePolicy.describe(value,true,now).get("authenticatedReusable")).isEqualTo(sector.equals("7"));
    }
    collection.put("formMetadata",Map.of("status","observed","authentication","authenticated",
      "questions",List.of(Map.of("sectorId","7","sequence",1,"text","다른 문항"))));
    assertThat(QuestionCachePolicy.describe(value,true,now).get("authenticatedReusable")).isEqualTo(false);
  }
}
