package com.jobis.api.formobservation;

import com.jobis.api.coverletter.CoverLetterService;
import com.jobis.api.careermaterial.MaterialService;
import com.jobis.api.applicationprofile.ApplicationProfileService;
import com.jobis.api.applicationprofile.ApplicationProfileSchema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.springframework.stereotype.Service;

/** 중앙 원본을 다시 읽어 자료 검토용 묶음을 만든다. 입력 권한이나 모델의 정답 판정이 아니다. */
@Service
public class MaterialPreviewService {
  /** 모델의 r0..r159 후보 계약과 같은 총량. 답변을 고르면 이력 여유도 함께 줄어든다. */
  public static final int MAX_TEXT_MATERIALS=160;
  public record AnswerRef(@NotNull UUID documentId, @NotNull UUID itemId, @NotNull @PositiveOrZero Long revision) {}
  public record FileRef(@NotNull UUID materialId, @NotNull UUID fileId, @NotNull @PositiveOrZero Long revision) {}
  public record ProfileRef(@NotNull UUID rowId, @NotBlank @Size(max=40) String fieldKey, @NotNull @PositiveOrZero Long revision) {}
  public record Input(@NotBlank @Size(max=19) String expectedOwnerId,
      @NotBlank @Size(max=200) String postingId, @NotBlank @Size(max=200) String positionId,
      @NotNull @Size(max=60) List<@NotNull @Valid AnswerRef> answers,
      @NotNull @Size(max=20) List<@NotNull @Valid FileRef> files,
      @Size(max=MAX_TEXT_MATERIALS) List<@NotNull @Valid ProfileRef> profile) {
    public Input { if(profile==null)profile=List.of(); }
  }

