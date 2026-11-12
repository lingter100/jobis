package com.jobis.api.common.privacy;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** 개인정보 암호화 도구를 만든다. 키가 없거나 형식이 틀리면 여기서 실패해 API가 시작하지 않는다 (ADR-0159). */
@Configuration(proxyBeanMethods = false)
public class PersonalDataConfiguration {

  @Bean
  PersonalDataCipher personalDataCipher(PersonalDataProperties properties) {
    return new PersonalDataCipher(
        properties.encryptionKey(),
        properties.hashKey(),
        properties.previousEncryptionKey(),
        properties.previousHashKey());
  }
}
