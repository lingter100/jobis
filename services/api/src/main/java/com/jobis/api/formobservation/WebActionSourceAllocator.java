package com.jobis.api.formobservation;

import com.jobis.api.applicationprofile.ApplicationProfileSchema;
import com.jobis.api.applicationprofile.ApplicationProfileService;
import java.util.*;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

/** 원문을 모델로 보내지 않고 카드 호환성과 사용자가 승인한 표시순서를 분리한다. */
@Service
public class WebActionSourceAllocator {
  private final ApplicationProfileService profiles;
  private final FormWorkspaceGateway gateway;
  private final ObjectMapper json;
  public WebActionSourceAllocator(ApplicationProfileService profiles,FormWorkspaceGateway gateway,ObjectMapper json){this.profiles=profiles;this.gateway=gateway;this.json=json;}
  private static void require(boolean ok,String code){if(!ok)throw new FormWorkspaceService.Failure(422,code);}
  record Choice(String record,String alias,List<String> eligible,String mode,String constraintStatus,String modelRef) {}
  private static boolean isField(WebActionInput.Element field) {
    String type=Objects.toString(field.type(),""),role=Objects.toString(field.role(),"");
    if(Set.of("hidden","password","file","submit").contains(type))return false;
    if("button".equals(type))return "button".equals(field.tag())&&Set.of("combobox","checkbox","radio").contains(role);
    return Set.of("input","textarea","select").contains(field.tag())||Set.of("textbox","combobox","checkbox","radio").contains(role);
  }
  private static boolean isBooleanChoice(WebActionInput.Element field) {
    return Set.of("checkbox","radio").contains(Objects.toString(field.type(),""))||
        Set.of("checkbox","radio").contains(Objects.toString(field.role(),""));
  }
  Map<String,Object> policy(long owner,WebActionSourceInput.Policy policy,List<Map<String,Object>> approved) {
    if(policy==null)return null;
    var profile=profiles.get(owner,Long.toString(owner));var selected=new HashSet<String>();
    for(var material:approved){String ref=WebActionSourceGroups.recordRef(material);if(ref!=null){
      require(((Number)material.get("revision")).longValue()==profile.revision(),"MATERIAL_REVISION_CHANGED");selected.add(ref);}}
    var order=profile.rows().stream().map(row->"profile:"+row.id()).filter(selected::contains).toList();
    require(order.size()==selected.size(),"WEB_ACTION_SOURCE_RECORD_CHANGED");
    return Map.of("version",policy.version(),"defaultOrder",policy.defaultOrder(),"constraintsFirst",policy.constraintsFirst(),
        "profileRevision",profile.revision(),"sourceRecordOrder",order);
  }
  static List<WebActionInput.Element> fields(WebActionSourceInput.Group group,WebActionSuggestionService.BoundObservation observation) {
    require(new HashSet<>(group.fieldRefs()).size()==group.fieldRefs().size()
        &&group.fieldRefs().contains(observation.suggestion().element_ref()),"WEB_ACTION_SOURCE_GROUP_INVALID");
    var fields=group.fieldRefs().stream().map(ref->observation.elements().stream().filter(e->ref.equals(e.ref())).findFirst()
        .orElseThrow(()->new FormWorkspaceService.Failure(422,"WEB_ACTION_SOURCE_GROUP_INVALID"))).toList();
    require(group.instructions().stream().mapToInt(String::length).sum()<=8000,"WEB_ACTION_SOURCE_GROUP_INVALID");
    require(fields.stream().allMatch(e->!Boolean.TRUE.equals(e.disabled())&&(!Boolean.TRUE.equals(e.readonly())||"combobox".equals(e.role()))&&
        isField(e)),"WEB_ACTION_SOURCE_GROUP_INVALID");
    var repeat=group.repeatEvidence();
    require(!repeat.kind().equals("explicit_add_control")||repeat.addControlRef()!=null&&observation.elements().stream()
        .anyMatch(e->e.ref().equals(repeat.addControlRef())&&("button".equals(e.role())||"button".equals(e.tag()))),"WEB_ACTION_SOURCE_GROUP_INVALID");
    require(!group.instructionCoverage().complete()||group.instructionCoverage().reasons().isEmpty(),"WEB_ACTION_SOURCE_GROUP_INVALID");return fields;
  }
  @SuppressWarnings("unchecked")
  Choice choose(long owner,WebActionSourceInput.Group group,List<WebActionInput.Element> fields,List<Map<String,Object>> approved,
      Set<String> excluded,Map<String,Object> policy,java.util.function.Consumer<WebActionMaterialResolver.ModelObservation> trace) {
    return choose(owner,group,fields,approved,excluded,policy,trace,List.of());
  }
  static List<List<WebActionInput.Element>> otherOccupiedFields(WebActionSourceInput.Group group,WebActionSuggestionService.BoundObservation observation) {
    if(group.otherOccupiedGroups()==null)return List.of();
    Set<String> scopes=new HashSet<>(Set.of(group.sourceScopeKey())),refs=new HashSet<>(group.fieldRefs());
    var result=new ArrayList<List<WebActionInput.Element>>();
    for(var other:group.otherOccupiedGroups()) {
      require(scopes.add(other.sourceScopeKey()),"WEB_ACTION_SOURCE_GROUP_INVALID");
      var fields=new ArrayList<WebActionInput.Element>();
      for(var ref:other.fieldRefs()) {
        require(refs.add(ref),"WEB_ACTION_SOURCE_GROUP_INVALID");
        var field=observation.elements().stream().filter(e->e.ref().equals(ref)).findFirst()
            .orElseThrow(()->new FormWorkspaceService.Failure(422,"WEB_ACTION_SOURCE_GROUP_INVALID"));
        require(isField(field),"WEB_ACTION_SOURCE_GROUP_INVALID");
        fields.add(field);
      }
      require(fields.size()>=2&&fields.stream().anyMatch(e->Boolean.TRUE.equals(e.valuePresent())),"WEB_ACTION_SOURCE_GROUP_INVALID");result.add(fields);
    }
    return result;
  }
  @SuppressWarnings("unchecked")
  Choice choose(long owner,WebActionSourceInput.Group group,List<WebActionInput.Element> fields,List<Map<String,Object>> approved,
      Set<String> excluded,Map<String,Object> policy,java.util.function.Consumer<WebActionMaterialResolver.ModelObservation> trace,
      List<List<WebActionInput.Element>> otherOccupiedFields) {
    var profile=profiles.get(owner,Long.toString(owner));
    require(((Number)policy.get("profileRevision")).longValue()==profile.revision(),"MATERIAL_REVISION_CHANGED");
    var hints=new java.util.HashMap<String,WebActionSourceInput.FieldHint>();
    if(group.fieldHints()!=null)for(var hint:group.fieldHints())
      require(hint.ref()!=null&&hints.put(hint.ref(),hint)==null&&ApplicationProfileSchema.SECTIONS.stream().anyMatch(section->section.maxRows()>1
          &&section.label().equals(hint.section())&&section.fields().stream().anyMatch(field->field.key().equals(hint.fieldKey()))),"WEB_ACTION_SOURCE_GROUP_INVALID");
    var occupiedRecords=new HashSet<String>();
    for(var other:otherOccupiedFields) {
      String record=existingRecord(other,profile.rows(),approved,Set.of(),hints);
      // 사이트가 미리 고른 선택값만 보이는 카드는 이력의 신원을 주지 않는다(저장된 칸은 PC가 보존 대상으로 제외한다).
      // 이런 카드는 어떤 이력도 차지한 것으로 세지 않고, 값이 있는데도 이력을 정하지 못한 카드만 막는다.
      if(record==null)continue;
      require(occupiedRecords.add(record),"WEB_ACTION_SOURCE_RECORD_UNCERTAIN");
    }
    var unavailable=new HashSet<>(excluded);unavailable.addAll(occupiedRecords);
    // PC가 이번 작업에서 새로 만든 행의 사이트 기본 선택이라고 표시한 선택값은 이력의 근거로 쓰지 않는다.
    // 표시는 같은 묶음의 선택된 라디오·체크에만 허용하고, 그 밖의 값은 기존처럼 대조한다.
    var defaults=group.siteDefaultRefs()==null?Set.<String>of():new HashSet<>(group.siteDefaultRefs());
    require(defaults.size()==(group.siteDefaultRefs()==null?0:group.siteDefaultRefs().size())&&defaults.stream().allMatch(ref->fields.stream()
        .anyMatch(e->e.ref().equals(ref)&&isBooleanChoice(e)&&Boolean.TRUE.equals(e.checked()))),"WEB_ACTION_SOURCE_GROUP_INVALID");
    var identity=fields.stream().filter(e->!defaults.contains(e.ref())).toList();
    var existingRecord=existingRecord(identity,profile.rows(),approved,unavailable,hints);
    var occupied=identity.stream().filter(e->Boolean.TRUE.equals(e.valuePresent())).toList();
    boolean choiceOnly=!occupied.isEmpty()&&occupied.stream().allMatch(WebActionSourceAllocator::isBooleanChoice);
    var groups=new WebActionSourceGroups(approved);var records=new ArrayList<Map<String,Object>>();var aliases=new LinkedHashMap<String,String>();
    for(var row:profile.rows()){
      String record="profile:"+row.id();if(unavailable.contains(record)||existingRecord!=null&&!existingRecord.equals(record))continue;
      var values=approved.stream().filter(m->record.equals(WebActionSourceGroups.recordRef(m))).toList();if(values.isEmpty())continue;
      // 새 빈 카드에도 사이트가 선택값을 미리 넣는다. 선택만으로 개인 이력의 신원을 확정하지 않는다.
      // 현재 선택 원문과 호환되지 않는 후보는 모델에 보내기 전 제외하며 실행기의 변경 충돌 검사는 유지한다.
      if(choiceOnly&&!occupied.stream().allMatch(field->values.stream()
          .anyMatch(value->value.get("text") instanceof String text&&existingValueMatches(field,text))))continue;
      var section=ApplicationProfileSchema.section(row.kind());if(section.maxRows()==1)continue;
      var described=new ArrayList<Map<String,Object>>();
      for(var material:values){var field=section.fields().stream().filter(f->f.key().equals(material.get("fieldKey"))).findFirst().orElseThrow();
        var compatible=new LinkedHashMap<String,Object>();String text=Objects.toString(material.get("text"),"");
        for(var target:fields)if(target.options()!=null&&!target.options().isEmpty()){
          var indices=new ArrayList<Integer>();for(int i=0;i<target.options().size();i++)
            if(text.equals(target.options().get(i))&&(target.disabledOptions()==null||!target.disabledOptions().contains(i)))indices.add(i);
          compatible.put(target.ref(),indices);
        }
        described.add(Map.of("field_key",field.key(),"label",field.label(),"compatible_options",compatible));
      }
      String alias=groups.alias(values.getFirst());aliases.put(alias,record);
      records.add(Map.of("record_ref",alias,"category",section.label(),"title",row.title(),"fields",described));
    }
    if(records.isEmpty())return null;
    var describedFields=fields.stream().map(e->{var v=new LinkedHashMap<String,Object>();v.put("ref",e.ref());v.put("label",e.name());v.put("context",e.context());
      v.put("tag",e.tag());v.put("role",e.role());v.put("type",e.type());v.put("required",Boolean.TRUE.equals(e.required()));v.put("options",e.options()==null?List.of():e.options());return v;}).toList();
    var describedGroup=new LinkedHashMap<String,Object>();describedGroup.put("label",group.label());describedGroup.put("descriptions",group.descriptions());
    describedGroup.put("instructions",group.instructions());describedGroup.put("instruction_coverage",json.convertValue(group.instructionCoverage(),Map.class));
    describedGroup.put("order_constraint",json.convertValue(group.orderConstraint(),Map.class));describedGroup.put("fields",describedFields);
    Map<String,Object> result;
    try{result=gateway.suggestSourceRecords(Map.of("contract_version","source-record-match.v1","group",describedGroup,"records",records));}
    catch(FormWorkspaceService.Failure e){trace.accept(new WebActionMaterialResolver.ModelObservation(e instanceof FormWorkspaceGateway.ModelFailure m?m.modelRef:null,e.code));throw e;}
    String model=FormWorkspaceGateway.safeModelRef(result.get("model_ref"));trace.accept(new WebActionMaterialResolver.ModelObservation(model,null));
    require(model!=null&&"source-record-match.v1".equals(result.get("contract_version"))&&result.get("compatible_refs") instanceof List<?>
        &&result.get("uncertain_refs") instanceof List<?>,"WEB_ACTION_SOURCE_RESPONSE_INVALID");
    var compatible=(List<?>)result.get("compatible_refs");var uncertain=(List<?>)result.get("uncertain_refs");var seen=new HashSet<Object>();
    for(var ref:java.util.stream.Stream.concat(compatible.stream(),uncertain.stream()).toList())require(ref instanceof String&&aliases.containsKey(ref)&&seen.add(ref),"WEB_ACTION_SOURCE_RESPONSE_INVALID");
    String constraints=Objects.toString(result.get("constraint_status"),"");require(Set.of("none_confirmed","specified","uncertain").contains(constraints),"WEB_ACTION_SOURCE_RESPONSE_INVALID");
    require(!compatible.isEmpty()&&uncertain.isEmpty()&&!constraints.equals("uncertain"),"WEB_ACTION_SOURCE_RECORD_UNCERTAIN");
    var eligible=compatible.stream().map(ref->aliases.get(ref)).toList();
    // 옵션이 있는 필수 칸은 승인 원문이 그 옵션에 들어갈 수 있어야 한다. 원문은 모델 밖에서 대조한다.
    for(var record:eligible)for(var field:fields)if("select".equals(field.tag())&&Boolean.TRUE.equals(field.required()))
      require(field.options()!=null&&approved.stream().filter(m->record.equals(WebActionSourceGroups.recordRef(m))).anyMatch(m->{
        int index=field.options().indexOf(m.get("text"));return index>=0&&(field.disabledOptions()==null||!field.disabledOptions().contains(index));}),"WEB_ACTION_SOURCE_RECORD_UNCERTAIN");
    String selected,mode;
    if(eligible.size()==1){selected=eligible.getFirst();mode="model_unique";}
    else{
      boolean equivalent=group.orderConstraint().mode().equals("explicit_equivalent")&&!group.orderConstraint().evidenceLabels().isEmpty();
      boolean defaultOrder=group.instructionCoverage().complete()&&constraints.equals("none_confirmed")&&
          !group.orderConstraint().mode().equals("explicit_ordered")&&"approved_display_order".equals(policy.get("defaultOrder"));
      require(equivalent||defaultOrder,"WEB_ACTION_SOURCE_RECORD_UNCERTAIN");
      selected=((List<String>)policy.get("sourceRecordOrder")).stream().filter(eligible::contains).findFirst().orElseThrow();
      mode=equivalent?"stable_equivalent":"approved_display_order";
    }
    return new Choice(selected,aliases.entrySet().stream().filter(e->e.getValue().equals(selected)).findFirst().orElseThrow().getKey(),eligible,mode,constraints,model);
  }

