package com.jobis.api.formobservation;

import java.util.*;

/** 한 이력 행의 항목 관계만 전달한다. 원본 preview와 승인 hash는 변경하지 않는다. */
final class WebActionSourceGroups {
  private final Map<String,String> aliases=new LinkedHashMap<>();
  WebActionSourceGroups(List<Map<String,Object>> approved) {
    for(var material:approved) {
      String ref=recordRef(material);
      if(ref!=null)aliases.computeIfAbsent(ref,ignored->"g"+aliases.size());
    }
  }
  static String recordRef(Map<String,Object> material) {
    if(!"profile".equals(material.get("kind")))return null;
    Object row=material.get("rowId"),field=material.get("fieldKey");
    if(!(row instanceof String id)||!(field instanceof String key)||!key.matches("[A-Za-z][A-Za-z0-9]{0,39}"))return null;
    try {if(!UUID.fromString(id).toString().equals(id))return null;}catch(IllegalArgumentException error){return null;}
    return ("profile:"+id+":"+key).equals(material.get("materialRef"))?"profile:"+id:null;
  }
  static void describe(Map<String,Object> material,Map<String,Object> target) {
    String record=recordRef(material);
    if(record!=null){target.put("sourceRecordRef",record);target.put("sourceFieldKey",material.get("fieldKey"));}
  }
  Object modelLabel(Map<String,Object> material) {
    String kind=(String)material.get("kind");
    Object label=material.get("answer".equals(kind)?"question":"file".equals(kind)?"title":"label");
    String alias=aliases.get(recordRef(material));
    return alias==null?label:label+" [승인 이력 묶음 "+alias+"]";
  }
  String alias(Map<String,Object> material){return aliases.get(recordRef(material));}
}
