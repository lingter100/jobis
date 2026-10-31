package com.jobis.api.formobservation;

import static com.jobis.api.formobservation.InputApprovalInput.*;
import java.util.*;
import org.springframework.stereotype.Service;

/** 모델은 자료 선택만 제안한다. 원문·회원 ID·실행권은 모델 요청에 포함하지 않는다. */
@Service
public class MaterialSuggestionService {
  private final InputApprovalService approvals;
  private final FormWorkspaceGateway gateway;
  public MaterialSuggestionService(InputApprovalService approvals,FormWorkspaceGateway gateway) {this.approvals=approvals;this.gateway=gateway;}
  private static void require(boolean ok,int status,String code){if(!ok)throw new FormWorkspaceService.Failure(status,code);}
  private static Map<String,Object> row(String ref,String selected,String reason) {
    var value=new LinkedHashMap<String,Object>();value.put("fieldRef",ref);value.put("materialRef",selected);value.put("reason",reason);return value;
  }
  @SuppressWarnings("unchecked")
  public Map<String,Object> suggest(long owner,Suggestion input) {
    var context=approvals.suggestionContext(owner,input);
    var materials=(List<Map<String,Object>>)context.preview().get("materials");
    var requests=new ArrayList<Map<String,Object>>();var results=new LinkedHashMap<String,Map<String,Object>>();
    var aliases=new LinkedHashMap<String,Map<String,String>>();var fields=new LinkedHashMap<String,String>();
    for(String ref:input.fieldRefs()) {
      var field=context.input().fields().stream().filter(f->f.ref().equals(ref)).findFirst().orElseThrow();
      if(field.kind()==Kind.TEXT && field.controlType()==null) {results.put(ref,row(ref,null,"OBSERVATION_REFRESH_REQUIRED"));continue;}
      var candidates=new ArrayList<Map<String,Object>>();var reverse=new LinkedHashMap<String,String>();
      for(var material:materials) {
        try {approvals.validateField(field,material);}catch(FormWorkspaceService.Failure error){if(error.status!=422)throw error;continue;}
        var candidate=new LinkedHashMap<String,Object>();String alias="r"+candidates.size(),kind=(String)material.get("kind");
        String label=(String)material.get(kind.equals("answer")?"question":kind.equals("file")?"title":"label");
        if(label==null || label.isBlank() || label.length()>2000)continue;
        candidate.put("material_ref",alias);candidate.put("kind",kind);candidate.put("label",label);
        candidate.put("question",kind.equals("answer")?label:null);candidate.put("application","selected");candidate.put("boolean",null);
        String text=(String)material.get("text");
        candidate.put("characters",text==null?null:text.codePointCount(0,text.length()));candidate.put("utf16_units",text==null?null:text.length());
        candidate.put("media_type",kind.equals("file")?((Map<?,?>)material.get("file")).get("mimeType"):null);
        if(kind.equals("file"))candidate.put("purpose",material.get("purpose"));
        reverse.put(alias,(String)material.get("materialRef"));candidates.add(candidate);
      }
      if(candidates.isEmpty() || candidates.size()>40) {results.put(ref,row(ref,null,candidates.isEmpty()?"NO_ELIGIBLE_MATERIAL":"TOO_MANY_CANDIDATES"));continue;}
      var description=new LinkedHashMap<String,Object>();
      description.put("kind",field.kind()==Kind.TEXT ? switch(field.controlType()){case INPUT->"input";case TEXTAREA->"textarea";case EDITOR->"editor";} : field.kind().name().toLowerCase(Locale.ROOT));
      description.put("label",field.label());description.put("required",field.required());description.put("max_length",field.maxLength());
      description.put("accept",String.join(",",field.accept()));
      String fieldAlias="q"+requests.size();fields.put(fieldAlias,ref);aliases.put(fieldAlias,reverse);
      requests.add(Map.of("field_ref",fieldAlias,"field",description,"candidates",candidates));
    }
    String model="not_called";
    if(!requests.isEmpty()) {
      require(FormWorkspaceService.json(requests).getBytes(java.nio.charset.StandardCharsets.UTF_8).length<299000,413,"MATERIAL_SUGGESTION_TOO_LARGE");
      var response=gateway.suggestMaterials(Map.of("contract_version","material-match.v1","items",requests));
      require(response!=null && response.keySet().equals(Set.of("contract_version","model_ref","suggestions"))
          && "material-match.v1".equals(response.get("contract_version")),502,"MATERIAL_SUGGESTION_INVALID");
      require(response.get("model_ref") instanceof String m && m.matches("[A-Za-z0-9_.:/-]{1,200}"),502,"MATERIAL_SUGGESTION_INVALID");
      model=(String)response.get("model_ref");
      require(response.get("suggestions") instanceof List<?> list && list.size()==requests.size(),502,"MATERIAL_SUGGESTION_INVALID");
      var seen=new HashSet<String>();
      for(Object raw:(List<?>)response.get("suggestions")) {
        require(raw instanceof Map,502,"MATERIAL_SUGGESTION_INVALID");var item=(Map<?,?>)raw;
        require(item.keySet().equals(Set.of("field_ref","material_ref")),502,"MATERIAL_SUGGESTION_INVALID");
        require(item.get("field_ref") instanceof String f && fields.containsKey(f) && seen.add(f),502,"MATERIAL_SUGGESTION_INVALID");
        String f=(String)item.get("field_ref"),ref=fields.get(f);Object chosen=item.get("material_ref");
        require(chosen==null || chosen instanceof String s && aliases.get(f).containsKey(s),502,"MATERIAL_SUGGESTION_INVALID");
        results.put(ref,row(ref,chosen==null?null:aliases.get(f).get(chosen),chosen==null?"MODEL_ABSTAINED":"MODEL_SUGGESTION"));
      }
    }
    // 느린 모델을 기다리는 동안의 수정·탈퇴·기기 해제·원문 변경을 다시 확인한다.
    approvals.suggestionContext(owner,input);
    return Map.of("observationId",input.observationId(),"observationHash",input.observationHash(),"previewHash",input.previewHash(),
        "suggestions",input.fieldRefs().stream().map(results::get).toList(),"modelRef",model,
        "inputAuthorized",false,"submissionAuthorized",false);
  }
}
