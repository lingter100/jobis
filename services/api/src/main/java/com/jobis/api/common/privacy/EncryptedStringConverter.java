package com.jobis.api.common.privacy;

import jakarta.persistence.AttributeConverter;
import jakarta.persistence.Converter;
import org.springframework.stereotype.Component;

/**
 * 엔티티의 개인정보 문자열을 DB에 쓸 때 잠그고 읽을 때 푼다 (ADR-0159). 엔티티 필드에 {@code @Convert(converter =
 * EncryptedStringConverter.class)}를 붙여 쓴다. 엔티티와 서비스는 평소처럼 원래 값을 다룬다.
 *
 * <p>암호문은 저장할 때마다 달라지므로 이 필드는 JPQL 조건으로 검색할 수 없다.
 */
@Converter
@Component
public class EncryptedStringConverter implements AttributeConverter<String, String> {

  private final PersonalDataCipher cipher;

  public EncryptedStringConverter(PersonalDataCipher cipher) {
    this.cipher = cipher;
  }

  @Override
  public String convertToDatabaseColumn(String attribute) {
    return cipher.encrypt(attribute);
  }

  @Override
  public String convertToEntityAttribute(String dbData) {
    return cipher.decrypt(dbData);
  }
}
