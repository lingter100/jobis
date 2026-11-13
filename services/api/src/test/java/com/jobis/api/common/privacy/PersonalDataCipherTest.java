package com.jobis.api.common.privacy;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;
import org.junit.jupiter.api.Test;

/** 개인정보 컬럼 암호화와 검색용 해시 (ADR-0159). */
class PersonalDataCipherTest {

  private static final String KEY_A = key("jobis-test-only-encryption-key-1");
  private static final String HASH_A = key("jobis-test-only-hash-key-0000001");
  private static final String KEY_B = key("jobis-test-only-encryption-key-2");
  private static final String HASH_B = key("jobis-test-only-hash-key-0000002");

  private final PersonalDataCipher cipher = new PersonalDataCipher(KEY_A, HASH_A, null, null);

  @Test
  void encryptsWithFreshNonceAndDecryptsBack() {
    String first = cipher.encrypt("홍길동");
    String second = cipher.encrypt("홍길동");

    assertThat(first).isNotEqualTo(second);
    assertThat(first).matches("v1:[0-9a-f]{8}:[A-Za-z0-9_-]+").doesNotContain("홍길동");
    assertThat(first).startsWith(cipher.currentCipherPrefix());
    assertThat(cipher.decrypt(first)).isEqualTo("홍길동");
    assertThat(cipher.decrypt(second)).isEqualTo("홍길동");
    assertThat(cipher.isEncryptedWithCurrentKey(first)).isTrue();
    assertThat(cipher.canDecrypt(first)).isTrue();
  }

  @Test
  void keepsNullAndEmptyAndLongValues() {
    assertThat(cipher.encrypt(null)).isNull();
    assertThat(cipher.decrypt(null)).isNull();
    assertThat(cipher.phoneHash(null)).isNull();
    assertThat(cipher.decrypt(cipher.encrypt(""))).isEmpty();

    String profile =
        "[{\"kind\":\"PERSONAL\",\"values\":{\"address\":\"" + "가".repeat(80000) + "\"}}]";
    assertThat(cipher.decrypt(cipher.encrypt(profile))).isEqualTo(profile);
  }

  @Test
  void encryptedValuesFitTheirColumns() {
    assertThat(cipher.encrypt("😀".repeat(50))).hasSizeLessThanOrEqualTo(400);
    assertThat(cipher.encrypt("0".repeat(30))).hasSizeLessThanOrEqualTo(160);
    assertThat(cipher.encrypt("😀".repeat(255))).hasSizeLessThanOrEqualTo(1500);
    assertThat(cipher.phoneHash("01012345678")).hasSize(73);
  }

  /** 파일 내용처럼 글자가 아닌 바이트도 한 바이트도 바뀌지 않고 돌아온다 (ADR-0161). */
  @Test
  void bytesRoundTripWithoutChangingAnyByte() {
    byte[] everyByte = new byte[256 * 4];
    for (int index = 0; index < everyByte.length; index++) {
      everyByte[index] = (byte) index;
    }

    String stored = cipher.encryptBytes(everyByte);

    assertThat(stored).matches("v1:[0-9a-f]{8}:[A-Za-z0-9_-]+");
    assertThat(cipher.decryptBytes(stored)).isEqualTo(everyByte);
    assertThat(cipher.encryptBytes(null)).isNull();
    assertThat(cipher.decryptBytes(null)).isNull();
    assertThat(cipher.decryptBytes(cipher.encryptBytes(new byte[0]))).isEmpty();
    // 글자 값은 UTF-8 바이트를 잠근 것과 같다.
    assertThat(cipher.decryptBytes(cipher.encrypt("홍길동")))
        .isEqualTo("홍길동".getBytes(StandardCharsets.UTF_8));
    // 2MB 이미지는 약 1.33배가 되어 MEDIUMTEXT(16MB)에 들어간다.
    assertThat(cipher.encryptBytes(new byte[2 * 1024 * 1024])).hasSizeLessThan(2_800_000);
  }

  /** 키 교체는 글자로 바꾸지 않고 바이트 그대로 다시 잠근다. */
  @Test
  void reencryptMovesAnOldValueToTheCurrentKeyByteForByte() {
    byte[] image = {(byte) 0x89, 'P', 'N', 'G', (byte) 0xff, (byte) 0xfe, 0, (byte) 0xc3, 0x28};
    String old = cipher.encryptBytes(image);
    PersonalDataCipher rotating = new PersonalDataCipher(KEY_B, HASH_B, KEY_A, HASH_A);
    PersonalDataCipher newOnly = new PersonalDataCipher(KEY_B, HASH_B, null, null);

    String moved = rotating.reencrypt(old);

    assertThat(moved).startsWith(newOnly.currentCipherPrefix());
    assertThat(newOnly.decryptBytes(moved)).isEqualTo(image);
    assertThat(newOnly.decrypt(rotating.reencrypt(cipher.encrypt("자소서 😀")))).isEqualTo("자소서 😀");
    assertThat(rotating.reencrypt(null)).isNull();
    assertThatThrownBy(() -> newOnly.reencrypt(old)).isInstanceOf(PersonalDataCipherException.class);
  }

