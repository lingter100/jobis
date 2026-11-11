package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.jobis.api.applicationprofile.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class WebActionSourceExistingRecordTest {
  final JsonMapper json=new JsonMapper();
  final ApplicationProfileService profiles=mock(ApplicationProfileService.class);
  final FormWorkspaceGateway gateway=mock(FormWorkspaceGateway.class);
  final WebActionSourceAllocator allocator=new WebActionSourceAllocator(profiles,gateway,json);
  final List<ApplicationProfileInput.Row> rows=new ArrayList<>();
  final List<Map<String,Object>> approved=new ArrayList<>();
  String row(ApplicationProfileSchema.Kind kind,Map<String,String> values) {
    UUID id=UUID.randomUUID();rows.add(new ApplicationProfileInput.Row(id,kind,"같은 제목",values));
    for(var item:values.entrySet())approved.add(Map.of("kind","profile","rowId",id.toString(),"fieldKey",item.getKey(),
        "materialRef","profile:"+id+":"+item.getKey(),"text",item.getValue(),"label",item.getKey()));
    return "profile:"+id;
  }
  WebActionInput.Element field(String ref,String name,String value) {
    var item=new LinkedHashMap<String,Object>();item.put("ref",ref);item.put("tag","input");item.put("role","textbox");
    item.put("type","text");item.put("name",name);item.put("valuePresent",value!=null);
    if(value!=null)item.put("stateSha256",FormObservationValidator.hash(json.writeValueAsString(value)));
    return json.convertValue(item,WebActionInput.Element.class);
  }
  WebActionInput.Element select(String ref,String name,String selected,List<String> options) {
    var item=new LinkedHashMap<String,Object>();item.put("ref",ref);item.put("tag","select");item.put("role","combobox");item.put("type","select-one");
    item.put("name",name);item.put("valuePresent",true);item.put("selected",List.of(selected));item.put("options",options);
    // DOM state hashes the actual option value/index/labels object, not the selected display string.
    item.put("stateSha256",FormObservationValidator.hash(json.writeValueAsString(Map.of("value","option-code","index",options.indexOf(selected),"labels",List.of(selected)))));
    return json.convertValue(item,WebActionInput.Element.class);
  }
  WebActionSourceAllocator.Choice choose(List<WebActionInput.Element> fields) {
    return choose(fields,List.of());
  }
  WebActionSourceAllocator.Choice choose(List<WebActionInput.Element> fields,List<List<WebActionInput.Element>> otherOccupied) {
    when(profiles.get(1,"1")).thenReturn(new ApplicationProfileView("1",7,rows,null));
    var group=new WebActionSourceInput.Group("source-group-observation.v1","a".repeat(64),fields.stream().map(WebActionInput.Element::ref).toList(),
        "반복 카드",List.of(),new WebActionSourceInput.Repeat("sibling_structure",null),new WebActionSourceInput.Order("confirmed_unspecified",List.of()),List.of(),new WebActionSourceInput.Coverage(true,List.of()));
    return allocator.choose(1,group,fields,approved,Set.of(),Map.of("profileRevision",7,"defaultOrder","approved_display_order",
        "sourceRecordOrder",rows.stream().map(row->"profile:"+row.id()).toList()),value->{},otherOccupied);
  }
  void compatibleModel() {
    when(gateway.suggestSourceRecords(any())).thenAnswer(call->{
      Map<String,Object> request=call.getArgument(0);
      assertThat(FormObservationValidator.canonical(request)).doesNotContain("stateSha256","selected","private-school","private-major");
      var records=(List<Map<String,Object>>)request.get("records");
      return Map.of("contract_version","source-record-match.v1","model_ref","test-source-model",
          "compatible_refs",records.stream().map(record->record.get("record_ref")).toList(),"uncertain_refs",List.of(),"constraint_status","none_confirmed");
    });
  }
  @Test void populatedSecondCardUsesExactIntersectionInsteadOfFirstDisplayRecord() {
    row(ApplicationProfileSchema.Kind.EDUCATION,Map.of("school","private-school-a","major","private-major-a"));
    String second=row(ApplicationProfileSchema.Kind.EDUCATION,Map.of("school","private-school-b","major","private-major-b"));
    compatibleModel();String before=FormObservationValidator.canonical(approved);
    var result=choose(List.of(field("e1","학교명","private-school-b"),field("e2","전공","private-major-b")));
    assertThat(result.record()).isEqualTo(second);assertThat(result.eligible()).containsExactly(second);assertThat(result.mode()).isEqualTo("model_unique");
    assertThat(FormObservationValidator.canonical(approved)).isEqualTo(before);
    clearInvocations(gateway);
    assertThatThrownBy(()->choose(List.of(field("e1","학교명","private-school-b"),field("e2","전공","private-major-a"))))
        .isInstanceOf(FormWorkspaceService.Failure.class);verifyNoInteractions(gateway);
  }
  @Test void siteProtocolFieldHintsIdentifyOccupiedCardWithUnofficialNames() {
    row(ApplicationProfileSchema.Kind.CERTIFICATION,Map.of("name","private-license-a","issuer","private-issuer-a"));
    String second=row(ApplicationProfileSchema.Kind.CERTIFICATION,Map.of("name","private-license-b","issuer","private-issuer-b"));
    compatibleModel();when(profiles.get(1,"1")).thenReturn(new ApplicationProfileView("1",7,rows,null));
    var fields=List.of(field("e1","자격증명","private-license-b"),field("e2","발급기관명",null),field("e3","사이트 전용 메모","site-only"));
    java.util.function.Function<List<WebActionSourceInput.FieldHint>,WebActionSourceAllocator.Choice> run=hints->allocator.choose(1,
        new WebActionSourceInput.Group("source-group-observation.v1","a".repeat(64),List.of("e1","e2","e3"),"자격증",List.of(),
            new WebActionSourceInput.Repeat("sibling_structure",null),new WebActionSourceInput.Order("confirmed_unspecified",List.of()),List.of(),
            new WebActionSourceInput.Coverage(true,List.of()),null,null,hints),fields,approved,Set.of(),
        Map.of("profileRevision",7,"defaultOrder","approved_display_order","sourceRecordOrder",rows.stream().map(row->"profile:"+row.id()).toList()),value->{},List.of());
    var result=run.apply(List.of(new WebActionSourceInput.FieldHint("e1","자격","name"),new WebActionSourceInput.FieldHint("e2","자격","issuer")));
    assertThat(result.record()).isEqualTo(second);assertThat(result.eligible()).containsExactly(second);
    // 연결 정보가 없으면 기존처럼 이름이 다른 칸으로 이력을 확정하지 않고, 등록되지 않은 구분·필드는 거부한다.
    assertThatThrownBy(()->run.apply(null)).satisfies(error->assertThat(((FormWorkspaceService.Failure)error).code).isEqualTo("WEB_ACTION_SOURCE_RECORD_UNCERTAIN"));
    assertThatThrownBy(()->run.apply(List.of(new WebActionSourceInput.FieldHint("e1","자격","unknownKey"))))
        .satisfies(error->assertThat(((FormWorkspaceService.Failure)error).code).isEqualTo("WEB_ACTION_SOURCE_GROUP_INVALID"));
  }
  @Test void conflictingOrDuplicateOrUnknownExistingValuesStopBeforeModel() {
    row(ApplicationProfileSchema.Kind.EDUCATION,Map.of("school","same","major","same-major"));
    row(ApplicationProfileSchema.Kind.EDUCATION,Map.of("school","same","major","same-major"));
    for(var fields:List.of(List.of(field("e1","학교명","same"),field("e2","전공","same-major")),
        List.of(field("e1","학교명","missing"),field("e2","전공",null)),
        List.of(field("e1","학교명","same"),field("e2","별도 기존값","unknown"))))
      assertThatThrownBy(()->choose(fields)).isInstanceOf(FormWorkspaceService.Failure.class)
          .satisfies(error->assertThat(((FormWorkspaceService.Failure)error).code).isEqualTo("WEB_ACTION_SOURCE_RECORD_UNCERTAIN"));
    verifyNoInteractions(gateway);
  }
  @Test void nativeSelectUsesBoundSelectedLabelNotStringHash() {
    row(ApplicationProfileSchema.Kind.EDUCATION,Map.of("degree","고교"));
    String second=row(ApplicationProfileSchema.Kind.EDUCATION,Map.of("degree","학사"));compatibleModel();
    assertThat(choose(List.of(field("e1","학교명",null),select("e2","학위·학교 구분","학사",List.of("선택","고교","학사")))).record()).isEqualTo(second);
  }
  @Test void choiceOnlyCardFiltersCompatibleRecordsWithoutInventingIdentity() {
    String expected=row(ApplicationProfileSchema.Kind.EDUCATION,Map.of("school","school-a","graduationStatus","졸업","dayOrNight","주간"));
    row(ApplicationProfileSchema.Kind.EDUCATION,Map.of("school","school-b","graduationStatus","재학","dayOrNight","야간"));
    compatibleModel();
    var choices=List.of("졸업","주간");var fields=new ArrayList<WebActionInput.Element>();fields.add(field("e0","학력 1 고등학교 학교명",null));
    for(int i=0;i<choices.size();i++)fields.add(json.convertValue(Map.of("ref","e"+(i+1),"tag","button","type","button","role","radio",
        "name",choices.get(i),"checked",true,"valuePresent",true,"stateSha256",FormObservationValidator.hash("true")),WebActionInput.Element.class));
    assertThat(choose(fields).record()).isEqualTo(expected);
    fields.set(2,json.convertValue(Map.of("ref","e2","tag","button","type","button","role","radio","name","알 수 없는 선택",
        "checked",true,"valuePresent",true,"stateSha256",FormObservationValidator.hash("true")),WebActionInput.Element.class));
    assertThat(choose(fields)).isNull();
  }
  @Test void commonFieldAcrossKindsCannotEstablishRecordIdentity() {
    row(ApplicationProfileSchema.Kind.ACTIVITY,Map.of("startMonth","2025-01"));
    row(ApplicationProfileSchema.Kind.TRAINING,Map.of("startMonth","2026-01"));
    assertThatThrownBy(()->choose(List.of(field("e1","시작 연월","2025-01"),field("e2","종료 연월",null))))
        .isInstanceOf(FormWorkspaceService.Failure.class);verifyNoInteractions(gateway);
  }
  @Test void absentHashCannotBeReplacedWithDisplayOrderAndEmptyCardKeepsPolicy() {
    String first=row(ApplicationProfileSchema.Kind.EDUCATION,Map.of("school","private-school-a"));
    row(ApplicationProfileSchema.Kind.EDUCATION,Map.of("school","private-school-b"));
    var unknown=json.convertValue(Map.of("ref","e1","tag","input","role","textbox","name","학교명","valuePresent",true),WebActionInput.Element.class);
    assertThatThrownBy(()->choose(List.of(unknown,field("e2","전공",null)))).isInstanceOf(FormWorkspaceService.Failure.class);verifyNoInteractions(gateway);
    compatibleModel();assertThat(choose(List.of(field("e1","학교명",null),field("e2","전공",null))).record()).isEqualTo(first);
  }
  @Test void emptyThirdCardExcludesExactRecordsAlreadyPresentInOtherCards() {
    row(ApplicationProfileSchema.Kind.EDUCATION,Map.of("school","private-school-a","major","private-major-a"));
    row(ApplicationProfileSchema.Kind.EDUCATION,Map.of("school","private-school-b","major","private-major-b"));
    String third=row(ApplicationProfileSchema.Kind.EDUCATION,Map.of("school","private-school-c","major","private-major-c"));compatibleModel();
    var result=choose(List.of(field("e5","학교명",null),field("e6","전공",null)),List.of(
        List.of(field("e1","학교명","private-school-a"),field("e2","전공","private-major-a")),
        List.of(field("e3","학교명","private-school-b"),field("e4","전공","private-major-b"))));
    assertThat(result.record()).isEqualTo(third);assertThat(result.eligible()).containsExactly(third);
  }
  @Test void duplicateOrAmbiguousOtherCardsAndOccupiedSelectedDuplicateStopBeforeModel() {
    row(ApplicationProfileSchema.Kind.EDUCATION,Map.of("school","school-a","major","major-a"));
    row(ApplicationProfileSchema.Kind.EDUCATION,Map.of("school","school-b","major","major-b"));
    var first=List.of(field("e1","학교명","school-a"),field("e2","전공","major-a"));
    var duplicate=List.of(field("e3","학교명","school-a"),field("e4","전공","major-a"));
    var missing=List.of(field("e3","학교명","school-missing"),field("e4","전공","major-a"));
    var blank=List.of(field("e5","학교명",null),field("e6","전공",null));
    assertThatThrownBy(()->choose(blank,List.of(first,duplicate))).isInstanceOf(FormWorkspaceService.Failure.class);
    assertThatThrownBy(()->choose(blank,List.of(missing))).isInstanceOf(FormWorkspaceService.Failure.class);
    assertThatThrownBy(()->choose(duplicate,List.of(first))).isInstanceOf(FormWorkspaceService.Failure.class);
    verifyNoInteractions(gateway);
  }
  WebActionSourceInput.Group withOthers(List<WebActionSourceInput.OccupiedGroup> others) {
    return new WebActionSourceInput.Group("source-group-observation.v1","a".repeat(64),List.of("e5","e6"),"학력",List.of(),
        new WebActionSourceInput.Repeat("sibling_structure",null),new WebActionSourceInput.Order("unknown",List.of()),List.of(),new WebActionSourceInput.Coverage(true,List.of()),others);
  }
  @Test void otherGroupsMustBeDisjointOccupiedReferencesInSameBoundObservation() {
    var observation=new WebActionSuggestionService.BoundObservation("a".repeat(64),List.of(
        field("e1","학교명","school-a"),field("e2","전공",null),field("e3","학교명","school-b"),field("e4","전공",null),
        field("e5","학교명",null),field("e6","전공",null)),new WebActionInput.Proposal("fill","e5"));
    var good=new WebActionSourceInput.OccupiedGroup("b".repeat(64),List.of("e1","e2"));
    assertThat(WebActionSourceAllocator.otherOccupiedFields(withOthers(List.of(good)),observation)).hasSize(1);
    for(var others:List.of(List.of(good,good),List.of(new WebActionSourceInput.OccupiedGroup("a".repeat(64),List.of("e1","e2"))),
        List.of(new WebActionSourceInput.OccupiedGroup("b".repeat(64),List.of("e1","e5"))),
        List.of(new WebActionSourceInput.OccupiedGroup("b".repeat(64),List.of("e1","e99"))),
        List.of(new WebActionSourceInput.OccupiedGroup("b".repeat(64),List.of("e1","e1")))))
      assertThatThrownBy(()->WebActionSourceAllocator.otherOccupiedFields(withOthers(others),observation)).isInstanceOf(FormWorkspaceService.Failure.class);
    assertThat(json.writeValueAsString(withOthers(null))).doesNotContain("otherOccupiedGroups");
  }
}
