package com.jobis.api.common.privacy;

/** 저장된 암호문을 풀 수 없다. 값이 손상됐거나 설정에 없는 키로 잠근 값이다. 메시지에 원문·암호문을 넣지 않는다. */
public class PersonalDataCipherException extends IllegalStateException {

  public PersonalDataCipherException(String message) {
    super(message);
  }

  public PersonalDataCipherException(String message, Throwable cause) {
    super(message, cause);
  }
}
