package com.jobis.api.common.privacy;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 개인정보 컬럼 암호화 키 (ADR-0159). 비밀 값이라 서버 환경 변수로만 받고 저장소에 커밋하지 않는다.
 *
 * @param encryptionKey 현재 암호화 키 (PII_ENCRYPTION_KEY). 32바이트 난수의 Base64
 * @param hashKey 현재 검색용 해시 키 (PII_HASH_KEY). 32바이트 난수의 Base64
 * @param previousEncryptionKey 이전 암호화 키 (PII_ENCRYPTION_KEY_PREVIOUS). 키 교체 중에만 넣는다
 * @param previousHashKey 이전 해시 키 (PII_HASH_KEY_PREVIOUS). 키 교체 중에만 넣는다
 */
@ConfigurationProperties("jobis.personal-data")
public record PersonalDataProperties(
    String encryptionKey, String hashKey, String previousEncryptionKey, String previousHashKey) {

  /** 로그나 오류 메시지에 키 값이 찍히지 않게 한다. */
  @Override
  public String toString() {
    return "PersonalDataProperties[키 값은 표시하지 않습니다]";
  }
}
