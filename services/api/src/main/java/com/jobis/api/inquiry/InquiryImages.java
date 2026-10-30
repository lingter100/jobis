package com.jobis.api.inquiry;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.http.HttpStatus;
import org.springframework.web.multipart.MultipartFile;

/**
 * 문의 첨부 이미지 검사 (ADR-0073). 형식은 파일 앞부분(시그니처)으로 판별한다. 브라우저가 보낸 Content-Type이나 확장자는 바꿀 수
 * 있어 믿지 않는다. 첫 문의·추가 질문·관리자 답변이 같은 규칙을 쓴다.
 */
public final class InquiryImages {

  static final int MAX_BYTES = 2 * 1024 * 1024;
  static final int MAX_PER_MESSAGE = 3;
  static final int MAX_PER_INQUIRY = 10;

  private static final byte[] PNG = {(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n'};
  private static final byte[] JPEG = {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF};
  private static final byte[] GIF87 = "GIF87a".getBytes(StandardCharsets.US_ASCII);
  private static final byte[] GIF89 = "GIF89a".getBytes(StandardCharsets.US_ASCII);
  private static final byte[] RIFF = "RIFF".getBytes(StandardCharsets.US_ASCII);
  private static final byte[] WEBP = "WEBP".getBytes(StandardCharsets.US_ASCII);

  private InquiryImages() {}

  /** 검사를 통과한 첨부. 형식은 판별 결과다. */
  public record Image(byte[] content, String name, String type) {}

  /** 글 하나의 첨부를 검사해 읽는다. 하나라도 규칙에 어긋나면 아무것도 저장하지 않도록 예외를 던진다. */
  public static List<Image> prepare(List<MultipartFile> files) {
    List<MultipartFile> selected = files == null ? List.of() : files;
    if (selected.size() > MAX_PER_MESSAGE) {
      throw InquiryException.invalidField("attachments", "첨부는 글마다 3개까지 올릴 수 있습니다.");
    }
    List<Image> images = new ArrayList<>(selected.size());
    for (MultipartFile file : selected) {
      if (file.isEmpty()) {
        throw InquiryException.invalidField("attachments", "빈 파일은 올릴 수 없습니다.");
      }
      if (file.getSize() > MAX_BYTES) {
        throw tooLarge();
      }
      byte[] content;
      try {
        content = file.getBytes();
      } catch (IOException exception) {
        throw InquiryException.invalidField("attachments", "첨부 파일을 읽지 못했습니다.");
      }
      if (content.length > MAX_BYTES) {
        throw tooLarge();
      }
      String type =
          detectContentType(content)
              .orElseThrow(
                  () ->
                      new InquiryException(
                          HttpStatus.BAD_REQUEST,
                          "UNSUPPORTED_ATTACHMENT_TYPE",
                          "PNG·JPEG·GIF·WebP 이미지만 올릴 수 있습니다.",
                          Map.of("attachments", "PNG·JPEG·GIF·WebP 이미지만 올릴 수 있습니다.")));
      images.add(new Image(content, safeName(file.getOriginalFilename()), type));
    }
    return images;
  }

  /** 문의 하나의 첨부가 10개를 넘지 않게 한다. */
  static void checkInquiryTotal(long existing, int adding) {
    if (existing + adding > MAX_PER_INQUIRY) {
      throw InquiryException.invalidField(
          "attachments", "문의 하나에 첨부는 10개까지 올릴 수 있습니다. 지금까지 " + existing + "개를 올렸어요.");
    }
  }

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

  private static InquiryException tooLarge() {
    return new InquiryException(
        HttpStatus.BAD_REQUEST, "ATTACHMENT_TOO_LARGE", "첨부 파일은 각 2MB 이하여야 합니다.");
  }

  private static boolean startsWith(byte[] content, int offset, byte[] prefix) {
    return content.length >= offset + prefix.length
        && Arrays.equals(content, offset, offset + prefix.length, prefix, 0, prefix.length);
  }
}
