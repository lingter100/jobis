package com.jobis.api.common.privacy;

import org.flywaydb.core.api.migration.BaseJavaMigration;
import org.flywaydb.core.api.migration.Context;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * 개인정보 컬럼 암호화 2/3: 기존 평문을 암호문 컬럼으로 옮긴다 (S15P31B103-319, ADR-0159).
 *
 * <p>MySQL 함수로는 AES-GCM·HMAC을 만들 수 없어 SQL이 아닌 Java 마이그레이션으로 둔다. V53이 만든 컬럼에 값을 채우고, V55가
 * 변환을 확인한 뒤 평문 컬럼을 지운다. Flyway가 클래스 이름에서 버전(54)과 설명을 읽으므로 이름을 바꾸지 않는다. Spring이 이 빈을
 * Flyway에 넘겨 SQL 마이그레이션과 같은 순서로 실행한다.
 */
@Component
public class V54__Encrypt_personal_data extends BaseJavaMigration {

  private static final Logger log = LoggerFactory.getLogger(V54__Encrypt_personal_data.class);

  private final PersonalDataCipher cipher;

  public V54__Encrypt_personal_data(PersonalDataCipher cipher) {
    this.cipher = cipher;
  }

  @Override
  public void migrate(Context context) throws Exception {
    PersonalDataBackfill.Result result =
        new PersonalDataBackfill(cipher).run(context.getConnection());
    log.info(
        "개인정보 암호화 변환 완료: 회원 {}행, 관리자 프로필 {}행, 문의 {}행, 지원용 이력 {}행",
        result.members(),
        result.adminProfiles(),
        result.inquiries(),
        result.applicationProfiles());
  }
}
