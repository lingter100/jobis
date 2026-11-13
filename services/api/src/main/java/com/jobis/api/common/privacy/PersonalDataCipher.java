package com.jobis.api.common.privacy;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Base64;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * 개인정보 컬럼 암호화와 검색용 해시 (ADR-0159).
 *
 * <p>값은 AES-256-GCM으로 잠가 {@code v1:<키 ID>:<Base64URL(nonce + 암호문 + 태그)>} 형식으로 저장한다. nonce를 값마다
 * 새로 만들어 같은 값도 암호문이 매번 다르다. 그래서 암호문으로는 검색할 수 없고, 아이디 찾기는 휴대폰 번호의 HMAC-SHA256 해시({@code <키
 * ID>:<해시 64자>})로 찾는다.
 *
 * <p>키 ID는 키의 SHA-256 앞 8자다. 어떤 키로 잠갔는지 구분하는 데만 쓴다. 이전 키는 키 교체 중에 옛 값을 읽고 찾는 데만 쓰고, 새로 저장하는
 * 값은 항상 현재 키로 만든다.
 */
public final class PersonalDataCipher {

  public static final String ENCRYPTION_KEY_ENV = "PII_ENCRYPTION_KEY";
  public static final String HASH_KEY_ENV = "PII_HASH_KEY";
  public static final String PREVIOUS_ENCRYPTION_KEY_ENV = "PII_ENCRYPTION_KEY_PREVIOUS";
  public static final String PREVIOUS_HASH_KEY_ENV = "PII_HASH_KEY_PREVIOUS";

  /** 암호문이 이 문자열로 시작한다. DB의 CHECK 제약({@code LIKE 'v1:%'})과 같은 값이다. */
  public static final String VERSION_PREFIX = "v1:";

  private static final byte[] ASSOCIATED_DATA = "JOBISPII1".getBytes(StandardCharsets.US_ASCII);
  private static final byte[] PHONE_PURPOSE = "member.phone\n".getBytes(StandardCharsets.US_ASCII);
  private static final int KEY_BYTES = 32;
  private static final int NONCE_BYTES = 12;
  private static final int TAG_BYTES = 16;

  private final String encryptionKeyId;
  private final Map<String, SecretKeySpec> encryptionKeys = new LinkedHashMap<>();
  private final String hashKeyId;
  private final Map<String, SecretKeySpec> hashKeys = new LinkedHashMap<>();
  private final SecureRandom random = new SecureRandom();

  /**
   * @param encryptionKey 현재 암호화 키. 32바이트 난수의 Base64 (필수)
   * @param hashKey 현재 해시 키. 32바이트 난수의 Base64 (필수, 암호화 키와 달라야 한다)
   * @param previousEncryptionKey 이전 암호화 키. 키 교체 중에만 넣고 평소에는 비운다
   * @param previousHashKey 이전 해시 키. 키 교체 중에만 넣고 평소에는 비운다
   * @throws PersonalDataKeyException 키가 없거나 형식이 틀리면
   */
  public PersonalDataCipher(
      String encryptionKey, String hashKey, String previousEncryptionKey, String previousHashKey) {
    byte[] encryption = requiredKey(encryptionKey, ENCRYPTION_KEY_ENV);
    byte[] hash = requiredKey(hashKey, HASH_KEY_ENV);
    if (MessageDigest.isEqual(encryption, hash)) {
      throw new PersonalDataKeyException(
          ENCRYPTION_KEY_ENV + "와 " + HASH_KEY_ENV + "는 서로 다른 값이어야 합니다.");
    }
    this.encryptionKeyId = keyId(encryption);
    this.encryptionKeys.put(encryptionKeyId, new SecretKeySpec(encryption, "AES"));
    byte[] previousEncryption = optionalKey(previousEncryptionKey, PREVIOUS_ENCRYPTION_KEY_ENV);
    if (previousEncryption != null) {
      this.encryptionKeys.putIfAbsent(
          keyId(previousEncryption), new SecretKeySpec(previousEncryption, "AES"));
    }

    this.hashKeyId = keyId(hash);
    this.hashKeys.put(hashKeyId, new SecretKeySpec(hash, "HmacSHA256"));
    byte[] previousHash = optionalKey(previousHashKey, PREVIOUS_HASH_KEY_ENV);
    if (previousHash != null) {
      this.hashKeys.putIfAbsent(keyId(previousHash), new SecretKeySpec(previousHash, "HmacSHA256"));
    }
  }

