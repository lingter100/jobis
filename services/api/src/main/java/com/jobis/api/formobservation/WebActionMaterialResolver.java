package com.jobis.api.formobservation;

import java.util.*;
import org.springframework.stereotype.Service;

/** 승인된 자료 설명만 모델로 비교한다. 본문·경로·파일 bytes는 모델에 전달하지 않는다. */
@Service
public class WebActionMaterialResolver {
  private final FormWorkspaceGateway gateway;
  public WebActionMaterialResolver(FormWorkspaceGateway gateway) {this.gateway=gateway;}
  private static void require(boolean ok,String code){if(!ok)throw new FormWorkspaceService.Failure(422,code);}
  /** multiple 칸만 집합 선택을 요청한다. 단일 결과를 같은 종류의 모든 파일로 확대하지 않는다. */
  @SuppressWarnings("unchecked")
  List<Map<String,Object>> selectFiles(WebActionInput.Element element,List<Map<String,Object>> materials) {
    require("file".equals(element.type())&&Boolean.TRUE.equals(element.multiple()),"WEB_ACTION_MULTIPLE_REQUIRED");
    var eligible=materials.stream().filter(m->"file".equals(m.get("kind"))).toList();
    require(!eligible.isEmpty(),"WEB_ACTION_MATERIAL_MISSING");
    require(eligible.size()<=40,"WEB_ACTION_FILE_SET_BUDGET");
    var candidates=new ArrayList<Map<String,Object>>();
    for(var material:eligible) {
      var candidate=new LinkedHashMap<String,Object>();candidate.put("material_ref","r"+candidates.size());candidate.put("kind","file");
      candidate.put("label",material.get("title"));candidate.put("question",null);candidate.put("application","selected");candidate.put("boolean",null);
      candidate.put("characters",null);candidate.put("utf16_units",null);candidate.put("media_type",((Map<?,?>)material.get("file")).get("mimeType"));candidate.put("purpose",material.get("purpose"));candidates.add(candidate);
    }
    var field=new LinkedHashMap<String,Object>();field.put("kind","file");field.put("multiple",true);
    field.put("label",(Objects.toString(element.context(),"")+"\n"+element.name()).strip());field.put("required",Boolean.TRUE.equals(element.required()));field.put("max_length",null);
    field.put("accept",element.accept()==null?"":String.join(",",element.accept()));
    var response=gateway.suggestMaterialSet(Map.of("contract_version","material-set-match.v1","field",field,"candidates",candidates));
    require(response!=null&&"material-set-match.v1".equals(response.get("contract_version")),"WEB_ACTION_MATERIAL_RESPONSE_INVALID");
    require(response.get("material_refs") instanceof List<?> values&&!values.isEmpty()&&values.size()<=8,"WEB_ACTION_MATERIAL_UNCERTAIN");
    var refs=(List<?>)response.get("material_refs");var chosen=new TreeSet<Integer>();
    for(Object value:refs) {
      require(value instanceof String s&&s.matches("r[0-9]{1,2}"),"WEB_ACTION_MATERIAL_RESPONSE_INVALID");
      int index=Integer.parseInt(((String)value).substring(1));require(index<eligible.size()&&chosen.add(index),"WEB_ACTION_MATERIAL_RESPONSE_INVALID");
    }
    return chosen.stream().map(eligible::get).toList();
  }
  @SuppressWarnings("unchecked")
  Map<String,Object> select(WebActionInput.Element element,List<Map<String,Object>> materials) {
    boolean file="file".equals(element.type()),longText="textarea".equals(element.tag())||"textbox".equals(element.role())&&"div".equals(element.tag());
    var matchingKind=materials.stream().filter(m->file?"file".equals(m.get("kind")):
        "profile".equals(m.get("kind"))||longText&&"answer".equals(m.get("kind"))).toList();
    require(!matchingKind.isEmpty(),"WEB_ACTION_MATERIAL_MISSING");
    var eligible=matchingKind.stream().filter(m->{
      String text=(String)m.get("text");return text==null||element.maxLength()==null||text.length()<=element.maxLength();
    }).toList();
    require(!eligible.isEmpty(),"WEB_ACTION_MATERIAL_CONSTRAINT_MISMATCH");
    // 40개씩 독립 선택한 후보를 다시 비교한다. 큰 자료 범위를 조용히 잘라내지 않는다.
    var finalists=new ArrayList<Map<String,Object>>();
    for(int start=0;start<eligible.size();start+=40) {
      var chosen=choose(element,eligible.subList(start,Math.min(start+40,eligible.size())));
      // null은 '없음'과 '모호함'을 구분하지 못한다. 일부 묶음의 모호함을 버리고 다른 답을 확정하지 않는다.
      require(chosen!=null||eligible.size()<=40,"WEB_ACTION_MATERIAL_UNCERTAIN");
      if(chosen!=null)finalists.add(chosen);
    }
    require(!finalists.isEmpty(),"WEB_ACTION_MATERIAL_UNCERTAIN");
    var chosen=finalists.size()==1?finalists.getFirst():choose(element,finalists);
    require(chosen!=null,"WEB_ACTION_MATERIAL_UNCERTAIN");return chosen;
  }
  @SuppressWarnings("unchecked")
  private Map<String,Object> choose(WebActionInput.Element element,List<Map<String,Object>> materials) {
    var candidates=new ArrayList<Map<String,Object>>();
    for(var material:materials) {
      String kind=(String)material.get("kind"),text=(String)material.get("text");
      var candidate=new LinkedHashMap<String,Object>();candidate.put("material_ref","r"+candidates.size());candidate.put("kind",kind);
      candidate.put("label",material.get(kind.equals("answer")?"question":kind.equals("file")?"title":"label"));
      candidate.put("question",kind.equals("answer")?material.get("question"):null);candidate.put("application","selected");candidate.put("boolean",null);
      candidate.put("characters",text==null?null:text.codePointCount(0,text.length()));candidate.put("utf16_units",text==null?null:text.length());
      candidate.put("media_type",kind.equals("file")?((Map<?,?>)material.get("file")).get("mimeType"):null);
      if(kind.equals("file"))candidate.put("purpose",material.get("purpose"));candidates.add(candidate);
    }
    var field=new LinkedHashMap<String,Object>();
    field.put("kind","file".equals(element.type())?"file":"select".equals(element.tag())||"combobox".equals(element.role())?"select":"textarea".equals(element.tag())?"textarea":"input");
    field.put("label",(Objects.toString(element.context(),"")+"\n"+element.name()).strip());field.put("required",Boolean.TRUE.equals(element.required()));
    field.put("max_length",element.maxLength());field.put("accept","");
    var response=gateway.suggestMaterials(Map.of("contract_version","material-match.v1","items",List.of(Map.of("field_ref","q0","field",field,"candidates",candidates))));
    require(response!=null&&"material-match.v1".equals(response.get("contract_version"))&&response.get("suggestions") instanceof List<?> list&&list.size()==1,"WEB_ACTION_MATERIAL_RESPONSE_INVALID");
    Object raw=((List<?>)response.get("suggestions")).getFirst();
    require(raw instanceof Map<?,?>,"WEB_ACTION_MATERIAL_RESPONSE_INVALID");var selected=(Map<?,?>)raw;
    require(selected.keySet().equals(Set.of("field_ref","material_ref"))&&"q0".equals(selected.get("field_ref")),"WEB_ACTION_MATERIAL_RESPONSE_INVALID");
    if(selected.get("material_ref")==null)return null;
    require(selected.get("material_ref") instanceof String s&&s.matches("r[0-9]{1,2}"),"WEB_ACTION_MATERIAL_RESPONSE_INVALID");
    int index=Integer.parseInt(((String)selected.get("material_ref")).substring(1));
    require(index<materials.size(),"WEB_ACTION_MATERIAL_RESPONSE_INVALID");return materials.get(index);
  }
}