  /** 새 작업의 카드에 이미 있는 값은 표시순서보다 먼저 대조한다. 원문·해시는 모델로 보내지 않는다. */
  private String existingRecord(List<WebActionInput.Element> fields,
      List<com.jobis.api.applicationprofile.ApplicationProfileInput.Row> rows,List<Map<String,Object>> approved,Set<String> excluded,
      Map<String,WebActionSourceInput.FieldHint> hints) {
    var occupied=fields.stream().filter(e->Boolean.TRUE.equals(e.valuePresent())).toList();
    if(occupied.isEmpty())return null;
    require(fields.stream().allMatch(e->e.valuePresent()!=null)
        &&occupied.stream().allMatch(e->e.stateSha256()!=null),"WEB_ACTION_SOURCE_RECORD_UNCERTAIN");
    if(occupied.stream().allMatch(WebActionSourceAllocator::isBooleanChoice)) {
      require(occupied.stream().allMatch(e->Boolean.TRUE.equals(e.checked())&&FormObservationValidator.hash("true").equals(e.stateSha256())),
          "WEB_ACTION_SOURCE_RECORD_UNCERTAIN");
      return null;
    }
    var sections=ApplicationProfileSchema.SECTIONS.stream().filter(section->section.maxRows()>1).toList();
    // 칸의 공식 필드는 사이트 규약이 알려 준 구분·필드가 있으면 그것으로, 없으면 칸 이름과 같은 공식 필드명으로 정한다.
    java.util.function.BiFunction<ApplicationProfileSchema.Section,WebActionInput.Element,ApplicationProfileSchema.Field> officialField=(section,element)->{
      var hint=hints.get(element.ref());
      var found=section.fields().stream().filter(field->hint!=null?section.label().equals(hint.section())&&field.key().equals(hint.fieldKey())
          :field.label().equals(element.name())).toList();
      return found.size()==1?found.getFirst():null;};
    var known=fields.stream().filter(element->sections.stream().anyMatch(section->officialField.apply(section,element)!=null)).toList();
    // 서로 다른 종류에 공통인 날짜/선택값 하나만으로 종류를 추측하지 않는다.
    var possible=sections.stream().filter(section->!known.isEmpty()&&known.stream()
        .allMatch(element->officialField.apply(section,element)!=null)).toList();
    require(possible.size()==1,"WEB_ACTION_SOURCE_RECORD_UNCERTAIN");var section=possible.getFirst();
    var candidates=new ArrayList<String>();
    for(var row:rows){String record="profile:"+row.id();if(row.kind()!=section.kind()||excluded.contains(record))continue;
      boolean matches=true;int compared=0;
      for(var current:occupied){
        var official=officialField.apply(section,current);
        // 규약이 연결을 알려 준 묶음에서는 공식 필드가 없는 사이트 전용 칸을 이력 대조에서 뺀다. 연결이 없으면 기존처럼 확정하지 않는다.
        if(official==null){if(hints.isEmpty()){matches=false;break;}continue;}
        var originals=approved.stream().filter(material->"profile".equals(material.get("kind"))
            &&record.equals(WebActionSourceGroups.recordRef(material))&&official.key().equals(material.get("fieldKey"))).toList();
        if(originals.size()!=1||!(originals.getFirst().get("text") instanceof String text)||!existingValueMatches(current,text)){matches=false;break;}
        compared++;
      }
      if(matches&&compared>0)candidates.add(record);
    }
    require(candidates.size()==1,"WEB_ACTION_SOURCE_RECORD_UNCERTAIN");return candidates.getFirst();
  }
  private boolean existingValueMatches(WebActionInput.Element field,String text) {
    if("select".equals(field.tag())) {
      // native select의 stateSha256는 {value,index,labels} 객체 해시다. 문자열 해시로 오인하지 않는다.
      // 현재 관찰에 결합된 selected 라벨과 사용 가능한 유일 옵션을 기존 원문 검증 방식대로 비교한다.
      if(Boolean.TRUE.equals(field.multiple())||field.selected()==null||!field.selected().equals(List.of(text))||field.options()==null)return false;
      int index=field.options().indexOf(text);
      return field.options().stream().filter(text::equals).count()==1&&(field.disabledOptions()==null||!field.disabledOptions().contains(index));
    }
    if(Set.of("checkbox","radio").contains(Objects.toString(field.type(),""))||Set.of("checkbox","radio").contains(Objects.toString(field.role(),""))) {
      boolean expected=text.equals("true")||text.equals(field.name());
      return (expected||text.equals("false"))&&field.checked()!=null&&field.checked()==expected
          &&FormObservationValidator.hash(json.writeValueAsString(expected)).equals(field.stateSha256());
    }
    return FormObservationValidator.hash(json.writeValueAsString(text)).equals(field.stateSha256());
  }
}
