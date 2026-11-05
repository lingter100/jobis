package com.jobis.api.formobservation;

import java.sql.Timestamp;
import java.util.*;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

/** 모델에는 승인 범위의 설명만 전달한다. 원문·파일명·경로·회원/자료 UUID는 남기지 않는다. */
@Service
public class WebActionCatalogReader {
  private final FormWorkspaceService work;
  private final InputJobService jobs;
  private final MaterialPreviewService previews;
  private final ObjectMapper json;
  @org.springframework.beans.factory.annotation.Value("${WEB_ACTION_PROGRAM_ENABLED:false}")
  private boolean enabled;
  public WebActionCatalogReader(FormWorkspaceService work,InputJobService jobs,MaterialPreviewService previews,ObjectMapper json) {
    this.work=work;this.jobs=jobs;this.previews=previews;this.json=json;
  }
  record Catalog(String fingerprint,Map<String,Object> target,List<Map<String,Object>> materials,List<Map<String,Object>> inventory) {}
  private static void require(boolean value,String code){if(!value)throw new FormWorkspaceService.Failure(409,code);}
  @SuppressWarnings("unchecked")
  Catalog read(long owner,String device,String job) {
    if(!enabled) {
      var unknown=new LinkedHashMap<String,Object>();for(String key:List.of("company","posting","position"))unknown.put(key,null);
      return new Catalog("disabled",unknown,null,List.of());
    }
    var identities=work.jdbc.queryForList("SELECT posting_id,position_id FROM automation_input_job WHERE id=? AND member_id=? AND device_id=?",job,owner,device);
    require(identities.size()==1,"WEB_ACTION_PROGRAM_CHANGED");var identity=identities.getFirst();
    var publicTarget=work.gateway.actionTarget((String)identity.get("posting_id"),(String)identity.get("position_id"));
    require(publicTarget!=null,"WEB_ACTION_TARGET_UNAVAILABLE");
    var context=jobs.actionProgramContext(owner,job,publicTarget.target());
    return work.tx.execute(tx->{
      require(!work.jdbc.queryForList("SELECT id FROM app_member WHERE id=? AND status='ACTIVE' FOR UPDATE",owner).isEmpty(),"ACCOUNT_CHANGED");
      var rows=work.jdbc.queryForList("SELECT * FROM automation_action_program WHERE job_id=? AND member_id=? AND device_id=? AND state='active' AND expires_at>?",job,owner,device,Timestamp.from(work.clock.instant()));
      require(rows.size()==1,"WEB_ACTION_PROGRAM_INACTIVE");var program=rows.getFirst();
      require(context.origin().equals(program.get("origin"))&&context.targetHash().equals(program.get("target_hash")),"WEB_ACTION_PROGRAM_CHANGED");
      var selection=json.readValue((String)program.get("selection_json"),MaterialPreviewService.Input.class);
      var preview=previews.resolve(owner,selection,publicTarget.target());
      require(preview.get("previewHash").equals(program.get("preview_hash")),"MATERIAL_PREVIEW_CHANGED");
      var catalog=new ArrayList<Map<String,Object>>();
      var inventory=new ArrayList<Map<String,Object>>();
      var groups=new WebActionSourceGroups((List<Map<String,Object>>)preview.get("materials"));
      for(var material:(List<Map<String,Object>>)preview.get("materials")) {
        String kind=(String)material.get("kind"),text=(String)material.get("text");
        var item=new LinkedHashMap<String,Object>();item.put("material_ref","r"+catalog.size());item.put("kind",kind);
        item.put("label",groups.modelLabel(material));
        item.put("question",kind.equals("answer")?material.get("question"):null);
        item.put("characters",text==null?null:text.codePointCount(0,text.length()));item.put("utf16_units",text==null?null:text.length());
        item.put("media_type",kind.equals("file")?((Map<?,?>)material.get("file")).get("mimeType"):null);
        item.put("purpose",kind.equals("file")?material.get("purpose"):null);
        item.put("company",publicTarget.metadata().get("company"));item.put("position",publicTarget.metadata().get("position"));item.put("application_ref","selected");catalog.add(item);
        var pcItem=new LinkedHashMap<String,Object>();pcItem.put("materialRef",material.get("materialRef"));pcItem.put("kind",kind);pcItem.put("label",item.get("label"));
        pcItem.put("question",item.get("question"));pcItem.put("purpose",item.get("purpose"));pcItem.put("company",item.get("company"));pcItem.put("position",item.get("position"));
        pcItem.put("sha256",kind.equals("file")?((Map<?,?>)material.get("file")).get("sha256"):material.get("sha256"));
        WebActionSourceGroups.describe(material,pcItem);
        if(program.get("source_allocation_policy_json") instanceof String encoded){
          var order=(List<String>)FormObservationValidator.read(encoded).get("sourceRecordOrder");int index=order.indexOf(pcItem.get("sourceRecordRef"));if(index>=0)pcItem.put("sourceDisplayOrder",index);
        }
        if(groups.alias(material)!=null)pcItem.put("sourceGroupAlias",groups.alias(material));inventory.add(pcItem);
      }
      String fingerprint=FormWorkspaceService.hash(Map.of("programId",program.get("id"),"scopeHash",program.get("material_scope_hash"),"previewHash",preview.get("previewHash"),"target",publicTarget.metadata()));
      return new Catalog(fingerprint,publicTarget.metadata(),List.copyOf(catalog),List.copyOf(inventory));
    });
  }
}
