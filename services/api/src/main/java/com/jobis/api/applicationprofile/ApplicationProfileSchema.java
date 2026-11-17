package com.jobis.api.applicationprofile;

import java.util.List;

/** 화면과 승인 원문에서 같은 필드 이름을 사용한다. 임의 개인정보 키는 허용하지 않는다. */
public final class ApplicationProfileSchema {
  private ApplicationProfileSchema() {}
  public enum Kind { PERSONAL, EDUCATION, EMPLOYMENT, CERTIFICATION, LANGUAGE, ACTIVITY, AWARD, TRAINING, LINK }
  public record Field(String key, String label, String type, int maxLength) {}
  public record Section(Kind kind, String label, int maxRows, List<Field> fields) {}
  private static Field text(String key,String label) { return new Field(key,label,"text",300); }
  private static Field date(String key,String label) { return new Field(key,label,"date",10); }
  private static Field month(String key,String label) { return new Field(key,label,"month",7); }
  private static Field longText(String key,String label) { return new Field(key,label,"textarea",5000); }
  public static final List<Section> SECTIONS=List.of(
      new Section(Kind.PERSONAL,"기본정보",1,List.of(text("fullName","성명"),
          // 성과 이름을 따로 받는 지원서가 있다. 성명을 잘라 만들지 않도록 사용자가 직접 나눠 저장한다.
          text("lastName","성"),text("firstName","이름 (성 제외)"),text("chineseName","한자 성명"),text("englishName","영문 성명"),
          text("englishLastName","영문 성"),text("englishFirstName","영문 이름 (성 제외)"),
          date("birthDate","생년월일"),text("email","연락 이메일"),text("phone","휴대전화"),
          text("postalCode","우편번호"),text("address","주소"),text("addressDetail","상세주소"),text("preferredLocation","희망 근무지"),
          text("gender","성별"),text("nationality","국적"),text("emergencyPhone","긴급연락처"),text("emergencyRelationship","긴급연락처 관계"),
          text("applicationChannel","지원경로"),text("referrer","추천인"),text("expectedSalary","희망연봉 (만원)"),text("previousSalary","직전연봉 (만원)"),
          date("availableDate","입사가능일자"),text("militaryStatus","병역"),date("militaryStartDate","입대일"),date("militaryEndDate","전역일"),
          text("militaryRank","계급"),text("militaryDischargeType","제대구분"),text("militaryBranch","군별"),text("militaryRole","병과"),
          // 병역 여부(군필·미필)와 별도로 복무 형태(현역병·상근예비역·사회복무요원 등)를 고르게 하는 지원서가 많다(2026-11-15 그리팅 다우데이타·캐시워크 '병역구분').
          text("militaryServiceType","복무 형태"),
          text("disabilityStatus","장애여부"),text("veteranStatus","보훈여부"))),
      new Section(Kind.EDUCATION,"학력",20,List.of(text("school","학교명"),text("major","전공"),
          text("degree","학위·학교 구분"),text("graduationStatus","졸업 상태"),month("startMonth","입학 연월"),
          month("endMonth","졸업·졸업예정 연월"),text("gpa","평점"),text("gpaScale","평점 만점"),
          text("schoolLocation","학교 소재지"),text("campusType","본교·분교"),text("entranceType","입학·편입 구분"),
          text("dayOrNight","주간·야간"),text("majorType","전공 구분"),text("majorCategory","전공 계열"),
          text("majorGpa","전공 평점"),text("majorGpaScale","전공 평점 만점"),text("majorRank","전공 석차"),text("majorClassSize","전공 전체 인원"),
          date("startDate","입학일"),date("endDate","졸업·졸업예정일"),text("advisor","지도교수"),text("laboratory","소속 연구실"),
          // 학교가 있는 나라를 따로 받는 지원서가 있다(2026-11-15 그리팅 다우데이타 대학교 '국가 *').
          text("country","학교 국가"))),
      new Section(Kind.EMPLOYMENT,"경력",30,List.of(text("company","회사명"),text("department","부서"),
          text("jobTitle","직위·직무"),text("employmentType","고용 형태"),month("startMonth","입사 연월"),
          month("endMonth","퇴사 연월"),longText("duties","담당 업무"),date("startDate","입사일"),date("endDate","퇴사일"),
          text("workingStatus","재직 상태"),text("retirementReason","퇴직 사유"))),
      new Section(Kind.CERTIFICATION,"자격",30,List.of(text("name","자격명"),text("issuer","발급기관"),
          date("acquiredDate","취득일"),text("certificateNumber","자격번호"),
          // 등급을 따로 받는 지원서가 있다. 비워 두면 자격명에서 읽어 넣는다(ProfileDerivedValue).
          text("grade","등급"))),
      new Section(Kind.LANGUAGE,"어학",30,List.of(text("testName","시험명"),text("score","점수·등급"),
          date("testDate","응시일"),text("registrationNumber","등록번호"),
          // 시험명과 별도로 어느 외국어인지 고르게 하는 지원서가 많다(2026-11-15 그리팅 다우데이타·AXA '외국어 *').
          text("language","언어"),
          // 만점을 따로 받는 지원서가 있다. 비워 두면 시험명으로 정해지는 만점을 넣는다(ProfileDerivedValue).
          text("maxScore","만점"))),
      new Section(Kind.ACTIVITY,"활동",30,List.of(text("name","활동명"),text("organization","기관"),text("role","역할"),
          month("startMonth","시작 연월"),month("endMonth","종료 연월"),longText("description","활동 내용"),
          // 활동 종류(교내활동·동아리활동·인턴 등)를 고르게 하는 지원서가 많다(2026-11-16 그리팅 다우데이타·지평 '활동구분 *').
          text("activityType","활동 구분"))),
      new Section(Kind.AWARD,"수상",30,List.of(text("name","수상명"),text("issuer","수여기관"),
          date("awardedDate","수상일"),longText("description","수상 내용"))),
      new Section(Kind.TRAINING,"교육",30,List.of(text("name","교육명"),text("organization","교육기관"),
          month("startMonth","시작 연월"),month("endMonth","종료 연월"),text("hours","교육 시간"),longText("description","교육 내용"),date("startDate","교육 시작일"),date("endDate","교육 종료일"))),
      new Section(Kind.LINK,"링크",20,List.of(text("label","링크 이름"),new Field("url","주소","url",2000)))
  );
  public static Section section(Kind kind) { return SECTIONS.stream().filter(s->s.kind()==kind).findFirst().orElseThrow(); }
}
