package com.jobis.api.formobservation;

import static com.jobis.api.formobservation.InputApprovalInput.*;

import com.jobis.api.careermaterial.MaterialService;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

/** 승인한 칸의 중앙 원본과 별도로 확인한 다음 버튼만 허용한다. 저장/제출은 포함하지 않는다. */
@Service
public class InputApprovalService {
  private final FormWorkspaceService work;
  private final PcQuestionService devices;
  private final MaterialPreviewService previews;
  private final MaterialService files;
  private final ObjectMapper json;
  public InputApprovalService(FormWorkspaceService work,PcQuestionService devices,
      MaterialPreviewService previews,MaterialService files,ObjectMapper json) {
    this.work=work;this.devices=devices;this.previews=previews;this.files=files;this.json=json;
  }
  private static void require(boolean ok,int status,String code) {
    if(!ok)throw new FormWorkspaceService.Failure(status,code);
  }
  private String canonical(Object value) { return FormWorkspaceService.json(json.convertValue(value,Map.class)); }
  private static String hash(String value) { return FormObservationValidator.hash(value); }
  private Instant now() { return work.clock.instant(); }
  private void ownerLock(long owner) {
    require(!work.jdbc.queryForList("SELECT id FROM app_member WHERE id=? AND status='ACTIVE' FOR UPDATE",owner).isEmpty(),401,"AUTHENTICATION_REQUIRED");
  }
  private void ownDevice(long owner,String device) {
    require(!work.jdbc.queryForList("SELECT device_id FROM pc_question_device WHERE device_id=? AND member_id=? AND state='active' AND expires_at>? FOR UPDATE",device,owner,Timestamp.from(now())).isEmpty(),409,"PC_DEVICE_REVOKED_OR_EXPIRED");
  }
  private long deviceOwner(String device,String credential) {
    return work.tx.execute(tx->devices.activeOwner(device,credential));
  }
  record ObservationRow(String id,long owner,String device,String hash,String targetHash,
      Observation input,Map<String,Object> target,Instant expires) {}
  private ObservationRow observation(long owner,String id) {
    var rows=work.jdbc.query("SELECT * FROM automation_input_observation WHERE id=? AND member_id=?",(r,n)->
        new ObservationRow(r.getString("id"),r.getLong("member_id"),r.getString("device_id"),r.getString("observation_hash"),r.getString("target_hash"),
            json.readValue(r.getString("payload"),Observation.class),FormObservationValidator.read(r.getString("target_json")),r.getTimestamp("expires_at").toInstant()),id,owner);
    require(!rows.isEmpty(),404,"INPUT_OBSERVATION_NOT_FOUND");return rows.getFirst();
  }
  private Map<String,Object> observationView(ObservationRow row) {
    var view=new LinkedHashMap<String,Object>();
    view.put("id",row.id);view.put("deviceId",row.device);view.put("ownerId",String.valueOf(row.owner));
    view.put("observation",row.input);view.put("target",row.target);view.put("observationHash",row.hash);
    view.put("expiresAt",row.expires.toString());view.put("coverage",row.input.fields().stream().anyMatch(f->(f.kind()==Kind.SELECT || f.kind()==Kind.RADIO))?"visible_supported_fields.v2":"visible_text_and_file_fields");
    view.put("inputAuthorized",false);view.put("submissionAuthorized",false);return view;
  }
  public Map<String,Object> getObservation(long owner,String id) { return observationView(observation(owner,id)); }
  public List<Map<String,Object>> observations(long owner) {
    return work.jdbc.queryForList("SELECT id FROM automation_input_observation WHERE member_id=? AND expires_at>? ORDER BY created_at DESC LIMIT 20",String.class,owner,Timestamp.from(now()))
        .stream().map(id->getObservation(owner,id)).toList();
  }
  private static URI https(String value) {
    try {
      URI uri=URI.create(value);
      require("https".equals(uri.getScheme()) && uri.getHost()!=null && uri.getUserInfo()==null
          && uri.getFragment()==null && (uri.getPort()==-1 || uri.getPort()==443),422,"INPUT_PAGE_URL_INVALID");
      return uri;
    } catch(IllegalArgumentException e) { throw new FormWorkspaceService.Failure(422,"INPUT_PAGE_URL_INVALID"); }
  }
  private void validateObservation(Observation input,Map<String,Object> target) {
    require(https(input.pageUrl()).getHost().equalsIgnoreCase(https((String)target.get("applicationUrl")).getHost()),422,"INPUT_PAGE_ORIGIN_MISMATCH");
    require(input.fields().stream().map(Field::ref).distinct().count()==input.fields().size(),422,"DUPLICATE_FIELD_REF");
    require(input.controls().stream().map(Control::ref).distinct().count()==input.controls().size()
        && input.controls().stream().noneMatch(c->input.fields().stream().anyMatch(f->f.ref().equals(c.ref()))),422,"DUPLICATE_CONTROL_REF");
    for(var field:input.fields()) {
      require(field.kind()==Kind.TEXT || field.controlType()==null,422,"INPUT_FIELD_CONSTRAINT_INVALID");
      require((field.kind()==Kind.SELECT || field.kind()==Kind.RADIO) || field.options().isEmpty(),422,"INPUT_FIELD_CONSTRAINT_INVALID");
      if((field.kind()==Kind.SELECT || field.kind()==Kind.RADIO)) {
        require(field.maxLength()==null && field.lengthUnit()==null && field.filePurpose()==null && field.accept().isEmpty() && field.maxBytes()==null && !field.options().isEmpty(),422,"INPUT_FIELD_CONSTRAINT_INVALID");
        require(field.options().stream().map(Option::ref).distinct().count()==field.options().size(),422,"DUPLICATE_OPTION_REF");
      } else if(field.kind()==Kind.TEXT) require((field.maxLength()==null)==(field.lengthUnit()==null)
          && field.filePurpose()==null && field.accept().isEmpty() && field.maxBytes()==null,422,"INPUT_FIELD_CONSTRAINT_INVALID");
      else require(field.maxLength()==null && field.lengthUnit()==null,422,"INPUT_FIELD_CONSTRAINT_INVALID");
    }
  }
  public Map<String,Object> observe(String device,String credential,Observation input) {
    long owner=deviceOwner(device,credential);
    require(String.valueOf(owner).equals(input.expectedOwnerId()),409,"ACCOUNT_CHANGED");
    var target=work.gateway.materialTarget(input.postingId(),input.positionId());validateObservation(input,target);
    String payload=canonical(input), digest=hash(FormWorkspaceService.json(List.of(device,FormWorkspaceService.hash(target),hash(payload))));
    require(payload.getBytes(StandardCharsets.UTF_8).length<=250000,413,"INPUT_OBSERVATION_TOO_LARGE");
    return work.tx.execute(tx->{
      ownerLock(owner);
      require(devices.activeOwner(device,credential)==owner,409,"ACCOUNT_CHANGED");
      var prior=work.jdbc.queryForList("SELECT id FROM automation_input_observation WHERE id=?",String.class,input.id().toString());
      if(!prior.isEmpty()) {
        var old=observation(owner,input.id().toString());
        require(old.device.equals(device) && old.hash.equals(digest),409,"INPUT_OBSERVATION_CONFLICT");
        require(now().isBefore(old.expires),409,"INPUT_OBSERVATION_EXPIRED");return observationView(old);
      }
      require(work.jdbc.queryForObject("SELECT COUNT(*) FROM automation_input_observation WHERE member_id=? AND created_at>?",Integer.class,owner,Timestamp.from(now().minusSeconds(3600)))<60,429,"INPUT_OBSERVATION_RATE_LIMITED");
      work.jdbc.update("INSERT INTO automation_input_observation(id,member_id,device_id,observation_hash,target_hash,payload,target_json,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?)",
          input.id().toString(),owner,device,digest,FormWorkspaceService.hash(target),payload,FormWorkspaceService.json(target),Timestamp.from(now()),Timestamp.from(now().plusSeconds(1200)));
      return getObservation(owner,input.id().toString());
    });
  }
  record ApprovalRow(String id,long owner,String observation,String state,Approval input,String requestHash,Instant expires) {}
  private ApprovalRow approval(long owner,String id) {
    var rows=work.jdbc.query("SELECT * FROM automation_input_approval WHERE id=? AND member_id=?",(r,n)->new ApprovalRow(
        r.getString("id"),r.getLong("member_id"),r.getString("observation_id"),r.getString("state"),json.readValue(r.getString("payload"),Approval.class),r.getString("request_hash"),r.getTimestamp("expires_at").toInstant()),id,owner);
    require(!rows.isEmpty(),404,"INPUT_APPROVAL_NOT_FOUND");return rows.getFirst();
  }
  public Map<String,Object> getApproval(long owner,String id) {
    var row=approval(owner,id);var obs=observation(owner,row.observation);
    return Map.of("id",row.id,"deviceId",obs.device,"approval",row.input,"state","active".equals(row.state)&&!now().isBefore(row.expires)?"expired":row.state,
        "expiresAt",row.expires.toString(),"scope","approved_field_material_read","submissionAuthorized",false);
  }
  public List<Map<String,Object>> approvals(long owner) {
    return work.jdbc.queryForList("SELECT id FROM automation_input_approval WHERE member_id=? AND state='active' AND expires_at>? ORDER BY created_at DESC LIMIT 20",String.class,owner,Timestamp.from(now()))
        .stream().map(id->getApproval(owner,id)).toList();
  }
  private void current(ObservationRow obs,Map<String,Object> target) {
    require(now().isBefore(obs.expires),409,"INPUT_OBSERVATION_EXPIRED");
    require(obs.targetHash.equals(FormWorkspaceService.hash(target)),409,"SOURCE_POSITION_CHANGED");
  }
  @SuppressWarnings("unchecked")
  private Map<String,Map<String,Object>> selected(Map<String,Object> preview) {
    var result=new LinkedHashMap<String,Map<String,Object>>();
    for(var material:(List<Map<String,Object>>)preview.get("materials")) {
      require(result.put((String)material.get("materialRef"),material)==null,422,"DUPLICATE_MATERIAL");
    }
    return result;
  }
  private void validateBindings(ObservationRow obs,Approval input,Map<String,Object> preview) {
    require("ready_for_field_review".equals(preview.get("status")),422,"MATERIAL_REVIEW_REQUIRED");
    require(input.previewHash().equals(preview.get("previewHash")),409,"MATERIAL_PREVIEW_CHANGED");
    require(!input.bindings().isEmpty() || input.navigationRef()!=null && obs.input.controls().stream().anyMatch(c->c.ref().equals(input.navigationRef())&&c.action()==Navigation.ADD_ROW),422,"INPUT_EMPTY_BINDINGS");
    require(input.bindings().stream().map(Binding::fieldRef).distinct().count()==input.bindings().size(),422,"DUPLICATE_FIELD_BINDING");
    require(input.navigationRef()==null || obs.input.controls().stream().anyMatch(c->c.ref().equals(input.navigationRef())
        && (c.action()==Navigation.ADD_ROW || obs.input.controls().stream().filter(n->n.action()==Navigation.NEXT).count()==1)),422,"INPUT_NAVIGATION_REQUIRES_REVIEW");
    var materials=selected(preview);
    for(var binding:input.bindings()) {
      var field=obs.input.fields().stream().filter(f->f.ref().equals(binding.fieldRef())).findFirst().orElseThrow(()->new FormWorkspaceService.Failure(422,"INPUT_FIELD_NOT_FOUND"));
      var material=materials.get(binding.materialRef());require(material!=null,422,"INPUT_MATERIAL_NOT_SELECTED");validateField(field,material);
    }
  }
  @SuppressWarnings("unchecked")
  void validateField(Field field,Map<String,Object> material) {
    if((field.kind()==Kind.SELECT || field.kind()==Kind.RADIO)) {
      require("profile".equals(material.get("kind")),422,"INPUT_MATERIAL_KIND_MISMATCH");
      String text=(String)material.get("text");
      require(!text.isBlank() && field.options().stream().filter(o->!o.disabled() && o.label().equals(text)).count()==1,422,"INPUT_OPTION_REQUIRES_REVIEW");
    } else if(field.kind()==Kind.TEXT) {
      require("answer".equals(material.get("kind")) || "profile".equals(material.get("kind")),422,"INPUT_MATERIAL_KIND_MISMATCH");
      String text=(String)material.get("text");
      if(field.maxLength()!=null) {
        long count=switch(field.lengthUnit()) { case UTF16 -> text.length();case CODE_POINT -> text.codePointCount(0,text.length());case UTF8_BYTE -> text.getBytes(StandardCharsets.UTF_8).length; };
        require(count<=field.maxLength(),422,"ANSWER_LENGTH_EXCEEDED");
      }
    } else {
      require("file".equals(material.get("kind")),422,"INPUT_MATERIAL_KIND_MISMATCH");
      require(field.filePurpose()!=null && field.filePurpose()!=com.jobis.api.careermaterial.MaterialInput.Category.OTHER,422,"FILE_PURPOSE_UNCONFIRMED");
      require(field.filePurpose().name().equals(material.get("purpose")),422,"FILE_PURPOSE_MISMATCH");
      var file=(Map<String,Object>)material.get("file");String mime=((String)file.get("mimeType")).toLowerCase(Locale.ROOT),name=((String)file.get("name")).toLowerCase(Locale.ROOT);
      require(field.maxBytes()==null || ((Number)file.get("sizeBytes")).longValue()<=field.maxBytes(),422,"FILE_SIZE_EXCEEDED");
      require(field.accept().isEmpty() || field.accept().stream().map(s->s.toLowerCase(Locale.ROOT)).anyMatch(s->s.startsWith(".")?name.endsWith(s):s.endsWith("/*")?mime.startsWith(s.substring(0,s.length()-1)):mime.equals(s)),422,"FILE_TYPE_MISMATCH");
    }
  }
  public Map<String,Object> approve(long owner,Approval input) {
    require(String.valueOf(owner).equals(input.expectedOwnerId()) && input.expectedOwnerId().equals(input.selection().expectedOwnerId()),409,"ACCOUNT_CHANGED");
    var target=work.gateway.materialTarget(input.selection().postingId(),input.selection().positionId());
    return work.tx.execute(tx->{
      ownerLock(owner);var obs=observation(owner,input.observationId().toString());ownDevice(owner,obs.device);current(obs,target);
      require(obs.hash.equals(input.observationHash()),409,"INPUT_OBSERVATION_CHANGED");
      require(obs.input.postingId().equals(input.selection().postingId()) && obs.input.positionId().equals(input.selection().positionId()),422,"INPUT_TARGET_MISMATCH");
      var preview=previews.resolve(owner,input.selection(),target);validateBindings(obs,input,preview);
      String payload=canonical(input),digest=hash(payload);
      if(!work.jdbc.queryForList("SELECT id FROM automation_input_approval WHERE id=?",String.class,input.id().toString()).isEmpty()) {
        var old=approval(owner,input.id().toString());require(old.requestHash.equals(digest),409,"INPUT_APPROVAL_CONFLICT");
        require("active".equals(old.state) && now().isBefore(old.expires),409,"INPUT_APPROVAL_INACTIVE");return getApproval(owner,old.id);
      }
      require(work.jdbc.queryForObject("SELECT COUNT(*) FROM automation_input_approval WHERE member_id=? AND created_at>?",Integer.class,owner,Timestamp.from(now().minusSeconds(3600)))<120,429,"INPUT_APPROVAL_RATE_LIMITED");
      Instant expires=now().plusSeconds(600);if(expires.isAfter(obs.expires))expires=obs.expires;
      work.jdbc.update("INSERT INTO automation_input_approval(id,member_id,observation_id,request_hash,preview_hash,payload,state,created_at,expires_at) VALUES(?,?,?,?,?,?,'active',?,?)",
          input.id().toString(),owner,obs.id,digest,input.previewHash(),payload,Timestamp.from(now()),Timestamp.from(expires));
      return getApproval(owner,input.id().toString());
    });
  }
  record SuggestionContext(Observation input,Map<String,Object> preview) {}
  SuggestionContext suggestionContext(long owner,Suggestion input) {
    require(String.valueOf(owner).equals(input.expectedOwnerId()) && input.expectedOwnerId().equals(input.selection().expectedOwnerId()),409,"ACCOUNT_CHANGED");
    require(input.fieldRefs().stream().distinct().count()==input.fieldRefs().size(),422,"DUPLICATE_FIELD_REF");
    var target=work.gateway.materialTarget(input.selection().postingId(),input.selection().positionId());
    return work.tx.execute(tx->{
      ownerLock(owner);var obs=observation(owner,input.observationId().toString());ownDevice(owner,obs.device);current(obs,target);
      require(obs.hash.equals(input.observationHash()),409,"INPUT_OBSERVATION_CHANGED");
      require(obs.input.postingId().equals(input.selection().postingId()) && obs.input.positionId().equals(input.selection().positionId()),422,"INPUT_TARGET_MISMATCH");
      require(input.fieldRefs().stream().allMatch(ref->obs.input.fields().stream().anyMatch(f->f.ref().equals(ref))),422,"INPUT_FIELD_NOT_FOUND");
      var preview=previews.resolve(owner,input.selection(),target);
      require(input.previewHash().equals(preview.get("previewHash")),409,"MATERIAL_PREVIEW_CHANGED");
      require("ready_for_field_review".equals(preview.get("status")),422,"MATERIAL_REVIEW_REQUIRED");
      return new SuggestionContext(obs.input,preview);
    });
  }
  public void revoke(long owner,String id,String expectedOwner) {
    require(String.valueOf(owner).equals(expectedOwner),409,"ACCOUNT_CHANGED");
    work.tx.executeWithoutResult(tx->{ownerLock(owner);approval(owner,id);work.jdbc.update("UPDATE automation_input_approval SET state='revoked',revoked_at=? WHERE id=? AND member_id=? AND state='active'",Timestamp.from(now()),id,owner);});
  }
  /** 작업 결과 수신 트랜잭션 안에서 원본 버전과 필드별 기대 해시만 다시 읽는다. */
  @SuppressWarnings("unchecked")
  Map<String,String> receiptHashes(long owner,String id,Map<String,Object> target) {
    ownerLock(owner);
    var grant=approval(owner,id);var obs=observation(owner,grant.observation);
    require("active".equals(grant.state) && now().isBefore(grant.expires),409,"INPUT_APPROVAL_INACTIVE");current(obs,target);
    var preview=previews.resolve(owner,grant.input.selection(),target);validateBindings(obs,grant.input,preview);
    var materials=selected(preview);var hashes=new LinkedHashMap<String,String>();
    for(var binding:grant.input.bindings()) {
      var material=materials.get(binding.materialRef());
      var source="file".equals(material.get("kind"))?(Map<String,Object>)material.get("file"):material;
      hashes.put(binding.fieldRef(),(String)source.get("sha256"));
    }
    return hashes;
  }
  private Map<String,Object> resolveLocked(long owner,String device,String credential,String id,Resolve input,Map<String,Object> target) {
    // MySQL REPEATABLE READ에서 원본 조회 스냅샷이 회원 잠금보다 먼저 만들어지지 않게 한다.
    ownerLock(owner);
    require(devices.activeOwner(device,credential)==owner,409,"ACCOUNT_CHANGED");
    var grant=approval(owner,id);var obs=observation(owner,grant.observation);
    require(obs.device.equals(device),403,"INPUT_DEVICE_MISMATCH");
    require("active".equals(grant.state) && now().isBefore(grant.expires),409,"INPUT_APPROVAL_INACTIVE");current(obs,target);
    require(obs.hash.equals(input.observationHash()) && obs.input.pageRevision().equals(input.pageRevision()) && obs.input.siteSessionId().equals(input.siteSessionId()),409,"INPUT_PAGE_CHANGED");
    var preview=previews.resolve(owner,grant.input.selection(),target);validateBindings(obs,grant.input,preview);
    if(grant.input.bindings().isEmpty() && input.fieldRef().equals(grant.input.navigationRef()))
      return Map.of("approvalId",id,"navigationRef",input.fieldRef(),"observationHash",obs.hash,"material",Map.of("kind","navigation"),"action","ADD_ROW","submissionAuthorized",false);
    var binding=grant.input.bindings().stream().filter(b->b.fieldRef().equals(input.fieldRef())).findFirst().orElseThrow(()->new FormWorkspaceService.Failure(403,"INPUT_FIELD_NOT_APPROVED"));
    return Map.of("approvalId",id,"fieldRef",input.fieldRef(),"observationHash",obs.hash,"material",selected(preview).get(binding.materialRef()),
        "checkedAt",now().toString(),"submissionAuthorized",false);
  }
  public Map<String,Object> resolve(String device,String credential,String id,Resolve input) {
    long owner=deviceOwner(device,credential);var grant=approval(owner,id);
    var target=work.gateway.materialTarget(grant.input.selection().postingId(),grant.input.selection().positionId());
    return work.tx.execute(tx->resolveLocked(owner,device,credential,id,input,target));
  }
  @SuppressWarnings("unchecked")
  public MaterialService.Download download(String device,String credential,String id,Resolve input) {
    long owner=deviceOwner(device,credential);var grant=approval(owner,id);
    var target=work.gateway.materialTarget(grant.input.selection().postingId(),grant.input.selection().positionId());
    return work.tx.execute(tx->{
      var material=(Map<String,Object>)resolveLocked(owner,device,credential,id,input,target).get("material");
      require("file".equals(material.get("kind")),422,"INPUT_MATERIAL_KIND_MISMATCH");var metadata=(Map<String,Object>)material.get("file");
      return files.download(owner,UUID.fromString((String)material.get("materialId")),UUID.fromString((String)metadata.get("id")));
    });
  }
}
