package com.jobis.api.formobservation;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class WebActionMaterialResolverTest {
  private static Map<String,Object> file(String title,String mime,String name) {
    var file=new LinkedHashMap<String,Object>();if(mime!=null)file.put("mimeType",mime);if(name!=null)file.put("name",name);
    return Map.of("kind","file","materialRef","file:"+title,"title",title,"purpose","OTHER","file",file);
  }
  private static WebActionInput.Element fileField(List<String> accept) {
    return new JsonMapper().convertValue(Map.of("ref","e0","tag","input","role","","type","file","name","증빙 파일","accept",accept),WebActionInput.Element.class);
  }
  @Test void singleFilePassesActualAcceptAndRemovesOnlyDefiniteMimeMismatchBeforeModel() {
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);
    var pdf=file("PDF","application/pdf","private.pdf");var image=file("PNG","image/png","private.png");var unknown=file("Unknown",null,"private.bin");
    var materials=List.of(pdf,image,unknown);String before=FormObservationValidator.canonical(materials);
    when(gateway.suggestMaterials(any())).thenAnswer(call->{
      var item=(Map<?,?>)((List<?>)((Map<?,?>)call.getArgument(0)).get("items")).getFirst();
      assertThat(((Map<?,?>)item.get("field")).get("accept")).isEqualTo("application/pdf");
      var candidates=(List<Map<String,Object>>)item.get("candidates");
      assertThat(candidates.stream().map(c->c.get("label"))).containsExactly("PDF","Unknown");
      assertThat(candidates.stream().map(c->c.get("material_ref"))).containsExactly("r0","r1");
      assertThat(FormObservationValidator.canonical(item)).doesNotContain("private.pdf","private.png","private.bin");
      return response("r0");
    });
    assertThat(resolver.select(fileField(List.of("application/pdf")),materials)).isSameAs(pdf);
    assertThat(FormObservationValidator.canonical(materials)).isEqualTo(before);
    verify(gateway,times(1)).suggestMaterials(any());
  }
  @Test void extensionWildcardAndUnknownMetadataRemainConservativeWithoutAutomaticSelection() {
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);
    var pdf=file("PDF","application/pdf","private.PDF");var image=file("PNG","image/png","private.PNG");
    var unknownName=file("Unknown name","image/png",null);var genericMime=file("Generic MIME","application/octet-stream","private.bin");
    var captured=new ArrayList<Map<?,?>>();
    when(gateway.suggestMaterials(any())).thenAnswer(call->{captured.add((Map<?,?>)((List<?>)((Map<?,?>)call.getArgument(0)).get("items")).getFirst());return response(null);});
    for(var accept:List.of(List.of(".pdf"),List.of("image/*"),List.of("application/pdf",".unknown"),List.of("invalid accept")))
      assertThatThrownBy(()->resolver.select(fileField(accept),List.of(pdf,image,unknownName,genericMime))).hasMessage("WEB_ACTION_MATERIAL_UNCERTAIN");
    var labels=captured.stream().map(item->((List<Map<String,Object>>)item.get("candidates")).stream().map(c->c.get("label")).toList()).toList();
    assertThat(labels.get(0)).containsExactly("PDF","Unknown name");
    assertThat(labels.get(1)).containsExactly("PNG","Unknown name","Generic MIME");
    assertThat(labels.get(2)).containsExactly("PDF","Unknown name","Generic MIME");
    assertThat(labels.get(3)).containsExactly("PDF","PNG","Unknown name","Generic MIME");
    verify(gateway,times(4)).suggestMaterials(any());
    assertThatThrownBy(()->resolver.select(fileField(List.of("application/pdf")),List.of(image))).hasMessage("WEB_ACTION_MATERIAL_CONSTRAINT_MISMATCH");
    verifyNoMoreInteractions(gateway);
  }
  private static Map<String,Object> boundProfile(String row,String key,String label,String text) {
    return Map.of("kind","profile","materialRef","profile:"+row+":"+key,"rowId",row,"fieldKey",key,"label",label,"text",text);
  }
  @Test void dateFieldCaptionSelectsTheOnlyOfficialFieldWithoutModel() {
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);
    String row=UUID.randomUUID().toString(),other=UUID.randomUUID().toString();
    var field=new JsonMapper().convertValue(Map.of("ref","e0","tag","div","role","textbox","type","date","name","재직 기간 종료일 (퇴사일)"),WebActionInput.Element.class);
    var end=boundProfile(row,"endDate","경력 · 승인 회사 · 퇴사일","2025-12-31");
    var materials=List.of(boundProfile(row,"startDate","경력 · 승인 회사 · 입사일","2023-03-02"),end);
    // 칸 이름의 끝이 공식 필드명과 같고 그런 승인 값이 하나뿐이면 모델에 묻지 않고 그 값을 쓴다.
    assertThat(resolver.select(field,materials,null,null,value->{throw new AssertionError("No model request expected");})).isSameAs(end);
    verifyNoInteractions(gateway);
    // 같은 필드의 승인 값이 둘이면(경력 두 건) 정하지 않고 모델 판단으로 넘긴다.
    when(gateway.suggestMaterials(any())).thenReturn(response(null));
    var two=List.of(end,boundProfile(other,"endDate","경력 · 다른 회사 · 퇴사일","2022-01-31"));
    assertThatThrownBy(()->resolver.select(field,two,null,null,value->{})).hasMessageStartingWith("WEB_ACTION_MATERIAL_");
  }
  @Test void plainTextFieldCaptionSelectsTheOnlyOfficialFieldWithoutModel() {
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);String row=UUID.randomUUID().toString();
    var detail=boundProfile(row,"addressDetail","기본정보 · 상세주소","synthetic-detail");
    var materials=List.of(boundProfile(row,"address","기본정보 · 주소","synthetic-address"),detail);
    // '상세주소' 칸에 기본 주소를 넣지 않는다. 칸 이름이 공식 필드명과 같은 승인 값이 하나뿐이면 모델에 묻지 않고 그 값을 쓴다.
    for(var name:List.of("상세주소","현주소 상세주소")) {
      var field=new JsonMapper().convertValue(Map.of("ref","e0","tag","input","role","textbox","type","text","name",name),WebActionInput.Element.class);
      assertThat(resolver.select(field,materials,null,null,value->{throw new AssertionError("No model request expected");})).isSameAs(detail);
    }
    verifyNoInteractions(gateway);
    // 고르는 칸도 이름이 공식 필드명과 같으면 같은 값을 쓴다(선택지 표기 차이는 PC가 맞춘다).
    var combo=new JsonMapper().convertValue(Map.of("ref","e0","tag","button","role","combobox","type","button","name","상세주소 *"),WebActionInput.Element.class);
    assertThat(resolver.select(combo,materials,null,null,value->{throw new AssertionError("No model request expected");})).isSameAs(detail);
    verifyNoInteractions(gateway);
    // 이름이 공식 필드명과 다르면 기존처럼 모델이 가른다.
    when(gateway.suggestMaterials(any())).thenReturn(response(null));
    var other=new JsonMapper().convertValue(Map.of("ref","e0","tag","input","role","textbox","type","text","name","거주지"),WebActionInput.Element.class);
    assertThatThrownBy(()->resolver.select(other,materials,null,null,value->{})).hasMessageStartingWith("WEB_ACTION_MATERIAL_");
    verify(gateway,times(1)).suggestMaterials(any());
  }
  @Test void educationGroupWithoutApprovedRecordOfThatLevelIsMissingWithoutModel() {
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);
    String high=UUID.randomUUID().toString(),college=UUID.randomUUID().toString();
    var materials=List.of(boundProfile(high,"degree","학력 · 승인 고교 · 학위","고등학교 졸업"),boundProfile(high,"school","학력 · 승인 고교 · 학교명","synthetic-high"),
        boundProfile(college,"degree","학력 · 승인 대학 · 학위","학사"),boundProfile(college,"school","학력 · 승인 대학 · 학교명","synthetic-college"));
    // 대학원 묶음인데 승인 학력은 고등학교·대학교뿐이면 필수 칸이어도 묻지 않고 자료 없음으로 넘긴다.
    var graduate=new JsonMapper().convertValue(Map.of("ref","e0","tag","input","role","textbox","type","text","name","학교명","context","대학원","required",true),WebActionInput.Element.class);
    assertThatThrownBy(()->resolver.select(graduate,materials,null,null,value->{throw new AssertionError("No model request expected");})).hasMessage("WEB_ACTION_MATERIAL_MISSING");
    verifyNoInteractions(gateway);
    // 대학교 묶음은 그 구분의 학력이 있으므로 그대로 값을 쓴다.
    var collegeField=new JsonMapper().convertValue(Map.of("ref","e0","tag","input","role","textbox","type","text","name","학교명","context","대학교","required",true),WebActionInput.Element.class);
    assertThat(resolver.select(collegeField,materials,null,null,value->{}).get("text")).isEqualTo("synthetic-college");
  }
  @Test void groupNamingASectionWithOneApprovedRecordBindsCommonCaptionsWithoutModel() {
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);
    String training=UUID.randomUUID().toString(),award=UUID.randomUUID().toString(),activity=UUID.randomUUID().toString();
    var course=boundProfile(training,"name","교육 · 승인 과정 · 교육명","synthetic-course");
    var institute=boundProfile(training,"organization","교육 · 승인 과정 · 교육기관","synthetic-institute");
    var prize=boundProfile(award,"name","수상 · 승인 상 · 수상명","synthetic-prize");
    var club=boundProfile(activity,"organization","활동 · 승인 활동 · 기관","synthetic-club");
    var materials=List.of(course,institute,prize,club);
    java.util.function.BiFunction<String,String,WebActionInput.Element> field=(name,context)->new JsonMapper().convertValue(
        Map.of("ref","e0","tag","input","role","textbox","type","text","name",name,"context",context,"required",true),WebActionInput.Element.class);
    java.util.function.Consumer<WebActionMaterialResolver.ModelObservation> none=value->{throw new AssertionError("No model request expected");};
    // 묶음이 구분을 알려 주고 그 구분의 승인 이력이 하나뿐이면, 흔한 다른 이름과 필수 표시가 붙은 이름도 공식 필드로 잇는다.
    assertThat(resolver.select(field.apply("과정명*","교육이수사항"),materials,null,null,none)).isSameAs(course);
    assertThat(resolver.select(field.apply("교육기관*","교육이수사항"),materials,null,null,none)).isSameAs(institute);
    assertThat(resolver.select(field.apply("상훈명*","수상경력"),materials,null,null,none)).isSameAs(prize);
    assertThat(resolver.select(field.apply("기관 및 조직명*","학내외활동"),materials,null,null,none)).isSameAs(club);
    verifyNoInteractions(gateway);
    // 봉사활동처럼 저장 구분이 없는 묶음의 '주관기관'은 활동 이력으로 잇지 않고 기존 판단으로 넘긴다.
    when(gateway.suggestMaterials(any())).thenReturn(response(null));
    assertThatThrownBy(()->resolver.select(field.apply("주관기관*","봉사활동"),materials,null,null,value->{})).hasMessageStartingWith("WEB_ACTION_MATERIAL_");
  }
  @Test void siteProtocolFieldHintSelectsOfficialFieldInsideAllocatedRecordOnly() {
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);String row=UUID.randomUUID().toString();
    var field=new JsonMapper().convertValue(Map.of("ref","e0","tag","input","role","textbox","type","text","name","직급"),WebActionInput.Element.class);
    var title=boundProfile(row,"jobTitle","경력 · 승인 회사 · 직위·직무","private-title");
    var materials=List.of(boundProfile(row,"company","경력 · 승인 회사 · 회사명","private-company"),title);
    var hint=new WebActionSourceInput.FieldHint(null,"경력","jobTitle");
    assertThat(resolver.select(field,materials,"profile:"+row,hint,value->{throw new AssertionError("No model request expected");})).isSameAs(title);
    verifyNoInteractions(gateway);
    when(gateway.suggestMaterials(any())).thenReturn(response(null));
    // 다른 구분의 같은 이름 필드나 배정되지 않은 이력은 연결 정보만으로 고르지 않는다.
    // 선택 칸은 묻지 않고 자료 없음으로, 필수 칸은 확인 필요로 끝낸다.
    assertThatThrownBy(()->resolver.select(field,materials,"profile:"+row,new WebActionSourceInput.FieldHint(null,"활동","jobTitle"),value->{}))
        .hasMessage("WEB_ACTION_MATERIAL_MISSING");
    var requiredField=new JsonMapper().convertValue(Map.of("ref","e0","tag","input","role","textbox","type","text","name","직급","required",true),WebActionInput.Element.class);
    assertThatThrownBy(()->resolver.select(requiredField,materials,"profile:"+row,new WebActionSourceInput.FieldHint(null,"활동","jobTitle"),value->{}))
        .hasMessage("WEB_ACTION_MATERIAL_UNCERTAIN");
    assertThatThrownBy(()->resolver.select(field,materials,null,hint,value->{})).hasMessage("WEB_ACTION_MATERIAL_MISSING");
  }
  @Test void siteProtocolFieldHintNeverFallsBackToModelForLongTextOrMissingField() {
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);String row=UUID.randomUUID().toString();
    var area=new JsonMapper().convertValue(Map.of("ref","e0","tag","textarea","role","textbox","name","교육 1 교육이수사항 교육과정"),WebActionInput.Element.class);
    var name=boundProfile(row,"name","교육 · 승인 교육 · 교육명","private-name");
    var answer=Map.<String,Object>of("kind","answer","materialRef","answer:1","label","저장 문답","text","private-answer");
    var hint=new WebActionSourceInput.FieldHint(null,"교육","description");
    // 배정 이력에 설명 필드가 없으면 교육명이나 저장 문답으로 대신 채우지 않는다.
    assertThatThrownBy(()->resolver.select(area,List.of(name,answer),"profile:"+row,hint,value->{throw new AssertionError("No model request expected");}))
        .hasMessage("WEB_ACTION_MATERIAL_MISSING");
    var description=boundProfile(row,"description","교육 · 승인 교육 · 교육 내용","private-description");
    assertThat(resolver.select(area,List.of(name,description,answer),"profile:"+row,hint,value->{throw new AssertionError("No model request expected");}))
        .isSameAs(description);
    verifyNoInteractions(gateway);
  }
  @Test void approvedRecordExactCanonicalFieldIsSelectedBeforeModelWithoutChangingOriginal() {
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);String row=UUID.randomUUID().toString();
    var field=new JsonMapper().convertValue(Map.of("ref","e0","tag","select","role","combobox","name","학위·학교 구분","options",List.of("고등학교","학사")),WebActionInput.Element.class);
    var degree=boundProfile(row,"degree","학력 · 승인 학교 · 학위·학교 구분","고등학교");
    var materials=List.of(boundProfile(row,"school","학력 · 승인 학교 · 학교명","승인 학교"),degree);
    String original=FormObservationValidator.canonical(materials);
    assertThat(resolver.select(field,materials,"profile:"+row,value->{throw new AssertionError("No model request expected");})).isSameAs(degree);
    assertThat(FormObservationValidator.canonical(materials)).isEqualTo(original);verifyNoInteractions(gateway);
    when(gateway.suggestMaterials(any())).thenReturn(response(null));
    // 이력 배정이 없어도 칸 이름이 공식 필드명과 같은 승인 값이 하나뿐이면 모델에 묻지 않고 그 값을 쓴다(2026-11-14 '지원경로' 선택 칸).
    assertThat(resolver.select(field,materials)).isSameAs(degree);
    assertThatThrownBy(()->resolver.select(field,List.of(degree,degree),"profile:"+row,value->{})).hasMessage("WEB_ACTION_MATERIAL_UNCERTAIN");
    var unknown=boundProfile(row,"unregistered","학력 · 승인 학교 · 학위·학교 구분","고등학교");
    assertThatThrownBy(()->resolver.select(field,List.of(unknown),"profile:"+row,value->{})).hasMessage("WEB_ACTION_MATERIAL_UNCERTAIN");
    verify(gateway,times(2)).suggestMaterials(any());
  }
  private static WebActionInput.Element field() {
    return new JsonMapper().convertValue(Map.of("ref","e0","tag","textarea","role","textbox","name","반복 이력 담당 업무"),WebActionInput.Element.class);
  }
  @Test void boundRadioCaptionUsesCanonicalFieldWithoutInferringItsSelectedValue() {
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);String row=UUID.randomUUID().toString();
    var original=boundProfile(row,"dayOrNight","학력 · 승인 학교 · 주간·야간","야간");
    var radio=new JsonMapper().convertValue(Map.of("ref","e0","tag","button","role","radio","type","button",
        "name","주간","context","학력 1 대학교 전공 1 주간야간","checked",true),WebActionInput.Element.class);
    // 원본은 야간이다. 현재 주간과 같다고 바꾸지 않고 이후 값 검사에 원본 그대로 넘긴다.
    assertThat(resolver.select(radio,List.of(original),"profile:"+row,value->{throw new AssertionError("No model request expected");})).isSameAs(original);
    assertThat(original.get("text")).isEqualTo("야간");verifyNoInteractions(gateway);
  }
  @Test void unboundRadioWhoseGroupCaptionIsOfficialFieldUsesTheSavedValueOnlyForTheMatchingOption() {
    // 2026-11-15 그리팅 동국제강 '장애여부' 대상/비대상: 저장한 값이 있는데 모델이 잇지 못해 필수 항목으로 물었다.
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);String row=UUID.randomUUID().toString();
    var saved=boundProfile(row,"disabilityStatus","기본정보 · 장애여부","비대상");var veteran=boundProfile(row,"veteranStatus","기본정보 · 보훈여부","비대상");
    var matching=new JsonMapper().convertValue(Map.of("ref","e0","tag","input","type","radio","name","비대상","context","장애여부 *","required",true),WebActionInput.Element.class);
    assertThat(resolver.select(matching,List.of(saved,veteran))).isSameAs(saved);verifyNoInteractions(gateway);
    // 저장한 값과 다른 선택지는 모델에 묻지 않고 자료 없음으로 넘긴다.
    var other=new JsonMapper().convertValue(Map.of("ref","e1","tag","input","type","radio","name","대상","context","장애여부 *","required",true),WebActionInput.Element.class);
    assertThatThrownBy(()->resolver.select(other,List.of(saved,veteran))).hasMessage("WEB_ACTION_MATERIAL_MISSING");
    verifyNoInteractions(gateway);
  }
  @Test void unassignedCardFieldsUseOnlyTheSectionNamedByTheirGroup() {
    // 2026-11-15 그리팅 다우데이타: 자격증 묶음의 '등록번호'에 어학 등록번호가 들어갔고, 저장 구분이 없는 묶음(프로젝트·봉사)의 선택 칸을 이름이 비슷하다며 물었다.
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);
    String p=UUID.randomUUID().toString(),l=UUID.randomUUID().toString(),a=UUID.randomUUID().toString(),c1=UUID.randomUUID().toString(),c2=UUID.randomUUID().toString();
    when(gateway.suggestMaterials(any())).thenReturn(response(null));
    var score=boundProfile(l,"score","어학 · TOEIC · 점수·등급","900");var registration=boundProfile(l,"registrationNumber","어학 · TOEIC · 등록번호","12345");
    var military=boundProfile(p,"militaryStatus","기본정보 · 시험 · 병역","군필");
    var materials=List.of(military,boundProfile(p,"militaryBranch","기본정보 · 시험 · 군별","육군"),
        boundProfile(l,"testName","어학 · TOEIC · 시험명","TOEIC"),score,registration,
        boundProfile(c1,"name","자격 · 기사 · 자격증명","기사"),boundProfile(c1,"certificateNumber","자격 · 기사 · 자격번호","A-1"),
        boundProfile(c2,"name","자격 · 산업기사 · 자격증명","산업기사"),boundProfile(c2,"certificateNumber","자격 · 산업기사 · 자격번호","B-2"),
        boundProfile(a,"name","활동 · 동아리 · 활동명","동아리"),boundProfile(a,"organization","활동 · 동아리 · 기관","학교"),boundProfile(a,"role","활동 · 동아리 · 역할","회장"));
    java.util.function.BiFunction<String,String,WebActionInput.Element> text=(name,context)->new JsonMapper().convertValue(
        Map.of("ref","e0","tag","input","type","text","role","","name",name,"context",context,"required",false),WebActionInput.Element.class);
    assertThat(resolver.select(text.apply("등록번호","공인외국어시험"),materials)).isSameAs(registration);
    // 바깥 묶음 이름이 함께 오면 이름 없는 점수 칸도 어학 점수로 잇는다.
    assertThat(resolver.select(text.apply("","공인외국어시험 취득점수"),materials)).isSameAs(score);
    verifyNoInteractions(gateway);
    // 자격증 묶음의 '등록번호'는 어학 등록번호를 쓰지 않는다. 자격이 둘이라 어느 것인지는 모델이 자격 자료 안에서만 가른다.
    assertThatThrownBy(()->resolver.select(text.apply("등록번호","자격증 / 면허증"),materials)).hasMessage("WEB_ACTION_MATERIAL_MISSING");
    var sent=org.mockito.ArgumentCaptor.forClass(Map.class);verify(gateway,times(1)).suggestMaterials(sent.capture());
    assertThat(FormObservationValidator.canonical(sent.getValue())).contains("자격번호").doesNotContain("어학","병역");
    // 저장 구분이 없는 묶음의 선택 칸과 어학 묶음의 만점기준은 모델에 묻지 않고 자료 없음으로 넘긴다.
    for(var row:List.of(List.of("참여역할","프로젝트"),List.of("주관기관*","봉사활동"),List.of("만점기준","공인외국어시험 취득점수")))
      assertThatThrownBy(()->resolver.select(text.apply(row.get(0),row.get(1)),materials)).hasMessage("WEB_ACTION_MATERIAL_MISSING");
    verify(gateway,times(1)).suggestMaterials(any());
  }
  @Test void captionHintNamesTheOfficialFieldOnlyWhenGroupAndCaptionAgree() {
    java.util.function.BiFunction<String,String,WebActionInput.Element> text=(name,context)->new JsonMapper().convertValue(
        Map.of("ref","e0","tag","input","type","text","role","","name",name,"context",context),WebActionInput.Element.class);
    assertThat(WebActionMaterialResolver.captionHint(text.apply("자격증명*","자격증 / 면허증"))).extracting("section","fieldKey").containsExactly("자격","name");
    assertThat(WebActionMaterialResolver.captionHint(text.apply("등록번호","자격증 / 면허증"))).extracting("section","fieldKey").containsExactly("자격","certificateNumber");
    assertThat(WebActionMaterialResolver.captionHint(text.apply("","공인외국어시험 취득점수"))).extracting("section","fieldKey").containsExactly("어학","score");
    // 달력 단추 하나로 받는 기간 칸은 PC가 시작일·종료일로 나눠 내놓는다.
    assertThat(WebActionMaterialResolver.captionHint(text.apply("활동기간 시작일","학내외활동"))).extracting("section","fieldKey").containsExactly("활동","startMonth");
    assertThat(WebActionMaterialResolver.captionHint(text.apply("이수기간 종료일","교육이수사항"))).extracting("section","fieldKey").containsExactly("교육","endMonth");
    // 묶음 구분을 모르거나 그 구분에 없는 이름이면 정하지 않는다.
    assertThat(WebActionMaterialResolver.captionHint(text.apply("자격증명","기타사항"))).isNull();
    // 등급은 자격의 저장 항목이다(비워 두면 자격명에서 읽은 값이 자료로 온다).
    assertThat(WebActionMaterialResolver.captionHint(text.apply("등급","자격증 / 면허증"))).extracting("section","fieldKey").containsExactly("자격","grade");
    assertThat(WebActionMaterialResolver.captionHint(text.apply("참여역할","프로젝트"))).isNull();
  }
  @Test void languageNameFieldUsesTheSavedLanguageAndSkillLevelGroupDoesNot() {
    // 2026-11-15 그리팅 다우데이타·AXA: 어학 묶음의 '외국어 *'는 시험명과 별도 항목이라 저장 항목이 없어 물었다. '언어' 항목을 추가했다.
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);String l=UUID.randomUUID().toString();
    var language=boundProfile(l,"language","어학 · TOEIC · 언어","영어");
    var materials=List.of(boundProfile(l,"testName","어학 · TOEIC · 시험명","TOEIC"),language);
    java.util.function.BiFunction<String,String,WebActionInput.Element> choice=(name,context)->new JsonMapper().convertValue(
        Map.of("ref","e0","tag","button","type","button","role","combobox","name",name,"context",context,"required",false),WebActionInput.Element.class);
    assertThat(resolver.select(choice.apply("외국어 *","공인외국어시험"),materials)).isSameAs(language);
    // 회화·작문·독해 수준을 묻는 묶음은 저장 구분이 없다. 시험 이력의 언어를 쓰지 않는다.
    assertThatThrownBy(()->resolver.select(choice.apply("외국어 *","외국어활용능력"),materials)).hasMessage("WEB_ACTION_MATERIAL_MISSING");
    verifyNoInteractions(gateway);
  }
  @Test void radioCaptionRequiresBoundUniqueWholeFieldAndDoesNotUseSubstringOrUnknownAlias() {
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);String row=UUID.randomUUID().toString();
    var original=boundProfile(row,"dayOrNight","학력 · 승인 학교 · 주간·야간","주간");
    when(gateway.suggestMaterials(any())).thenReturn(response(null));
    for(String context:List.of("학력 1 대학교 전공 1 비주간야간","학력 1 대학교 주간야간 추가질문")) {
      var radio=new JsonMapper().convertValue(Map.of("ref","e0","tag","button","role","radio","type","button","name","주간","context",context),WebActionInput.Element.class);
      assertThatThrownBy(()->resolver.select(radio,List.of(original),"profile:"+row,value->{})).hasMessage("WEB_ACTION_MATERIAL_UNCERTAIN");
    }
    // 묶음 이름의 끝이 표에 적어 둔 흔한 이름('주야 구분')이면 같은 항목으로 잇는다(2026-11-14 그리팅 '대학교 입학구분'·'주/야간 구분').
    var known=new JsonMapper().convertValue(Map.of("ref","e0","tag","button","role","radio","type","button","name","주간","context","학력 1 대학교 주야 구분"),WebActionInput.Element.class);
    assertThat(resolver.select(known,List.of(original),"profile:"+row,value->{})).isSameAs(original);
    var radio=new JsonMapper().convertValue(Map.of("ref","e0","tag","button","role","radio","type","button","name","주간","context","학력 1 주간야간"),WebActionInput.Element.class);
    assertThatThrownBy(()->resolver.select(radio,List.of(original))).hasMessage("WEB_ACTION_MATERIAL_MISSING");
    assertThatThrownBy(()->resolver.select(radio,List.of(original,original),"profile:"+row,value->{})).hasMessage("WEB_ACTION_MATERIAL_UNCERTAIN");
    verify(gateway,times(4)).suggestMaterials(any());
  }
  private static List<Map<String,Object>> materials(int size) {
    var values=new ArrayList<Map<String,Object>>();
    for(int i=0;i<size;i++)values.add(Map.of("kind",i<100?"profile":"answer","materialRef","source:"+i,"label","자료 "+i,"question","질문 "+i,"text","private-original-"+i));
    return values;
  }
  private static Map<String,Object> response(String selected) {
    var suggestion=new HashMap<String,Object>();suggestion.put("field_ref","q0");suggestion.put("material_ref",selected);
    return Map.of("contract_version","material-match.v1","suggestions",List.of(suggestion));
  }
  @Test void fortyFirstAndLastCandidatesAreComparedTogetherWithoutSourceOrChunkLoss() {
    for(int size:List.of(41,160)) {
      var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);var original=materials(size);
      String before=FormObservationValidator.canonical(original);
      when(gateway.suggestMaterials(any())).thenAnswer(call->{
        var request=(Map<?,?>)call.getArgument(0);var item=(Map<?,?>)((List<?>)request.get("items")).getFirst();
        var candidates=(List<?>)item.get("candidates");assertThat(candidates).hasSize(size);
        for(int i=0;i<size;i++)assertThat(((Map<?,?>)candidates.get(i)).get("material_ref")).isEqualTo("r"+i);
        assertThat(FormObservationValidator.canonical(request)).doesNotContain("private-original","source:");
        return response("r"+(size-1));
      });
      assertThat(resolver.select(field(),original)).isEqualTo(original.getLast());verify(gateway,times(1)).suggestMaterials(any());
      assertThat(FormObservationValidator.canonical(original)).isEqualTo(before);
    }
  }
  @Test void unnamedFieldIsUncertainWithoutCallingModel() {
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);
    var unnamed=new JsonMapper().convertValue(Map.of("ref","e0","tag","select","role","combobox","name",""),WebActionInput.Element.class);
    assertThatThrownBy(()->resolver.select(unnamed,materials(2))).hasMessage("WEB_ACTION_MATERIAL_UNCERTAIN");
    verify(gateway,never()).suggestMaterials(any());
  }
  @Test void surnameOnlyFieldNeverReceivesWholeFullName() {
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);
    List<Map<String,Object>> values=List.of(Map.of("kind","profile","materialRef","source:0","label","기본정보 · 기본정보 1 · 성명","fieldKey","fullName","text","private-original"));
    when(gateway.suggestMaterials(any())).thenReturn(response("r0"));
    for(String name:List.of("성","Last name")) {
      var surname=new JsonMapper().convertValue(Map.of("ref","e0","tag","input","role","textbox","name",name),WebActionInput.Element.class);
      assertThatThrownBy(()->resolver.select(surname,values)).hasMessage("WEB_ACTION_MATERIAL_UNCERTAIN");
    }
    var given=new JsonMapper().convertValue(Map.of("ref","e0","tag","input","role","textbox","name","이름"),WebActionInput.Element.class);
    assertThat(resolver.select(given,values)).isSameAs(values.getFirst());
  }
  @Test void splitNameFieldsUseSavedPartsWithoutModelAndNeverCutFullName() {
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);
    var full=Map.<String,Object>of("kind","profile","materialRef","p:full","label","기본정보 · 기본정보 1 · 성명","fieldKey","fullName","text","김시연");
    var last=Map.<String,Object>of("kind","profile","materialRef","p:last","label","기본정보 · 기본정보 1 · 성","fieldKey","lastName","text","김");
    var first=Map.<String,Object>of("kind","profile","materialRef","p:first","label","기본정보 · 기본정보 1 · 이름 (성 제외)","fieldKey","firstName","text","시연");
    java.util.function.Function<String,WebActionInput.Element> input=name->new JsonMapper().convertValue(Map.of("ref","e0","tag","input","role","textbox","name",name),WebActionInput.Element.class);
    assertThat(resolver.select(input.apply("성"),List.of(full,last,first),null,null,true,value->{})).isSameAs(last);
    assertThat(resolver.select(input.apply("First name"),List.of(full,last,first),null,null,false,value->{})).isSameAs(first);
    assertThat(resolver.select(input.apply("이름"),List.of(full,last,first),null,null,true,value->{})).isSameAs(first);
    // 나눠 저장한 값이 없으면 성명을 자르지 않고 불확실로 멈춘다.
    assertThatThrownBy(()->resolver.select(input.apply("성"),List.of(full),null,null,true,value->{})).hasMessage("WEB_ACTION_MATERIAL_UNCERTAIN");
    verify(gateway,never()).suggestMaterials(any());
    // 성 칸이 따로 없는 화면의 '이름'은 이 규칙을 쓰지 않고 기존처럼 모델이 고른다.
    when(gateway.suggestMaterials(any())).thenReturn(response("r0"));
    assertThat(resolver.select(input.apply("이름"),List.of(full,last,first),null,null,false,value->{})).isSameAs(full);
  }
  @Test void chineseAndEnglishNamePartsUseSavedValuesOnly() {
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);
    java.util.function.BiFunction<String,String,Map<String,Object>> m=(key,label)->Map.of("kind","profile","materialRef","p:"+key,"label","기본정보 · 기본정보 1 · "+label,"fieldKey",key,"text","v-"+key);
    var english=m.apply("englishName","영문 성명");var engLast=m.apply("englishLastName","영문 성");var engFirst=m.apply("englishFirstName","영문 이름 (성 제외)");
    var chinese=m.apply("chineseName","한자 성명");var all=List.of(english,engLast,engFirst,chinese);
    java.util.function.Function<String,WebActionInput.Element> input=name->new JsonMapper().convertValue(Map.of("ref","e0","tag","input","role","textbox","name",name),WebActionInput.Element.class);
    assertThat(resolver.select(input.apply("영문 성"),all,null,null,Set.of(),value->{})).isSameAs(engLast);
    assertThat(resolver.select(input.apply("영문 이름"),all,null,null,Set.of(WebActionMaterialResolver.ENGLISH_SURNAME),value->{})).isSameAs(engFirst);
    // 영문 성 칸이 따로 없는 화면의 영문 이름 칸은 영문 전체 이름이다(윈스 "영문이름").
    assertThat(resolver.select(input.apply("영문이름"),all,null,null,Set.of(),value->{})).isSameAs(english);
    assertThat(resolver.select(input.apply("영문 성명"),all,null,null,Set.of(),value->{})).isSameAs(english);
    assertThatThrownBy(()->resolver.select(input.apply("영문이름"),List.of(engLast,engFirst),null,null,Set.of(),value->{})).hasMessage("WEB_ACTION_MATERIAL_UNCERTAIN");
    assertThat(resolver.select(input.apply("한자 성명"),all,null,null,Set.of(),value->{})).isSameAs(chinese);
    assertThat(resolver.select(input.apply("성명(한자)"),all,null,null,Set.of(),value->{})).isSameAs(chinese);
    assertThatThrownBy(()->resolver.select(input.apply("한자"),List.of(english),null,null,Set.of(),value->{})).hasMessage("WEB_ACTION_MATERIAL_UNCERTAIN");
    verify(gateway,never()).suggestMaterials(any());
  }
  @Test void referrerFieldsUseOnlySavedReferrer() {
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);
    java.util.function.BiFunction<String,String,Map<String,Object>> m=(key,label)->Map.of("kind","profile","materialRef","p:"+key,"label","기본정보 · 기본정보 1 · "+label,"fieldKey",key,"text","v-"+key);
    var phone=m.apply("phone","휴대폰");var referrer=m.apply("referrer","추천인");
    java.util.function.Function<String,WebActionInput.Element> input=name->new JsonMapper().convertValue(Map.of("ref","e0","tag","input","role","textbox","name",name),WebActionInput.Element.class);
    // 추천인 연락처 칸에 본인 휴대폰 번호를 넣지 않는다(윈스). 추천인 자료가 없으면 자료 없음으로 넘긴다.
    assertThatThrownBy(()->resolver.select(input.apply("추천인 연락처를 입력해주세요."),List.of(phone),null,null,Set.of(),value->{})).hasMessage("WEB_ACTION_MATERIAL_MISSING");
    when(gateway.suggestMaterials(any())).thenReturn(response("r0"));
    assertThat(resolver.select(input.apply("추천인 이름을 입력해주세요."),List.of(phone,referrer),null,null,Set.of(),value->{})).isSameAs(referrer);
  }
  @Test void optionalModelNullAsksOnlyWhenSavedMaterialNameOverlaps() {
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);
    when(gateway.suggestMaterials(any())).thenReturn(response(null));
    java.util.function.BiFunction<String,String,Map<String,Object>> m=(key,label)->Map.of("kind","profile","materialRef","p:"+key,"label",label,"fieldKey",key,"text","v-"+key);
    var phone=m.apply("phone","기본정보 · 기본정보 1 · 휴대폰");var cert=m.apply("name","자격 · 자격 1 · 자격명");
    java.util.function.Function<String,WebActionInput.Element> input=name->new JsonMapper().convertValue(Map.of("ref","e0","tag","input","role","textbox","name",name),WebActionInput.Element.class);
    // 겹치는 자료가 없으면 묻지 않고 비운다.
    assertThatThrownBy(()->resolver.select(input.apply("비고를 입력해주세요."),List.of(phone,cert),null,null,Set.of(),value->{})).hasMessage("WEB_ACTION_MATERIAL_MISSING");
    // 모델이 놓쳤을 수 있는 칸(이름이 겹치는 자료가 있음)은 묻는다.
    assertThatThrownBy(()->resolver.select(input.apply("자격증명"),List.of(phone,cert),null,null,Set.of(),value->{})).hasMessage("WEB_ACTION_MATERIAL_UNCERTAIN");
  }
  @Test void noMatchAndDuplicateAmbiguityRemainUncertainWithoutChunkFallback() {
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);var values=materials(41);
    when(gateway.suggestMaterials(any())).thenReturn(response(null));
    // 2026-11-13 사용자 결정: 반복 이력에 배정되지 않은 선택 칸에서 모델이 자료 없음으로 답하면 묻지 않고 자료 없음으로 넘긴다.
    assertThatThrownBy(()->resolver.select(field(),values)).hasMessage("WEB_ACTION_MATERIAL_MISSING");
    values.set(40,values.getFirst());
    assertThatThrownBy(()->resolver.select(field(),values)).hasMessage("WEB_ACTION_MATERIAL_MISSING");
    verify(gateway,times(2)).suggestMaterials(any());
  }
  @Test void tooManyCandidatesAndUnlistedModelReferencesAreRejected() {
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);
    assertThatThrownBy(()->resolver.select(field(),materials(161))).hasMessage("WEB_ACTION_MATERIAL_CANDIDATE_BUDGET");verifyNoInteractions(gateway);
    for(String invalid:List.of("r159","r160","r999","answer:unapproved")) {
      when(gateway.suggestMaterials(any())).thenReturn(response(invalid));
      assertThatThrownBy(()->resolver.select(field(),materials(41))).hasMessage("WEB_ACTION_MATERIAL_RESPONSE_INVALID");
    }
  }
  @Test void missingSourceIsDifferentFromLengthConflictOrUncertainModel() {
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);
    var field=new JsonMapper().convertValue(Map.of("ref","e0","tag","input","role","textbox","name","성명","max_length",2),WebActionInput.Element.class);
    assertThatThrownBy(()->resolver.select(field,List.of())).hasMessage("WEB_ACTION_MATERIAL_MISSING");
    var original=Map.<String,Object>of("kind","profile","materialRef","profile:row:name","label","성명","text","합성원문");
    assertThatThrownBy(()->resolver.select(field,List.of(original))).hasMessage("WEB_ACTION_MATERIAL_CONSTRAINT_MISMATCH");
    verifyNoInteractions(gateway);
    var shorter=new HashMap<>(original);shorter.put("text","합성");
    var unknown=new HashMap<String,Object>();unknown.put("field_ref","q0");unknown.put("material_ref",null);
    when(gateway.suggestMaterials(any())).thenReturn(Map.of("contract_version","material-match.v1","suggestions",List.of(unknown)));
    assertThatThrownBy(()->resolver.select(field,List.of(shorter))).hasMessage("WEB_ACTION_MATERIAL_UNCERTAIN");
  }
  @Test void textareaIncludesProfileAndAnswerWithoutSendingTheirText() {
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);
    var field=new JsonMapper().convertValue(Map.of("ref","e0","tag","textarea","role","textbox","name","담당 업무"),WebActionInput.Element.class);
    var profile=Map.<String,Object>of("kind","profile","materialRef","profile:row:work","label","담당 업무","text","private-profile");
    var answer=Map.<String,Object>of("kind","answer","materialRef","answer:doc:item","question","질문","text","private-answer");
    when(gateway.suggestMaterials(any())).thenAnswer(call->{
      var request=(Map<?,?>)call.getArgument(0);String canonical=FormObservationValidator.canonical(request);
      assertThat(canonical).contains("profile","answer").doesNotContain("private-profile","private-answer");
      return Map.of("contract_version","material-match.v1","suggestions",List.of(Map.of("field_ref","q0","material_ref","r0")));
    });
    assertThat(resolver.select(field,List.of(profile,answer))).isEqualTo(profile);
  }
  @Test void shortQuestionAndComboboxCanUseApprovedAnswerButBooleanCannot() {
    var gateway=mock(FormWorkspaceGateway.class);var resolver=new WebActionMaterialResolver(gateway);
    var answer=Map.<String,Object>of("kind","answer","materialRef","answer:doc:choice","question","희망 근무 부문","text","private-selected-original");
    when(gateway.suggestMaterials(any())).thenAnswer(call->{
      String canonical=FormObservationValidator.canonical(call.getArgument(0));
      assertThat(canonical).contains("희망 근무 부문","answer").doesNotContain("private-selected-original");
      return Map.of("contract_version","material-match.v1","suggestions",List.of(Map.of("field_ref","q0","material_ref","r0")));
    });
    for(var shape:List.of(Map.of("tag","input","type","text","role","textbox"),Map.of("tag","select","type","select-one","role","combobox"),Map.of("tag","button","type","button","role","combobox"))) {
      var data=new HashMap<String,Object>(shape);data.put("ref","e0");data.put("name","희망 근무 부문");
      var field=new JsonMapper().convertValue(data,WebActionInput.Element.class);
      assertThat(resolver.select(field,List.of(answer))).isEqualTo(answer);
      assertThatThrownBy(()->resolver.select(field,List.of(answer),"profile:bound",value->{})).hasMessage("WEB_ACTION_MATERIAL_MISSING");
    }
    for(String type:List.of("checkbox","radio","password","file")) {
      var field=new JsonMapper().convertValue(Map.of("ref","e0","tag","input","type",type,"name","희망 근무 부문"),WebActionInput.Element.class);
      assertThatThrownBy(()->resolver.select(field,List.of(answer))).hasMessage("WEB_ACTION_MATERIAL_MISSING");
    }
  }
}
