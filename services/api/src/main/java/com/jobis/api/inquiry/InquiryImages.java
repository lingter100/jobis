package com.jobis.api.inquiry;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Optional;

/**
 * 첨부 이미지 형식을 파일 앞부분(시그니처)으로 판별한다. 브라우저가 보낸 Content-Type이나 확장자는 바꿀 수 있어 믿지 않는다.
 */
final class InquiryImages {

  static final int MAX_BYTES = 5 * 1024 * 1024;
  static final int MAX_COUNT = 3;

  private static final byte[] PNG = {(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n'};
  private static final byte[] JPEG = {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF};
  private static final byte[] GIF87 = "GIF87a".getBytes(StandardCharsets.US_ASCII);
  private static final byte[] GIF89 = "GIF89a".getBytes(StandardCharsets.US_ASCII);
  private static final byte[] RIFF = "RIFF".getBytes(StandardCharsets.US_ASCII);
  private static final byte[] WEBP = "WEBP".getBytes(StandardCharsets.US_ASCII);

  private InquiryImages() {}

  static Optional<String> detectContentType(byte[] content) {
    if (startsWith(content, 0, PNG)) return Optional.of("image/png");
    if (startsWith(content, 0, JPEG)) return Optional.of("image/jpeg");
    if (startsWith(content, 0, GIF87) || startsWith(content, 0, GIF89)) {
      return Optional.of("image/gif");
    }
    if (startsWith(content, 0, RIFF) && startsWith(content, 8, WEBP)) {
      return Optional.of("image/webp");
    }
    return Optional.empty();
  }

  /** 경로 구분자를 빼고 255자로 자른다. 파일 이름은 표시용이며 서버 경로로 쓰지 않는다. */
  static String safeName(String originalName) {
    if (originalName == null || originalName.isBlank()) return "image";
    String name = originalName.replace('\\', '/');
    name = name.substring(name.lastIndexOf('/') + 1).strip();
    if (name.isEmpty()) return "image";
    return name.length() > 255 ? name.substring(0, 255) : name;
  }

  private static boolean startsWith(byte[] content, int offset, byte[] prefix) {
    return content.length >= offset + prefix.length
        && Arrays.equals(content, offset, offset + prefix.length, prefix, 0, prefix.length);
  }
}
