package com.jobis.api.common.privacy;

import org.flywaydb.core.api.migration.BaseJavaMigration;
import org.flywaydb.core.api.migration.Context;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * 개인정보 암호화 대상 확대 2/3: 문의·자소서·경험 본문과 문의 첨부를 암호문 컬럼으로 옮긴다 (S15P31B103-362, ADR-0165).
 *
 * <p>V56이 만든 컬럼에 값을 채우고, V58이 변환을 확인한 뒤 평문 컬럼을 지운다. Flyway가 클래스 이름에서 버전(57)과 설명을 읽으므로
 * 이름을 바꾸지 않는다. Spring이 이 빈을 Flyway에 넘겨 SQL 마이그레이션과 같은 순서로 실행한다.
 */
@Component
public class V57__Encrypt_personal_content extends BaseJavaMigration {

  private static final Logger log = LoggerFactory.getLogger(V57__Encrypt_personal_content.class);

  private final PersonalDataCipher cipher;

  public V57__Encrypt_personal_content(PersonalDataCipher cipher) {
    this.cipher = cipher;
  }

  @Override
  public void migrate(Context context) throws Exception {
    PersonalContentBackfill.Result result =
        new PersonalContentBackfill(cipher).run(context.getConnection());
    log.info(
        "개인정보 본문 암호화 변환 완료: 문의 {}행, 문의 대화 {}행, 문의 첨부 {}행, 자소서 {}행, 경험 {}행",
        result.inquiries(),
        result.inquiryMessages(),
        result.inquiryAttachments(),
        result.coverLetters(),
        result.experiences());
  }
}
