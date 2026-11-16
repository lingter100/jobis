package com.jobis.api.formobservation;

import com.jobis.api.applicationprofile.ApplicationProfileSchema;
import java.util.*;
import org.springframework.stereotype.Service;

/** 승인된 자료 설명만 모델로 비교한다. 본문·경로·파일 bytes는 모델에 전달하지 않는다. */
@Service
public class WebActionMaterialResolver {
  private final FormWorkspaceGateway gateway;
  public WebActionMaterialResolver(FormWorkspaceGateway gateway) {this.gateway=gateway;}
  private static void require(boolean ok,String code){if(!ok)throw new FormWorkspaceService.Failure(422,code);}
  record ModelObservation(String modelRef,String errorCode) {}
  private Map<String,Object> observe(java.util.function.Supplier<Map<String,Object>> request,java.util.function.Consumer<ModelObservation> observer) {
    Map<String,Object> response;
    try {response=request.get();}
    catch(FormWorkspaceService.Failure error){observer.accept(new ModelObservation(error instanceof FormWorkspaceGateway.ModelFailure model?model.modelRef:null,error.code));throw error;}
    observer.accept(new ModelObservation(FormWorkspaceGateway.safeModelRef(response==null?null:response.get("model_ref")),null));return response;
  }
  /** multiple 칸만 집합 선택을 요청한다. 단일 결과를 같은 종류의 모든 파일로 확대하지 않는다. */
  @SuppressWarnings("unchecked")
  List<Map<String,Object>> selectFiles(WebActionInput.Element element,List<Map<String,Object>> materials) {return selectFiles(element,materials,value->{});}
  List<Map<String,Object>> selectFiles(WebActionInput.Element element,List<Map<String,Object>> materials,java.util.function.Consumer<ModelObservation> observer) {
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
    require(!((String)field.get("label")).isEmpty(),"WEB_ACTION_MATERIAL_UNCERTAIN");
    var response=observe(()->gateway.suggestMaterialSet(Map.of("contract_version","material-set-match.v1","field",field,"candidates",candidates)),observer);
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
  Map<String,Object> select(WebActionInput.Element element,List<Map<String,Object>> materials) {return select(element,materials,value->{});}
  Map<String,Object> select(WebActionInput.Element element,List<Map<String,Object>> materials,java.util.function.Consumer<ModelObservation> observer) {
    return select(element,materials,null,observer);
  }
  Map<String,Object> select(WebActionInput.Element element,List<Map<String,Object>> materials,String sourceRecord,java.util.function.Consumer<ModelObservation> observer) {
    return select(element,materials,sourceRecord,null,observer);
  }
  Map<String,Object> select(WebActionInput.Element element,List<Map<String,Object>> materials,String sourceRecord,
      WebActionSourceInput.FieldHint hint,java.util.function.Consumer<ModelObservation> observer) {
    return select(element,materials,sourceRecord,hint,false,observer);
  }
  /** pageHasSurname: 같은 화면에 성만 받는 칸이 따로 있다. 그때의 '이름' 칸은 성을 뺀 이름이다. */
  Map<String,Object> select(WebActionInput.Element element,List<Map<String,Object>> materials,String sourceRecord,
      WebActionSourceInput.FieldHint hint,boolean pageHasSurname,java.util.function.Consumer<ModelObservation> observer) {
    return select(element,materials,sourceRecord,hint,pageHasSurname?Set.of(SURNAME):Set.of(),observer);
  }
  /** pageNameParts: 같은 화면에 따로 있는 성 칸의 종류(pageNamePart 값). 그때의 이름 칸은 성을 뺀 이름이다. */
  Map<String,Object> select(WebActionInput.Element element,List<Map<String,Object>> materials,String sourceRecord,
      WebActionSourceInput.FieldHint hint,Set<String> pageNameParts,java.util.function.Consumer<ModelObservation> observer) {
    var personalName=personalNamePart(element,materials,sourceRecord,pageNameParts);
    if(personalName!=null)return personalName.orElseThrow(()->new FormWorkspaceService.Failure(422,"WEB_ACTION_MATERIAL_UNCERTAIN"));
    boolean file="file".equals(element.type()),longText="textarea".equals(element.tag())||"textbox".equals(element.role())&&"div".equals(element.tag());
    // 저장 문답에는 짧은 질문·지원 직무 선택도 있다. 장문 칸에만 후보를 제한하면 정답 자료가 모델에 도착하지 않는다.
    // 반복 이력에 배정된 원본 행과 체크/라디오의 boolean 계약은 그대로 유지한다.
    boolean savedAnswer=longText||sourceRecord==null&&("select".equals(element.tag())||"combobox".equals(element.role())||
        "input".equals(element.tag())&&!List.of("checkbox","radio","file","password","hidden").contains(Objects.toString(element.type(),"")));
    var matchingKind=materials.stream().filter(m->file?"file".equals(m.get("kind")):
        "profile".equals(m.get("kind"))&&(sourceRecord==null||sourceRecord.equals(WebActionSourceGroups.recordRef(m)))
        ||savedAnswer&&"answer".equals(m.get("kind"))).toList();
    require(!matchingKind.isEmpty(),"WEB_ACTION_MATERIAL_MISSING");
    var eligible=matchingKind.stream().filter(m->{
      String text=(String)m.get("text");return (text==null||element.maxLength()==null||text.length()<=element.maxLength())
          &&(!file||fileTypeMayMatch(element,m));
    }).toList();
    require(!eligible.isEmpty(),"WEB_ACTION_MATERIAL_CONSTRAINT_MISMATCH");
    // 이력 배정이 없는 학력 칸: 칸이 속한 묶음 이름이 학교 구분(고등학교·대학교·대학원)을 알려 주고, 승인 학력 가운데 그 구분의 이력이
    // 하나뿐이면 다른 학력 이력의 값은 후보에서 뺀다. 학력이 둘이면 '졸업구분'·'학교명'이 어느 이력의 값인지 가리지 못해
    // 저장한 값이 있는데도 사용자에게 물었다(2026-11-14 그리팅 다우데이타). 구분을 알 수 없거나 같은 구분이 여럿이면 그대로 둔다.
    // 저장 항목에 대응하는 값이 없는 칸은 모델에 묻지 않고 자료 없음으로 넘긴다(2026-11-15 그리팅 다우데이타).
    // - 자격증 묶음의 '등급': 저장 자격에는 등급 항목이 없는데 모델이 자격증 이름을 넣었다.
    // - '재직 중' 체크: 저장한 재직 상태가 재직이 아니면 체크하지 않는다. '즉시 입사 가능' 체크: 대응하는 저장 항목이 없다. 둘 다 사용자에게 물었다.
    if(!file) {
      String plain=caption(Objects.toString(element.name(),""));boolean check="checkbox".equals(element.type())||"checkbox".equals(element.role());
      require(!("자격".equals(contextSection(Objects.toString(element.context(),"")))&&Set.of("등급","자격등급").contains(plain)
          &&materials.stream().noneMatch(m->"grade".equals(m.get("fieldKey")))),"WEB_ACTION_MATERIAL_MISSING");
      // - 어학 묶음의 '만점기준': 저장 어학에는 만점 항목이 없는데 모델이 취득 점수를 골라 넣었고, 정작 점수 칸은 값이 겹친다며 비었다(2026-11-16).
      require(!("어학".equals(contextSection(Objects.toString(element.context(),"")))&&Set.of("만점기준","만점","만점점수","총점").contains(plain)
          &&materials.stream().noneMatch(m->"maxScore".equals(m.get("fieldKey")))),"WEB_ACTION_MATERIAL_MISSING");
      require(!(check&&plain.equals("즉시입사가능")),"WEB_ACTION_MATERIAL_MISSING");
      require(!(check&&Set.of("재직중","현재재직중").contains(plain)&&materials.stream().noneMatch(m->"workingStatus".equals(m.get("fieldKey"))
          &&Objects.toString(m.get("text"),"").replaceAll("\\s","").startsWith("재직"))),"WEB_ACTION_MATERIAL_MISSING");
    }
    // 묶음이 가리키는 학교 구분의 승인 학력이 아예 없으면(대학원 묶음인데 저장한 학력은 고등학교·대학교뿐) 필수 표시가 있어도
    // 묻지 않고 자료 없음으로 넘긴다. 쓰지 않을 묶음의 '학교명'을 사용자에게 물었다(2026-11-14 그리팅 다우데이타 대학원).
    require(!(sourceRecord==null&&!file&&educationLevelAbsent(element,eligible)),"WEB_ACTION_MATERIAL_MISSING");
    if(sourceRecord==null&&!file)eligible=educationLevelScoped(element,eligible);
    // null은 '없음'과 '모호함'을 합친 값이다. 묶음별 null을 버리지 않고 승인 후보 전체를 비교한다.
    // 현재 승인 상한(프로필 100 + 답변 60)을 보존하며 실제 토큰 예산은 AI에서 검사한다.
    require(eligible.size()<=160,"WEB_ACTION_MATERIAL_CANDIDATE_BUDGET");
    // 사이트 규약이 공식 필드를 알려 준 배정 이력의 칸은 그 필드의 승인 값만 쓴다. 그 이력에 해당 필드가 없으면
    // 저장 문답이나 같은 이력의 다른 필드를 모델이 대신 고르지 않게 불확실로 끝낸다(선택 칸은 PC가 보류한다).
    if(hint!=null&&sourceRecord!=null&&!file) {
      var hinted=exactBoundProfile(element,eligible.stream().filter(m->"profile".equals(m.get("kind"))).toList(),sourceRecord,hint);
      // 배정된 이력에 그 필드 값이 없으면: 필수 칸은 사용자에게 확인하고, 선택 칸은 묻지 않고 자료 없음으로 넘긴다
      // (2026-11-14 윈스 전공 석차·전체인원: 이력에 없는 선택 칸을 물었다. 2026-11-13 사용자 결정과 같은 기준).
      require(hinted!=null,Boolean.TRUE.equals(element.required())?"WEB_ACTION_MATERIAL_UNCERTAIN":"WEB_ACTION_MATERIAL_MISSING");return hinted;
    }
    // 추천인 칸(이름·연락처·소속·관계 등)은 저장한 추천인 자료만 쓴다. 본인 연락처·이름을 대신 넣지 않는다
    // (2026-11-13 윈스 '추천인 연락처'에 본인 휴대폰 번호가 들어감). 추천인 자료가 없으면 자료 없음으로 넘긴다.
    if(!file&&referrerField(element)){
      eligible=eligible.stream().filter(m->"profile".equals(m.get("kind"))&&"referrer".equals(m.get("fieldKey"))).toList();
      require(!eligible.isEmpty(),"WEB_ACTION_MATERIAL_MISSING");
    }
    var exact=exactBoundProfile(element,eligible,sourceRecord,hint);
    if(exact!=null)return exact;
    // 묶음의 학교 구분으로 학력 이력이 하나로 좁혀졌으면, 칸 이름이 그 이력의 공식 필드(또는 흔한 다른 이름)와 같을 때 그 값을 바로 쓴다.
    // 작은 모델은 '졸업구분'을 '졸업 상태'와 잇지 못해 저장한 값이 있는데도 확인 필요로 남겼다(2026-11-14 그리팅 다우데이타).
    if(sourceRecord==null&&!file&&hint==null) {
      String scoped=singleEducationRecord(element,eligible);
      if(scoped!=null) {
        var bound=exactBoundProfile(element,eligible.stream().filter(m->"profile".equals(m.get("kind"))).toList(),scoped,null);
        if(bound!=null)return bound;
      }
    }
    // 학력 밖의 묶음도 같다. 묶음 이름이 이력 구분(경력·자격·어학·활동·수상·교육)을 알려 주고 그 구분의 승인 이력이 하나뿐이면,
    // 칸 이름이 그 이력의 공식 필드(또는 흔한 다른 이름)와 같을 때 그 값을 바로 쓴다(2026-11-14 그리팅 다우데이타: 과정명·상훈명·
    // 시험명·교육기관이 저장한 값이 있는데도 자료 없음·확인 필요로 남음). 같은 구분의 이력이 여럿이면 반복 묶음 배정과 모델이 가른다.
    if(sourceRecord==null&&!file&&hint==null) {
      String scoped=singleSectionRecord(element,eligible);
      if(scoped!=null) {
        var bound=exactBoundProfile(element,eligible.stream().filter(m->"profile".equals(m.get("kind"))).toList(),scoped,null);
        if(bound!=null)return bound;
      }
    }
    // 이력 배정이 없는 날짜 칸: 칸 이름의 끝이 공식 필드명과 같고 그런 승인 값이 하나뿐이면 그 값을 쓴다
    // (2026-11-14 토스 '재직 기간 종료일 (퇴사일)': 모델이 퇴사일과 잇지 못해 확인 필요로 남음). 둘 이상이면 기존처럼 모델이 가른다.
    // 직접 쓰는 글 칸도 같다. 모델이 '상세주소' 칸에 기본 주소를 골라 넣었다(2026-11-14 그리팅 다우데이타). 칸 이름이 공식 필드명과
    // 같은 승인 값이 하나뿐일 때만 쓰고, 고르는 칸·긴 글 칸은 기존처럼 모델이 가른다.
    // 고르는 칸(select·combobox)도 이름이 공식 필드명과 같으면 같은 기준을 쓴다. 선택지와 글자가 다르면 PC가 대응표로 맞추거나 보류한다
    // ('지원경로' 선택 칸: 저장한 값이 있는데 모델이 잇지 못해 필수 항목으로 물음).
    boolean plainText="input".equals(element.tag())&&Set.of("","text","tel","email","url","number").contains(Objects.toString(element.type(),""))
        ||"select".equals(element.tag())||"combobox".equals(element.role());
    if(sourceRecord==null&&!file&&(plainText||Set.of("date","month").contains(Objects.toString(element.type(),"")))) {
      var captioned=eligible.stream().filter(material->"profile".equals(material.get("kind"))).filter(material->{
        String label=Objects.toString(material.get("label"),"");Object key=material.get("fieldKey");
        return ApplicationProfileSchema.SECTIONS.stream().filter(section->label.startsWith(section.label()+" · "))
            .anyMatch(section->section.fields().stream().anyMatch(field->field.key().equals(key)&&label.endsWith(" · "+field.label())
                &&(canonicalFieldCaption(element,field.label())
                    // 한 사람에 하나뿐인 기본정보 항목은 흔한 다른 이름도 같은 항목으로 본다('병역사항' ↔ 병역).
                    ||"기본정보".equals(section.label())&&educationCaptionAlias(element,section.label(),field.key()))));
      }).toList();
      // 묶음이 가리키는 구분과 다른 구분의 값은 이름이 같아도 쓰지 않는다
      // (2026-11-15 그리팅 다우데이타: 자격증 묶음의 '등록번호'에 어학 등록번호가 들어가고, 정작 어학 칸은 값이 겹친다며 물음).
      captioned=sectionScoped(element,captioned);
      if(captioned.size()==1)return captioned.getFirst();
    }
    // 저장 구분이 없는 묶음(봉사·프로젝트·해외경험)의 선택 칸은 모델에 묻지 않고 자료 없음으로 넘긴다. 이름이 비슷한 다른 구분의 값
    // ('참여역할' ↔ 활동 역할, '주관기관' ↔ 기관)이 있다는 이유로 사용자에게 물었다(2026-11-15 그리팅 다우데이타).
    require(!(sourceRecord==null&&!file&&!Boolean.TRUE.equals(element.required())&&unsavedSection(Objects.toString(element.context(),""))),"WEB_ACTION_MATERIAL_MISSING");
    // 라디오도 같다. 묶음 이름의 끝이 공식 필드명(또는 기본정보의 흔한 다른 이름)과 같은 승인 값이 하나뿐이고, 이 선택지가 그 값과
    // 같은 뜻이면 그 값을 쓴다(2026-11-15 그리팅 동국제강 '장애여부' 대상/비대상: 저장한 값이 있는데 모델이 잇지 못해 필수 항목으로 물음).
    // 값과 다른 선택지는 기존처럼 모델이 가른다.
    if(sourceRecord==null&&!file&&("radio".equals(element.type())||"radio".equals(element.role()))) {
      var captioned=eligible.stream().filter(material->"profile".equals(material.get("kind"))).filter(material->{
        String label=Objects.toString(material.get("label"),"");Object key=material.get("fieldKey");
        return ApplicationProfileSchema.SECTIONS.stream().filter(section->label.startsWith(section.label()+" · "))
            .anyMatch(section->section.fields().stream().anyMatch(field->field.key().equals(key)&&label.endsWith(" · "+field.label())
                // 한 사람에 하나뿐인 기본정보 항목만 본다. 반복 이력(학력·경력)의 라디오는 어느 이력의 값인지 배정이 가려야 한다.
                &&"기본정보".equals(section.label())
                &&(canonicalFieldCaption(element,field.label())||educationCaptionAlias(element,section.label(),field.key()))));
      }).toList();
      if(captioned.size()==1&&WebActionOptionAlias.equivalent(Objects.toString(captioned.getFirst().get("text"),""),element.name()))return captioned.getFirst();
      // 저장한 값과 다른 선택지는 고를 것이 아니다. 모델에 묻지 않고 자료 없음으로 넘긴다. 모델에 맡기면 이 선택지를 먼저 고른 실행에서
      // 확인 필요가 되어 묶음 전체를 사용자에게 물었다(2026-11-16 그리팅 다우데이타 '장애여부').
      require(captioned.size()!=1,"WEB_ACTION_MATERIAL_MISSING");
    }
    // 이력 배정이 없는 칸은 묶음이 가리키는 구분의 자료와 저장 문답만 모델에 보낸다. 그 구분의 자료가 하나도 없으면 전체를 그대로 보낸다.
    var pool=eligible;
    if(sourceRecord==null&&!file) {
      var scoped=sectionScoped(element,eligible);
      if(scoped.stream().anyMatch(m->"profile".equals(m.get("kind"))))pool=scoped;
    }
    var chosen=choose(element,pool,new WebActionSourceGroups(materials),observer);
    // 모델이 맞는 자료가 없다고 답한 선택 칸은 묻지 않고 자료 없음으로 넘긴다. 필수 칸은 사용자에게 확인한다
    // (2026-11-13 사용자 결정: 이력에 없는 선택 항목까지 묻지 않는다).
    // 파일 칸과 반복 이력(배정된 원본 행)의 칸은 자료가 있는데 어느 것인지 애매한 경우가 많아 그대로 확인 필요로 둔다.
    // 모델이 자료를 놓쳤을 수 있으므로, 칸 이름과 이름이 겹치는 승인 자료가 있으면 선택 칸이어도 애매함으로 보고 묻는다.
    // 이름이 겹치는지는 묶음이 가리키는 구분의 자료로만 본다('취득점수 만점기준' ↔ 학력 만점 기준처럼 다른 구분의 이름은 세지 않는다).
    require(chosen!=null,file||sourceRecord!=null||Boolean.TRUE.equals(element.required())||namedLike(element,file?eligible:sectionScoped(element,eligible))
        ?"WEB_ACTION_MATERIAL_UNCERTAIN":"WEB_ACTION_MATERIAL_MISSING");
    // 성만 받는 칸에 성명 전체를 넣지 않는다. 저장 자료에는 성과 이름을 나눈 값이 없고, 원문을 잘라 만들지 않는다.
    require(!("fullName".equals(chosen.get("fieldKey"))&&SURNAME_ONLY.contains(caption(element.name()).toLowerCase(Locale.ROOT))),"WEB_ACTION_MATERIAL_UNCERTAIN");
    return chosen;
  }
  /** accept와 등록 메타데이터로 명확히 불가능한 파일만 제외한다. 정보 부족은 선택·허가가 아니다. */
  private boolean fileTypeMayMatch(WebActionInput.Element element,Map<String,Object> material) {
    if(element.accept()==null||element.accept().isEmpty()||!(material.get("file") instanceof Map<?,?> file))return true;
    String name=file.get("name") instanceof String s&&!s.isBlank()?s.toLowerCase(Locale.ROOT):null;
    String mime=file.get("mimeType") instanceof String s?s.toLowerCase(Locale.ROOT).strip():null;
    if(mime!=null&&(!mime.matches("[a-z0-9!#$&^_.+-]+/[a-z0-9!#$&^_.+-]+")||mime.equals("application/octet-stream")))mime=null;
    boolean unknown=false;
    for(String raw:element.accept()) {
      String accept=raw==null?"":raw.toLowerCase(Locale.ROOT).strip();
      if(accept.matches("\\.[a-z0-9][a-z0-9._+-]*")) {
        if(name==null)unknown=true;else if(name.endsWith(accept))return true;
      } else if(accept.matches("[a-z0-9!#$&^_.+-]+/(?:[a-z0-9!#$&^_.+-]+|\\*)")) {
        if(mime==null)unknown=true;
        else if(accept.endsWith("/*")?mime.startsWith(accept.substring(0,accept.length()-1)):mime.equals(accept))return true;
      } else unknown=true;
    }
    return unknown;
  }
  /** 배정·ACK가 확인한 한 원본 행 안의 공식 필드명만 비교한다. 모델 null의 대체 경로가 아니다. */
  /** 채용 사이트가 학력 칸에 흔히 쓰는 이름. 공식 필드명과 글자가 달라도 같은 항목이다. 값이나 이력을 정하지 않는다. */
  private static final Map<String,Set<String>> EDUCATION_CAPTION_ALIASES=Map.ofEntries(
      Map.entry("graduationStatus",Set.of("졸업구분","졸업여부","졸업상태")),Map.entry("school",Set.of("학교명","학교")),
      Map.entry("schoolLocation",Set.of("학교소재지","소재지")),Map.entry("degree",Set.of("학위구분","학위")),
      Map.entry("campusType",Set.of("본교분교","본분교","본분교구분")),Map.entry("majorCategory",Set.of("전공계열","계열")),
      Map.entry("entranceType",Set.of("입학구분","입학편입","입학편입구분")),Map.entry("dayOrNight",Set.of("주야간","주간야간","주야구분","주야간구분")),
      Map.entry("major",Set.of("전공","전공명","학과","학과명")),Map.entry("majorType",Set.of("전공구분","주전공")),
      Map.entry("gpaScale",Set.of("만점기준","평점만점","만점")),Map.entry("gpa",Set.of("평점","학점","취득학점")),
      Map.entry("country",Set.of("국가","학교국가","소재국가","국가명")),
      // 달력 단추 둘로 받는 기간 칸은 PC가 '재학기간 시작일'·'재학기간 종료일'로 이름을 붙인다(2026-11-16 그리팅).
      Map.entry("startDate",Set.of("재학기간시작일","입학일","입학일자")),Map.entry("endDate",Set.of("재학기간종료일","졸업일","졸업일자","졸업예정일")));
  /** 학력 밖 구분의 흔한 칸 이름. 키는 '구분/필드'. 값이나 이력을 정하지 않는다. */
  private static final Map<String,Set<String>> SECTION_CAPTION_ALIASES=Map.ofEntries(
      Map.entry("경력/company",Set.of("회사명","직장명","회사")),Map.entry("경력/startDate",Set.of("근무기간시작일","재직기간시작일","입사일자")),Map.entry("경력/endDate",Set.of("근무기간종료일","재직기간종료일","퇴사일자")),Map.entry("경력/department",Set.of("부서","부서명","근무부서")),
      Map.entry("경력/jobTitle",Set.of("직급","직위","직무","직급직위")),Map.entry("경력/workingStatus",Set.of("재직상태","재직구분","재직여부")),
      Map.entry("자격/name",Set.of("자격증명","자격증","자격면허명","자격증면허명")),
      Map.entry("자격/certificateNumber",Set.of("등록번호","자격증번호","취득번호","자격등록번호")),
      Map.entry("자격/grade",Set.of("자격등급","급수")),Map.entry("어학/maxScore",Set.of("만점기준","만점점수","총점")),
      Map.entry("자격/acquiredDate",Set.of("취득일자","취득년월일")),Map.entry("자격/issuer",Set.of("발행기관","발급처","발행처")),
      Map.entry("어학/testName",Set.of("어학시험명","시험종류","시험")),Map.entry("어학/language",Set.of("외국어","외국어명","외국어종류","어학종류","언어구분")),Map.entry("어학/score",Set.of("점수","취득점수","등급","점수등급")),
      Map.entry("어학/testDate",Set.of("응시일자","시험일","취득일","취득일자")),
      Map.entry("활동/organization",Set.of("기관및조직명","기관명","단체명","조직명")),Map.entry("활동/role",Set.of("직책","담당역할")),
      Map.entry("활동/description",Set.of("활동내역","주요활동")),Map.entry("활동/activityType",Set.of("활동구분","활동종류","활동유형")),
      Map.entry("수상/name",Set.of("상훈명","수상명칭","포상명")),Map.entry("수상/issuer",Set.of("수여처","시상기관","수상기관")),
      Map.entry("수상/description",Set.of("수상내역")),Map.entry("수상/awardedDate",Set.of("수상일자","수상년월일")),
      Map.entry("교육/name",Set.of("과정명","교육과정명","교육과정")),Map.entry("교육/organization",Set.of("기관명","교육기관명")),
      Map.entry("교육/description",Set.of("주요내용")),
      // 기간을 달력 단추 하나로 받는 칸은 PC가 '활동기간 시작일'·'활동기간 종료일'로 나눠 내놓는다(2026-11-16 그리팅 활동기간·이수기간).
      Map.entry("활동/startMonth",Set.of("활동기간시작일")),Map.entry("활동/endMonth",Set.of("활동기간종료일")),
      Map.entry("교육/startMonth",Set.of("이수기간시작일","교육기간시작일")),Map.entry("교육/endMonth",Set.of("이수기간종료일","교육기간종료일")),
      Map.entry("기본정보/militaryStatus",Set.of("병역사항","병역구분","병역여부","군필여부")),Map.entry("기본정보/militaryServiceType",Set.of("복무형태","복무구분","역종")),Map.entry("기본정보/militaryStartDate",Set.of("복무기간시작일","입대일자")),Map.entry("기본정보/militaryEndDate",Set.of("복무기간종료일","전역일자","제대일")),
      Map.entry("기본정보/disabilityStatus",Set.of("장애사항","장애구분")),Map.entry("기본정보/veteranStatus",Set.of("보훈사항","보훈구분","보훈대상여부")));
  /** 묶음 이름이 가리키는 이력 구분(학력 제외). 봉사·프로젝트·해외경험처럼 저장 구분이 없는 묶음은 null. */
  private static String contextSection(String context) {
    if(context==null||context.isBlank()||context.contains("봉사")||context.contains("프로젝트")||context.contains("해외"))return null;
    if(context.contains("자격")||context.contains("면허"))return "자격";
    if(context.contains("어학")||context.contains("외국어시험"))return "어학";
    if(context.contains("수상")||context.contains("상훈")||context.contains("포상"))return "수상";
    if(context.contains("교육이수")||context.contains("교육사항")||context.contains("연수"))return "교육";
    if(context.contains("경력")||context.contains("직장"))return "경력";
    if(context.contains("활동"))return "활동";
    return null;
  }
  /**
   * 이력 배정이 없는 칸의 묶음 이름과 칸 이름이 가리키는 공식 구분·필드. 하나로 정해질 때만 돌려준다(학력은 학교 구분으로 따로 가린다).
   * 값이나 이력을 정하지 않는다. 어느 이력을 쓸지는 부르는 쪽이 아직 쓰지 않은 이력으로 정한다.
   */
  static WebActionSourceInput.FieldHint captionHint(WebActionInput.Element element) {
    if("file".equals(element.type())||"radio".equals(element.type())||"radio".equals(element.role()))return null;
    String section=contextSection(Objects.toString(element.context(),""));if(section==null)return null;
    var keys=ApplicationProfileSchema.SECTIONS.stream().filter(candidate->candidate.label().equals(section)).flatMap(candidate->candidate.fields().stream())
        .filter(field->canonicalFieldCaption(element,field.label())||educationCaptionAlias(element,section,field.key())).map(ApplicationProfileSchema.Field::key).toList();
    return keys.size()==1?new WebActionSourceInput.FieldHint(null,section,keys.getFirst()):null;
  }
  /** 칸 이름이 '병역구분'인 칸. 병역 여부를 묻는 양식도 있고 복무 형태를 묻는 양식도 있다. */
  static boolean militaryTypeCaption(WebActionInput.Element element) {
    return !"radio".equals(element.type())&&!"radio".equals(element.role())&&"병역구분".equals(caption(Objects.toString(element.name(),"")));
  }
  /** 저장 구분이 없는 묶음(봉사·프로젝트·해외경험). */
  private static boolean unsavedSection(String context) {
    // '외국어활용능력'(회화·작문·독해 수준)도 저장 구분이 없다. 어학 시험 묶음과 달리 시험 이력의 값을 쓰지 않는다.
    return context.contains("봉사")||context.contains("프로젝트")||context.contains("해외")||context.contains("활용능력");
  }
  /** 묶음이 가리키는 구분의 자료만 남긴다. 구분을 알 수 없으면 그대로, 저장 구분이 없는 묶음이면 비운다. 저장 문답은 구분이 없으므로 남긴다. */
  private static List<Map<String,Object>> sectionScoped(WebActionInput.Element element,List<Map<String,Object>> materials) {
    String context=Objects.toString(element.context(),""),section=contextSection(context);
    if(section==null&&!unsavedSection(context))return materials;
    return materials.stream().filter(m->!"profile".equals(m.get("kind"))||section!=null&&Objects.toString(m.get("label"),"").startsWith(section+" · ")).toList();
  }
  /** 칸의 묶음이 가리키는 구분의 승인 이력이 하나뿐일 때 그 이력. 그 밖에는 null. */
  private static String singleSectionRecord(WebActionInput.Element element,List<Map<String,Object>> eligible) {
    String section=contextSection(Objects.toString(element.context(),""));if(section==null)return null;
    var records=new LinkedHashSet<String>();
    for(var material:eligible) {
      String record=WebActionSourceGroups.recordRef(material);
      if(record!=null&&Objects.toString(material.get("label"),"").startsWith(section+" · "))records.add(record);
    }
    return records.size()==1?records.getFirst():null;
  }
  private static boolean educationCaptionAlias(WebActionInput.Element element,String section,String fieldKey) {
    var aliases="학력".equals(section)?EDUCATION_CAPTION_ALIASES.get(fieldKey):SECTION_CAPTION_ALIASES.get(section+"/"+fieldKey);
    if(aliases==null)return false;
    // 라디오의 이름은 선택값이고 무엇을 묻는지는 묶음 이름의 끝에 있다('대학교 입학구분' → '입학구분').
    // 이름표가 없는 칸도 묶음 이름의 끝으로 가린다('대학교 평점' 묶음의 이름 없는 숫자 칸).
    if("radio".equals(element.role())||"radio".equals(element.type())||caption(Objects.toString(element.name(),"")).isEmpty()) {
      var words=Objects.toString(element.context(),"").strip().split("\\s+");
      for(int start=0;start<words.length;start++)
        if(aliases.contains(caption(String.join(" ",Arrays.copyOfRange(words,start,words.length)))))return true;
      return false;
    }
    return aliases.contains(caption(Objects.toString(element.name(),"")));
  }
  /** 평점 숫자 칸 옆에 같은 이름('평점')으로 놓인 만점 기준 선택 칸. 숫자 평점이 아니라 평점 만점을 고른다. */
  private static boolean gpaScaleChoice(WebActionInput.Element element) {
    return ("combobox".equals(element.role())||"select".equals(element.tag()))&&"평점".equals(caption(Objects.toString(element.name(),"")));
  }
  /** 후보에 남은 학력 이력이 하나뿐이고 칸의 묶음·이름이 학교 구분을 알려 줄 때 그 이력. 그 밖에는 null. */
  private static String singleEducationRecord(WebActionInput.Element element,List<Map<String,Object>> eligible) {
    if(educationLevel(Objects.toString(element.context(),""))==null&&educationLevel(Objects.toString(element.name(),""))==null)return null;
    var records=new LinkedHashSet<String>();
    for(var material:eligible) {
      String record=WebActionSourceGroups.recordRef(material);
      if(record!=null&&Objects.toString(material.get("label"),"").startsWith("학력 · "))records.add(record);
    }
    return records.size()==1?records.getFirst():null;
  }
  private static String educationLevel(String text) {
    if(text==null)return null;
    if(text.contains("대학원")||text.contains("석사")||text.contains("박사"))return "graduate";
    if(text.contains("고등학교")||text.contains("고교"))return "high";
    if(text.contains("대학")||text.contains("학사"))return "college";
    return null;
  }
  /** 칸의 묶음이 학교 구분을 알려 주는데, 승인 학력의 구분이 모두 밝혀져 있고 그 구분의 학력이 하나도 없다. */
  static boolean educationLevelAbsent(WebActionInput.Element element,List<Map<String,Object>> eligible) {
    String level=educationLevel(Objects.toString(element.context(),""));
    if(level==null)return false;
    var levels=new LinkedHashMap<String,String>();
    for(var material:eligible) {
      String record=WebActionSourceGroups.recordRef(material);
      if(record==null||!Objects.toString(material.get("label"),"").startsWith("학력 · "))continue;
      levels.putIfAbsent(record,null);
      if("degree".equals(material.get("fieldKey")))levels.put(record,educationLevel(Objects.toString(material.get("text"),"")));
    }
    return !levels.isEmpty()&&levels.values().stream().allMatch(Objects::nonNull)&&!levels.containsValue(level);
  }
  /** 칸의 묶음·이름이 가리키는 학교 구분의 승인 학력이 하나뿐일 때, 다른 학력 이력의 자료를 뺀 후보. 그 밖에는 그대로. */
  static List<Map<String,Object>> educationLevelScoped(WebActionInput.Element element,List<Map<String,Object>> eligible) {
    String level=educationLevel(Objects.toString(element.context(),""));
    if(level==null)level=educationLevel(Objects.toString(element.name(),""));
    if(level==null)return eligible;
    var levels=new LinkedHashMap<String,String>();
    for(var material:eligible) {
      String record=WebActionSourceGroups.recordRef(material);
      if(record==null||!Objects.toString(material.get("label"),"").startsWith("학력 · "))continue;
      levels.putIfAbsent(record,null);
      if("degree".equals(material.get("fieldKey")))levels.put(record,educationLevel(Objects.toString(material.get("text"),"")));
    }
    final String wanted=level;
    var matching=levels.entrySet().stream().filter(entry->wanted.equals(entry.getValue())).map(Map.Entry::getKey).toList();
    if(matching.size()!=1||levels.size()<2)return eligible;
    String keep=matching.getFirst();
    return eligible.stream().filter(material->{
      String record=WebActionSourceGroups.recordRef(material);
      return record==null||!levels.containsKey(record)||record.equals(keep);
    }).toList();
  }
  private Map<String,Object> exactBoundProfile(WebActionInput.Element element,List<Map<String,Object>> materials,String sourceRecord,
      WebActionSourceInput.FieldHint hint) {
    if(sourceRecord==null||"file".equals(element.type())||materials.stream().anyMatch(m->!"profile".equals(m.get("kind"))))return null;
    var matched=materials.stream().filter(material->{
      if(!sourceRecord.equals(WebActionSourceGroups.recordRef(material)))return false;
      String label=Objects.toString(material.get("label"),"");Object key=material.get("fieldKey");
      // section 접두와 마지막 필드명은 MaterialPreviewService가 저장 schema로 만든 메타데이터다.
      // 사이트 규약이 공식 구분·필드를 알려 주면 칸 이름 대신 그 필드를 쓴다. 배정된 이력 밖의 값은 고르지 않는다.
      return ApplicationProfileSchema.SECTIONS.stream().filter(section->label.startsWith(section.label()+" · "))
          .anyMatch(section->section.fields().stream().anyMatch(field->field.key().equals(key)&&label.endsWith(" · "+field.label())
              &&(hint!=null?section.label().equals(hint.section())&&field.key().equals(hint.fieldKey())
                  :"학력".equals(section.label())&&gpaScaleChoice(element)?"gpaScale".equals(field.key())
                  :canonicalFieldCaption(element,field.label())||educationCaptionAlias(element,section.label(),field.key()))));
    }).toList();
    return matched.size()==1?matched.getFirst():null;
  }
  private static boolean canonicalFieldCaption(WebActionInput.Element element,String label) {
    if(label.equals(element.name()))return true;
    if(!"radio".equals(element.role())&&!"radio".equals(element.type())) {
      // 반복 양식의 칸 이름은 '경력 1 직장경력 고용형태'처럼 행 정보가 앞에 붙는다. 단어 경계에서 시작하는
      // 끝부분이 공식 필드명과 같을 때만(공백·구두점 정규화) 같은 필드로 본다. 별칭이나 부분 단어는 추측하지 않는다.
      String wantedName=caption(label);if(wantedName.isEmpty())return false;
      var parts=Objects.toString(element.name(),"").strip().split("\\s+");
      // start=0: '교육기관*'처럼 필수 표시만 붙은 한 낱말 이름도 공식 필드명과 같은 칸이다.
      for(int start=0;start<parts.length;start++)
        if(caption(String.join(" ",Arrays.copyOfRange(parts,start,parts.length))).equals(wantedName))return true;
      return false;
    }
    String context=Objects.toString(element.context(),"").strip();
    if(context.isEmpty())return false;
    // 라디오 이름은 선택값이고 마지막 문맥은 필드 제목이다. 공백·구두점만 정규화하며 별칭은 추측하지 않는다.
    String wanted=caption(label);if(wanted.isEmpty())return false;
    var words=context.split("\\s+");
    for(int start=0;start<words.length;start++) {
      String tail=String.join(" ",Arrays.copyOfRange(words,start,words.length));
      if(caption(tail).equals(wanted))return true;
    }
    return false;
  }
  private static final java.util.regex.Pattern REFERRER=java.util.regex.Pattern.compile("추천인|추천자|referr|recommend",java.util.regex.Pattern.CASE_INSENSITIVE);
  /** 칸 이름이나 문맥에 추천인이 붙은 칸. */
  static boolean referrerField(WebActionInput.Element element) {
    return REFERRER.matcher(Objects.toString(element.name(),"")).find()||REFERRER.matcher(Objects.toString(element.context(),"")).find();
  }
  private static final Set<String> SURNAME_ONLY=Set.of("성","lastname","familyname","surname");
  private static final Set<String> GIVEN_NAME_ONLY=Set.of("firstname","givenname");
  private static final Set<String> ENGLISH_SURNAME_ONLY=Set.of("영문성","영문성씨","성영문");
  private static final Set<String> ENGLISH_FULL_NAME=Set.of("영문이름","영문성명","영문명","영문이름성명","englishname","nameinenglish");
  private static final Set<String> CHINESE_NAME=Set.of("한자","한자성명","한자이름","성명한자","이름한자","한문성명","한문이름");
  static final String SURNAME="surname",ENGLISH_SURNAME="englishSurname";
  /** 화면에 성만 받는 칸이 있으면 그 종류를 돌려준다. 같은 화면의 이름 칸 해석에 쓴다. */
  static String pageNamePart(WebActionInput.Element element) {
    String name=caption(Objects.toString(element.name(),"")).toLowerCase(Locale.ROOT);
    return SURNAME_ONLY.contains(name)?SURNAME:ENGLISH_SURNAME_ONLY.contains(name)?ENGLISH_SURNAME:null;
  }
  /**
   * 성·이름을 나눠 받는 칸은 사용자가 나눠 저장한 기본정보 값만 쓴다. 성명을 잘라 만들거나 모델에게 고르게 하지 않는다.
   * null: 이 규칙의 대상이 아님. 빈 Optional: 대상이지만 나눠 저장한 값이 없어 불확실.
   */
  private static Optional<Map<String,Object>> personalNamePart(WebActionInput.Element element,List<Map<String,Object>> materials,
      String sourceRecord,Set<String> pageNameParts) {
    if(sourceRecord!=null||"file".equals(element.type())||"textarea".equals(element.tag()))return null;
    String name=caption(Objects.toString(element.name(),"")).toLowerCase(Locale.ROOT);
    String key=SURNAME_ONLY.contains(name)?"lastName"
        :GIVEN_NAME_ONLY.contains(name)||pageNameParts.contains(SURNAME)&&name.equals("이름")?"firstName"
        :ENGLISH_SURNAME_ONLY.contains(name)?"englishLastName"
        :pageNameParts.contains(ENGLISH_SURNAME)&&name.equals("영문이름")?"englishFirstName"
        // 영문 성 칸이 따로 없는 화면의 영문 이름 칸은 성과 이름을 합친 영문 이름이다(2026-11-13 윈스 "영문이름" 불확실 건너뜀).
        :ENGLISH_FULL_NAME.contains(name)?"englishName"
        :CHINESE_NAME.contains(name)?"chineseName":null;
    if(key==null)return null;
    var matched=materials.stream().filter(m->"profile".equals(m.get("kind"))&&key.equals(m.get("fieldKey"))
        &&Objects.toString(m.get("label"),"").startsWith("기본정보 · ")).toList();
    return matched.size()==1?Optional.of(matched.getFirst()):Optional.empty();
  }
  /** 칸 이름의 안내 문구('을/를 입력해주세요' 등)를 뺀 핵심 이름. */
  private static String fieldCore(String value) {
    return caption(Objects.toString(value,"")).replaceAll("(?:을|를)?(?:입력|선택|작성)(?:해)?(?:주세요|하세요|해주십시오)?$","").toLowerCase(Locale.ROOT);
  }
  /**
   * 칸 이름과 승인 자료 이름(마지막 '·' 뒤)이 겹치는가: 한쪽이 다른 쪽을 포함하거나 앞 두 글자가 같다.
   * 모델이 '자료 없음'으로 답한 선택 칸 중 자료를 놓쳤을 가능성이 있는 칸을 묻기 위한 보수적 단서다(2026-11-13).
   */
  static boolean namedLike(WebActionInput.Element element,List<Map<String,Object>> materials) {
    String field=fieldCore(element.name());if(field.length()<2)return false;
    for(var material:materials){
      String label=Objects.toString(material.get("label"),"");int dot=label.lastIndexOf('·');
      String name=fieldCore(dot>=0?label.substring(dot+1):label);if(name.length()<2)continue;
      if(field.contains(name)||name.contains(field)||field.substring(0,2).equals(name.substring(0,2)))return true;
    }
    return false;
  }
  private static String caption(String value) {
    return java.text.Normalizer.normalize(value,java.text.Normalizer.Form.NFC).replaceAll("[\\p{P}\\p{Z}\\s]","");
  }
  @SuppressWarnings("unchecked")
  private Map<String,Object> choose(WebActionInput.Element element,List<Map<String,Object>> materials,WebActionSourceGroups groups,java.util.function.Consumer<ModelObservation> observer) {
    var candidates=new ArrayList<Map<String,Object>>();
    for(var material:materials) {
      String kind=(String)material.get("kind"),text=(String)material.get("text");
      var candidate=new LinkedHashMap<String,Object>();candidate.put("material_ref","r"+candidates.size());candidate.put("kind",kind);
      candidate.put("label",groups.modelLabel(material));
      candidate.put("question",kind.equals("answer")?material.get("question"):null);candidate.put("application","selected");candidate.put("boolean",null);
      candidate.put("characters",text==null?null:text.codePointCount(0,text.length()));candidate.put("utf16_units",text==null?null:text.length());
      candidate.put("media_type",kind.equals("file")?((Map<?,?>)material.get("file")).get("mimeType"):null);
      if(kind.equals("file"))candidate.put("purpose",material.get("purpose"));candidates.add(candidate);
    }
    var field=new LinkedHashMap<String,Object>();
    field.put("kind","file".equals(element.type())?"file":"select".equals(element.tag())||"combobox".equals(element.role())?"select":"textarea".equals(element.tag())?"textarea":"input");
    field.put("label",(Objects.toString(element.context(),"")+"\n"+element.name()).strip());field.put("required",Boolean.TRUE.equals(element.required()));
    field.put("max_length",element.maxLength());field.put("accept","file".equals(element.type())&&element.accept()!=null?String.join(",",element.accept()):"");
    // 이름이 없는 항목은 어떤 자료와도 맞출 수 없다. 모델에 보내면 요청 오류가 제공자 장애처럼 보인다.
    require(!((String)field.get("label")).isEmpty(),"WEB_ACTION_MATERIAL_UNCERTAIN");
    var response=observe(()->gateway.suggestMaterials(Map.of("contract_version","material-match.v1","items",List.of(Map.of("field_ref","q0","field",field,"candidates",candidates)))),observer);
    require(response!=null&&"material-match.v1".equals(response.get("contract_version"))&&response.get("suggestions") instanceof List<?> list&&list.size()==1,"WEB_ACTION_MATERIAL_RESPONSE_INVALID");
    Object raw=((List<?>)response.get("suggestions")).getFirst();
    require(raw instanceof Map<?,?>,"WEB_ACTION_MATERIAL_RESPONSE_INVALID");var selected=(Map<?,?>)raw;
    require(selected.keySet().equals(Set.of("field_ref","material_ref"))&&"q0".equals(selected.get("field_ref")),"WEB_ACTION_MATERIAL_RESPONSE_INVALID");
    if(selected.get("material_ref")==null)return null;
    require(selected.get("material_ref") instanceof String s&&s.matches("r(?:[0-9]{1,2}|1[0-5][0-9])"),"WEB_ACTION_MATERIAL_RESPONSE_INVALID");
    int index=Integer.parseInt(((String)selected.get("material_ref")).substring(1));
    require(index<materials.size(),"WEB_ACTION_MATERIAL_RESPONSE_INVALID");return materials.get(index);
  }
}