  /** 현재 키로 잠근다. null은 null로 둔다. */
  public String encrypt(String plaintext) {
    return plaintext == null ? null : encryptBytes(plaintext.getBytes(StandardCharsets.UTF_8));
  }

  /** 파일 내용 같은 바이트를 현재 키로 잠근다. 결과는 글자 값과 같은 형식이다 (ADR-0161). null은 null로 둔다. */
  public String encryptBytes(byte[] plaintext) {
    if (plaintext == null) {
      return null;
    }
    try {
      byte[] nonce = new byte[NONCE_BYTES];
      random.nextBytes(nonce);
      Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
      cipher.init(
          Cipher.ENCRYPT_MODE,
          encryptionKeys.get(encryptionKeyId),
          new GCMParameterSpec(TAG_BYTES * 8, nonce));
      cipher.updateAAD(ASSOCIATED_DATA);
      byte[] sealed = cipher.doFinal(plaintext);
      byte[] payload =
          ByteBuffer.allocate(nonce.length + sealed.length).put(nonce).put(sealed).array();
      return currentCipherPrefix()
          + Base64.getUrlEncoder().withoutPadding().encodeToString(payload);
    } catch (GeneralSecurityException exception) {
      throw new PersonalDataCipherException("개인정보를 암호화하지 못했습니다.", exception);
    }
  }

  /**
   * 저장된 값을 푼다. null은 null로 둔다.
   *
   * @throws PersonalDataCipherException 형식이 틀리거나, 설정에 없는 키로 잠갔거나, 값이 바뀌었으면
   */
  public String decrypt(String stored) {
    return stored == null ? null : new String(decryptBytes(stored), StandardCharsets.UTF_8);
  }