  private final FormWorkspaceService work;
  private final CoverLetterService answers;
  private final MaterialService files;
  private final ApplicationProfileService profiles;
  public MaterialPreviewService(FormWorkspaceService work, CoverLetterService answers, MaterialService files,ApplicationProfileService profiles) {
    this.work=work; this.answers=answers; this.files=files;this.profiles=profiles;
  }
  private static void require(boolean value, int status, String code) {
    if(!value) throw new FormWorkspaceService.Failure(status,code);
  }
  public Map<String,Object> catalog(long owner,String expectedOwnerId) {
    require(String.valueOf(owner).equals(expectedOwnerId),409,"ACCOUNT_CHANGED");
    return work.tx.execute(tx->{
      require(!work.jdbc.queryForList("SELECT id FROM app_member WHERE id=? AND status='ACTIVE' FOR UPDATE",owner).isEmpty(),401,"AUTHENTICATION_REQUIRED");
      return Map.of("ownerId",String.valueOf(owner),"documents",answers.list(owner),"files",files.list(owner,false));
    });
  }
  public Map<String,Object> preview(long owner,Input input) {
    require(String.valueOf(owner).equals(input.expectedOwnerId()),409,"ACCOUNT_CHANGED");
    require(input.profile().size()+input.answers().size()<=MAX_TEXT_MATERIALS,400,"MATERIAL_SELECTION_LIMIT");
    require(!input.answers().isEmpty() || !input.files().isEmpty() || !input.profile().isEmpty(),400,"MATERIAL_SELECTION_EMPTY");
    var target=work.gateway.materialTarget(input.postingId(),input.positionId());
    return resolve(owner,input,target);
  }
  /** 공고 조회는 잠금 밖에서 하고, 승인/실행에서는 같은 회원 잠금 안에서 원본을 다시 읽는다. */
  Map<String,Object> resolve(long owner,Input input,Map<String,Object> target) {
    require(String.valueOf(owner).equals(input.expectedOwnerId()),409,"ACCOUNT_CHANGED");
    require(input.profile().size()+input.answers().size()<=MAX_TEXT_MATERIALS,400,"MATERIAL_SELECTION_LIMIT");
    require(!input.answers().isEmpty() || !input.files().isEmpty() || !input.profile().isEmpty(),400,"MATERIAL_SELECTION_EMPTY");
    require(input.answers().stream().map(a->a.documentId()+":"+a.itemId()).distinct().count()==input.answers().size()
        && input.files().stream().map(FileRef::materialId).distinct().count()==input.files().size()
        && input.profile().stream().map(r->r.rowId()+":"+r.fieldKey()).distinct().count()==input.profile().size(),400,"DUPLICATE_MATERIAL");
    return work.tx.execute(tx->{
      require(!work.jdbc.queryForList("SELECT id FROM app_member WHERE id=? AND status='ACTIVE' FOR UPDATE",owner).isEmpty(),401,"AUTHENTICATION_REQUIRED");
      var selected=new ArrayList<Map<String,Object>>();var issues=new ArrayList<Map<String,Object>>();
      if(!input.profile().isEmpty()) {
        var profile=profiles.get(owner,input.expectedOwnerId());
        for(var ref:input.profile()) {
          require(profile.revision()==ref.revision(),409,"MATERIAL_REVISION_CHANGED");
          var row=profile.rows().stream().filter(r->r.id().equals(ref.rowId())).findFirst()
              .orElseThrow(()->new FormWorkspaceService.Failure(404,"PROFILE_ROW_NOT_FOUND"));
          var section=ApplicationProfileSchema.section(row.kind());
          var field=section.fields().stream().filter(f->f.key().equals(ref.fieldKey())).findFirst()
              .orElseThrow(()->new FormWorkspaceService.Failure(404,"PROFILE_FIELD_NOT_FOUND"));
          String id="profile:"+row.id()+":"+field.key(),value=row.values().getOrDefault(field.key(),"");
          selected.add(Map.of("materialRef",id,"kind","profile","rowId",row.id().toString(),"fieldKey",field.key(),
              "revision",profile.revision(),"label",section.label()+" · "+row.title()+" · "+field.label(),
              "text",value,"sha256",FormObservationValidator.hash(value),"utf8Bytes",value.getBytes(StandardCharsets.UTF_8).length));
          if(value.isBlank())issues.add(Map.of("materialRef",id,"code","PROFILE_VALUE_EMPTY"));
        }
        // 저장하지 않았지만 고른 항목에서 정해지는 값(자격명의 등급, 시험명의 만점)을 같은 이력의 자료로 더한다. 승인 화면에 함께 보인다.
        var chosen=input.profile().stream().map(r->r.rowId()+":"+r.fieldKey()).collect(java.util.stream.Collectors.toSet());
        for(var row:profile.rows()) {
          var section=ApplicationProfileSchema.section(row.kind());
          for(var derived:ProfileDerivedValue.of(row.kind(),row.values())) {
            if(!chosen.contains(row.id()+":"+derived.sourceKey())||chosen.contains(row.id()+":"+derived.fieldKey())
                ||!row.values().getOrDefault(derived.fieldKey(),"").isBlank()||selected.size()>=MAX_TEXT_MATERIALS)continue;
            var field=section.fields().stream().filter(f->f.key().equals(derived.fieldKey())).findFirst().orElseThrow();
            String id="profile:"+row.id()+":"+field.key(),value=derived.value();
            selected.add(Map.of("materialRef",id,"kind","profile","rowId",row.id().toString(),"fieldKey",field.key(),
                "revision",profile.revision(),"label",section.label()+" · "+row.title()+" · "+field.label(),
                "text",value,"sha256",FormObservationValidator.hash(value),"utf8Bytes",value.getBytes(StandardCharsets.UTF_8).length));
          }
        }
      }
      for(var ref:input.answers()) {
        var doc=answers.get(owner,ref.documentId());
        require(doc.revision()==ref.revision(),409,"MATERIAL_REVISION_CHANGED");
        require((doc.jobPostingId()==null || doc.jobPostingId().isBlank() || doc.jobPostingId().equals(input.postingId()))
            && (doc.positionId()==null || doc.positionId().isBlank() || doc.positionId().equals(input.positionId())),422,"ANSWER_TARGET_MISMATCH");
        var item=doc.items().stream().filter(i->i.id().equals(ref.itemId())).findFirst()
            .orElseThrow(()->new FormWorkspaceService.Failure(404,"ANSWER_NOT_FOUND"));
        String id="answer:"+doc.id()+":"+item.id();
        selected.add(Map.of("materialRef",id,"kind","answer","documentId",doc.id(),"itemId",item.id().toString(),
            "revision",doc.revision(),"question",item.question(),"text",item.answer(),
            "sha256",FormObservationValidator.hash(item.answer()),"utf8Bytes",item.answer().getBytes(StandardCharsets.UTF_8).length));
        if(item.question().isBlank() || item.answer().isBlank()) issues.add(Map.of("materialRef",id,"code","ANSWER_INCOMPLETE"));
      }
      for(var ref:input.files()) {
        var material=files.get(owner,ref.materialId().toString());var file=material.currentFile();
        require(material.deletedAt()==null,409,"MATERIAL_DELETED");
        require(material.revision()==ref.revision() && file.id().equals(ref.fileId().toString()),409,"MATERIAL_REVISION_CHANGED");
        String id="file:"+material.id();
        selected.add(Map.of("materialRef",id,"kind","file","materialId",material.id(),"revision",material.revision(),
            "purpose",material.category().name(),"title",material.title(),"file",Map.of(
                "id",file.id(),"name",file.name(),"mimeType",file.mimeType(),"sizeBytes",file.sizeBytes(),"sha256",file.sha256())));
        if(material.category()==com.jobis.api.careermaterial.MaterialInput.Category.OTHER)
          issues.add(Map.of("materialRef",id,"code","FILE_PURPOSE_UNCONFIRMED"));
      }
      var result=new LinkedHashMap<String,Object>();
      result.put("contractVersion","automation-material-preview.v1");result.put("ownerId",String.valueOf(owner));
      result.put("target",target);result.put("materials",selected);result.put("issues",issues);
      result.put("status",issues.isEmpty()?"ready_for_field_review":"needs_review");
      result.put("inputAuthorized",false);result.put("submissionAuthorized",false);
      require(FormWorkspaceService.json(result).getBytes(StandardCharsets.UTF_8).length<=900000,413,"MATERIAL_SELECTION_TOO_LARGE");
      result.put("previewHash",FormWorkspaceService.hash(result));
      result.put("checkedAt",work.clock.instant().toString());return result;
    });
  }
}
