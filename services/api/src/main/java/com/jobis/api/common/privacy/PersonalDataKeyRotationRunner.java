package com.jobis.api.common.privacy;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

/**
 * API가 시작할 때 개인정보 키 상태를 확인하고, 이전 키가 설정돼 있으면 키 교체를 마무리한다 (ADR-0159).
 *
 * <p>설정한 키로 읽을 수 없는 값이 남아 있으면 예외를 던져 시작을 멈춘다. 운영 DB를 개발 DB로 덮어쓴 뒤 키가 서로 다르거나, 재암호화가 끝나기
 * 전에 이전 키를 뺀 경우가 여기서 걸린다.
 */
@Component
public class PersonalDataKeyRotationRunner implements ApplicationRunner {

  private static final Logger log = LoggerFactory.getLogger(PersonalDataKeyRotationRunner.class);

  private final PersonalDataRekeyService rekeyService;
  private final PersonalDataCipher cipher;

  public PersonalDataKeyRotationRunner(
      PersonalDataRekeyService rekeyService, PersonalDataCipher cipher) {
    this.rekeyService = rekeyService;
    this.cipher = cipher;
  }

  @Override
  public void run(ApplicationArguments args) {
    rekeyService.verifyReadable();
    if (!cipher.hasPreviousKeys()) {
      return;
    }
    PersonalDataRekeyService.Result result = rekeyService.rekey();
    log.info(
        "개인정보 키 교체: 암호문 {}건을 현재 키로 다시 잠그고 검색용 해시 {}건을 다시 만들었습니다. "
            + "다음 배포에서 {}·{}를 빼도 됩니다.",
        result.reencrypted(),
        result.rehashed(),
        PersonalDataCipher.PREVIOUS_ENCRYPTION_KEY_ENV,
        PersonalDataCipher.PREVIOUS_HASH_KEY_ENV);
  }
}