  /**
   * 저장된 값을 바이트로 푼다. null은 null로 둔다.
   *
   * @throws PersonalDataCipherException 형식이 틀리거나, 설정에 없는 키로 잠갔거나, 값이 바뀌었으면
   */
  public byte[] decryptBytes(String stored) {
    if (stored == null) {
      return null;
    }
    String keyId = cipherKeyId(stored);
    SecretKeySpec key = keyId == null ? null : encryptionKeys.get(keyId);
    if (keyId == null) {
      throw new PersonalDataCipherException("암호화한 개인정보 형식이 아닙니다.");
    }
    if (key == null) {
      throw new PersonalDataCipherException(
          "설정에 없는 키로 암호화한 개인정보입니다 (키 ID " + keyId + "). 이전 키 설정을 확인해 주세요.");
    }
    try {
      String body = stored.substring(VERSION_PREFIX.length() + keyId.length() + 1);
      byte[] payload = Base64.getUrlDecoder().decode(body);
      if (payload.length < NONCE_BYTES + TAG_BYTES) {
        throw new PersonalDataCipherException("암호화한 개인정보가 손상됐습니다.");
      }
      Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
      cipher.init(
          Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_BYTES * 8, payload, 0, NONCE_BYTES));
      cipher.updateAAD(ASSOCIATED_DATA);
      return cipher.doFinal(payload, NONCE_BYTES, payload.length - NONCE_BYTES);
    } catch (GeneralSecurityException | IllegalArgumentException exception) {
      throw new PersonalDataCipherException("암호화한 개인정보를 풀지 못했습니다. 값이 손상됐거나 키가 다릅니다.", exception);
    }
  }

  /**
   * 저장된 값을 풀어 현재 키로 다시 잠근다. 키 교체 작업이 쓴다. 글자로 바꾸지 않고 바이트 그대로 옮기므로 파일 내용도 깨지지
   * 않는다. null은 null로 둔다.
   */
  public String reencrypt(String stored) {
    return stored == null ? null : encryptBytes(decryptBytes(stored));
  }

  /** 현재 키로 잠근 값인지. 키 교체 작업이 다시 잠글 대상을 고를 때 쓴다. */
  public boolean isEncryptedWithCurrentKey(String stored) {
    return stored != null && stored.startsWith(currentCipherPrefix());
  }

  /** 현재 키 또는 이전 키로 풀 수 있는 값인지. */
  public boolean canDecrypt(String stored) {
    String keyId = stored == null ? null : cipherKeyId(stored);
    return keyId != null && encryptionKeys.containsKey(keyId);
  }

  /** 현재 키로 잠근 값의 앞부분. 예: {@code v1:1a2b3c4d:} */
  public String currentCipherPrefix() {
    return VERSION_PREFIX + encryptionKeyId + ":";
  }

  /** 풀 수 있는 암호문의 앞부분들. 현재 키가 먼저다. 저장된 값이 이 중 하나로 시작하지 않으면 설정에 없는 키로 잠근 값이다. */
  public List<String> cipherPrefixes() {
    return encryptionKeys.keySet().stream().map(keyId -> VERSION_PREFIX + keyId + ":").toList();
  }

  /**
   * 휴대폰 번호의 검색용 해시를 현재 키로 만든다. null은 null로 둔다.
   *
   * @param normalizedPhone 숫자만 남긴 번호
   */
  public String phoneHash(String normalizedPhone) {
    return normalizedPhone == null ? null : phoneHash(hashKeyId, normalizedPhone);
  }

  /** 아이디 찾기가 조회할 해시. 평소에는 하나이고, 키 교체 중에는 이전 키로 만든 해시도 함께 준다. */
  public List<String> phoneLookupHashes(String normalizedPhone) {
    return hashKeys.keySet().stream().map(keyId -> phoneHash(keyId, normalizedPhone)).toList();
  }

  /** 현재 키로 만든 해시인지. */
  public boolean isHashedWithCurrentKey(String storedHash) {
    return storedHash != null && storedHash.startsWith(currentHashPrefix());
  }

  /** 현재 키 또는 이전 키로 만든 해시인지. */
  public boolean isKnownHash(String storedHash) {
    if (storedHash == null) {
      return false;
    }
    int separator = storedHash.indexOf(':');
    return separator > 0 && hashKeys.containsKey(storedHash.substring(0, separator));
  }

  /** 현재 키로 만든 해시의 앞부분. 예: {@code 9f8e7d6c:} */
  public String currentHashPrefix() {
    return hashKeyId + ":";
  }

  /** 알고 있는 키로 만든 해시의 앞부분들. 현재 키가 먼저다. */
  public List<String> hashPrefixes() {
    return hashKeys.keySet().stream().map(keyId -> keyId + ":").toList();
  }

  /** 이전 키가 하나라도 설정됐는지. 설정됐으면 키 교체 작업을 실행한다. */
  public boolean hasPreviousKeys() {
    return encryptionKeys.size() > 1 || hashKeys.size() > 1;
  }

  private String phoneHash(String keyId, String normalizedPhone) {
    try {
      Mac mac = Mac.getInstance("HmacSHA256");
      mac.init(hashKeys.get(keyId));
      mac.update(PHONE_PURPOSE);
      byte[] digest = mac.doFinal(normalizedPhone.getBytes(StandardCharsets.UTF_8));
      return keyId + ":" + HexFormat.of().formatHex(digest);
    } catch (GeneralSecurityException exception) {
      throw new PersonalDataCipherException("검색용 해시를 만들지 못했습니다.", exception);
    }
  }

  /** {@code v1:<키 ID>:<본문>}에서 키 ID를 꺼낸다. 형식이 아니면 null. */
  private static String cipherKeyId(String stored) {
    if (!stored.startsWith(VERSION_PREFIX)) {
      return null;
    }
    int separator = stored.indexOf(':', VERSION_PREFIX.length());
    return separator <= VERSION_PREFIX.length()
        ? null
        : stored.substring(VERSION_PREFIX.length(), separator);
  }

  private static byte[] requiredKey(String encoded, String name) {
    if (encoded == null || encoded.isBlank()) {
      throw new PersonalDataKeyException(
          name + "가 비어 있습니다. 32바이트 난수의 Base64 값을 서버 환경 변수로 설정해 주세요 (ADR-0159).");
    }
    return decodeKey(encoded, name);
  }

  private static byte[] optionalKey(String encoded, String name) {
    return encoded == null || encoded.isBlank() ? null : decodeKey(encoded, name);
  }

  private static byte[] decodeKey(String encoded, String name) {
    byte[] bytes;
    try {
      bytes = Base64.getDecoder().decode(encoded.strip());
    } catch (IllegalArgumentException exception) {
      throw new PersonalDataKeyException(name + "는 Base64 형식이어야 합니다.");
    }
    if (bytes.length != KEY_BYTES) {
      Arrays.fill(bytes, (byte) 0);
      throw new PersonalDataKeyException(name + "는 32바이트 난수의 Base64 값이어야 합니다.");
    }
    return bytes;
  }

  private static String keyId(byte[] key) {
    try {
      byte[] digest = MessageDigest.getInstance("SHA-256").digest(key);
      return HexFormat.of().formatHex(digest, 0, 4);
    } catch (NoSuchAlgorithmException exception) {
      throw new IllegalStateException("SHA-256을 사용할 수 없습니다.", exception);
    }
  }
}
