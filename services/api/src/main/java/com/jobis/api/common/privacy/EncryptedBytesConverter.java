package com.jobis.api.common.privacy;

import jakarta.persistence.AttributeConverter;
import jakarta.persistence.Converter;
import org.springframework.stereotype.Component;

/**
 * 엔티티의 파일 내용(바이트)을 DB에 쓸 때 잠그고 읽을 때 푼다 (ADR-0165). 엔티티 필드에 {@code @Convert(converter =
 * EncryptedBytesConverter.class)}를 붙여 쓴다. DB에는 글자 값과 같은 {@code v1:<키 ID>:<Base64URL>} 형식으로 들어가므로
 * 컬럼은 글자 형식이어야 하고, 저장 크기는 원본의 약 1.33배가 된다.
 */
@Converter
@Component
public class EncryptedBytesConverter implements AttributeConverter<byte[], String> {

  private final PersonalDataCipher cipher;

  public EncryptedBytesConverter(PersonalDataCipher cipher) {
    this.cipher = cipher;
  }

  @Override
  public String convertToDatabaseColumn(byte[] attribute) {
    return cipher.encryptBytes(attribute);
  }

  @Override
  public byte[] convertToEntityAttribute(String dbData) {
    return cipher.decryptBytes(dbData);
  }
}