  @Test
  void rejectsTamperedPlainOrMalformedValues() {
    String stored = cipher.encrypt("01012345678");
    char[] changed = stored.toCharArray();
    int middle = changed.length - 10;
    changed[middle] = changed[middle] == 'A' ? 'B' : 'A';

    assertThatThrownBy(() -> cipher.decrypt(new String(changed)))
        .isInstanceOf(PersonalDataCipherException.class);
    assertThatThrownBy(() -> cipher.decrypt("홍길동"))
        .isInstanceOf(PersonalDataCipherException.class)
        .hasMessageContaining("형식");
    assertThatThrownBy(() -> cipher.decrypt(cipher.currentCipherPrefix() + "AAAA"))
        .isInstanceOf(PersonalDataCipherException.class);
    assertThat(cipher.canDecrypt("홍길동")).isFalse();
  }

  @Test
  void valueFromUnknownKeyIsRejectedWithoutLeakingIt() {
    String stored = cipher.encrypt("홍길동");
    PersonalDataCipher other = new PersonalDataCipher(KEY_B, HASH_B, "", " ");

    assertThat(other.canDecrypt(stored)).isFalse();
    assertThatThrownBy(() -> other.decrypt(stored))
        .isInstanceOf(PersonalDataCipherException.class)
        .hasMessageContaining("설정에 없는 키")
        .hasMessageNotContaining(stored);
  }

  @Test
  void previousKeysReadOldValuesButNewValuesUseCurrentKeys() {
    String oldValue = cipher.encrypt("홍길동");
    String oldHash = cipher.phoneHash("01012345678");
    PersonalDataCipher rotated = new PersonalDataCipher(KEY_B, HASH_B, KEY_A, HASH_A);

    assertThat(rotated.hasPreviousKeys()).isTrue();
    assertThat(rotated.decrypt(oldValue)).isEqualTo("홍길동");
    assertThat(rotated.isEncryptedWithCurrentKey(oldValue)).isFalse();
    assertThat(rotated.isEncryptedWithCurrentKey(rotated.encrypt("홍길동"))).isTrue();

    assertThat(rotated.phoneLookupHashes("01012345678"))
        .containsExactly(rotated.phoneHash("01012345678"), oldHash);
    assertThat(rotated.isKnownHash(oldHash)).isTrue();
    assertThat(rotated.isHashedWithCurrentKey(oldHash)).isFalse();

    assertThat(cipher.hasPreviousKeys()).isFalse();
    assertThat(new PersonalDataCipher(KEY_A, HASH_A, KEY_A, HASH_A).hasPreviousKeys()).isFalse();
  }

  @Test
  void phoneHashIsStableKeyedAndHidesTheNumber() {
    String hash = cipher.phoneHash("01012345678");

    assertThat(hash).isEqualTo(cipher.phoneHash("01012345678")).matches("[0-9a-f]{8}:[0-9a-f]{64}");
    assertThat(hash).doesNotContain("01012345678");
    assertThat(hash).isNotEqualTo(cipher.phoneHash("01012345679"));
    assertThat(hash)
        .isNotEqualTo(new PersonalDataCipher(KEY_A, HASH_B, null, null).phoneHash("01012345678"));
    assertThat(cipher.phoneLookupHashes("01012345678")).isEqualTo(List.of(hash));
    assertThat(cipher.isHashedWithCurrentKey(hash)).isTrue();
    assertThat(cipher.isKnownHash("abc")).isFalse();
    assertThat(cipher.isKnownHash(null)).isFalse();
  }

  @Test
  void missingOrMalformedKeysFailWithTheVariableNameOnly() {
    assertThatThrownBy(() -> new PersonalDataCipher(null, HASH_A, null, null))
        .isInstanceOf(PersonalDataKeyException.class)
        .hasMessageContaining("PII_ENCRYPTION_KEY");
    assertThatThrownBy(() -> new PersonalDataCipher(KEY_A, "  ", null, null))
        .isInstanceOf(PersonalDataKeyException.class)
        .hasMessageContaining("PII_HASH_KEY");
    assertThatThrownBy(() -> new PersonalDataCipher("not base64!!", HASH_A, null, null))
        .isInstanceOf(PersonalDataKeyException.class)
        .hasMessageContaining("PII_ENCRYPTION_KEY")
        .hasMessageNotContaining("not base64!!");
    assertThatThrownBy(() -> new PersonalDataCipher(key("too-short-key"), HASH_A, null, null))
        .isInstanceOf(PersonalDataKeyException.class)
        .hasMessageContaining("32바이트");
    assertThatThrownBy(() -> new PersonalDataCipher(KEY_A, KEY_A, null, null))
        .isInstanceOf(PersonalDataKeyException.class)
        .hasMessageContaining("서로 다른");
    assertThatThrownBy(() -> new PersonalDataCipher(KEY_A, HASH_A, key("too-short-key"), null))
        .isInstanceOf(PersonalDataKeyException.class)
        .hasMessageContaining("PII_ENCRYPTION_KEY_PREVIOUS");
  }

  private static String key(String raw) {
    return Base64.getEncoder().encodeToString(raw.getBytes(StandardCharsets.US_ASCII));
  }
}
