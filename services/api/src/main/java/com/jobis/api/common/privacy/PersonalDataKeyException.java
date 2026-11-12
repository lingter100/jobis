package com.jobis.api.common.privacy;

/** 개인정보 암호화 키 설정이 없거나 잘못됐다. API 시작을 막는다 (ADR-0159). 메시지에 키 값을 넣지 않는다. */
public class PersonalDataKeyException extends IllegalStateException {

  public PersonalDataKeyException(String message) {
    super(message);
  }
}
